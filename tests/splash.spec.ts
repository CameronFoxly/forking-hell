import { expect, test } from './browser-fixture';

type EntrySample = {
  active: boolean; elapsed: number; titleX: number; hudY: number;
  x: number; time: number; action: number; health: number; lesson: number | null;
  domX: number; state: string | undefined;
};
declare global { interface Window { entrySamples: EntrySample[] } }

test('native game and tutorial starts slide together, hold both clocks and discard buffered input', async ({ page, isMobile }) => {
  await page.goto('/'); await expect(page.locator('#start')).toBeEnabled();
  for (const mode of ['game', 'tutorial'] as const) {
    await page.evaluate(() => {
      window.entrySamples = [];
      document.getElementById('game')!.addEventListener('focus', () => {
        for (const [key, code] of [['d', 'KeyD'], [' ', 'Space']]) document.dispatchEvent(
          new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }));
      }, { once: true });
      const end = performance.now() + 1000;
      const sample = () => {
        const d = window.forkingHell.diagnostics(), s = window.forkingHell.snapshot();
        window.entrySamples.push({ ...d.splash, x: s.x, time: s.time, health: s.health,
          action: window.forkingHell.coinCollection().actionTime, lesson: window.forkingHell.tutorial()?.lesson ?? null,
          domX: new DOMMatrix(getComputedStyle(document.getElementById('intro-actions')!).transform).m41,
          state: document.body.dataset.state });
        if (performance.now() < end) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    const button = page.locator(mode === 'game' ? '#start' : '#tutorial-start');
    if (isMobile) await button.tap();
    else { await button.focus(); await page.keyboard.press('Enter'); }
    await page.evaluate(() => {
      for (let n = 0; n < 3; n++) for (const id of ['start', 'tutorial-start'])
        document.getElementById(id)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await expect(page.locator('body')).toHaveAttribute('data-state', mode === 'game' ? 'playing' : 'tutorial');
    await expect(page.locator('#intro-actions')).toBeHidden();
    const samples = await page.evaluate(() => window.entrySamples.filter(frame => frame.active));
    expect(samples.length).toBeGreaterThan(1);
    expect(new Set(samples.map(frame => frame.action)).size).toBe(1);
    expect(new Set(samples.map(frame => frame.time)).size).toBe(1);
    expect(new Set(samples.map(frame => frame.x)).size).toBe(1);
    expect(samples.every(frame => frame.health === 3 && frame.state === 'entering')).toBe(true);
    expect(samples.some(frame => frame.titleX < -5 && frame.domX < -5)).toBe(true);
    expect(samples.some(frame => frame.hudY > -34 && frame.hudY < 0)).toBe(true);
    expect(samples.every(frame => frame.lesson === (mode === 'game' ? null : 0))).toBe(true);
    if (mode === 'game') {
      await page.waitForTimeout(100);
      expect(await page.evaluate(() => window.forkingHell.snapshot())).toMatchObject({ x: 64, y: 0, health: 3, time: 0 });
    } else await expect(page.locator('#tutorial-next')).toBeFocused();
    await page.keyboard.up('KeyD'); await page.keyboard.up('Space');
    if (mode === 'game') {
      await page.keyboard.press('Escape'); await page.locator('#main-menu').click();
    } else {
      await page.locator('#tutorial-replay').click();
      expect(await page.evaluate(() => window.forkingHell.diagnostics().splash.active)).toBe(false);
      await page.keyboard.press('Escape');
    }
    await expect(page.locator('#start')).toBeEnabled();
    expect(await page.locator('#intro-actions').evaluate(node => getComputedStyle(node).transform)).toBe('none');
    expect(await page.evaluate(() => window.forkingHell.diagnostics().startup.active)).toBe(false);
  }
});

test('entry interruption, resize and reduced motion leave settled accessible controls', async ({ page, isMobile }) => {
  await page.goto('/'); await page.locator('#start').click();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.locator('#pause-panel')).toBeVisible();
  expect(await page.evaluate(() => window.forkingHell.diagnostics().splash.active)).toBe(false);
  expect(await page.evaluate(() => window.forkingHell.snapshot())).toMatchObject({ paused: true, x: 64, time: 0 });
  await page.locator('#main-menu').click();
  await page.locator('#tutorial-start').click();
  await page.setViewportSize({ width: isMobile ? 390 : 640, height: 900 });
  await expect(page.locator('#tutorial-next')).toBeFocused();
  await expect(page.locator('#tutorial-next')).toBeInViewport();
  expect(await page.evaluate(() => window.forkingHell.diagnostics().splash.hudY)).toBe(0);
  await page.keyboard.press('Escape');
  await page.locator('#start').click(); await page.locator('#pause').click();
  await page.locator('#reduced').check(); await page.locator('#main-menu').click();
  await page.locator('#start').click();
  expect(await page.evaluate(() => window.forkingHell.diagnostics().splash)).toMatchObject({ active: false, elapsed: .3, hudY: 0 });
  await expect(page.locator('#game')).toBeFocused();
  await page.locator('#pause').click(); await page.locator('#restart').click();
  expect(await page.evaluate(() => window.forkingHell.diagnostics().splash.active)).toBe(false);
});
