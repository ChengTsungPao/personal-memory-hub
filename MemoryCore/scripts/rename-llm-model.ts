#!/usr/bin/env node
/**
 * Rename a model in the stored memories, after llm-gateway renames a profile id.
 *
 * Usage (stop memory-core first: it writes the same files, and holds vectors.db in WAL mode):
 *   cd MemoryCore && node --import tsx scripts/rename-llm-model.ts <core-data dir> <old id> <new id>
 *
 * Env:
 *   DRY=1   print what would change and exit
 *
 * Changes `metadata.llm_model` in l1_records, the `model:` line of scene blocks, and `model` in each
 * scene_index.json. `llm_model_source` / `model_source` is kept, so an inferred model stays inferred.
 * Scene files keep their modification time (the Panel shows it for files missing from the index).
 * Before writing, vectors.db and profiles/ are copied to backups/rename-llm-model-<time>/.
 */

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const [coreData, oldId, newId] = process.argv.slice(2);
if (!coreData || !oldId || !newId) {
  console.error("usage: rename-llm-model.ts <core-data dir> <old id> <new id>");
  process.exit(1);
}
const dry = process.env.DRY === "1";
const dbPath = path.join(coreData, "vectors.db");
const profilesDir = path.join(coreData, "profiles");

if (!dry) {
  const backup = path.join(coreData, "backups", `rename-llm-model-${new Date().toISOString().replace(/[:.]/g, "-")}`);
  fs.mkdirSync(backup, { recursive: true });
  fs.copyFileSync(dbPath, path.join(backup, "vectors.db"));
  fs.cpSync(profilesDir, path.join(backup, "profiles"), { recursive: true, preserveTimestamps: true });
  console.log(`backup: ${backup}`);
}

// ── L1: l1_records.metadata_json ──
const db = new DatabaseSync(dbPath);
const rows = db.prepare("SELECT record_id, metadata_json FROM l1_records").all() as Array<{ record_id: string; metadata_json: string | null }>;
const update = db.prepare("UPDATE l1_records SET metadata_json = ? WHERE record_id = ?");
let l1 = 0;
db.exec("BEGIN");
for (const r of rows) {
  let meta: Record<string, unknown>;
  try { meta = JSON.parse(r.metadata_json || "{}") ?? {}; } catch { continue; }
  if (meta.llm_model !== oldId) continue;
  l1++;
  if (!dry) update.run(JSON.stringify({ ...meta, llm_model: newId }), r.record_id);
}
db.exec(dry ? "ROLLBACK" : "COMMIT");
db.close();

// ── L2: scene block META + scene_index.json ──
const escaped = oldId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const modelLine = new RegExp(`^model:[ \\t]*${escaped}[ \\t]*$`, "m");
let scenes = 0;
let indexEntries = 0;
for (const profile of fs.readdirSync(profilesDir)) {
  const scenesDir = path.join(profilesDir, profile, "scene_blocks");
  if (fs.existsSync(scenesDir)) {
    for (const rel of fs.readdirSync(scenesDir, { recursive: true }) as string[]) {
      if (!rel.endsWith(".md")) continue;
      const file = path.join(scenesDir, rel);
      const raw = fs.readFileSync(file, "utf-8");
      const end = raw.indexOf("-----META-END-----");
      if (end === -1 || !modelLine.test(raw.slice(0, end))) continue;
      scenes++;
      if (dry) continue;
      const { atime, mtime } = fs.statSync(file);
      fs.writeFileSync(file, raw.slice(0, end).replace(modelLine, `model: ${newId}`) + raw.slice(end));
      fs.utimesSync(file, atime, mtime);
    }
  }
  const indexPath = path.join(profilesDir, profile, ".metadata", "scene_index.json");
  if (!fs.existsSync(indexPath)) continue;
  const index = JSON.parse(fs.readFileSync(indexPath, "utf-8")) as Array<Record<string, unknown>>;
  let changed = false;
  for (const entry of index) {
    if (entry.model !== oldId) continue;
    entry.model = newId;
    indexEntries++;
    changed = true;
  }
  if (changed && !dry) fs.writeFileSync(indexPath, JSON.stringify(index, null, 2));
}

console.log(`${oldId} → ${newId}: ${l1} L1 records, ${scenes} scene blocks, ${indexEntries} scene index entries`);
if (dry) console.log("DRY=1: nothing written");
