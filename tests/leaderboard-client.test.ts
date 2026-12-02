import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LeaderboardClient } from '../src/leaderboard-client';
import { localCapacityMessage, normalizeNickname } from '../src/leaderboard-protocol';
import { RankedReplay } from '../src/replay';
import { RANKED_RULES } from '../src/ranked-rules';
import { Simulation, STEP } from '../src/simulation';
import { digest } from '../server/transport';

const clients: LeaderboardClient[] = [];
const runId = '00000000-0000-4000-8000-000000000001', token = 'A'.repeat(43);
beforeEach(() => vi.useFakeTimers({ toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] }));
afterEach(async () => {
  const exits = clients.splice(0).map(client => client.leave());
  await vi.advanceTimersByTimeAsync(2001);
  await Promise.all(exits);
  vi.useRealTimers(); vi.unstubAllGlobals();
});
function client() { const instance = new LeaderboardClient('https://api.invalid/v1'); clients.push(instance); return instance; }
function service(options: { loseFirstChunk?: boolean; qualifies?: boolean; busyChunks?: number; busyActivate?: number } = {}) {
  let replay = new RankedReplay(11), currentId = runId, issued = 0;
  let busyChunks = options.busyChunks ?? 0, busyActivate = options.busyActivate ?? 0;
  const live = new Set<string>();
  const calls: { operation: string; body: string; headers: Headers; credentials?: RequestCredentials; keepalive?: boolean; at: number }[] = [];
  let lastHash: string | null = null, status = 'prepared', revision = 0, expiresAt = Date.now() + 60000, renewAfter = Date.now();
  let lost = false;
  const receipts = new Map<number, object>();
  const authority = () => ({ head: { status, ruleset: RANKED_RULES.id, nextSequence: replay.sequence,
    tick: replay.tick, lastChunkHash: lastHash, checkpointRevision: replay.sequence + (status === 'prepared' ? 0 : 1) },
  capability: { revision, expiresAt: new Date(expiresAt).toISOString(),
    renewAfter: status === 'active' ? new Date(renewAfter).toISOString() : null } });
  const extend = (terminal = false) => { revision++; expiresAt = Date.now() + (terminal ? 600000 : 900000); renewAfter = Date.now() + 450000; };
  vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
    const operation = url.pathname.split('/').at(-1)!;
    const headers = new Headers(init.headers), body = String(init.body);
    calls.push({ operation, body, headers, credentials: init.credentials, keepalive: init.keepalive, at: performance.now() });
    expect(url.searchParams.get('forceFunctionRegion')).toBe('us-east-1');
    let data: object;
    if (operation === 'prepare') {
      currentId = `00000000-0000-4000-8000-${String(++issued).padStart(12, '0')}`;
      replay = new RankedReplay(11); lastHash = null; status = 'prepared'; revision = 0; receipts.clear();
      expiresAt = Date.now() + 60000; live.add(currentId);
      data = { ...authority(), runId: currentId, seed: 11, token, ruleset: RANKED_RULES.id,
      limits: { revision: '1', chunkTicks: RANKED_RULES.chunkTicks, chunkCommands: RANKED_RULES.chunkCommands,
        chunkBytes: RANKED_RULES.chunkBytes, checkpointBytes: RANKED_RULES.checkpointBytes,
        queuedChunks: RANKED_RULES.queuedChunks, preparedSeconds: 60, activeSeconds: 900, publicationSeconds: 600 } };
    } else if (operation === 'abandon') {
      live.delete(url.pathname.split('/').at(-2)!);
      data = { released: true };
    } else if (operation === 'activate' && busyActivate-- > 0 || operation === 'chunks' && busyChunks-- > 0) {
      // Older deployments advertised worker contention as non-retryable.
      return Response.json({ ok: false, error: { code: 'VERIFICATION_BUSY', retryable: false, retryAfterMs: 1000 },
        meta: { requestId: 'busy', serverTime: new Date().toISOString() } }, { status: 503 });
    } else if (operation === 'activate') { status = 'active'; extend(); data = authority(); }
    else if (operation === 'chunks') {
      const sequence = JSON.parse(body).sequence;
      if (!receipts.has(sequence)) {
        replay.apply(body);
        const hash = await digest(`FH/chunk/v1\n${currentId}\n${headers.get('x-previous-chunk-hash')}\n${body}`);
        lastHash = hash; status = replay.simulation.gameOver ? 'replay_complete' : 'active'; extend(replay.simulation.gameOver);
        if (replay.simulation.gameOver) live.delete(currentId);
        receipts.set(sequence, { sequence, hash, startTick: JSON.parse(body).startTick, endTick: replay.tick,
          gameOver: replay.simulation.gameOver, committedAt: new Date().toISOString() });
      }
      if (options.loseFirstChunk && !lost) { lost = true; throw new TypeError('Lost response'); }
      data = { ...authority(), receipt: receipts.get(sequence) };
    } else if (operation === 'renew') { extend(); data = authority(); }
    else if (operation === 'finish') {
      expect(replay.simulation.gameOver).toBe(true);
      status = 'verified';
      data = { ...authority(), result: { aiCredits: replay.simulation.coinCount, completedAt: new Date().toISOString(),
        qualifies: options.qualifies ?? true, boardRevision: '0', checkedAt: new Date().toISOString(),
        publishUntil: new Date(expiresAt).toISOString() } };
    } else if (operation === 'publish') {
      status = 'publication_decided';
      data = { ...authority(), publication: { outcome: 'published', nickname: normalizeNickname(JSON.parse(body).nickname),
        decidedAt: new Date().toISOString(), boardRevision: '1' } };
    } else throw new Error(`Unexpected operation ${operation}`);
    return Response.json({ ok: true, data, meta: { requestId: 'test', serverTime: new Date().toISOString() } });
  });
  return { calls, get replay() { return replay; }, receipts, live };
}
const neutral = { move: 0 as const, jump: false, branch: false, merge: false };

