import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from './browser-fixture';
import { RANKED_RULES } from '../src/ranked-rules';

test.use({ trace: 'off', video: 'off' });
test('real private leaderboard preserves play, retries and native score entry', async ({ page }, info) => {
  test.skip(process.env.LEADERBOARD_ACCEPTANCE !== '1' || !['chromium', 'touch'].includes(info.project.name),
    'Requires the explicitly enabled isolated acceptance board and loopback proxy.');
  test.setTimeout(90000);
  const output = process.env.LEADERBOARD_EVIDENCE;
  if (!output) throw new Error('Provide an evidence directory outside the repository');
  await mkdir(output, { recursive: true });
  const requests: { operation: string; body: string }[] = [];
  const responses: object[] = [], captures: Promise<void>[] = [];
  const secretHashes = new Set<string>();
  const lost = new Set<string>();
  let transportFailures = 0;
  await page.route('**/__leaderboard/runs/*/*?*', async route => {
    const request = route.request(), operation = new URL(request.url()).pathname.split('/').at(-1)!;
    if (operation === 'prepare') return route.continue();
    expect(request.headers()).not.toHaveProperty('cookie');
    expect(request.headers()).not.toHaveProperty('authorization');
    requests.push({ operation, body: request.postData()! });
    if (['activate', 'chunks'].includes(operation) && !lost.has(operation)) {
      const actual = await route.fetch().catch(() => { transportFailures++; return null; });
      if (!actual) { await route.abort('failed'); return; }
      expect(actual.status()).toBe(200);
      expect((await actual.json()).ok).toBe(true);
      lost.add(operation);
      await route.abort('failed');
    } else await route.continue();
  });

  const checkActualOrigins = async (): Promise<void> => {
    if (info.project.name !== 'chromium') return;
    const evidence: object[] = [];
    for (const host of ['https://cameronfoxly.github.io/forking-hell/', 'https://cameronfoxly.itch.io/forking-hell']) {
      await page.goto(host, { waitUntil: 'domcontentloaded' });
      if (host.includes('itch.io')) {
        await expect.poll(() => page.frames().some(frame => frame.url().startsWith('https://html-classic.itch.zone/'))).toBe(true);
      }
      const frame = host.includes('itch.io') ? page.frames().find(candidate => candidate.url().startsWith('https://html-classic.itch.zone/'))! : page.mainFrame();
      const calls: object[] = [];
      const observed = (request: import('@playwright/test').Request) => {
        if (request.url().startsWith('https://detgnlgsdehntggaakxn.supabase.co/')) {
          expect(request.headers()).not.toHaveProperty('cookie');
          calls.push({ method: request.method(), pathname: new URL(request.url()).pathname });
        }
      };
      page.on('request', observed);
      const result = await frame.evaluate(async ruleset => {
        const base = 'https://detgnlgsdehntggaakxn.supabase.co/functions/v1/leaderboard/v1';
        const invoke = async (path: string, body?: object, token?: string) => {
          const response = await fetch(`${base}${path}?forceFunctionRegion=us-east-1`, {
            method: body ? 'POST' : 'GET', credentials: 'omit', cache: 'no-store',
            headers: { 'x-region': 'us-east-1', ...(body ? { 'content-type': 'application/json' } : {}),
              ...(path === '/runs/prepare' ? { 'idempotency-key': crypto.randomUUID() } : {}),
              ...(token ? { 'x-run-capability': token } : {}) },
            body: body ? JSON.stringify(body) : undefined,
          });
          return { status: response.status, data: await response.json() };
        };
        return { origin: location.origin, board: await invoke('/board'),
          closed: await invoke('/runs/prepare', { protocol: 1, ruleset }),
          rejected: await invoke('/runs/00000000-0000-4000-8000-000000000001/renew', { expectedRevision: 0 }, 'A'.repeat(43)) };
      }, RANKED_RULES.id);
      page.off('request', observed);
      expect(result.board.status).toBe(200);
      expect(result.board.data.data.rows).toEqual([]);
      expect(result.closed.status).toBe(503);
      expect(result.rejected.status).toBe(401);
      expect(calls).toHaveLength(3);
      evidence.push({ ...result, calls });
    }
    await writeFile(join(process.env.LEADERBOARD_EVIDENCE!, 'actual-origin-cors.json'), JSON.stringify(evidence, null, 2));
  };
  page.on('response', response => {
    if (!response.url().includes('/__leaderboard/') || response.status() === 304) return;
    captures.push((async () => {
      const data = await response.json();
      if (data.data?.token) {
        for (const length of [6, 8, 12, 43]) secretHashes.add(createHash('sha256').update(data.data.token.slice(0, length)).digest('hex'));
      }
      responses.push({ operation: new URL(response.url()).pathname.split('/').at(-1),
        status: response.status(), requestId: data.meta?.requestId, data: data.data ? {
          runId: data.data.runId, seed: data.data.seed, head: data.data.head, receipt: data.data.receipt,
          result: data.data.result, publication: data.data.publication, rows: data.data.rows,
        } : undefined, error: data.error?.code });
    })());
  });
  await page.goto('/');
  await expect(page.locator('#ranked-menu-status')).toHaveText('Online scores ready');
  await expect(page.locator('#start')).toBeEnabled();
  const before = await page.evaluate(() => ({ state: window.forkingHell.snapshot(), coins: window.forkingHell.coinCollection() }));
  await page.screenshot({ path: join(output, `${info.project.name}-menu.png`) });
  if (info.project.name === 'touch') {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: join(output, 'portrait-menu.png') });
    await page.setViewportSize({ width: 844, height: 390 });
  }
  await page.locator('#leaderboard-open').click();
  await expect(page.locator('#leaderboard-close')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#leaderboard-open')).toBeFocused();
  expect((await page.evaluate(() => window.forkingHell.snapshot())).seed).toBe(before.state.seed);
  await page.locator('#start').click();
  await page.waitForFunction(() => window.forkingHell.snapshot().started && !window.forkingHell.diagnostics().splash.active);
  expect((await page.evaluate(() => window.forkingHell.snapshot())).seed).toBe(before.state.seed);
  await page.waitForFunction(() => window.forkingHell.diagnostics().ranked.phase === 'online');
  await page.keyboard.down('KeyD');
  await page.waitForFunction(() => window.forkingHell.snapshot().gameOver, undefined, { timeout: 35000 });
  await page.keyboard.up('KeyD');
  const final = await page.evaluate(() => window.forkingHell.snapshot());
  await expect(page.locator('#nickname-form')).toBeVisible({ timeout: 20000 });
  expect((await page.evaluate(() => window.forkingHell.diagnostics().ranked)).aiCredits).toBe(final.coinCount);
  expect(lost).toEqual(new Set(['activate', 'chunks']));
  for (const operation of lost) {
    const retry = requests.filter(request => request.operation === operation);
    expect(retry.length).toBeGreaterThanOrEqual(2);
    expect(retry[0]!.body).toBe(retry[1]!.body);
  }
  await page.screenshot({ path: join(output, `${info.project.name}-qualified.png`) });
  const input = page.locator('#nickname');
  if (info.project.name === 'touch') await page.setViewportSize({ width: 390, height: 844 });
  await input.fill('Cat😀');
  await page.locator('#nickname-submit').click();
  await expect(page.locator('#nickname-error')).toBeVisible();
  await input.fill('Cat W.A-1');
  await input.dispatchEvent('compositionstart');
  await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true });
  await page.locator('#nickname-form').dispatchEvent('submit');
  expect(requests.some(request => request.operation === 'publish')).toBe(false);
  await input.dispatchEvent('compositionend');
  await input.dispatchEvent('keyup', { key: 'Enter', code: 'Enter' });
  await input.press('End');
  await input.press('Space');
  await input.press('Backspace');
  await expect(input).toHaveValue('Cat W.A-1');
  if (info.project.name === 'touch') await page.screenshot({ path: join(output, 'portrait-nickname.png') });
  expect(await page.evaluate(() => window.forkingHell.snapshot())).toMatchObject({
    x: final.x, y: final.y, time: final.time, health: 0, depth: final.depth, coinCount: final.coinCount, gameOver: true,
  });
  await page.locator('#nickname-submit').click();
  await expect(page.locator('#ranked-status')).toHaveText('Score submitted.', { timeout: 15000 });
  await expect(page.locator('#again')).toBeFocused();
  await page.locator('#results-leaderboard').click();
  await expect(page.locator('#leaderboard-rows')).toContainText('Cat W.A-1');
  await expect(page.locator('#leaderboard-refresh')).toBeEnabled();
  await expect(page.locator('#leaderboard-table th')).toHaveText(['Nickname', 'AI Credits']);
  await page.screenshot({ path: join(output, `${info.project.name}-board.png`) });
  if (info.project.name === 'touch') {
    await page.screenshot({ path: join(output, 'portrait-board.png') });
    await page.setViewportSize({ width: 844, height: 390 });
    await page.screenshot({ path: join(output, 'touch-board.png') });
  }
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.getElementById('leaderboard-panel')!.contains(document.activeElement))).toBe(true);
  await page.route('**/__leaderboard/board?*', route => route.abort('failed'));
  await page.locator('#leaderboard-refresh').click();
  await expect(page.locator('#leaderboard-status')).toHaveText('Last loaded board. Could not refresh.');
  await page.keyboard.press('Escape');
  await expect(page.locator('#results-leaderboard')).toBeFocused();
  await Promise.all(captures);
  await writeFile(join(output, `${info.project.name}-flow.json`), JSON.stringify({
    seed: before.state.seed, final, responses, secretHashes: [...secretHashes], lost: [...lost], transportFailures,
    submitted: requests.filter(request => request.operation === 'publish').map(request => JSON.parse(request.body)),
  }, null, 2));
  await checkActualOrigins();
});
