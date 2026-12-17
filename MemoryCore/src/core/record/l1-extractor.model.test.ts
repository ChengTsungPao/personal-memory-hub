import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { LLMRunner } from "../types.js";
import { extractL1Memories } from "./l1-extractor.js";

const messages = [
  { id: "m1", role: "user" as const, content: "We decided to deploy the gateway with Docker Compose on Friday.", timestamp: 1_700_000_000_000 },
  { id: "m2", role: "assistant" as const, content: "Noted: the gateway is deployed with Docker Compose, release on Friday.", timestamp: 1_700_000_001_000 },
];

const answer = JSON.stringify([{
  scene_name: "gateway deployment",
  memories: [{ content: "The gateway is deployed with Docker Compose; release on Friday.", type: "work_fact", priority: 70,
    source_message_ids: ["m1", "m2"], metadata: { work_object: "gateway" } }],
}]);

const runner = (modelName?: string): LLMRunner => ({ modelName, run: async () => answer });

describe("L1 extraction records the model", () => {
  it("stores the runner's model in each memory's metadata, next to what the LLM wrote", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "l1-model-"));
    const r = await extractL1Memories({
      messages, sessionKey: "k", sessionId: "s1", baseDir: dir, config: undefined,
      options: { llmRunner: runner("gemma4-12b-qat-32k-ollama") },
    });
    expect(r.records.length).toBeGreaterThan(0);
    for (const rec of r.records) expect(rec.metadata).toMatchObject({ llm_model: "gemma4-12b-qat-32k-ollama", work_object: "gateway" });
  });

  it("leaves the field out when the model is unknown", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "l1-model-"));
    const r = await extractL1Memories({
      messages, sessionKey: "k", sessionId: "s1", baseDir: dir, config: undefined,
      options: { llmRunner: runner() },
    });
    expect(r.records.length).toBeGreaterThan(0);
    for (const rec of r.records) expect(rec.metadata).not.toHaveProperty("llm_model");
  });
});
