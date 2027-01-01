import { describe, expect, it } from "vitest";
import { buildPersonaPrompt } from "./persona-generation.js";

const prompt = (existingPersona: string | undefined, promptMode: "code" | "chat" = "code") =>
  buildPersonaPrompt({
    mode: existingPersona ? "incremental" : "first",
    promptMode,
    currentTime: "2027-01-01T00:00:00.000Z",
    totalProcessed: 1,
    sceneCount: 3,
    changedSceneCount: 1,
    changedScenesContent: "scene",
    existingPersona,
    personaFilePath: "",
    checkpointPath: "",
  }).userPrompt;

const REWRITE = "這次必須整份重寫";
const bullets = (n: number, text: string) => Array.from({ length: n }, () => `- ${text}`).join("\n");

describe("L3 work principles prompt", () => {
  it("orders a full rewrite when the existing document has no examples or too many items", () => {
    expect(prompt(bullets(5, "狀態聯動不留殘"))).toContain(REWRITE);
    expect(prompt(bullets(5, "狀態聯動不留殘"))).toContain("安全規則一律不准刪");
    expect(prompt(bullets(21, "合併前先問使用者。例：PR #45"))).toContain(REWRITE);
  });

  it("keeps incremental updates for a document already in the plain style", () => {
    const text = prompt(bullets(17, "合併前先問使用者。例：PR #45"));
    expect(text).not.toContain(REWRITE);
    expect(text).toContain("迭代決策指南");
  });

  it("does not affect a first generation or chat mode", () => {
    expect(prompt(undefined)).not.toContain(REWRITE);
    expect(prompt(bullets(20, "x"), "chat")).not.toContain(REWRITE);
  });
});
