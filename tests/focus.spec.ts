import { expect, test } from './browser-fixture';

test('blur clears held controls without pausing, repeating input or stopping player gravity', async ({ page, isMobile }) => {
  await page.goto('/'); await page.locator('#start').click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  if (isMobile) {
    const box = (await page.locator('[data-control="right"]').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  } else await page.keyboard.down('KeyD');
  await page.waitForFunction(() => window.forkingHell.snapshot().x > 68);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(80);
  const stopped = await page.evaluate(() => window.forkingHell.snapshot());
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.forkingHell.snapshot())).toMatchObject({ x: stopped.x, time: stopped.time, paused: false });
  await expect(page.locator('#pause-panel')).toBeHidden();
  expect(await page.locator('[data-control].pressed, [data-keycap].pressed').count()).toBe(0);
  if (isMobile) await page.mouse.up();
  else {
    await page.keyboard.down('KeyD'); await page.waitForTimeout(100);
    expect(await page.evaluate(() => window.forkingHell.snapshot().x)).toBe(stopped.x);
    await page.keyboard.up('KeyD');
  }
  await page.locator('#game').focus();
  await page.keyboard.down('Space');
  await page.waitForFunction(() => window.forkingHell.snapshot().y > 5);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.keyboard.up('Space');
  await page.waitForFunction(() => window.forkingHell.snapshot().y === 0);
  expect(await page.evaluate(() => window.forkingHell.snapshot().paused)).toBe(false);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.keyboard.down('KeyD');
  await page.waitForFunction(x => window.forkingHell.snapshot().x > x, stopped.x);
  await page.keyboard.up('KeyD');
});
