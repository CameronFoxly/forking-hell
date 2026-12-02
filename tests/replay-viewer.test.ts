import { describe, expect, it } from 'vitest';
import { parseReplayExport, ReplayPlayback, sha256 } from '../admin/replay-data';
import type { ReplayExport } from '../admin/replay-data';
import { RankedReplay, ReplayRecorder, inspectReplayChunk } from '../src/replay';
import { RANKED_RULES } from '../src/ranked-rules';
import { replayFixture } from './replay-fixture';

async function evidence(seed: number, sources: string[]): Promise<ReplayExport> {
  const replay = new RankedReplay(seed), chunks: ReplayExport['chunks'] = [];
  const runId = '00000000-0000-4000-8000-000000000001', date = '2026-01-01T00:00:00Z';
  let previous: string | null = null;
  for (const body of sources) {
    const { batch, endTick } = inspectReplayChunk(body);
    const fingerprint = await sha256(`FH/chunk/v1\n${runId}\n${previous ?? 'none'}\n${body}`);
    replay.apply(body);
    chunks.push({ body, sequence: batch.sequence, previousHash: previous, fingerprint,
      receipt: { sequence: batch.sequence, startTick: batch.startTick, endTick, hash: fingerprint,
        gameOver: replay.simulation.gameOver, committedAt: date } });
    previous = fingerprint;
  }
  const checkpoint = replay.encodeCheckpoint();
  return { schema: 'fh-admin-replay-1', protocol: 1, runId, seed, ruleset: RANKED_RULES.id,
    verifierSha256: '0'.repeat(64), nickname: '<img src=x onerror=alert(1)>', chunks,
    result: { aiCredits: replay.simulation.coinCount, tick: replay.tick, nextSequence: replay.sequence,
      lastChunkHash: previous!, checkpointSha256: await sha256(checkpoint),
      checkpointBytes: new TextEncoder().encode(checkpoint).length, completedAt: date } };
}

describe('local operator replay', () => {
  it.each(['travel', 'forks'] as const)('plays %s one canonical tick at a time with exact chunk-boundary parity', async mode => {
    const fixture = replayFixture(11, 3600, mode), data = await evidence(11, fixture.chunks);
    const player = new ReplayPlayback(data), expected = new RankedReplay(11);
    let depth = 0, merges = 0, reverse = false;
    for (const source of fixture.chunks) {
      expected.apply(source);
      while (player.replay.tick < expected.tick) {
        const tick = player.replay.tick;
        expect(player.step()).toBe(true);
        expect(player.replay.tick).toBe(tick + 1);
        depth = Math.max(depth, player.replay.simulation.depth);
        merges += Number(player.replay.simulation.transition?.kind === 'merge');
        reverse ||= player.replay.simulation.direction < 0;
      }
      // Trailing zero-tick chunks can share a tick; compare the canonical boundary
      // after the adapter has consumed that whole ordered control group.
      if (player.replay.sequence === expected.sequence) expect(player.replay.encodeCheckpoint()).toBe(expected.encodeCheckpoint());
    }
    expect(await sha256(player.replay.encodeCheckpoint())).toBe(data.result.checkpointSha256);
    if (mode === 'travel') {
      await player.verify();
      const corrupt = structuredClone(data); corrupt.result.aiCredits++;
      const mismatched = new ReplayPlayback(corrupt);
      while (!mismatched.done) mismatched.step();
      await expect(mismatched.verify()).rejects.toThrow('Reproduction mismatch');
    } else { expect(depth).toBe(8); expect(merges).toBeGreaterThan(0); expect(reverse).toBe(true); }
  }, 30000);

  it('preserves ordered same-tick pause/reset/effects across separate chunks', async () => {
    const recorder = new ReplayRecorder(), sources: string[] = [];
    recorder.step({ move: 0, jump: true, jumpPressed: true, branch: true, merge: false });
    sources.push(...recorder.drain());
    recorder.pause(true); recorder.effects(true); sources.push(...recorder.drain());
    recorder.resetInput(); recorder.effects(false); recorder.pause(false); sources.push(...recorder.drain());
    recorder.step({ move: -1, jump: false, branch: true, merge: false });
    sources.push(...recorder.drain());
    const data = await evidence(11, sources), player = new ReplayPlayback(data);
    player.step();
    expect(player.replay.tick).toBe(1);
    expect(player.replay.sequence).toBe(3);
    expect(player.replay.reduced).toBe(false);
    expect(player.replay.simulation.paused).toBe(false);
    player.step();
    expect(player.replay.tick).toBe(2);
    expect(await sha256(player.replay.encodeCheckpoint())).toBe(data.result.checkpointSha256);
  });

  it('rejects malformed, truncated, unsupported and secret-bearing evidence before playback', async () => {
    const fixture = replayFixture(11, 3600, 'travel'), data = await evidence(11, fixture.chunks);
    expect((await parseReplayExport(JSON.stringify(data))).nickname).toBe(data.nickname);
    await expect(parseReplayExport('{')).rejects.toThrow('JSON');
    for (const mutation of [
      { ...data, schema: 'unknown' }, { ...data, ruleset: 'unknown' },
      { ...data, chunks: data.chunks.slice(1) }, { ...data, token_digest: 'secret' },
      { ...data, result: { ...data.result, tick: data.result.tick + 1 } },
      { ...data, chunks: data.chunks.map((c, i) => i ? c : { ...c, fingerprint: 'f'.repeat(64) }) },
      { ...data, chunks: data.chunks.map((c, i) => i ? c : { ...c, body: c.body + ' ' }) },
    ]) await expect(parseReplayExport(JSON.stringify(mutation))).rejects.toThrow();
  });
});