describe('leaderboard client', () => {
  it.each([
    ['SERVICE_BUDGET_EXHAUSTED', localCapacityMessage, true],
    ['ADMISSION_BUSY', localCapacityMessage, true],
    ['INVALID_CAPABILITY', 'authorization was lost', false],
    ['INVALID_REPLAY', 'could not be verified', false],
    ['NETWORK', 'Could not connect to high scores', false],
  ])('preserves %s as a distinct preparation fallback without late promotion', async (code, message, capacityLimited) => {
    const fetch = vi.fn(async () => Response.json({ ok: false, error: { code, retryable: false },
      meta: { requestId: 'limit', serverTime: new Date().toISOString() } }, { status: 503 }));
    vi.stubGlobal('fetch', fetch);
    const online = client();
    expect(await online.prepare()).toBe(null);
    expect(online.state).toMatchObject({ phase: 'local', capacityLimited, message: expect.stringContaining(message) });
    online.start(true, false); online.step(neutral); online.end();
    await vi.advanceTimersByTimeAsync(1000000);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('ends only online eligibility on capacity exhaustion, including stale board reads', async () => {
    service();
    const online = client();
    await online.prepare(); online.start(true, false);
    await vi.waitFor(() => expect(online.state.phase).toBe('online'));
    const board = { boardId: 'global-v1', ruleset: RANKED_RULES.id, boardRevision: '0',
      updatedAt: new Date().toISOString(), rows: [] };
    vi.stubGlobal('fetch', async () => Response.json({ ok: true, data: board,
      meta: { requestId: 'board', serverTime: new Date().toISOString() } }));
    await online.board();
    const fetch = vi.fn(async () => Response.json({ ok: false,
      error: { code: 'SERVICE_BUDGET_EXHAUSTED', retryable: false },
      meta: { requestId: 'limit', serverTime: new Date().toISOString() } }, { status: 503 }));
    vi.stubGlobal('fetch', fetch);
    for (let i = 0; i < 600; i++) online.step(neutral);
    await vi.waitFor(() => expect(online.state.capacityLimited).toBe(true));
    expect(online.state.message).toBe(localCapacityMessage);
    expect(online.state.capacityReason).toBe('monthly');
    expect(await online.board(true)).toMatchObject({ stale: true, message: 'Monthly score budget reached. Online scores resume next month.' });
    online.end();
    await vi.advanceTimersByTimeAsync(1000000);
    expect(fetch).toHaveBeenCalledTimes(3); // Replay rejection, bounded release attempt, board read.
  });

  it('prepares before play, retains no score authority and records ordered zero-tick events', async () => {
    const backend = service(), online = client();
    expect(await online.prepare()).toBe(11);
    expect(online.state.phase).toBe('prepared');
    online.publish('Not yet');
    expect(backend.calls.map(c => c.operation)).toEqual(['prepare']);
    online.start(true, true);
    await vi.waitFor(() => expect(online.state.phase).toBe('online'));
    online.pause(true); online.resetInput(); online.effects(false); online.pause(false);
    for (let i = 0; i < 600; i++) online.step(neutral);
    await vi.waitFor(() => expect(backend.replay.sequence).toBe(1));
    const chunk = backend.calls.find(c => c.operation === 'chunks')!;
    expect(JSON.parse(chunk.body).commands.map((c: { op: string }) => c.op)).toEqual(['effects', 'pause', 'reset', 'effects', 'pause', 'step']);
    expect(JSON.parse(chunk.body)).not.toHaveProperty('score');
    expect(JSON.parse(chunk.body)).not.toHaveProperty('checkpoint');
    expect(backend.calls.every(c => c.credentials === 'omit' && !c.headers.has('authorization') && !c.headers.has('apikey'))).toBe(true);
  });

  it('retries the identical accepted prefix after a lost response without replaying twice', async () => {
    const backend = service({ loseFirstChunk: true }), online = client();
    await online.prepare(); online.start(true, false);
    await vi.waitFor(() => expect(online.state.phase).toBe('online'));
    for (let i = 0; i < 600; i++) online.step(neutral);
    await vi.waitFor(() => expect(backend.replay.sequence).toBe(1));
    await vi.advanceTimersByTimeAsync(2000);
    await vi.waitFor(() => expect(backend.calls.filter(c => c.operation === 'chunks')).toHaveLength(2));
    const chunks = backend.calls.filter(c => c.operation === 'chunks');
    expect(chunks[0]!.body).toBe(chunks[1]!.body);
    expect(chunks[0]!.headers.get('x-previous-chunk-hash')).toBe(chunks[1]!.headers.get('x-previous-chunk-hash'));
    expect(backend.replay.sequence).toBe(1);
    online.leave();
    await vi.advanceTimersByTimeAsync(1000000);
    expect(backend.calls.some(c => c.operation === 'finish' || c.operation === 'publish')).toBe(false);
  });

  it('qualifies only after actual terminal input and submits only the chosen nickname', async () => {
    const backend = service(), online = client(), game = new Simulation(11, structuredClone(RANKED_RULES.configuration));
    await online.prepare(); online.start(true, false);
    await vi.waitFor(() => expect(online.state.phase).toBe('online'));
    const input = { ...neutral, move: 1 as const };
    for (let tick = 0; !game.gameOver && tick < 3600; tick++) {
      online.step(input); game.events.length = 0; game.step(input, STEP, false);
      if (tick % 600 === 599) await vi.waitFor(() => expect(backend.replay.tick).toBe(tick + 1));
    }
    expect(game.gameOver).toBe(true);
    online.end();
    online.pause(true); online.resetInput(); online.effects(true);
    await vi.waitFor(() => expect(online.state.phase).toBe('qualified'));
    expect(online.state.aiCredits).toBe(game.coinCount);
    expect(backend.replay.simulation.coinCount).toBe(game.coinCount);
    expect(backend.calls.some(c => c.operation === 'publish')).toBe(false);
    const runFetch = fetch;
    let finishOldBoard!: (response: Response) => void, boardRequests = 0;
    const boardReply = (revision: string) => Response.json({ ok: true, data: {
      boardId: 'global-v1', ruleset: RANKED_RULES.id, boardRevision: revision, updatedAt: new Date().toISOString(),
      rows: revision === '0' ? [] : [{ nickname: 'Cat-1', aiCredits: game.coinCount }],
    }, meta: { requestId: 'board', serverTime: new Date().toISOString() } });
    vi.stubGlobal('fetch', (url: URL, init: RequestInit) => {
      if (!url.pathname.endsWith('/board')) return runFetch(url, init);
      boardRequests++;
      return boardRequests === 1 ? new Promise<Response>(resolve => { finishOldBoard = resolve; }) : Promise.resolve(boardReply('1'));
    });
    const oldBoard = online.board();
    online.publish('  Cat-1  ');
    await vi.waitFor(() => expect(online.state.phase).toBe('published'));
    expect(JSON.parse(backend.calls.find(c => c.operation === 'publish')!.body)).toEqual({ nickname: 'Cat-1' });
    finishOldBoard(boardReply('0'));
    expect(await oldBoard).toMatchObject({ stale: true, data: { rows: [] } });
    expect(await online.board()).toMatchObject({ stale: false, data: { rows: [{ nickname: 'Cat-1', aiCredits: game.coinCount }] } });
    expect(boardRequests).toBe(2);
  });

  it('expires a visible prepared world rather than replacing or promoting it', async () => {
    const backend = service(), online = client();
    expect(await online.prepare()).toBe(11);
    await vi.advanceTimersByTimeAsync(61000);
    online.start(true, false);
    expect(online.state.phase).toBe('local');
    expect(backend.calls.map(c => c.operation)).toEqual(['prepare']);
    online.step(neutral); online.end();
    expect(backend.calls.map(c => c.operation)).toEqual(['prepare']);
  });

  it('bounds initialization wait and never accepts a response after cancellation', async () => {
    vi.stubGlobal('fetch', (_url: URL, options: RequestInit) => new Promise((_resolve, reject) => {
      options.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    }));
    const online = client(), result = online.prepare();
    await vi.advanceTimersByTimeAsync(4001);
    expect(await result).toBe(null);
    expect(online.state.phase).toBe('local');
  });

  it('keeps renewed paused sessions eligible without a total age limit', async () => {
    const backend = service(), online = client();
    await online.prepare(); online.start(true, false);
    await vi.waitFor(() => expect(online.state.phase).toBe('online'));
    online.pause(true);
    await vi.advanceTimersByTimeAsync(10000);
    // Replay advances before the asynchronous fingerprint finishes committing.
    await vi.waitFor(() => expect(backend.receipts.size).toBe(1));
    for (let renewal = 1; renewal <= 4; renewal++) {
      await vi.advanceTimersByTimeAsync(451000);
      expect(backend.calls.filter(c => c.operation === 'renew')).toHaveLength(renewal);
      expect(online.state.phase).toBe('online');
    }
    expect(backend.replay.tick).toBe(0);
    expect(backend.calls.some(call => call.operation === 'abandon')).toBe(false);
  });

  it('releases each of ten consecutive runs before preparing its replacement', async () => {
    const backend = service(), online = client();
    for (let i = 0; i < 10; i++) {
      expect(await online.prepare()).toBe(11);
      expect(backend.live.size).toBe(1);
      online.start(true, false);
      await vi.waitFor(() => expect(online.state.phase).toBe('online'));
      if (i % 2 === 0) await online.leave();
    }
    await online.leave();
    expect(backend.live.size).toBe(0);
    expect(backend.calls.filter(c => c.operation === 'abandon')).toHaveLength(10);
    for (const call of backend.calls.filter(c => c.operation === 'abandon')) {
      expect(call.body).toBe('{}');
      expect(call.headers.get('x-run-capability')).toBe(token);
      expect(call.keepalive).toBe(false);
    }
  });

  it.each(['activate', 'chunks'])('discards late %s completion after an idempotent exit', async operation => {
    const backend = service(), online = client();
    await online.prepare();
    if (operation === 'chunks') {
      online.start(true, false);
      await vi.waitFor(() => expect(online.state.phase).toBe('online'));
    }
    const transport = fetch;
    let deliver: (() => void) | undefined;
    vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
      const response = await transport(url, init);
      if (url.pathname.endsWith(`/${operation}`)) await new Promise<void>(resolve => { deliver = resolve; });
      return response;
    });
    if (operation === 'activate') online.start(true, false);
    else for (let tick = 0; tick < 600; tick++) online.step(neutral);
    await vi.waitFor(() => expect(deliver).toBeTypeOf('function'));
    await Promise.all([online.leave(true), online.leave(true)]);
    expect(backend.live.size).toBe(0);
    expect(backend.calls.filter(c => c.operation === 'abandon')).toHaveLength(1);
    expect(backend.calls.find(c => c.operation === 'abandon')!.keepalive).toBe(true);
    await online.prepare();
    deliver!();
    await vi.advanceTimersByTimeAsync(10000);
    expect(online.state.phase).toBe('prepared');
    expect(backend.calls.filter(c => c.operation === operation)).toHaveLength(1);
  });

  it('releases a valid preparation response arriving after cancellation without promoting it', async () => {
    const backend = service(), online = client(), transport = fetch;
    let deliver: (() => void) | undefined;
    vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
      const response = await transport(url, init);
      if (url.pathname.endsWith('/prepare')) await new Promise<void>(resolve => { deliver = resolve; });
      return response;
    });
    const preparing = online.prepare();
    await vi.waitFor(() => expect(deliver).toBeTypeOf('function'));
    await online.leave();
    deliver!();
    expect(await preparing).toBe(null);
    expect(backend.live.size).toBe(0);
    expect(backend.calls.map(c => c.operation)).toEqual(['prepare', 'abandon']);
  });

  it.each(['activate', 'chunks'])('backs off transient %s contention without changing the run/prefix', async operation => {
    const backend = service(operation === 'activate' ? { busyActivate: 2 } : { busyChunks: 2 }), online = client();
    await online.prepare(); online.start(true, false);
    if (operation === 'chunks') {
      await vi.waitFor(() => expect(online.state.phase).toBe('online'));
      for (let tick = 0; tick < 600; tick++) online.step(neutral);
    }
    await vi.waitFor(() => expect(online.state.message).toBe('Score server busy. Retrying...'));
    await vi.advanceTimersByTimeAsync(7000);
    await vi.waitFor(() => expect(online.state.message).toBe('Online score checking active.'));
    const attempts = backend.calls.filter(c => c.operation === operation);
    expect(attempts).toHaveLength(3);
    expect(attempts[1]!.at - attempts[0]!.at).toBeGreaterThanOrEqual(1000);
    expect(attempts[2]!.at - attempts[1]!.at).toBeGreaterThanOrEqual(2000);
    expect(new Set(attempts.map(c => c.body)).size).toBe(1);
    expect(new Set(attempts.map(c => c.headers.get('x-previous-chunk-hash'))).size).toBe(1);
    expect(backend.calls.filter(c => c.operation === 'prepare')).toHaveLength(1);
    expect(backend.replay.sequence).toBe(operation === 'chunks' ? 1 : 0);
    expect(online.state.phase).toBe('online');
  });

  it('bounds worker-busy retries and keeps the final fallback local with the exact requested warning', async () => {
    const backend = service({ busyChunks: 10 }), online = client();
    await online.prepare(); online.start(true, false);
    await vi.waitFor(() => expect(online.state.phase).toBe('online'));
    for (let tick = 0; tick < 600; tick++) online.step(neutral);
    await vi.waitFor(() => expect(online.state.message).toBe('Score server busy. Retrying...'));
    await vi.advanceTimersByTimeAsync(60000);
    expect(online.state).toMatchObject({ phase: 'local', capacityReason: 'busy', message: localCapacityMessage });
    expect(backend.calls.filter(c => c.operation === 'chunks')).toHaveLength(5);
    expect(backend.calls.filter(c => c.operation === 'abandon')).toHaveLength(1);
    online.start(true, false); online.step(neutral);
    await vi.advanceTimersByTimeAsync(60000);
    expect(backend.calls.filter(c => c.operation === 'prepare')).toHaveLength(1);
    expect(backend.replay.sequence).toBe(0);
  });

  it('drops eligibility on recording overflow and validates raw nickname characters before trimming', async () => {
    service();
    const online = client();
    await online.prepare();
    vi.stubGlobal('fetch', (_url: URL, options: RequestInit) => new Promise((_resolve, reject) =>
      options.signal!.addEventListener('abort', () => reject(new Error('Aborted')), { once: true })));
    online.start(true, false);
    for (let i = 0; i < 3000; i++) online.step(neutral);
    expect(online.state).toMatchObject({ phase: 'local', message: expect.stringContaining('fell behind') });
    expect(normalizeNickname('  A.. B-1  ')).toBe('A.. B-1');
    expect(() => normalizeNickname('\tCat')).toThrow('letters');
    expect(() => normalizeNickname('é')).toThrow('letters');
    expect(() => normalizeNickname(' ')).toThrow('1-16');
    expect(() => normalizeNickname('abcdefghijklmnopq')).toThrow('1-16');
  });
});
