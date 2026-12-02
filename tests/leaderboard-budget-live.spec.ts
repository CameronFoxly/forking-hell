import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from './browser-fixture';
import { RankedReplay } from '../src/replay';
import { packCheckpoint } from '../server/transport';

test.use({ trace: 'off', video: 'off' });
test('one legal client run composes hosted automatic budgets through publication', async ({ page }, info) => {
  test.skip(process.env.LEADERBOARD_ACCEPTANCE !== '1' || info.project.name !== 'chromium',
    'Requires explicit isolated acceptance approval and the existing loopback proxy.');
  test.setTimeout(90000);
  const output = process.env.LEADERBOARD_EVIDENCE;
  if (!output) throw new Error('Provide an evidence directory outside the repository');
  await mkdir(output, { recursive: true });
  const chunks = new Map<number, string>();
  const responses: object[] = [], captures: Promise<void>[] = [];
  let runId = '', seed = -1;
  page.on('response', response => {
    if (!response.url().includes('/__leaderboard/') || response.status() === 304) return;
    captures.push((async () => {
      const body = await response.json();
      const operation = new URL(response.url()).pathname.split('/').at(-1)!;
      if (operation === 'prepare' && body.ok) { runId = body.data.runId; seed = body.data.seed; }
      if (operation === 'chunks' && body.ok) {
        const source = response.request().postData()!;
        const sequence = JSON.parse(source).sequence as number;
        if (chunks.has(sequence)) expect(chunks.get(sequence)).toBe(source);
        chunks.set(sequence, source);
      }
      responses.push({ operation, status: response.status(), requestId: body.meta?.requestId,
        head: body.data?.head, receipt: body.data?.receipt, result: body.data?.result,
        publication: body.data?.publication, error: body.error?.code });
    })());
  });
  await page.goto('/');
  await expect(page.locator('#ranked-menu-status')).toHaveText('Online scores ready', { timeout: 10000 });
  const opening = await page.evaluate(() => window.forkingHell.snapshot());
  await page.locator('#start').click();
  await page.waitForFunction(() => window.forkingHell.snapshot().started && !window.forkingHell.diagnostics().splash.active);
  await page.waitForFunction(() => window.forkingHell.diagnostics().ranked.phase === 'online');
  expect((await page.evaluate(() => window.forkingHell.snapshot())).seed).toBe(opening.seed);
  await page.keyboard.down('KeyD');
  await page.waitForFunction(() => window.forkingHell.snapshot().gameOver, undefined, { timeout: 35000 });
  await page.keyboard.up('KeyD');
  const final = await page.evaluate(() => window.forkingHell.snapshot());
  await expect(page.locator('#nickname-form')).toBeVisible({ timeout: 20000 });
  expect((await page.evaluate(() => window.forkingHell.diagnostics().ranked)).aiCredits).toBe(final.coinCount);
  await page.locator('#nickname').fill('Budget Check');
  await page.locator('#nickname-submit').click();
  await expect(page.locator('#ranked-status')).toHaveText('Score submitted.', { timeout: 15000 });
  await Promise.all(captures);
  expect(runId).not.toBe('');
  expect(seed).toBe(opening.seed);
  const replay = new RankedReplay(seed);
  const checkpoints = [];
  const summarize = async () => {
    const canonical = replay.encodeCheckpoint();
    const packed = await packCheckpoint(canonical, 'gzip-base64');
    const postgresJson = `{"data": ${JSON.stringify(packed.data)}, "codec": "gzip-base64", "sha256": "${packed.sha256}", "decodedBytes": ${packed.decodedBytes}}`;
    return { sequence: replay.sequence, tick: replay.tick, decodedBytes: packed.decodedBytes,
      sha256: packed.sha256, storedJsonBytes: Buffer.byteLength(postgresJson) };
  };
  checkpoints.push(await summarize());
  for (const [sequence, source] of [...chunks].sort(([a], [b]) => a - b)) {
    expect(sequence).toBe(replay.sequence);
    replay.apply(source);
    checkpoints.push(await summarize());
  }
  expect(replay.simulation.gameOver).toBe(true);
  expect(replay.simulation.coinCount).toBe(final.coinCount);
  expect(replay.simulation.player.x).toBe(final.x);
  expect(replay.simulation.player.y).toBe(final.y);
  expect(replay.simulation.time).toBe(final.time);
  const canonical = replay.encodeCheckpoint();
  await writeFile(join(output, 'local-final-checkpoint.json'), canonical);
  await writeFile(join(output, 'client-flow.json'), JSON.stringify({ runId, seed, final, responses, checkpoints,
    chunks: [...chunks].sort(([a], [b]) => a - b).map(([sequence, body]) => ({
      sequence, body, bytes: Buffer.byteLength(body), sha256: createHash('sha256').update(body).digest('hex'),
    })), finalSha256: createHash('sha256').update(canonical).digest('hex'),
  }, null, 2));
  await page.screenshot({ path: join(output, 'published.png') });
});
