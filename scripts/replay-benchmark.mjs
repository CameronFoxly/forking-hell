import { createServer } from 'vite';
import { performance } from 'node:perf_hooks';
import { arch, platform } from 'node:os';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const loader = await createServer({ server: { middlewareMode: true, hmr: false } });
try {
  const { replayFixture } = await loader.ssrLoadModule('/tests/replay-fixture.ts');
  const { RankedReplay, ReplayRecorder } = await loader.ssrLoadModule('/src/replay.ts');
  const { RANKED_RULES } = await loader.ssrLoadModule('/src/ranked-rules.ts');
  const { encodeNumbers } = await loader.ssrLoadModule('/src/replay-format.ts');
  const { STEP } = await loader.ssrLoadModule('/src/simulation.ts');
  const recording = process.argv[2] === 'recording' ? JSON.parse(await readFile(process.argv[3], 'utf8')) : null;
  const seed = Number(process.argv[5] ?? 11);
  const results = [];
  for (const [mode, requestedTicks] of recording ? [['recording', recording.stats.ticks]] :
    process.argv[2] ? [[process.argv[2], Number(process.argv[3] ?? 36000)]] :
    [['travel', 36000], ['forks', 36000], ['endurance', 36000]]) {
    const fixture = recording ?? replayFixture(seed, requestedTicks, mode, undefined, RANKED_RULES.chunkTicks);
    if (!recording && process.argv[4]) await writeFile(process.argv[4], JSON.stringify(fixture));
    const replay = new RankedReplay(fixture.seed);
    let bytes = 0, peakBytes = 0, peakHeap = 0, previousDistance = 0;
    const times = [], samples = [], backtracking = [], cases = [], sampledFrontiers = new Set();
    let largestLive = null;
    for (const chunk of fixture.chunks) {
      const before = replay.encodeCheckpoint();
      const start = performance.now();
      const restored = RankedReplay.restore(before);
      const restoredAt = performance.now();
      const state = restored.apply(chunk);
      const appliedAt = performance.now();
      const encoded = restored.encodeCheckpoint();
      const encodedAt = performance.now();
      times.push(performance.now() - start);
      if (encoded !== state || replay.apply(chunk) !== state) throw new Error('Restored and uninterrupted replay diverged');
      bytes += Buffer.byteLength(chunk);
      peakBytes = Math.max(peakBytes, Buffer.byteLength(state));
      peakHeap = Math.max(peakHeap, process.memoryUsage().heapUsed);
      if (recording || replay.tick % 3600 === 0 || replay.simulation.gameOver) {
        const distance = replay.simulation.maxX - 64;
        samples.push({ tick: replay.tick, distance, frontierAdvance: distance - previousDistance, inputBytes: bytes,
          chunkBytes: Buffer.byteLength(chunk), commandCount: JSON.parse(chunk).commands.length,
          restoreMs: restoredAt - start, applyIncludingSerializationMs: appliedAt - restoredAt,
          standaloneSerializationMs: encodedAt - appliedAt, ...summarize(replay, state) });
        previousDistance = distance;
      }
      if (recording) {
        cases.push(probeCase(`forward-${replay.tick}`, before, chunk, state));
        if (!replay.simulation.gameOver) {
          if (!largestLive || state.length > largestLive.state.length) {
            largestLive = { tick: replay.tick, state, live: replay.simulation.clone(), reduced: replay.reduced };
          }
          for (const frontier of [4800, 9600, 19200]) {
            if (replay.simulation.maxX - 64 < frontier || sampledFrontiers.has(frontier)) continue;
            sampledFrontiers.add(frontier);
            backtracking.push(backtrack(replay.simulation.clone(), state, replay.reduced, `frontier-${frontier}`, cases));
          }
        }
      }
    }
    if (recording && largestLive && !backtracking.some(sample => sample.startTick === largestLive.tick)) {
      backtracking.push(backtrack(largestLive.live, largestLive.state, largestLive.reduced, 'largest-live', cases));
    }
    if (encodeNumbers(replay.simulation.checkpoint()) !== fixture.final) throw new Error('Benchmark replay diverged');
    times.sort((a, b) => a - b);
    if (recording && process.argv[4]) {
      await mkdir(process.argv[4], { recursive: true });
      await writeFile(join(process.argv[4], 'cases.json'), JSON.stringify(cases));
    }
    results.push({ mode, seed: fixture.seed, requestedTicks, ...fixture.stats, chunks: times.length, inputBytes: bytes,
      peakCheckpointBytes: peakBytes, processHeapMiB: peakHeap / 1048576,
      meanReplayAndRestoreMs: times.reduce((a, b) => a + b, 0) / times.length,
      p95ReplayAndRestoreMs: times[Math.floor(times.length * .95)], maxReplayAndRestoreMs: times.at(-1),
      checkpointSha256: digest(replay.encodeCheckpoint()), samples, backtracking });
  }

  function digest(source) { return createHash('sha256').update(source).digest('hex'); }

  function summarize(replay, encoded) {
    const s = replay.simulation.checkpoint();
    return {
      checkpointBytes: Buffer.byteLength(encoded), gzipBytes: gzipSync(encoded).length,
      x: s.player.x, worldTime: s.time, health: s.player.health, score: s.coinCount, gameOver: s.gameOver,
      history: { branches: s.branches.length, coins: s.coins.length, shots: s.shots.length,
        retiredShots: s.shots.filter(shot => shot.retired).length, turretTracks: s.turretAims.length,
        aimSamples: s.turretAims.reduce((sum, [, track]) => sum + track.samples.length, 0),
        awarded: s.awarded.length, claimedCoinOrigins: s.claimedCoinOrigins.length,
        claimedCollectibles: s.claimedCollectibles.length, converted: s.branches.reduce((sum, branch) => sum + branch.converted.length, 0),
        visitedBranchChunks: s.pathCoinChunks.reduce((sum, [, chunks]) => sum + chunks.length, 0),
        mergeCommits: s.mergeCommits.reduce((sum, [, commits]) => sum + commits.length, 0) },
      largestFields: Object.entries(s).map(([field, value]) => ({ field, bytes: Buffer.byteLength(encodeNumbers(value)) }))
        .sort((a, b) => b.bytes - a.bytes).slice(0, 8),
    };
  }

  function probeCase(mode, checkpoint, chunk, after) {
    const state = JSON.parse(after);
    return { mode, checkpoint, chunk, expected: digest(after), bytes: Buffer.byteLength(after),
      tick: state.tick, score: state.simulation.coinCount, gameOver: state.simulation.gameOver };
  }

  function backtrack(live, initial, reduced, label, cases) {
    let replay = RankedReplay.restore(initial), source = initial;
    const recorder = new ReplayRecorder(), startTick = replay.tick, startSequence = replay.sequence;
    const startX = live.player.x, startTime = live.time, samples = [];
    let ticks = 0, minimumX = startX;
    const flush = completedTicks => {
      for (const raw of recorder.drain()) {
        const batch = JSON.parse(raw);
        batch.sequence += startSequence; batch.startTick += startTick;
        for (const command of batch.commands) command.tick += startTick;
        const chunk = JSON.stringify(batch), start = performance.now();
        replay = RankedReplay.restore(source);
        const restoredAt = performance.now(), after = replay.apply(chunk), appliedAt = performance.now();
        const encoded = replay.encodeCheckpoint(), encodedAt = performance.now();
        if (encoded !== after || encodeNumbers(replay.simulation.checkpoint()) !== encodeNumbers(live.checkpoint())) {
          throw new Error('Restored backtracking diverged from the live continuation');
        }
        cases.push(probeCase(`${label}-backtrack-${completedTicks}`, source, chunk, after));
        source = after;
        samples.push({ tick: replay.tick, direction: completedTicks <= 600 ? 'left' : 'right',
          restoreMs: restoredAt - start, applyIncludingSerializationMs: appliedAt - restoredAt,
          standaloneSerializationMs: encodedAt - appliedAt, totalMs: encodedAt - start, ...summarize(replay, after) });
      }
    };
    for (; ticks < 1200 && !live.gameOver; ticks++) {
      const input = { move: ticks < 600 ? -1 : 1, jump: ticks % 90 < 60,
        jumpPressed: ticks % 45 === 0, branch: ticks < 600 && ticks % 120 === 0,
        merge: ticks >= 600 && ticks % 240 >= 120 };
      recorder.step(input); live.step(input, STEP, reduced); live.events.length = 0;
      minimumX = Math.min(minimumX, live.player.x);
      if ((ticks + 1) % 600 === 0) flush(ticks + 1);
    }
    flush(ticks);
    return { label, startTick, ticks, completedBothDirections: ticks === 1200, startX, minimumX, finalX: live.player.x,
      backwardPixels: startX - minimumX, returnPixels: live.player.x - minimumX,
      startWorldTime: startTime, finalWorldTime: live.time, exactParity: true, samples };
  }
  console.log(JSON.stringify({ kind: 'local-only-not-hosted-feasibility', node: process.version, platform: platform(), arch: arch(),
    ruleset: RANKED_RULES.id, chunkTickLimit: RANKED_RULES.chunkTicks, measuredChunksAtMostTicks: RANKED_RULES.chunkTicks,
    timing: 'restore + atomic apply (including serialization) + additional encode; exact reference comparison excluded',
    heap: 'process samples include fixture/planning/measurement allocations, not isolated verifier peaks', results }, null, 2));
} finally { await loader.close(); }
