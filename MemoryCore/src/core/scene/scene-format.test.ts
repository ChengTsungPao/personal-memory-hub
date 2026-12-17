import { describe, expect, it } from "vitest";
import { parseSceneBlock, stampSceneMeta } from "./scene-format.js";

const NOW = "2026-11-10T00:00:00.000Z";
const raw = (created: string, updated: string) =>
  `-----META-START-----\ncreated: ${created}\nupdated: ${updated}\nsummary: s\nheat: 3\n-----META-END-----\n\n## 工作場景\nbody`;

describe("stampSceneMeta", () => {
  it("replaces an invented updated date with now", () => {
    const meta = parseSceneBlock(stampSceneMeta(raw("2024-05-22", "2024-05-22"), "a.md", NOW, "2026-10-01T00:00:00.000Z"), "a.md").meta;
    expect(meta.updated).toBe(NOW);
    expect(meta.created).toBe("2026-10-01T00:00:00.000Z");
  });

  it("uses now for created when the file is new", () => {
    expect(parseSceneBlock(stampSceneMeta(raw("2024-05-22", "x"), "a.md", NOW), "a.md").meta.created).toBe(NOW);
  });

  it("ignores a previous created time that is not a real past time", () => {
    expect(parseSceneBlock(stampSceneMeta(raw("x", "x"), "a.md", NOW, "{{CURRENT_TIME}}"), "a.md").meta.created).toBe(NOW);
    expect(parseSceneBlock(stampSceneMeta(raw("x", "x"), "a.md", NOW, "2027-01-01T00:00:00.000Z"), "a.md").meta.created).toBe(NOW);
  });

  it("keeps summary, heat and content", () => {
    const block = parseSceneBlock(stampSceneMeta(raw("a", "b"), "a.md", NOW), "a.md");
    expect(block.meta.summary).toBe("s");
    expect(block.meta.heat).toBe(3);
    expect(block.content).toBe("## 工作場景\nbody");
  });
});

describe("stampSceneMeta model line", () => {
  const block = `-----META-START-----\ncreated: a\nupdated: b\nsummary: s\nheat: 3\n-----META-END-----\n\nbody`;

  it("records the model that made the change, and keeps the old one when none is given", () => {
    const stamped = stampSceneMeta(block, "a.md", NOW, undefined, "gemma4-12b-qat-32k-ollama");
    expect(stamped).toContain("model: gemma4-12b-qat-32k-ollama\n-----META-END-----");
    expect(parseSceneBlock(stampSceneMeta(stamped, "a.md", NOW), "a.md").meta.model).toBe("gemma4-12b-qat-32k-ollama");
    expect(parseSceneBlock(stampSceneMeta(stamped, "a.md", NOW, undefined, "qwen4-35b-a3b-iq4xs-32k-strata"), "a.md").meta.model)
      .toBe("qwen4-35b-a3b-iq4xs-32k-strata");
  });

  it("writes no model line for blocks without one", () => {
    expect(stampSceneMeta(block, "a.md", NOW)).not.toContain("model:");
  });
});

describe("stampSceneMeta model_source line", () => {
  const inferred = `-----META-START-----\ncreated: a\nupdated: b\nsummary: s\nheat: 3\nmodel: claude-sonnet-5-5\nmodel_source: inferred\n-----META-END-----\n\nbody`;

  it("keeps an inferred model until a run records the real one", () => {
    expect(parseSceneBlock(inferred, "a.md").meta.modelSource).toBe("inferred");
    expect(stampSceneMeta(inferred, "a.md", NOW)).toContain("model_source: inferred");
    const recorded = stampSceneMeta(inferred, "a.md", NOW, undefined, "gemma4-12b-qat-32k-ollama");
    expect(recorded).toContain("model: gemma4-12b-qat-32k-ollama\n-----META-END-----");
    expect(recorded).not.toContain("model_source");
  });
});
