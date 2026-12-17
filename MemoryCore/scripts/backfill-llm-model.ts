#!/usr/bin/env node
/**
 * Fill in which model wrote the L1 records and L2 scene blocks saved before the model was recorded.
 *
 * Usage (stop memory-core first: it writes the same files, and holds vectors.db in WAL mode):
 *   cd MemoryCore && node --import tsx scripts/backfill-llm-model.ts <core-data dir>
 *
 * Env:
 *   DRY=1   print what would change and exit
 *
 * Only items without a model get one. Each is marked `inferred` (`llm_model_source` in an L1
 * record's metadata, `model_source:` in a scene block's META, `modelSource` in scene_index.json),
 * so the Panel can tell it apart from a model recorded at write time. The model is looked up from
 * the time the item was last written (L1 `updated_time`, scene `updated:`) in TIMELINE below.
 * Before writing, vectors.db and profiles/ are copied to backups/backfill-llm-model-<time>/.
 * records/*.jsonl (the append-only L1 log) is left as it is.
 */

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * The extraction backend's model over time (UTC), newest last. Evidence:
 * - 2026-09-23: `switch-llm-backend.sh proxy` run (Claude Code transcripts); the proxy's
 *   PROXY_MODEL was the `sonnet` alias. The first L1 record is from 2026-09-30.
 * - 2026-10-14 ~14:00: proxy model pinned to `claude-sonnet-5-5` (memory records of that day:
 *   `.env` MEMORY_LLM_MODEL=claude-sonnet-5-5, 5 calls verified with that model).
 * - 2026-10-24 19:11: `switch-llm-backend.sh gateway` run (Antigravity transcript), GATEWAY_MODEL
 *   defaulting to gemma4-12b-agent; memory-core restarted 19:18. memory-core's logs from
 *   2026-11-14 on and llm-gateway's jobs.db show only gemma4-12b-agent since. llm-gateway renamed
 *   that profile gemma4-12b-qat-32k-ollama on 2026-12-18 (scripts/rename-llm-model.ts).
 */
const TIMELINE: Array<{ from: string; model: string }> = [
  { from: "2026-09-23T14:18:00Z", model: "sonnet" },
  { from: "2026-10-14T14:00:00Z", model: "claude-sonnet-5-5" },
  { from: "2026-10-24T19:11:00Z", model: "gemma4-12b-qat-32k-ollama" },
];

export function modelAt(iso: string): string | undefined {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return undefined;
  let model: string | undefined;
  for (const step of TIMELINE) if (t >= Date.parse(step.from)) model = step.model;
  return model;
}

const coreData = process.argv[2];
if (!coreData) {
  console.error("usage: backfill-llm-model.ts <core-data dir>");
  process.exit(1);
}
const dry = process.env.DRY === "1";
const dbPath = path.join(coreData, "vectors.db");
const profilesDir = path.join(coreData, "profiles");

if (!dry) {
  const backup = path.join(coreData, "backups", `backfill-llm-model-${new Date().toISOString().replace(/[:.]/g, "-")}`);
  fs.mkdirSync(backup, { recursive: true });
  fs.copyFileSync(dbPath, path.join(backup, "vectors.db"));
  fs.cpSync(profilesDir, path.join(backup, "profiles"), { recursive: true });
  console.log(`backup: ${backup}`);
}

// ── L1: l1_records.metadata_json ──
const db = new DatabaseSync(dbPath);
const rows = db.prepare("SELECT record_id, created_time, updated_time, metadata_json FROM l1_records").all() as Array<{
  record_id: string; created_time: string; updated_time: string; metadata_json: string | null;
}>;
const l1Counts: Record<string, number> = {};
const update = db.prepare("UPDATE l1_records SET metadata_json = ? WHERE record_id = ?");
db.exec("BEGIN");
for (const r of rows) {
  let meta: Record<string, unknown> = {};
  try { meta = JSON.parse(r.metadata_json || "{}") ?? {}; } catch { /* keep {} */ }
  if (typeof meta.llm_model === "string" && meta.llm_model) continue;
  const model = modelAt(r.updated_time || r.created_time);
  const key = model ?? "(before timeline, left empty)";
  l1Counts[key] = (l1Counts[key] ?? 0) + 1;
  if (!model || dry) continue;
  update.run(JSON.stringify({ ...meta, llm_model: model, llm_model_source: "inferred" }), r.record_id);
}
db.exec(dry ? "ROLLBACK" : "COMMIT");
db.close();
console.log("L1 records:", l1Counts);

// ── L2: scene block META + scene_index.json ──
const sceneCounts: Record<string, number> = {};
for (const profile of fs.readdirSync(profilesDir)) {
  const scenesDir = path.join(profilesDir, profile, "scene_blocks");
  if (!fs.existsSync(scenesDir)) continue;
  const filled = new Map<string, string>(); // filename (relative to scene_blocks) → model
  for (const rel of fs.readdirSync(scenesDir, { recursive: true }) as string[]) {
    if (!rel.endsWith(".md")) continue;
    const file = path.join(scenesDir, rel);
    const raw = fs.readFileSync(file, "utf-8");
    const end = raw.indexOf("-----META-END-----");
    const start = raw.indexOf("-----META-START-----");
    if (start === -1 || end === -1) continue;
    const metaBlock = raw.slice(start, end);
    if (/^model:\s*\S/m.test(metaBlock)) continue;
    const updated = metaBlock.match(/^updated:\s*(\S+)/m)?.[1] ?? "";
    const model = modelAt(updated);
    const key = model ?? "(before timeline or no date, left empty)";
    sceneCounts[key] = (sceneCounts[key] ?? 0) + 1;
    if (!model) continue;
    filled.set(rel.split(path.sep).join("/"), model);
    if (dry) continue;
    const nl = raw.includes("\r\n") ? "\r\n" : "\n";
    fs.writeFileSync(file, `${raw.slice(0, end)}model: ${model}${nl}model_source: inferred${nl}${raw.slice(end)}`);
  }
  const indexPath = path.join(profilesDir, profile, ".metadata", "scene_index.json");
  if (dry || filled.size === 0 || !fs.existsSync(indexPath)) continue;
  const index = JSON.parse(fs.readFileSync(indexPath, "utf-8")) as Array<Record<string, unknown>>;
  for (const entry of index) {
    const model = filled.get(String(entry.filename));
    if (model && !entry.model) Object.assign(entry, { model, modelSource: "inferred" });
  }
  fs.writeFileSync(indexPath, JSON.stringify(index, null, 2));
}
console.log("L2 scene blocks:", sceneCounts);
if (dry) console.log("DRY=1: nothing written");
