/**
 * Scene Block file format: parse and format the META-delimited Markdown files.
 */

export interface SceneBlockMeta {
  created: string;
  updated: string;
  summary: string;
  heat: number;
  /** The model that last wrote this block (absent in blocks written before it was recorded). */
  model?: string;
  /** "inferred" when `model` was filled in afterwards from the deployment history, not recorded at write time. */
  modelSource?: string;
}

export interface SceneBlock {
  filename: string;
  meta: SceneBlockMeta;
  content: string;
}

const META_START = "-----META-START-----";
const META_END = "-----META-END-----";

/**
 * Parse a Scene Block file into structured data.
 */
export function parseSceneBlock(raw: string, filename: string): SceneBlock {
  const startIdx = raw.indexOf(META_START);
  const endIdx = raw.indexOf(META_END);

  if (startIdx === -1 || endIdx === -1) {
    // No META section — treat entire file as content
    return {
      filename,
      meta: { created: "", updated: "", summary: "", heat: 0 },
      content: raw.trim(),
    };
  }

  const metaBlock = raw.slice(startIdx + META_START.length, endIdx).trim();
  const content = raw.slice(endIdx + META_END.length).trim();

  const meta: SceneBlockMeta = {
    created: extractMetaField(metaBlock, "created"),
    updated: extractMetaField(metaBlock, "updated"),
    summary: extractMetaField(metaBlock, "summary"),
    heat: parseInt(extractMetaField(metaBlock, "heat"), 10) || 0,
  };
  const model = extractMetaField(metaBlock, "model");
  if (model) meta.model = model;
  const modelSource = extractMetaField(metaBlock, "model_source");
  if (modelSource) meta.modelSource = modelSource;

  return { filename, meta, content };
}

/**
 * Format a Scene Block back into file content.
 */
export function formatSceneBlock(meta: SceneBlockMeta, content: string): string {
  return `${formatMeta(meta)}\n\n${content}`;
}

/**
 * Format the META section.
 */
export function formatMeta(meta: SceneBlockMeta): string {
  return [
    META_START,
    `created: ${meta.created}`,
    `updated: ${meta.updated}`,
    `summary: ${meta.summary}`,
    `heat: ${meta.heat}`,
    ...(meta.model ? [`model: ${meta.model}`] : []),
    ...(meta.model && meta.modelSource ? [`model_source: ${meta.modelSource}`] : []),
    META_END,
  ].join("\n");
}

/**
 * Set a scene file's META dates from the system clock instead of trusting what the LLM wrote
 * (it copies example dates or invents them). `created` keeps the previous file's value when that
 * value is a real time not after `now`; otherwise it becomes `now`. `updated` is always `now`.
 * `model` (the model that made the change) is written as a `model:` line.
 */
export function stampSceneMeta(raw: string, filename: string, now: string, previousCreated?: string, model?: string): string {
  const block = parseSceneBlock(raw, filename);
  const prevMs = previousCreated ? new Date(previousCreated).getTime() : NaN;
  const created = !Number.isNaN(prevMs) && prevMs <= new Date(now).getTime() ? previousCreated! : now;
  // `model` is the model that wrote this change; without one, keep whatever the file already says.
  const stamped = { ...block.meta, created, updated: now };
  if (model) {
    stamped.model = model;
    delete stamped.modelSource; // recorded now, no longer inferred
  }
  return formatSceneBlock(stamped, block.content);
}

function extractMetaField(metaBlock: string, field: string): string {
  const re = new RegExp(`^${field}:\\s*(.*)$`, "m");
  const m = metaBlock.match(re);
  return m ? m[1]!.trim() : "";
}
