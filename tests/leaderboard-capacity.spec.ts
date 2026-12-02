import { expect, test } from './browser-fixture';

test.use({ deviceScaleFactor: 3, trace: 'off', video: 'off' });
test('server exhaustion remains visible while local gameplay continues', async ({ page }, info) => {
  let requests = 0;
  await page.route('https://detgnlgsdehntggaakxn.supabase.co/functions/v1/leaderboard/**', route => {
    requests++;
    return route.fulfill({ status: 503, contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ ok: false, error: { code: 'SERVICE_BUDGET_EXHAUSTED', retryable: false },
        meta: { requestId: 'capacity-fixture', serverTime: new Date().toISOString() } }) });
  });
  await page.goto('/');
  await expect(page.locator('#notice')).toBeVisible();
  const warning = 'Our leaderboard server limit has been reached. Your score for this run will remain local.';
  await expect(page.locator('#notice-message')).toHaveText(warning);
  await expect(page.locator('#ranked-menu-status')).toHaveText('Monthly budget reached - local best only');
  for (const viewport of [{ width: 1280, height: 800, visibleHeight: 800 },
    { width: 320, height: 740, visibleHeight: 740 }, { width: 402, height: 874, visibleHeight: 200 }]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.evaluate(height => {
      Object.defineProperty(visualViewport!, 'height', { configurable: true, value: height });
      visualViewport!.dispatchEvent(new Event('resize'));
    }, viewport.visibleHeight);
    await expect(page.locator('#size-warning')).toBeHidden();
    await expect(page.locator('#notice-message')).toHaveText(warning);
    await expect(page.locator('#notice:visible')).toHaveCount(1);
    expect(await page.locator('#notice').evaluate(node => {
      const box = node.getBoundingClientRect(), button = node.querySelector('button')!.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= visualViewport!.height &&
        node.scrollWidth <= node.clientWidth && button.height >= 44 &&
        document.elementFromPoint(button.x + button.width / 2, button.y + button.height / 2)?.closest('button')?.id === 'dismiss-notice';
    })).toBe(true);
    await page.screenshot({ path: info.outputPath(`server-limit-${viewport.width}x${viewport.visibleHeight}.png`),
      clip: { x: 0, y: 0, width: viewport.width, height: viewport.visibleHeight } });
  }
  await page.evaluate(() => { Reflect.deleteProperty(visualViewport!, 'height'); visualViewport!.dispatchEvent(new Event('resize')); });
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('#start')).toBeEnabled({ timeout: 10000 });
  await page.locator('#dismiss-notice').click();
  await page.locator('#leaderboard-open').click();
  await expect(page.locator('#leaderboard-status')).toHaveText('Monthly score budget reached. Online scores resume next month.');
  await page.locator('#leaderboard-close').click();
  await page.locator('#start').click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  const before = await page.evaluate(() => window.forkingHell.snapshot().x);
  await page.keyboard.down('ArrowRight');
  await expect.poll(() => page.evaluate(() => window.forkingHell.snapshot().x)).toBeGreaterThan(before + 20);
  await page.keyboard.up('ArrowRight');
  expect(await page.evaluate(() => window.forkingHell.diagnostics().ranked)).toMatchObject({ phase: 'local', capacityLimited: true });
  expect(requests).toBe(2);
});
