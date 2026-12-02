import { createServer } from 'vite';
import { performance } from 'node:perf_hooks';
import { arch, platform } from 'node:os';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const loader = await createServer({ server: { middlewareMode: true, hmr: false } });
try {
  const { replayFixture } = await loader.ssrLoadModule('/tests/replay-fixture.ts');
  const { RankedReplay } = await loader.ssrLoadModule('/src/replay.ts');
  const { RANKED_RULES } = await loader.ssrLoadModule('/src/ranked-rules.ts');
  const { encodeNumbers } = await loader.ssrLoadModule('/src/replay-format.ts');
  const results = [];
  for (const [mode, requestedTicks] of process.argv[2] ? [[process.argv[2], Number(process.argv[3] ?? 36000)]] :
    [['travel', 36000], ['forks', 36000], ['endurance', 36000]]) {
    const fixture = replayFixture(11, requestedTicks, mode, undefined, RANKED_RULES.chunkTicks);
    if (process.argv[4]) await writeFile(process.argv[4], JSON.stringify(fixture));
    let replay = new RankedReplay(11), bytes = 0, peakBytes = 0, peakHeap = 0;
    const times = [], samples = [];
    for (const chunk of fixture.chunks) {
      const start = performance.now();
      const state = replay.apply(chunk);
      replay = RankedReplay.restore(state);
      times.push(performance.now() - start);
      bytes += Buffer.byteLength(chunk);
      peakBytes = Math.max(peakBytes, Buffer.byteLength(state));
      peakHeap = Math.max(peakHeap, process.memoryUsage().heapUsed);
      if (replay.tick % 3600 === 0 || replay.simulation.gameOver) samples.push({
        tick: replay.tick, distance: replay.simulation.maxX - 64, checkpointBytes: Buffer.byteLength(state),
        shots: replay.simulation.shots.size, score: replay.simulation.coinCount,
      });
    }
    if (encodeNumbers(replay.simulation.checkpoint()) !== fixture.final) throw new Error('Benchmark replay diverged');
    times.sort((a, b) => a - b);
    results.push({ mode, requestedTicks, ...fixture.stats, chunks: times.length, inputBytes: bytes,
      peakCheckpointBytes: peakBytes, processHeapMiB: peakHeap / 1048576,
      meanReplayAndRestoreMs: times.reduce((a, b) => a + b, 0) / times.length,
      p95ReplayAndRestoreMs: times[Math.floor(times.length * .95)], maxReplayAndRestoreMs: times.at(-1),
      checkpointSha256: createHash('sha256').update(replay.encodeCheckpoint()).digest('hex'), samples });
  }
  console.log(JSON.stringify({ kind: 'local-only-not-hosted-feasibility', node: process.version, platform: platform(), arch: arch(),
    ruleset: RANKED_RULES.id, chunkTickLimit: RANKED_RULES.chunkTicks, measuredChunksAtMostTicks: RANKED_RULES.chunkTicks, results }, null, 2));
} finally { await loader.close(); }
