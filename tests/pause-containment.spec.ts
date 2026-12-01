import { expect, test } from './browser-fixture';
import { assertPauseContained } from './pause-evidence';

test('pause backdrop and focused controls stay within the curved screen through responsive changes', async ({ page }, info) => {
  test.setTimeout(90000);
  if (info.project.name === 'touch') await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./'); await page.locator('#start').click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  await page.locator('#pause').click(); await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
  await assertPauseContained(page, info, 'initial');
  const sizes = info.project.name === 'touch' ? [[844, 390], [390, 844]] : [[960, 600], [640, 680]];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width: width!, height: height! });
    await page.waitForTimeout(100);
    for (let n = 0; n < 6; n++) {
      await page.keyboard.press('ArrowRight');
      await expect.poll(() => page.locator('#pause-panel').evaluate(panel => {
        const focus = document.activeElement as HTMLElement, rect = focus.getBoundingClientRect();
        const scroller = panel.querySelector('.pause-content')!.getBoundingClientRect();
        return panel.contains(focus) && rect.top >= scroller.top && rect.bottom <= scroller.bottom &&
          rect.left >= scroller.left && rect.right <= scroller.right;
      })).toBe(true);
    }
    await assertPauseContained(page, info, `${width}x${height}`);
  }
  await page.locator('#reduced').check();
  await assertPauseContained(page, info, 'reduced');
  await page.locator('#reduced').uncheck();
  if (!process.env.PREVIEW_URL) {
    await page.locator('#tuning-toggle').click(); await page.getByText('CRT monitor optics', { exact: true }).click();
    await page.locator('#tune-crt-curvature').fill('0.25'); await page.locator('#tune-crt-curvature').press('Tab');
    await page.locator('#tune-crt-hudStrength').fill('0'); await page.locator('#tune-crt-hudStrength').press('Tab');
    await page.locator('#tuning-close').click();
    await assertPauseContained(page, info, 'strong-curve');
    await page.locator('#tuning-toggle').click(); await page.locator('#tune-crt-enabled').uncheck();
    await page.locator('#tuning-close').click();
    await assertPauseContained(page, info, 'crt-off');
  }
  await page.locator('#main-menu').click(); await page.locator('#tutorial-start').click();
  await expect(page.locator('#tutorial-next')).toHaveAttribute('aria-disabled', 'false');
  await page.locator('#tutorial-pause').click();
  await assertPauseContained(page, info, 'tutorial');
});
