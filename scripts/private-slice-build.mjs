import { build, createServer } from 'vite';
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash, randomBytes } from 'node:crypto';

const [output, journeyPath, refresh] = process.argv.slice(2);
if (!output || !journeyPath) throw new Error('Supply a session output directory and the prior legal journey recording');
if (resolve(output) === process.cwd() || resolve(output).startsWith(`${process.cwd()}/`)) {
  throw new Error('Use a private session directory outside the repository for temporary credentials');
}
if (refresh !== undefined && refresh !== '--refresh') throw new Error('Unknown option');
const prior = refresh ? JSON.parse(await readFile(join(output, 'credentials.json'), 'utf8')) : null;
await mkdir(output, { recursive: true });
await build({ configFile: false, publicDir: false, logLevel: 'error',
  build: { target: 'es2022', outDir: output, emptyOutDir: false, minify: 'esbuild',
    lib: { entry: resolve('server/leaderboard.ts'), formats: ['es'], fileName: () => 'service.mjs' } } });
await build({ configFile: false, publicDir: false, logLevel: 'error',
  build: { target: 'es2022', outDir: output, emptyOutDir: false, minify: 'esbuild',
    lib: { entry: resolve('src/replay.ts'), formats: ['es'], fileName: () => 'verifier.mjs' } } });
const loader = await createServer({ server: { middlewareMode: true, hmr: false } });
try {
  const { RankedReplay, RANKED_RULES } = await import(pathToFileURL(resolve(output, 'service.mjs')).href);
  const { encodeNumbers } = await loader.ssrLoadModule('/src/replay-format.ts');
  const { replayFixture } = await loader.ssrLoadModule('/tests/replay-fixture.ts');
  const hash = value => createHash('sha256').update(value).digest('hex');
  const fixtures = {};
  for (const [name, source] of [
    ['journey', JSON.parse(await readFile(journeyPath, 'utf8'))],
    ['terminal', replayFixture(11, 3600, 'travel', undefined, 600)],
  ]) {
    const replay = new RankedReplay(source.seed);
    // Only the source fingerprint changed when preflight became public; verify the entire original simulation state.
    const chunks = source.chunks.map(raw => JSON.stringify({ ...JSON.parse(raw), ruleset: RANKED_RULES.id }));
    const expected = chunks.map(chunk => {
      const state = replay.apply(chunk);
      return { tick: replay.tick, hash: hash(state), score: replay.simulation.coinCount, gameOver: replay.simulation.gameOver };
    });
    if (encodeNumbers(replay.simulation.checkpoint()) !== source.final) throw new Error('Canonical simulation changed from the legal fixture');
    fixtures[name] = { seed: source.seed, chunks, expected };
  }
  const module = await readFile(join(output, 'service.mjs'), 'utf8'), artifact = await readFile(join(output, 'verifier.mjs'), 'utf8');
  const token = prior?.token ?? randomBytes(32).toString('base64url');
  await writeFile(join(output, 'fixtures.json'), JSON.stringify(fixtures));
  const config = { operatorHash: hash(token), moduleHash: hash(module), artifactHash: hash(artifact),
    expiresAt: prior?.expiresAt ?? Date.now() + 60 * 60 * 1000 };
  await writeFile(join(output, 'credentials.json'), JSON.stringify({ token, ...config }),
  { mode: 0o600, flag: refresh ? 'w' : 'wx' });
  await writeFile(join(output, 'probe-config.json'), JSON.stringify(config));
  await copyFile('supabase/functions/private-transaction-probe/index.ts', join(output, 'index.ts'));
  const manifest = { ruleset: RANKED_RULES.id, moduleHash: hash(module), moduleBytes: Buffer.byteLength(module),
    artifactHash: hash(artifact), artifactBytes: Buffer.byteLength(artifact),
    fixtures: Object.fromEntries(Object.entries(fixtures).map(([name, value]) => [name,
      { chunks: value.chunks.length, final: value.expected.at(-1) }])) };
  await writeFile(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify(manifest));
} finally { await loader.close(); }
