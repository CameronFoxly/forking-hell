import { afterEach, describe, expect, it, vi } from 'vitest';
import { RankedReplay, ReplayRecorder, inspectReplayChunk } from '../src/replay';
import { digest, packCheckpoint, strictJson, unpackCheckpoint } from '../server/transport';
import { capabilityDigest, databaseClient, handlePrivateRequest } from '../server/leaderboard';

afterEach(() => vi.unstubAllGlobals());

describe('private leaderboard transport', () => {
  it('bounds outgoing checkpoint RPC bodies before spending the prepaid wire envelope', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    const rpc = databaseClient({ url: 'https://test.invalid', serviceKey: 'test-key', board: 'global-v1' });
    await expect(rpc('commit', { checkpoint: 'x'.repeat(18_000_001) })).rejects.toMatchObject({ code: 'VERIFIER_CAPACITY' });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('preserves canonical checkpoints, sentinels and hashes through both encodings', async () => {
    const replay = new RankedReplay(11), recorder = new ReplayRecorder();
    for (let tick = 0; tick < 600; tick++) recorder.step({ move: 0, jump: tick % 60 < 30, branch: tick % 90 === 0, merge: false });
    const chunk = recorder.drain()[0]!;
    expect(inspectReplayChunk(chunk).endTick).toBe(600);
    const canonical = replay.apply(chunk);
    for (const codec of ['identity', 'gzip-base64'] as const) {
      const stored = await packCheckpoint(canonical, codec);
      expect(await unpackCheckpoint(stored)).toBe(canonical);
      expect(RankedReplay.restore(await unpackCheckpoint(stored)).encodeCheckpoint()).toBe(canonical);
      expect(stored.sha256).toBe(await digest(canonical));
    }
  });

  it('bounds decompression before accepting wrong lengths, hashes or corrupted encodings', async () => {
    const stored = await packCheckpoint('x'.repeat(100000), 'gzip-base64');
    await expect(unpackCheckpoint({ ...stored, decodedBytes: 64 })).rejects.toThrow('byte limit');
    await expect(unpackCheckpoint({ ...stored, decodedBytes: 100001 })).rejects.toThrow('integrity');
    await expect(unpackCheckpoint({ ...stored, sha256: '0'.repeat(64) })).rejects.toThrow('integrity');
    await expect(unpackCheckpoint({ ...stored, data: 'invalid!' })).rejects.toThrow('encoding');
  });

  it('rejects duplicate and deeply nested request keys without changing exact request bytes', () => {
    expect(strictJson('{"a":[{"b":1}],"c":"{\\\\\\"}"}')).toEqual({ a: [{ b: 1 }], c: '{\\"}' });
    expect(() => strictJson('{"a":1,"\\u0061":2}')).toThrow('Duplicate');
    expect(() => strictJson('{"commands":[{"tick":1,"tick":2}]}')).toThrow('Duplicate');
    expect(() => strictJson('['.repeat(17) + '0' + ']'.repeat(17))).toThrow('nesting');
  });

  it('rejects alternate credentials before database access and returns receipts without replay', async () => {
    const token = 'A'.repeat(43), id = '00000000-0000-4000-8000-000000000001';
    const env = { url: 'https://example.invalid', serviceKey: 'test-service-key', operatorHash: '',
      artifact: 'test-artifact', expiresAt: Date.now() + 10000 };
    const recorder = new ReplayRecorder(); recorder.effects(true);
    const raw = recorder.drain()[0]!;
    const fetch = vi.fn(async (_input: RequestInfo | URL, _options?: RequestInit) =>
      Response.json({ receipt: { sequence: 0, hash: 'receipt' }, head: { nextSequence: 1 } }));
    vi.stubGlobal('fetch', fetch);
    const request = (headers: Record<string, string>) => new Request(`https://test.invalid/runs/${id}/chunks`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-previous-chunk-hash': 'none', ...headers }, body: raw,
    });
    expect((await handlePrivateRequest(request({ authorization: `Bearer ${token}` }), env)).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
    const response = await handlePrivateRequest(request({ 'x-run-capability': token }), env);
    const result = await response.json();
    expect(response.status).toBe(200);
    expect(result.metrics.replayed).toBe(false);
    expect(result.data).not.toHaveProperty('checkpoint');
    expect(fetch).toHaveBeenCalledTimes(1);
    const options = fetch.mock.calls[0]![1]!;
    expect(JSON.parse(String(options.body)).p.digest).toBe(await capabilityDigest(id, token));
    expect(JSON.stringify(options)).not.toContain(token);
  });

  it('commits only replay-derived state and releases operational failures without accusing the player', async () => {
    const replay = new RankedReplay(11), recorder = new ReplayRecorder();
    recorder.effects(true);
    const raw = recorder.drain()[0]!, expected = replay.apply(raw);
    for (const corrupt of [false, true]) {
      const stored = await packCheckpoint(new RankedReplay(11).encodeCheckpoint(), 'gzip-base64');
      if (corrupt) stored.sha256 = '0'.repeat(64);
      const calls: { p_op: string; p: Record<string, unknown> }[] = [];
      vi.stubGlobal('fetch', async (_input: RequestInfo | URL, options?: RequestInit) => {
        const args = JSON.parse(String(options?.body)); calls.push(args);
        return Response.json(args.p_op === 'claim' ? { checkpoint: stored, fence: { epoch: 1 } } : { receipt: {} });
      });
      const result = await handlePrivateRequest(new Request('https://test.invalid/runs/00000000-0000-4000-8000-000000000001/chunks', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-run-capability': 'A'.repeat(43),
          'x-previous-chunk-hash': 'none' }, body: raw,
      }), { url: 'https://test.invalid', serviceKey: 'test-key', operatorHash: '', artifact: '', expiresAt: Date.now() + 10000 });
      expect(result.status).toBe(corrupt ? 503 : 200);
      expect(calls.map(call => call.p_op)).toEqual(['claim', corrupt ? 'release' : 'commit']);
      expect(calls[1]!.p.fence).toEqual({ epoch: 1 });
      if (!corrupt) expect(calls[1]!.p.checkpoint).toEqual(await packCheckpoint(expected, 'gzip-base64'));
    }
  });

  it('fences semantic rejection and never publishes or releases a rejected prefix', async () => {
    const recorder = new ReplayRecorder();
    recorder.step({ move: 0, jump: false, branch: false, merge: false });
    const invalid = JSON.parse(recorder.drain()[0]!);
    invalid.commands.unshift({ op: 'pause', tick: 0, paused: true });
    const stored = await packCheckpoint(new RankedReplay(11).encodeCheckpoint(), 'identity'), operations: string[] = [];
    vi.stubGlobal('fetch', async (_input: RequestInfo | URL, options?: RequestInit) => {
      const args = JSON.parse(String(options?.body)); operations.push(args.p_op);
      return Response.json(args.p_op === 'claim' ? { checkpoint: stored, fence: { epoch: 2 } } : { rejected: true });
    });
    const result = await handlePrivateRequest(new Request('https://test.invalid/runs/00000000-0000-4000-8000-000000000001/chunks', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-run-capability': 'A'.repeat(43),
        'x-previous-chunk-hash': 'none' }, body: JSON.stringify(invalid),
    }), { url: 'https://test.invalid', serviceKey: 'test-key', operatorHash: '', artifact: '', expiresAt: Date.now() + 10000 });
    expect(result.status).toBe(422);
    expect(operations).toEqual(['claim', 'reject']);
  });
});
