import { build } from 'vite';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const [destination, mode] = process.argv.slice(2);
if (!destination || mode && mode !== '--acceptance') throw new Error('Supply an output directory and optionally --acceptance');
const output = resolve(destination);
if (output === process.cwd() || output.startsWith(`${process.cwd()}/`)) throw new Error('Keep deployment artifacts in the session directory');
await mkdir(output, { recursive: true });
const sha256 = value => createHash('sha256').update(value).digest('hex');
let config = JSON.parse(await readFile('supabase/functions/leaderboard/acceptance-config.json', 'utf8'));
if (mode) {
  let saved;
  try { saved = await readFile(join(output, 'acceptance-credentials.json'), 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (saved) {
    let credentials;
    try { credentials = JSON.parse(saved); } catch { throw new Error('Invalid acceptance credentials'); }
    if (typeof credentials.token !== 'string' || sha256(credentials.token) !== credentials.hash || credentials.until <= Date.now()) {
      throw new Error('Acceptance credentials are invalid or expired; do not extend a prior profile silently');
    }
    config = { hash: credentials.hash, until: credentials.until, origins: credentials.origins };
  } else {
    const token = randomBytes(32).toString('base64url');
    config = { hash: sha256(token), until: Date.now() + 2 * 60 * 60 * 1000,
      origins: ['http://127.0.0.1:4173', 'http://127.0.0.1:4174'] };
    await writeFile(join(output, 'acceptance-credentials.json'), JSON.stringify({ token, ...config }), { mode: 0o600, flag: 'wx' });
  }
}
await build({ configFile: false, publicDir: false, logLevel: 'error',
  plugins: [{ name: 'bounded-acceptance-profile', enforce: 'pre',
    resolveId(id) { if (id.endsWith('/acceptance-config.json')) return '\0acceptance-profile'; },
    load(id) { if (id === '\0acceptance-profile') return `export default ${JSON.stringify(config)}`; },
  }],
  build: { target: 'es2022', outDir: output, emptyOutDir: false, minify: 'esbuild',
    rollupOptions: { input: resolve('supabase/functions/leaderboard/index.ts'),
      output: { format: 'es', entryFileNames: 'index.js', inlineDynamicImports: true } } },
});
const source = await readFile(join(output, 'index.js'), 'utf8');
if (config.hash && !source.includes(config.hash)) throw new Error('The acceptance profile was not embedded in the static build');
let handler;
const previousDeno = globalThis.Deno;
try {
  globalThis.Deno = { env: { get: key => key === 'SUPABASE_URL' ? 'https://detgnlgsdehntggaakxn.supabase.co' :
    key === 'SUPABASE_SERVICE_ROLE_KEY' ? 'build-check-only' : 'local-check' }, serve: value => { handler = value; } };
  await import(`${pathToFileURL(join(output, 'index.js')).href}?build=${sha256(source)}`);
  const response = await handler(new Request('https://test.invalid/leaderboard/acceptance/v1/runs/prepare', {
    method: 'OPTIONS', headers: { origin: 'https://cameronfoxly.github.io', 'access-control-request-method': 'POST' },
  }));
  if (response.status !== (config.hash ? 204 : 503)) throw new Error('The compiled acceptance gate does not match the build profile');
} finally {
  if (previousDeno === undefined) delete globalThis.Deno;
  else globalThis.Deno = previousDeno;
}
const manifest = { entrypoint: 'index.js', bytes: Buffer.byteLength(source), sha256: sha256(source),
  acceptanceUntil: config.until || null, region: 'us-east-1' };
await writeFile(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify(manifest));
