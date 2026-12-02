import { expect, test } from '@playwright/test';

test('server exhaustion remains visible while local gameplay continues', async ({ page }) => {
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
  await expect(page.locator('#notice-message')).toContainText('Server limit reached. Try again later.');
  await expect(page.locator('#start')).toBeEnabled({ timeout: 10000 });
  await page.locator('#dismiss-notice').click();
  await page.locator('#leaderboard-open').click();
  await expect(page.locator('#leaderboard-status')).toHaveText('Server limit reached. Try again later.');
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
