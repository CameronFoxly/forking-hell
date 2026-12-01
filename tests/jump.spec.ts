import { expect, test } from './browser-fixture';
import { DEFAULTS } from '../src/tuning';

declare global { interface Window { jumpHeights: number[] } }

test('keyboard release/repress double-jumps, rejects a third launch, and jump effects tune live to zero', async ({ page }) => {
  await page.goto('/'); await page.locator('#start').click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  await page.keyboard.down('Space');
  await page.waitForFunction(() => window.forkingHell.snapshot().y > 10);
  expect(await page.evaluate(() => window.forkingHell.snapshot().airJumpAvailable)).toBe(true);
  expect(await page.evaluate(() => window.forkingHell.diagnostics().jumpParticles)).toBeGreaterThan(0);
  await page.keyboard.down('Space');
  expect(await page.evaluate(() => window.forkingHell.snapshot().airJumpAvailable)).toBe(true);
  await page.keyboard.up('Space'); await page.keyboard.down('Space');
  await page.waitForFunction(() => !window.forkingHell.snapshot().airJumpAvailable);
  expect(await page.evaluate(() => window.forkingHell.snapshot().animation.clip)).toBe('Jump_Up');
  await page.waitForFunction(height => window.forkingHell.snapshot().y > height + 5, DEFAULTS.physics.jumpHeight);
  await page.keyboard.up('Space');
  await page.waitForFunction(() => window.forkingHell.snapshot().animation.clip === 'JumpDown');
  await page.keyboard.down('Space'); await page.waitForTimeout(60);
  expect(await page.evaluate(() => window.forkingHell.snapshot().animation.clip)).toBe('JumpDown');
  await page.waitForFunction(() => window.forkingHell.snapshot().y === 0);
  await page.waitForTimeout(120);
  expect(await page.evaluate(() => window.forkingHell.snapshot().y)).toBe(0);
  expect(await page.evaluate(() => window.forkingHell.snapshot().airJumpAvailable)).toBe(true);
  await page.keyboard.up('Space');

  await page.locator('#tuning-toggle').click();
  for (const [section, field] of [
    ['First-jump poof', 'jumpBurst-count'], ['Double-jump poof', 'doubleJumpBurst-size'], ['Jump trail', 'jumpTrail-rate'],
  ]) {
    await page.getByText(section!, { exact: true }).click();
    const input = page.locator(`#tune-${field}`);
    await input.fill('0'); await input.press('Tab');
  }
  await expect(page.locator('#tuning-apply')).toBeHidden();
  await page.locator('#tuning-close').click(); await page.locator('#game').focus();
  await page.keyboard.down('Space'); await page.waitForFunction(() => window.forkingHell.snapshot().y > 4);
  expect(await page.evaluate(() => window.forkingHell.diagnostics().jumpParticles)).toBe(0);
  await page.keyboard.press('Escape');
  const frozen = await page.evaluate(() => window.forkingHell.snapshot());
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => window.forkingHell.snapshot())).toEqual(frozen);
});

test('native touch and keyboard owners must all release before consuming the air jump', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'touch', 'Native touch ownership uses Chromium CDP.');
  await page.goto('/'); await page.locator('#start').click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  const client = await context.newCDPSession(page);
  const box = (await page.locator('[data-control="jump"]').boundingBox())!;
  const first = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 };
  const second = { ...first, x: first.x + 8, id: 2 };
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first] });
  await page.waitForFunction(() => window.forkingHell.snapshot().y > 8);
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first, second] });
  await page.keyboard.down('Space');
  expect(await page.evaluate(() => window.forkingHell.snapshot().airJumpAvailable)).toBe(true);
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('[data-control="jump"]')).toHaveClass(/pressed/);
  expect(await page.evaluate(() => window.forkingHell.snapshot().airJumpAvailable)).toBe(true);
  await page.keyboard.up('Space');
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first] });
  await page.waitForFunction(() => !window.forkingHell.snapshot().airJumpAvailable);
  await client.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await expect(page.locator('[data-control="jump"]')).not.toHaveClass(/pressed/);
  await page.waitForFunction(() => window.forkingHell.snapshot().y === 0);
  expect(await page.evaluate(() => window.forkingHell.snapshot().airJumpAvailable)).toBe(true);
});

test('native branch and jump combine once, with a stronger later takeoff and safe landing', async ({ page, context }, info) => {
  test.setTimeout(60000);
  await page.goto('/');
  await expect(page.locator('#start')).toBeEnabled();
  await page.locator('#tuning-toggle').click();
  await page.locator('details:has(#tune-branches-liftDuration) summary').click();
  await page.locator('#tune-branches-liftDuration').fill('.8');
  await page.locator('#tune-branches-liftDuration').press('Tab');
  await page.locator('#tuning-apply').click(); await page.locator('#tuning-close').click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  await page.locator('#pause').click(); await page.locator('#main-menu').click();
  const touch = info.project.name === 'touch', client = touch ? await context.newCDPSession(page) : null;
  const peaks: number[] = [];
  for (const timing of ['ordinary', 'together', 'later']) {
    if (touch) await page.locator('#start').tap(); else await page.locator('#start').click();
    await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
    await page.evaluate(() => {
      window.jumpHeights = [];
      let airborne = false;
      const sample = () => {
        const state = window.forkingHell.snapshot();
        window.jumpHeights.push(state.y);
        airborne ||= state.y > 0;
        if (!airborne || state.y > 0 || state.transition) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    const points = [];
    for (const [index, control] of ['branch', 'jump'].entries()) {
      const box = (await page.locator(`[data-control="${control}"]`).boundingBox())!;
      if (touch) points.push({ x: box.x + box.width / 2, y: box.y + box.height / 2, id: index + 1 });
    }
    if (timing === 'later') {
      if (client) await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [points[0]!] });
      else await page.keyboard.down('KeyW');
      // Avoid trace snapshots consuming the native-input timing window.
      await new Promise(resolve => setTimeout(resolve, 350));
    }
    if (client) await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: timing === 'ordinary' ? [points[1]!] : points,
    });
    else {
      if (timing === 'together') await Promise.all([page.keyboard.down('KeyW'), page.keyboard.down('Space')]);
      else await page.keyboard.down('Space');
    }
    await page.waitForFunction(() => window.forkingHell.snapshot().y > 5);
    await page.waitForFunction(() => window.forkingHell.snapshot().y === 0 && !window.forkingHell.snapshot().transition);
    if (client) await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    else { await page.keyboard.up('Space'); await page.keyboard.up('KeyW'); }
    peaks.push(await page.evaluate(() => Math.max(...window.jumpHeights)));
    expect(await page.evaluate(() => window.forkingHell.snapshot())).toMatchObject({
      x: 64, y: 0, health: 3, time: 0, airJumpAvailable: true, depth: timing === 'ordinary' ? 0 : 1,
    });
    await page.locator('#pause').click(); await page.locator('#main-menu').click();
  }
  expect(Math.abs(peaks[0]! - DEFAULTS.physics.jumpHeight)).toBeLessThan(2);
  expect(peaks[1]).toBeGreaterThan(peaks[0]! + .5);
  expect(peaks[2]).toBeGreaterThan(peaks[1]! + 20);
});
