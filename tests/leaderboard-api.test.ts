import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleLeaderboardRequest } from '../server/api';
import { capabilityDigest, RANKED_RULES } from '../server/leaderboard';
import { digest, packCheckpoint } from '../server/transport';
import { RankedReplay, ReplayRecorder } from '../src/replay';

const base = 'https://test.invalid/functions/v1/leaderboard/v1';
const env = { url: 'https://database.invalid', serviceKey: 'server-only' };
const id = '00000000-0000-4000-8000-000000000001', token = 'A'.repeat(43);
const head = { status: 'active', ruleset: RANKED_RULES.id, nextSequence: 0, tick: 0, lastChunkHash: null, checkpointRevision: 1 };
const capability = { revision: 1, expiresAt: '2026-12-03T00:15:00Z', renewAfter: '2026-12-03T00:07:30Z' };
function post(path: string, body: string, headers: Record<string, string> = {}) {
  return new Request(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
}
afterEach(() => vi.unstubAllGlobals());

describe('production leaderboard API', () => {
  it('handles the real hosting origins without cookies or a database preflight', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    for (const origin of ['https://cameronfoxly.github.io', 'https://html-classic.itch.zone']) {
      const response = await handleLeaderboardRequest(new Request(`${base}/runs/prepare`, {
        method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST',
          'access-control-request-headers': 'Content-Type, X-Run-Capability, Idempotency-Key, X-Region' },
      }), env);
      expect(response.status).toBe(204);
      expect(response.headers.get('access-control-allow-origin')).toBe(origin);
      expect(response.headers.has('access-control-allow-credentials')).toBe(false);
    }
    for (const origin of ['null', 'https://cameronfoxly.itch.io', 'https://attacker.invalid']) {
      expect((await handleLeaderboardRequest(new Request(`${base}/board`, { headers: { origin } }), env)).status).toBe(403);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('binds conditional board reads to the board, ruleset and decimal revision', async () => {
    const data = { boardId: 'global-v1', ruleset: RANKED_RULES.id, boardRevision: '9007199254740993',
      updatedAt: '2026-12-03T00:00:00Z', rows: [{ nickname: 'Octocat', aiCredits: 87 }] };
    const fetch = vi.fn(async () => Response.json(data)); vi.stubGlobal('fetch', fetch);
    const first = await handleLeaderboardRequest(new Request(`${base}/board`), env);
    expect((await first.json()).data).toEqual(data);
    const unchanged = await handleLeaderboardRequest(new Request(`${base}/board`, { headers: { 'if-none-match': first.headers.get('etag')! } }), env);
    expect(unchanged.status).toBe(304);
    expect(await unchanged.text()).toBe('');
    expect(unchanged.headers.get('date')).toBeTruthy();
  });

  it('issues a server seed/token once and sends only digests to the database', async () => {
    const calls: { p_op: string; p: Record<string, unknown> }[] = [], events: unknown[] = [];
    vi.stubGlobal('fetch', async (_url: RequestInfo | URL, options?: RequestInit) => {
      const call = JSON.parse(String(options?.body)); calls.push(call);
      return Response.json(calls.length === 1 ? { runId: call.p.id, seed: call.p.seed, head, capability } : { error: 'PREPARE_ALREADY_ISSUED' });
    });
    const make = () => post('/runs/prepare', JSON.stringify({ protocol: 1, ruleset: RANKED_RULES.id }), { 'idempotency-key': id });
    const result = await handleLeaderboardRequest(make(), { ...env, observe: event => events.push(event) });
    const prepared = (await result.json()).data;
    expect(result.status).toBe(201);
    expect(prepared.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(calls[0]!.p.digest).toBe(await capabilityDigest(prepared.runId, prepared.token));
    expect(calls[0]!.p.seed).toBe(prepared.seed);
    expect(calls[0]!.p.keyDigest).toBe(await digest(`FH/prepare/v1\n${id}`));
    expect(calls[0]!.p.board).toBe('global-v1');
    expect(JSON.stringify([...calls, ...events])).not.toContain(prepared.token);
    const repeated = await handleLeaderboardRequest(make(), env);
    expect(repeated.status).toBe(409);
    expect(await repeated.text()).not.toContain(prepared.token);
  });

  it('rejects duplicate/unknown fields, unsupported rules and alternate credentials before issuing a run', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    const cases = [
      post('/runs/prepare', `{"protocol":1,"protocol":1,"ruleset":"${RANKED_RULES.id}"}`, { 'idempotency-key': id }),
      post('/runs/prepare', JSON.stringify({ protocol: 1, ruleset: RANKED_RULES.id, seed: 11 }), { 'idempotency-key': id }),
      post('/runs/prepare', JSON.stringify({ protocol: 1, ruleset: 'old' }), { 'idempotency-key': id }),
      post('/runs/prepare', '{}', { authorization: `Bearer ${token}` }),
      post('/runs/prepare', '{}', { apikey: token }),
      post('/fixture', '{}', { 'x-run-capability': token }),
    ];
    for (const request of cases) expect((await handleLeaderboardRequest(request, env)).status).toBeGreaterThanOrEqual(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fences exact gzip activation and does not reset a duplicate activation', async () => {
    const calls: { p_op: string; p: Record<string, unknown> }[] = [];
    const fence = { leaseId: id, epoch: 1, head: {}, fingerprint: 'activate' };
    vi.stubGlobal('fetch', async (_url: RequestInfo | URL, options?: RequestInit) => {
      const call = JSON.parse(String(options?.body)); calls.push(call);
      return Response.json(calls.length === 1 ? { head: { ...head, status: 'prepared' }, capability, fence, seed: 11 } : { head, capability });
    });
    const make = () => post(`/runs/${id}/activate`, '{}', { 'x-run-capability': token });
    const activated = await handleLeaderboardRequest(make(), env);
    expect(activated.status).toBe(200);
    expect(calls.map(c => c.p_op)).toEqual(['activate_claim', 'activate_commit']);
    expect(calls[1]!.p.fence).toEqual(fence);
    expect(calls[1]!.p.checkpoint).toEqual(await packCheckpoint(new RankedReplay(11).encodeCheckpoint(), 'gzip-base64'));
    expect((await activated.json()).data).not.toHaveProperty('checkpoint');
    expect((await handleLeaderboardRequest(make(), env)).status).toBe(200);
    expect(calls.map(c => c.p_op)).toEqual(['activate_claim', 'activate_commit', 'activate_claim']);
  });

  it('keeps acceptance issuance separate and never exposes private replay diagnostics', async () => {
    const privateEnv = { ...env, acceptance: { hash: await digest(token), until: Date.now() + 10000, origins: ['http://127.0.0.1:4173'] } };
    const fetch = vi.fn(async () => Response.json({ head, capability, receipt: { sequence: 0, hash: 'receipt' } }));
    vi.stubGlobal('fetch', fetch);
    const privatePrepare = () => new Request(base.replace('/leaderboard/v1', '/leaderboard/acceptance/v1') + '/runs/prepare', {
      method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': id }, body: JSON.stringify({ protocol: 1, ruleset: RANKED_RULES.id }),
    });
    expect((await handleLeaderboardRequest(privatePrepare(), privateEnv)).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
    const recorder = new ReplayRecorder(); recorder.effects(true);
    const response = await handleLeaderboardRequest(post(`/runs/${id}/chunks`, recorder.drain()[0]!, {
      'x-run-capability': token, 'x-previous-chunk-hash': 'none',
    }), env);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).not.toHaveProperty('metrics');
    expect(body.data).not.toHaveProperty('checkpoint');
  });

  it('returns a retryable sanitized failure without leaking downstream details', async () => {
    const events: unknown[] = [];
    vi.stubGlobal('fetch', async () => { throw new Error(`unexpected database detail ${env.serviceKey}`); });
    const response = await handleLeaderboardRequest(new Request(`${base}/board`), { ...env, observe: event => events.push(event) });
    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('1');
    expect((await response.json()).error).toMatchObject({ code: 'SERVICE_UNAVAILABLE', retryable: true });
    expect(JSON.stringify(events)).not.toContain(env.serviceKey);
  });

  it('reports exhausted budgets on public and replay routes without a speculative retry time', async () => {
    const fetch = vi.fn(async () => Response.json({ error: 'SERVICE_BUDGET_EXHAUSTED' }));
    vi.stubGlobal('fetch', fetch);
    const recorder = new ReplayRecorder(); recorder.effects(true);
    for (const request of [new Request(`${base}/board`),
      post(`/runs/${id}/chunks`, recorder.drain()[0]!, { 'x-run-capability': token, 'x-previous-chunk-hash': 'none' })]) {
      const response = await handleLeaderboardRequest(request, env);
      expect(response.status).toBe(503);
      expect(response.headers.has('retry-after')).toBe(false);
      expect((await response.json()).error).toEqual({ code: 'SERVICE_BUDGET_EXHAUSTED',
        message: 'SERVICE_BUDGET_EXHAUSTED', retryable: false });
    }
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('authenticates empty-body abandonment only through the run capability header', async () => {
    const events: unknown[] = [];
    const fetch = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => Response.json({ released: true }));
    vi.stubGlobal('fetch', fetch);
    const path = `/runs/${id}/abandon`;
    for (const request of [post(path, '{}'), post(path, '{}', { authorization: `Bearer ${token}` }),
      post(path, '{}', { apikey: token }), post(path + `?token=${token}`, '{}'),
      post(path, JSON.stringify({ token }), { 'x-run-capability': token })]) {
      expect((await handleLeaderboardRequest(request, env)).status).toBeGreaterThanOrEqual(400);
    }
    expect(fetch).not.toHaveBeenCalled();
    const response = await handleLeaderboardRequest(post(path, '{}', { 'x-run-capability': token,
      origin: 'https://cameronfoxly.github.io' }), { ...env, observe: event => events.push(event) });
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({ released: true });
    expect(response.headers.get('access-control-allow-origin')).toBe('https://cameronfoxly.github.io');
    const args = JSON.parse(String(fetch.mock.calls[0]![1]?.body));
    expect(args).toEqual({ p_op: 'abandon', p: { id, board: 'global-v1', digest: await capabilityDigest(id, token) } });
    expect(JSON.stringify([args, events])).not.toContain(token);
  });

  it('advertises worker contention as transient on activation and replay without running the verifier', async () => {
    const fetch = vi.fn(async () => Response.json({ error: 'VERIFICATION_BUSY' }));
    vi.stubGlobal('fetch', fetch);
    const recorder = new ReplayRecorder(); recorder.effects(true);
    for (const request of [post(`/runs/${id}/activate`, '{}', { 'x-run-capability': token }),
      post(`/runs/${id}/chunks`, recorder.drain()[0]!, { 'x-run-capability': token, 'x-previous-chunk-hash': 'none' })]) {
      const response = await handleLeaderboardRequest(request, env);
      expect(response.status).toBe(503);
      expect((await response.json()).error).toMatchObject({ code: 'VERIFICATION_BUSY', retryable: true, retryAfterMs: 1000 });
    }
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
