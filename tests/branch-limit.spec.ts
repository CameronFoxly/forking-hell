import { expect, test } from './browser-fixture';

declare global { interface Window { limitCapture: { offsets: number[]; done: boolean }; } }

test('real branch controls stop at eight, show a bounded note/shake and recover after merge or restart', async ({ page }) => {
  test.setTimeout(60000);
  await page.goto('/'); await page.locator('#start').click();
  for (let depth = 1; depth <= 8; depth++) {
    await page.keyboard.press('KeyW');
    await page.waitForFunction(depth => window.forkingHell.snapshot().depth === depth && !window.forkingHell.snapshot().transition, depth);
  }
  expect((await page.evaluate(() => window.forkingHell.snapshot())).branchLimit).toBe(false);
  const sample = () => page.evaluate(() => {
    const capture: Window['limitCapture'] = { offsets: [], done: false };
    window.limitCapture = capture;
    window.addEventListener('keydown', () => {
      let active = false;
      const frame = () => {
        active ||= window.forkingHell.snapshot().branchLimit;
        if (active) capture.offsets.push(window.forkingHell.diagnostics().shakePixels);
        if (capture.offsets.length === 24) capture.done = true; else requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }, { once: true });
  });
  await sample();
  await page.keyboard.down('KeyW');
  await expect(page.locator('#status')).toHaveText('8 branch limit');
  await page.waitForFunction(() => window.limitCapture.done);
  const offsets = await page.evaluate(() => window.limitCapture.offsets);
  expect(offsets.some(offset => offset !== 0)).toBe(true);
  expect(Math.max(...offsets.map(Math.abs))).toBeLessThanOrEqual(2);
  await page.waitForFunction(() => !window.forkingHell.snapshot().branchLimit);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.forkingHell.snapshot().depth)).toBe(8);
  expect(await page.evaluate(() => window.forkingHell.diagnostics().shakePixels)).toBe(0);
  await expect(page.locator('#status')).not.toHaveText('8 branch limit');
  await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyS');
  await page.waitForFunction(() => window.forkingHell.snapshot().depth === 7 && !window.forkingHell.snapshot().transition);
  await page.keyboard.press('KeyW');
  await page.waitForFunction(() => window.forkingHell.snapshot().depth === 8 && !window.forkingHell.snapshot().transition);
  await page.keyboard.press('KeyW');
  await expect(page.locator('#status')).toHaveText('8 branch limit');
  await page.locator('#pause').click();
  expect(await page.evaluate(() => window.forkingHell.snapshot().branchLimit)).toBe(false);
  await page.locator('#reduced').check();
  await page.locator('#resume').click();
  await sample();
  await page.keyboard.press('KeyW');
  await expect(page.locator('#status')).toHaveText('8 branch limit');
  await page.waitForFunction(() => window.limitCapture.done);
  expect(await page.evaluate(() => window.limitCapture.offsets.every(offset => offset === 0))).toBe(true);
  await page.locator('#pause').click();
  await page.locator('#reduced').uncheck();
  await page.locator('#resume').click();
  await page.locator('#tuning-toggle').click();
  await page.getByText('Pixels, highlights & particles', { exact: true }).click();
  await page.locator('#tune-effects-shakeAmount').fill('0');
  await page.locator('#tune-effects-shakeAmount').press('Tab');
  await page.locator('#tuning-close').click();
  await page.locator('#game').focus();
  await sample();
  await page.keyboard.press('KeyW');
  await expect(page.locator('#status')).toHaveText('8 branch limit');
  await page.waitForFunction(() => window.limitCapture.done);
  expect(await page.evaluate(() => window.limitCapture.offsets.every(offset => offset === 0))).toBe(true);
  await page.locator('#pause').click();
  await page.locator('#restart').click();
  expect(await page.evaluate(() => window.forkingHell.snapshot().depth)).toBe(0);
  expect(await page.evaluate(() => window.forkingHell.snapshot().branchLimit)).toBe(false);
  await expect(page.locator('#status')).not.toHaveText('8 branch limit');
});
