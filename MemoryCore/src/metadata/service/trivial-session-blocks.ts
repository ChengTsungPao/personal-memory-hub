/**
 * Hiding trivial session memory blocks.
 *
 * Short automated runs (an Orca bot's "Look around" every few hours, one-off test chats) each open
 * a new session and so a new memory block holding one prompt and a reply. A block with fewer than
 * 2 user messages and no message for 3 days is marked hidden in its session agent's metadata
 * (`hidden_at`, `hidden_by: "auto"`); the Panel lists it under "Hidden" for the owner to delete
 * later. Nothing is deleted here.
 *
 * The owner's choice wins: a block they showed again (`keep_visible`) is not hidden again, and one
 * they hid themselves (`hidden_by: "owner"`) stays hidden. An auto-hidden block that later gets a
 * second user message is shown again.
 */

/** Fewer user messages than this make a block trivial. */
export const MIN_USER_MESSAGES = 2;
/** How long a trivial block must be quiet before it is hidden. */
export const HIDE_AFTER_IDLE_MS = 3 * 24 * 3600_000;

export interface SessionBlockStats {
  /** User-role messages in the block. */
  userMessages: number;
  /** Timestamp of its newest message (epoch ms; 0 = none). */
  lastMessageMs: number;
}

export interface HiddenMeta {
  hidden_at?: string;
  hidden_by?: "auto" | "owner";
  keep_visible?: boolean;
}

export function decideHidden(
  meta: HiddenMeta,
  stats: SessionBlockStats,
  nowMs: number,
): "hide" | "unhide" | null {
  if (meta.keep_visible) return null;
  const trivial = stats.userMessages < MIN_USER_MESSAGES;
  if (meta.hidden_at) return meta.hidden_by === "auto" && !trivial ? "unhide" : null;
  return trivial && nowMs - stats.lastMessageMs > HIDE_AFTER_IDLE_MS ? "hide" : null;
}
