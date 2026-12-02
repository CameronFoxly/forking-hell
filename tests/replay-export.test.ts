import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { access, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { delimiter, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { RANKED_RULES } from '../src/ranked-rules';

const script = resolve('scripts/replay-export.mjs'), admin = resolve('admin'), src = resolve('src');
const runId = '00000000-0000-4000-8000-000000000001';
const body = JSON.stringify({ protocol: 1, ruleset: RANKED_RULES.id, sequence: 0, startTick: 0,
  commands: [{ op: 'step', tick: 0, count: 1, keys: 0 }] });
const fingerprint = createHash('sha256').update(`FH/chunk/v1\n${runId}\nnone\n${body}`).digest('hex');
// Synthetic evidence tests exporter confinement, not gameplay or server authenticity.
const snapshot = JSON.stringify({ schema: 'fh-admin-replay-1', protocol: 1, runId, seed: 1,
  ruleset: RANKED_RULES.id, verifierSha256: '0'.repeat(64), nickname: 'Synthetic fixture',
  result: { aiCredits: 0, tick: 1, nextSequence: 1, lastChunkHash: fingerprint,
    checkpointSha256: '0'.repeat(64), checkpointBytes: 1, completedAt: '2026-01-01T00:00:00Z' },
  chunks: [{ sequence: 0, previousHash: null, fingerprint, body,
    receipt: { sequence: 0, startTick: 0, endTick: 1, hash: fingerprint, gameOver: true,
      committedAt: '2026-01-01T00:00:00Z' } }] });

describe('operator export path containment', () => {
  let temporary: string, root: string, external: string, marker: string, env: NodeJS.ProcessEnv;
  beforeEach(async () => {
    temporary = await mkdtemp(join(tmpdir(), 'fh-export-containment-'));
    root = join(temporary, 'repo'); external = join(temporary, 'operator'); marker = join(temporary, 'spawned');
    const bin = join(temporary, 'bin'), input = join(temporary, 'snapshot.json');
    for (const directory of [root, external, bin, join(root, '..operator'), join(root, '..exports'), join(root, 'ordinary')])
      await mkdir(directory);
    for (const directory of [external, join(root, '..operator')])
      for (const name of ['service.conf', 'pgpass.conf'])
        await writeFile(join(directory, name), 'synthetic fixture only\n', { mode: 0o600 });
    await writeFile(input, snapshot, { mode: 0o600 });
    await symlink(admin, join(root, 'admin'), 'dir');
    await symlink(src, join(root, 'src'), 'dir');
    await writeFile(join(bin, 'psql'), `#!/usr/bin/env node
const fs = require('node:fs');
fs.writeFileSync(process.env.FH_TEST_MARKER, 'spawned');
process.stdin.resume();
process.stdin.on('end', () => process.stdout.write(fs.readFileSync(process.env.FH_TEST_SNAPSHOT)));
`, { mode: 0o700 });
    env = { PATH: [bin, dirname(process.execPath), process.env.PATH ?? ''].join(delimiter),
      PGSERVICE: 'synthetic', PGSERVICEFILE: join(external, 'service.conf'), PGPASSFILE: join(external, 'pgpass.conf'),
      FH_TEST_MARKER: marker, FH_TEST_SNAPSHOT: input };
  });
  afterEach(async () => { await rm(temporary, { recursive: true, force: true }); });
  const run = (destination: string) => spawnSync(process.execPath, [script, '--run', runId, destination],
    { cwd: root, env, encoding: 'utf8', timeout: 15000 });

  it.each(['destination', 'service', 'password'] as const)('rejects dot-prefixed in-root %s before spawn/write', async target => {
    const destination = join(target === 'destination' ? join(root, '..exports') : external, 'run.fh-replay.json');
    if (target === 'service') env.PGSERVICEFILE = join(root, '..operator', 'service.conf');
    if (target === 'password') env.PGPASSFILE = join(root, '..operator', 'pgpass.conf');
    const result = run(destination);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('outside the repository');
    await expect(access(marker)).rejects.toThrow();
    await expect(access(destination)).rejects.toThrow();
  });

  it.each(['destination', 'service', 'password'] as const)('rejects an external symlink resolving back to in-root %s', async target => {
    const link = join(external, 'back-inside');
    await symlink(join(root, target === 'destination' ? '..exports' : '..operator'), link, 'dir');
    const destination = join(target === 'destination' ? link : external, 'run.fh-replay.json');
    if (target === 'service') env.PGSERVICEFILE = join(link, 'service.conf');
    if (target === 'password') env.PGPASSFILE = join(link, 'pgpass.conf');
    const result = run(destination);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('outside the repository');
    await expect(access(marker)).rejects.toThrow();
    await expect(access(destination)).rejects.toThrow();
  });

  it.each(['', 'ordinary'])('continues to reject the root or ordinary descendant %s', async directory => {
    const destination = join(root, directory, 'run.fh-replay.json');
    expect(run(destination).status).toBe(1);
    await expect(access(marker)).rejects.toThrow();
    await expect(access(destination)).rejects.toThrow();
  });

  it.each([false, true])('accepts genuine external targets (via symlink: %s), preserving 0600 and exclusive create', async linked => {
    const directory = linked ? join(root, 'external-link') : external;
    if (linked) await symlink(external, directory, 'dir');
    env.PGSERVICEFILE = join(directory, 'service.conf'); env.PGPASSFILE = join(directory, 'pgpass.conf');
    const destination = join(directory, 'run.fh-replay.json');
    const first = run(destination);
    expect(first.stderr).toBe('');
    expect(first.status).toBe(0);
    expect(await readFile(marker, 'utf8')).toBe('spawned');
    expect((await stat(destination)).mode & 0o777).toBe(0o600);
    const original = await readFile(destination, 'utf8');
    expect(JSON.parse(original).runId).toBe(runId);
    const second = run(destination);
    expect(second.status).toBe(1);
    expect(second.stderr).toContain('EEXIST');
    expect(await readFile(destination, 'utf8')).toBe(original);
  }, 15000);
});
