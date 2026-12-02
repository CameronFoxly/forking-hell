import { createHash } from 'node:crypto';
import { expect, test } from './browser-fixture';
import { RankedReplay } from '../src/replay';
import { RANKED_RULES } from '../src/ranked-rules';

test.use({ deviceScaleFactor: 3, viewport: { width: 844, height: 390 }, trace: 'off', video: 'off' });
test('ten consecutive starts use restart/menu release and preserve a completed named run', async ({ page }, info) => {
  test.setTimeout(180000);
  page.setDefaultTimeout(10000);
  const runs = new Map<string, { replay: RankedReplay; status: string; hash: string | null; revision: number }>();
  const operations: string[] = [], published: { nickname: string; aiCredits: number }[] = [];
  let issued = 0, externalRequests = 0;
  await page.route('https://detgnlgsdehntggaakxn.supabase.co/**', async route => {
    const request = route.request(), operation = new URL(request.url()).pathname.split('/').at(-1)!;
    operations.push(operation);
    const envelope = (data: unknown) => route.fulfill({ contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, data,
        meta: { requestId: 'local-browser-fixture', serverTime: new Date().toISOString() } }) });
    const authority = (run: NonNullable<ReturnType<typeof runs.get>>) => ({
      head: { status: run.status, ruleset: RANKED_RULES.id, nextSequence: run.replay.sequence,
        tick: run.replay.tick, lastChunkHash: run.hash, checkpointRevision: run.revision },
      capability: { revision: run.revision, expiresAt: new Date(Date.now() + 900000).toISOString(),
        renewAfter: run.status === 'active' ? new Date(Date.now() + 450000).toISOString() : null },
    });
    if (operation === 'board') return envelope({ boardId: 'global-v1', ruleset: RANKED_RULES.id,
      boardRevision: String(published.length), updatedAt: new Date().toISOString(), rows: published });
    if (operation === 'prepare') {
      expect([...runs.values()].filter(r => ['prepared', 'active'].includes(r.status))).toHaveLength(0);
      const id = `00000000-0000-4000-8000-${String(++issued).padStart(12, '0')}`;
      const run = { replay: new RankedReplay(11), status: 'prepared', hash: null, revision: 0 };
      runs.set(id, run);
      return envelope({ ...authority(run), runId: id, token: 'A'.repeat(43), seed: 11, ruleset: RANKED_RULES.id,
        limits: { revision: '1', chunkTicks: 600, chunkCommands: 1024, chunkBytes: 65536,
          checkpointBytes: 8388608, queuedChunks: 4, preparedSeconds: 60, activeSeconds: 900, publicationSeconds: 600 } });
    }
    const id = new URL(request.url()).pathname.split('/').at(-2)!, run = runs.get(id)!;
    expect(run).toBeDefined();
    expect(request.headers()['x-run-capability']).toBe('A'.repeat(43));
    if (operation === 'abandon') {
      if (['prepared', 'active'].includes(run.status)) run.status = 'revoked';
      return envelope({ released: true });
    }
    if (operation === 'activate' || operation === 'renew') {
      run.status = 'active'; run.revision++;
      return envelope(authority(run));
    }
    if (operation === 'chunks') {
      const body = request.postData()!, chunk = JSON.parse(body);
      run.replay.apply(body);
      run.hash = createHash('sha256').update(`FH/chunk/v1\n${id}\n${request.headers()['x-previous-chunk-hash']}\n${body}`).digest('hex');
      run.revision++; run.status = run.replay.simulation.gameOver ? 'replay_complete' : 'active';
      return envelope({ ...authority(run), receipt: { sequence: chunk.sequence, hash: run.hash,
        startTick: chunk.startTick, endTick: run.replay.tick, gameOver: run.replay.simulation.gameOver, committedAt: new Date().toISOString() } });
    }
    if (operation === 'finish') {
      expect(run.replay.simulation.gameOver).toBe(true);
      run.status = 'verified';
      const response = authority(run);
      return envelope({ ...response, result: { aiCredits: run.replay.simulation.coinCount, completedAt: new Date().toISOString(),
        qualifies: true, boardRevision: '0', checkedAt: new Date().toISOString(), publishUntil: response.capability.expiresAt } });
    }
    if (operation === 'publish') {
      const body = request.postDataJSON();
      expect(body).toEqual({ nickname: 'Guest Cat' });
      run.status = 'publication_decided';
      published.push({ nickname: body.nickname, aiCredits: run.replay.simulation.coinCount });
      return envelope({ ...authority(run), publication: { outcome: 'published', nickname: body.nickname,
        decidedAt: new Date().toISOString(), boardRevision: '1' } });
    }
    throw new Error(`Unexpected local fixture operation: ${operation}`);
  });
  const localOrigin = new URL(process.env.PREVIEW_URL ?? 'http://127.0.0.1:4173').origin;
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin !== localOrigin && url.origin !== 'https://detgnlgsdehntggaakxn.supabase.co' && url.protocol !== 'data:') externalRequests++;
  });
  await page.goto('/');
  await expect(page.locator('#ranked-menu-status')).toHaveText('Online scores ready');
  for (let i = 0; i < 10; i++) {
    const intro = await page.locator('#intro-actions').isVisible();
    await page.locator(intro ? '#start' : '#restart').click();
    await page.waitForFunction(() => window.forkingHell.diagnostics().ranked.phase === 'online' &&
      !window.forkingHell.diagnostics().splash.active && window.forkingHell.snapshot().started);
    if (i === 9) break;
    await page.keyboard.press('Escape');
    await expect(page.locator('#main-menu')).toBeVisible();
    if (i === 1) {
      const exits = operations.filter(op => op === 'abandon').length;
      await page.evaluate(() => {
        window.dispatchEvent(new Event('blur'));
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      });
      expect(operations.filter(op => op === 'abandon')).toHaveLength(exits);
      expect((await page.evaluate(() => window.forkingHell.diagnostics().ranked)).phase).toBe('online');
    }
    if (i % 2 === 0) {
      await page.locator('#main-menu').click();
      await expect(page.locator('#ranked-menu-status')).toHaveText('Online scores ready');
    }
  }
  await page.keyboard.down('KeyD');
  await page.waitForFunction(() => window.forkingHell.snapshot().gameOver, undefined, { timeout: 90000 });
  await page.keyboard.up('KeyD');
  await expect(page.locator('#nickname-form')).toBeVisible();
  await expect(page.getByLabel('Name', { exact: true })).toBeVisible();
  await expect(page.locator('#ranked-status')).toHaveText('Top ten! Add a name to submit.');
  const state = await page.evaluate(() => ({ score: window.forkingHell.snapshot().coinCount,
    authoritative: window.forkingHell.diagnostics().ranked.aiCredits }));
  expect(state.score).toBe(state.authoritative);
  await page.setViewportSize({ width: 402, height: 874 });
  await expect(page.locator('#size-warning')).toBeHidden();
  await page.getByLabel('Name', { exact: true }).fill('Guest Cat');
  await page.evaluate(() => {
    Object.defineProperty(visualViewport!, 'height', { configurable: true, value: 200 });
    Object.defineProperty(visualViewport!, 'offsetTop', { configurable: true, value: 40 });
    visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect(page.locator('#score-screen')).toHaveClass(/short-results/);
  const submit = await page.locator('#nickname-submit').boundingBox();
  expect(submit!.y).toBeGreaterThanOrEqual(40);
  expect(submit!.y + submit!.height).toBeLessThanOrEqual(240);
  expect(await page.locator('#nickname-submit').evaluate(node => {
    const box = node.getBoundingClientRect();
    return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('button') === node;
  })).toBe(true);
  await page.screenshot({ path: info.outputPath('name-keyboard-layout.png') });
  await page.locator('#nickname-submit').click();
  await expect(page.locator('#ranked-status')).toHaveText('Score submitted.');
  expect(issued).toBe(10);
  expect(operations.filter(op => op === 'abandon')).toHaveLength(9);
  expect([...runs.values()].filter(run => run.status === 'publication_decided')).toHaveLength(1);
  expect(published).toHaveLength(1);
  await page.evaluate(() => {
    Reflect.deleteProperty(visualViewport!, 'height');
    Reflect.deleteProperty(visualViewport!, 'offsetTop');
    visualViewport!.dispatchEvent(new Event('resize'));
  });
  await page.locator('#results-leaderboard').click();
  await expect(page.locator('#leaderboard-table th')).toHaveText(['Name', 'AI Credits']);
  await page.locator('#leaderboard-close').click();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })));
  expect(operations.filter(op => op === 'abandon')).toHaveLength(9);
  expect(externalRequests).toBe(0);
});
