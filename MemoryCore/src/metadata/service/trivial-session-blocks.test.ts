import { beforeEach, describe, expect, it } from "vitest";
import { SqliteMetadataStore } from "../store/sqlite-adapter.js";
import { MetadataService } from "./metadata-service.js";
import { decideHidden, HIDE_AFTER_IDLE_MS } from "./trivial-session-blocks.js";
import type { AgentEntity } from "../types.js";

const DAY = 24 * 3600_000;

describe("decideHidden", () => {
  const quiet = { userMessages: 1, lastMessageMs: 0 };
  const now = 10 * DAY;

  it("hides a block with fewer than 2 user messages and nothing for 3 days", () => {
    expect(decideHidden({}, quiet, now)).toBe("hide");
    expect(decideHidden({}, { userMessages: 0, lastMessageMs: now - HIDE_AFTER_IDLE_MS - 1 }, now)).toBe("hide");
  });

  it("leaves a block alone while it is recent or has a real conversation", () => {
    expect(decideHidden({}, { userMessages: 1, lastMessageMs: now - DAY }, now)).toBeNull();
    expect(decideHidden({}, { userMessages: 2, lastMessageMs: 0 }, now)).toBeNull();
  });

  it("shows an auto-hidden block again once it gets a second user message", () => {
    expect(decideHidden({ hidden_at: "x", hidden_by: "auto" }, { userMessages: 2, lastMessageMs: now }, now)).toBe("unhide");
    expect(decideHidden({ hidden_at: "x", hidden_by: "auto" }, quiet, now)).toBeNull();
  });

  it("keeps the owner's choice: a block they showed again or hid themselves", () => {
    expect(decideHidden({ keep_visible: true }, quiet, now)).toBeNull();
    expect(decideHidden({ hidden_at: "x", hidden_by: "owner" }, { userMessages: 5, lastMessageMs: now }, now)).toBeNull();
  });
});

describe("sweepTrivialSessionBlocks", () => {
  let store: SqliteMetadataStore;
  let svc: MetadataService;
  let teamId: string;
  let userId: string;

  beforeEach(() => {
    store = new SqliteMetadataStore(":memory:");
    store.init();
    svc = new MetadataService(store);
    userId = store.createUser({ username: "u", auth_provider: "local", external_id: "u" }).user_id;
    teamId = store.createTeam({ name: "t", owner_user_id: userId }).team_id;
  });

  const agent = (name: string, meta: Record<string, unknown>) =>
    svc.createAgent({ team_id: teamId, owner_user_id: userId, name, metadata_json: JSON.stringify(meta) });
  const meta = async (a: AgentEntity) => JSON.parse((await svc.getAgentById(a.agent_id))!.metadata_json || "{}");

  it("marks trivial idle session blocks hidden, skips other agents, and unhides grown ones", async () => {
    const trivial = await agent("s1", { kind: "session", session_id: "1" });
    const real = await agent("s2", { kind: "session", session_id: "2" });
    const grown = await agent("s3", { kind: "session", session_id: "3", hidden_at: "2026-01-01T00:00:00.000Z", hidden_by: "auto" });
    const repo = await agent("repo", { kind: "repo" });
    const stats: Record<string, { userMessages: number; lastMessageMs: number }> = {
      [trivial.agent_id]: { userMessages: 1, lastMessageMs: 0 },
      [real.agent_id]: { userMessages: 4, lastMessageMs: 0 },
      [grown.agent_id]: { userMessages: 2, lastMessageMs: 0 },
      [repo.agent_id]: { userMessages: 0, lastMessageMs: 0 },
    };

    const r = await svc.sweepTrivialSessionBlocks(async (a) => stats[a.agent_id], 10 * DAY);

    expect(r).toEqual({ checked: 3, hidden: 1, unhidden: 1 });
    expect(await meta(trivial)).toMatchObject({ kind: "session", session_id: "1", hidden_by: "auto" });
    expect((await meta(trivial)).hidden_at).toBeTypeOf("string");
    expect((await meta(real)).hidden_at).toBeUndefined();
    expect(await meta(grown)).toEqual({ kind: "session", session_id: "3" });
    expect((await meta(repo)).hidden_at).toBeUndefined();
  });
});
