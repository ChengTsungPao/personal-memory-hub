import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { registerChatMemoryRoutes } from '../../src/panel/http/routes/chat-memory.js';
import type { PanelDeps } from '../../src/panel/panel-deps.js';

// Hidden session blocks: MemoryCore marks trivial idle ones hidden in the session agent's
// metadata; agent-fixed reports `hidden`, and set-hidden lets the owner hide or show one.
function createTestApp() {
  const agent = (agent_id: string, meta: Record<string, unknown>) => ({
    agent_id,
    team_id: 'team-1',
    owner_user_id: 'usr-1',
    name: agent_id,
    metadata_json: JSON.stringify(meta),
  });
  const agents = new Map(
    [
      agent('agt-repo-1', { kind: 'repo' }),
      agent('agt-s1', { kind: 'session', repos: [], hidden_at: '2026-12-20T00:00:00Z', hidden_by: 'auto' }),
      agent('agt-s2', { kind: 'session', repos: [] }),
    ].map((a) => [a.agent_id, a]),
  );
  const fixedAssets = ['agt-s1', 'agt-s2'].map((id) => ({
    asset_id: `chat_memory-team-1-${id}`,
    asset_type: 'chat_memory',
    name: id,
    status: 'active',
    visibility: 'private',
    created_at: '2026-12-01T00:00:00Z',
  }));
  const ok = (data: unknown) => ({ code: 0, message: 'OK', request_id: 'r', data });
  const deps = {
    instanceRegistry: { resolve: (id: string) => ({ instance_id: id, gateway_endpoint: 'http://x', api_key: '' }) },
    metaKernel: {
      invoke: async (action: string, body: Record<string, any>) => {
        if (action === 'auth/verify') return ok({ valid: true, user: { user_id: 'usr-1' } });
        if (action === 'agent/get') return agents.has(body.agent_id) ? ok(agents.get(body.agent_id)) : { code: 404, message: 'NOT_FOUND', request_id: 'r', data: null };
        if (action === 'agent/update') {
          const a = agents.get(body.agent_id)!;
          if (typeof body.metadata_json === 'string') a.metadata_json = body.metadata_json;
          return ok(a);
        }
        if (action === 'agent-fixed-asset/list-with-detail') return ok({ items: fixedAssets, total: 2, limit: 100, offset: 0 });
        if (action === 'asset/get') return ok({ ...fixedAssets.find((x) => x.asset_id === body.asset_id), owner_user_id: 'usr-1' });
        return { code: 404, message: `unhandled: ${action}`, request_id: 'r', data: null };
      },
    },
  } as unknown as PanelDeps;
  const app = new Hono();
  registerChatMemoryRoutes(app, deps);
  return { app, agents };
}

const headers = { 'Content-Type': 'application/json', 'X-Tdai-Service-Id': 'default', 'X-Tdai-User-Key': 'sk-mem-test' };
const post = (app: Hono, path: string, body: unknown) => app.request(path, { method: 'POST', headers, body: JSON.stringify(body) });
const hiddenIds = async (app: Hono) => {
  const res = await post(app, '/chat-memory/agent-fixed', { agent_id: 'agt-repo-1' });
  const items = (await res.json()).data.items as Array<{ id: string; hidden?: boolean }>;
  return items.filter((b) => b.hidden).map((b) => b.id);
};
const meta = (agents: Map<string, { metadata_json: string }>, id: string) => JSON.parse(agents.get(id)!.metadata_json);

describe('hidden session blocks', () => {
  it('lists the hidden flag from session agent metadata', async () => {
    const { app } = createTestApp();
    expect(await hiddenIds(app)).toEqual(['chat_memory-team-1-agt-s1']);
  });

  it('shows a block again for good, and hides one by hand', async () => {
    const { app, agents } = createTestApp();

    expect((await post(app, '/chat-memory/set-hidden', { block_id: 'chat_memory-team-1-agt-s1', hidden: false })).status).toBe(200);
    expect(meta(agents, 'agt-s1')).toEqual({ kind: 'session', repos: [], keep_visible: true });

    await post(app, '/chat-memory/set-hidden', { block_id: 'chat_memory-team-1-agt-s2', hidden: true });
    expect(meta(agents, 'agt-s2')).toMatchObject({ kind: 'session', hidden_by: 'owner' });
    expect(await hiddenIds(app)).toEqual(['chat_memory-team-1-agt-s2']);
  });

  it('rejects a request without the hidden flag or for a non-session agent', async () => {
    const { app } = createTestApp();
    expect((await post(app, '/chat-memory/set-hidden', { block_id: 'chat_memory-team-1-agt-s1' })).status).toBe(400);
    expect((await post(app, '/chat-memory/set-hidden', { block_id: 'chat_memory-team-1-agt-repo-1', hidden: true })).status).toBe(400);
  });
});
