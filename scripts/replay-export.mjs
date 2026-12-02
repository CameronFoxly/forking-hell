import { readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { resolve, dirname, relative, isAbsolute, sep } from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'vite';
import { replayQuery } from './replay-query.mjs';

function outsideRoot(root, path) {
  const local = relative(root, path);
  return local === '..' || local.startsWith(`..${sep}`) || isAbsolute(local);
}

async function main() {
  const [operation, source, destination, ...extra] = process.argv.slice(2);
  if (extra.length || !['--run', '--query', '--snapshot'].includes(operation) || !source)
    throw new Error('Usage: npm run replay:export -- --run UUID /outside/repo/run.fh-replay.json; or --query UUID; or --snapshot saved-query.json /outside/repo/run.fh-replay.json');
  if (operation === '--query') {
    if (destination) throw new Error('--query takes only a run ID');
    console.log(replayQuery(source)); return;
  }
  if (!destination?.endsWith('.fh-replay.json')) throw new Error('Use an outside-repository .fh-replay.json destination');
  const root = await realpath('.'), parent = await realpath(dirname(resolve(destination)));
  if (!outsideRoot(root, parent)) throw new Error('Private exports must be outside the repository');
  const maxBytes = 64 * 1024 * 1024;
  let raw;
  if (operation === '--snapshot') {
    if ((await stat(source)).size > maxBytes) throw new Error('Snapshot exceeds 64 MiB');
    raw = await readFile(source, 'utf8');
  } else {
    const sql = replayQuery(source);
    if (!process.env.PGSERVICE || !process.env.PGSERVICEFILE || !process.env.PGPASSFILE)
      throw new Error('Set PGSERVICE, PGSERVICEFILE and PGPASSFILE to existing external operator credentials; no credentials in arguments');
    for (const path of [process.env.PGSERVICEFILE, process.env.PGPASSFILE]) {
      const info = await stat(path), actual = await realpath(path);
      if (info.mode & 0o077 || !info.isFile() || !outsideRoot(root, actual))
        throw new Error('Operator credential files must be mode 0600 and outside the repository');
    }
    raw = await new Promise((accept, reject) => {
      const child = spawn('psql', ['-X', '--dbname=sslmode=verify-full', '--no-password', '--no-align', '--tuples-only', '--quiet',
        '--set=ON_ERROR_STOP=1'], { env: { ...process.env, PGSSLMODE: 'verify-full',
          PGOPTIONS: '-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=3000' },
        stdio: ['pipe', 'pipe', 'ignore'] });
      const chunks = []; let size = 0;
      const timer = setTimeout(() => child.kill(), 20000);
      child.on('error', () => { clearTimeout(timer); reject(new Error('Cannot start psql. Install PostgreSQL client tools or use the documented SQL-editor snapshot workflow.')); });
      child.stdout.on('data', chunk => {
        size += chunk.length;
        if (size > maxBytes) { child.kill(); reject(new Error('Export exceeds 64 MiB')); }
        else chunks.push(chunk);
      });
      child.stdin.on('error', () => reject(new Error('Read-only export connection failed')));
      child.on('close', code => {
        clearTimeout(timer);
        if (code !== 0) reject(new Error('Read-only database export failed. Check operator access and verified TLS configuration; no output written.'));
        else accept(Buffer.concat(chunks).toString('utf8').trim());
      });
      child.stdin.end(`BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;\n${sql}\nCOMMIT;\n`);
    });
  }
  let candidate = JSON.parse(raw);
  // Supabase's SQL editor exports rows; psql returns the single JSON cell.
  if (Array.isArray(candidate)) {
    if (candidate.length !== 1) throw new Error('Expected exactly one retained run');
    candidate = candidate[0]?.replay;
  }
  if (candidate?.error) throw new Error('Retained evidence is incomplete, unavailable or exceeds the export safety limit');
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' });
  try {
    const { parseReplayExport } = await server.ssrLoadModule('/admin/replay-data.ts');
    const evidence = await parseReplayExport(JSON.stringify(candidate));
    await writeFile(resolve(parent, destination.split('/').at(-1)), JSON.stringify(evidence), { flag: 'wx', mode: 0o600 });
    console.log(`Exported complete accepted evidence for ${evidence.runId}; ${evidence.chunks.length} chunks. Keep this file private.`);
  } finally { await server.close(); }
}
main().catch(error => { console.error(error instanceof SyntaxError ? 'Invalid snapshot JSON; no output written.' : error.message); process.exitCode = 1; });
