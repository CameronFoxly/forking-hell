import { build, createServer } from 'vite';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const output = process.argv[2];
if (!output) throw new Error('Supply a session artifact directory, not the public distribution');
const loader = await createServer({ server: { middlewareMode: true, hmr: false } });
try {
  const { replayFixture } = await loader.ssrLoadModule('/tests/replay-fixture.ts');
  const { RankedReplay } = await loader.ssrLoadModule('/src/replay.ts');
  const { RANKED_RULES } = await loader.ssrLoadModule('/src/ranked-rules.ts');
  const cases = [];
  for (const mode of ['travel', 'forks', 'endurance', ...(process.argv[3] ? ['journey'] : [])]) {
    const fixture = mode === 'journey' ? JSON.parse(await readFile(process.argv[3], 'utf8')) :
      replayFixture(11, 36000, mode, undefined, RANKED_RULES.chunkTicks);
    const replay = new RankedReplay(11);
    const candidates = fixture.chunks.map(chunk => {
      const before = replay.encodeCheckpoint(), after = replay.apply(chunk);
      return { checkpoint: before, chunk, expected: createHash('sha256').update(after).digest('hex'),
        bytes: Buffer.byteLength(after), tick: replay.tick, score: replay.simulation.coinCount, gameOver: replay.simulation.gameOver };
    });
    const selected = mode === 'forks' || mode === 'journey' ? candidates.reduce((a, b) => a.bytes > b.bytes ? a : b) : candidates.at(-1);
    cases.push({ mode, ...selected });
  }
  const entry = `
    import { RankedReplay } from ${JSON.stringify(resolve('src/replay.ts'))};
    const cases = ${JSON.stringify(cases)};
    export const manifest = { ruleset: ${JSON.stringify(RANKED_RULES.id)},
      cases: cases.map(({ checkpoint, chunk, ...summary }) => summary) };
    export async function run(index, memory = () => ({}), store) {
      if (!Number.isInteger(index) || index < 0 || index >= cases.length) throw new Error('Unknown fixed probe case');
      const sample = cases[index], snapshots = [memory()], start = performance.now();
      const replay = RankedReplay.restore(sample.checkpoint); snapshots.push(memory());
      const output = replay.apply(sample.chunk); snapshots.push(memory());
      const restored = RankedReplay.restore(output); snapshots.push(memory());
      const encoded = restored.encodeCheckpoint();
      const computeMs = performance.now() - start;
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(encoded)))]
        .map(n => n.toString(16).padStart(2, '0')).join('');
      if (hash !== sample.expected) throw new Error('Hosted/Deno canonical checkpoint differs from Node');
      const storage = store ? await store(encoded) : null;
      return { mode: sample.mode, computeMs, checkpointBytes: encoded.length, hash,
        tick: restored.tick, score: restored.simulation.coinCount, gameOver: restored.simulation.gameOver, snapshots, storage };
    }
  `;
  await mkdir(output, { recursive: true });
  await build({ configFile: false, publicDir: false, logLevel: 'error',
    plugins: [{ name: 'fixed-replay-probe', resolveId: id => id === resolve('fixed-replay-probe') ? '\0fixed-replay-probe' : null,
      load: id => id === '\0fixed-replay-probe' ? entry : null }],
    build: { target: 'es2022', outDir: output, emptyOutDir: false, minify: 'esbuild',
      lib: { entry: 'fixed-replay-probe', formats: ['es'], fileName: () => 'probe.mjs' } } });
  const source = await readFile(resolve(output, 'probe.mjs'));
  const manifest = { ruleset: RANKED_RULES.id, bundleBytes: source.length,
    bundleSha256: createHash('sha256').update(source).digest('hex'),
    cases: cases.map(({ checkpoint, chunk, ...summary }) => summary) };
  await writeFile(resolve(output, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify(manifest, null, 2));
} finally { await loader.close(); }
