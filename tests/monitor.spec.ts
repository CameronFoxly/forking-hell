import { expect, test } from './browser-fixture';
import { monitorPoint } from '../src/crt-math';

declare global { interface Window { bootSamples: { elapsed: number; reveal: number; pixels: number }[] } }

test('warmed first-load frames show the early reveal and resolution steps in real cadence', async ({ page }) => {
  await page.addInitScript(() => {
    window.bootSamples = [];
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = callback => request(timestamp => {
      callback(timestamp);
      if (window.forkingHell) window.bootSamples.push(window.forkingHell.diagnostics().startup);
    });
  });
  await page.goto('/'); await expect(page.locator('#start')).toBeEnabled();
  const frames = await page.evaluate(() => window.bootSamples);
  expect(frames.some(frame => frame.elapsed > 0 && frame.elapsed < .2)).toBe(true);
  expect(frames.some(frame => frame.elapsed > .2 && frame.elapsed < .4 && frame.reveal > 0 && frame.reveal < 1)).toBe(true);
  const steps = new Set(frames.map(frame => Math.floor(2 + frame.pixels * 13)));
  for (const step of [2, 3, 7, 14]) expect(steps.has(step)).toBe(true);
  expect(await page.evaluate(() => window.forkingHell.snapshot())).toMatchObject({ started: false, time: 0, x: 64 });
});

test('cabinet light follows local source color, vanishes with it, and stays inside the bevel', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Controlled source fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.monitorProbe);
  const views = [{}, { x: .94, y: .25, color: 0xff0000 }, { x: .06, y: .75, color: 0x00ffff }, { x: .5, y: .94, color: 0xffbb33 }];
  const images = [];
  for (const view of views) images.push((await page.evaluate(view => window.monitorProbe(view), view)).image);
  expect((await page.evaluate(() => window.monitorProbe({}))).image).toBe(images[0]);
  const points = [[1.009, .25], [-.009, .75], [.5, 1.016]].map(([x, y]) => monitorPoint(x!, y!, .075, 1, true));
  const metrics = await page.evaluate(async ({ images, points }) => {
    const values = [];
    for (const url of images) {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext('2d')!; ctx.drawImage(image, 0, 0);
      const patches = points.map(([x, y]) => {
        const pixels = ctx.getImageData(Math.round(x! * image.width) - 2, Math.round(y! * image.height) - 2, 5, 5).data;
        const sum = [0, 0, 0];
        for (let i = 0; i < pixels.length; i += 4) for (let channel = 0; channel < 3; channel++) sum[channel]! += pixels[i + channel]! / 25;
        return sum;
      });
      const corners = [[0, 0], [image.width - 1, 0], [0, image.height - 1], [image.width - 1, image.height - 1]]
        .map(([x, y]) => [...ctx.getImageData(x!, y!, 1, 1).data]);
      values.push({ patches, corners });
    }
    return values;
  }, { images, points });
  const delta = (image: number, patch: number, color: number) => metrics[image]!.patches[patch]![color]! - metrics[0]!.patches[patch]![color]!;
  expect(delta(1, 0, 0)).toBeGreaterThan(5);
  expect(delta(1, 0, 1)).toBeLessThan(1);
  expect(delta(1, 1, 0)).toBeLessThan(1);
  expect(delta(2, 1, 1)).toBeGreaterThan(5);
  expect(delta(2, 1, 2)).toBeGreaterThan(5);
  expect(delta(2, 0, 1)).toBeLessThan(1);
  expect(delta(3, 2, 0)).toBeGreaterThan(delta(3, 2, 2));
  for (const frame of metrics) for (const corner of frame.corners) expect(corner).toEqual([0, 0, 0, 255]);
  for (const scale of [1, 3, 5]) {
    const result = await page.evaluate(scale => window.monitorProbe({ scale }), scale);
    expect(result.lightSize[0]).toBeLessThanOrEqual(320);
    expect(result.lightSize[1]).toBeLessThanOrEqual(180);
  }
});

test('power-on is once per page and gates held input without starting a hidden run', async ({ page }) => {
  await page.goto('/'); await page.waitForFunction(() => !!window.forkingHell);
  await page.keyboard.down('KeyD');
  await expect(page.locator('#start')).toBeDisabled();
  await expect.poll(() => page.evaluate(() => window.forkingHell.snapshot().started)).toBe(false);
  await expect(page.locator('#start')).toBeEnabled();
  expect(await page.evaluate(() => window.forkingHell.snapshot().time)).toBe(0);
  expect(await page.evaluate(() => window.forkingHell.snapshot().started)).toBe(false);
  await page.keyboard.up('KeyD'); await page.locator('#start').click();
  await page.keyboard.press('Escape'); await page.locator('#main-menu').click();
  await expect(page.locator('#start')).toBeEnabled();
  const image = await page.locator('#game canvas').screenshot();
  expect(image.byteLength).toBeGreaterThan(1000);
  await page.locator('#tutorial-start').click();
  await expect.poll(() => page.evaluate(() => window.forkingHell.tutorial()?.lesson)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#start')).toBeEnabled();
  await page.reload(); await page.waitForFunction(() => !!window.forkingHell);
  await expect(page.locator('#start')).toBeDisabled();
  await expect(page.locator('#start')).toBeEnabled();
});

test('reduced motion consumes startup immediately, and graphics-off startup finishes in the flat presentation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/'); await page.waitForFunction(() => !!window.forkingHell);
  await expect(page.locator('#start')).toBeEnabled();
  await page.locator('#start').click(); await page.keyboard.press('Escape'); await page.locator('#reduced').uncheck();
  await page.locator('#main-menu').click(); await expect(page.locator('#start')).toBeEnabled();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.reload(); await page.waitForFunction(() => !!window.forkingHell);
  await page.locator('#tuning-toggle').click();
  await page.getByText('CRT monitor optics', { exact: true }).click(); await page.locator('#tune-crt-enabled').uncheck();
  await page.locator('#tuning-close').click(); await expect(page.locator('#start')).toBeEnabled();
  expect(await page.evaluate(() => window.forkingHell.diagnostics().crtActive)).toBe(false);
});

test('interrupted startup restores controls and wide/portrait resize keeps native menus reachable', async ({ page, isMobile }) => {
  await page.goto('/'); await page.waitForFunction(() => window.forkingHell?.diagnostics().startup.elapsed > 0);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.locator('#start')).toBeEnabled();
  await page.locator('#start').click(); await page.locator('#pause').click();
  for (const viewport of [{ width: 1800, height: 600 }, { width: isMobile ? 390 : 640, height: 900 }]) {
    await page.setViewportSize(viewport);
    for (const id of ['resume', 'restart', 'main-menu']) {
      await expect(page.locator(`#${id}`)).toBeInViewport();
      const box = await page.locator(`#${id}`).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    if (!isMobile) {
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page.locator('#size-warning')).toBeVisible();
      await page.setViewportSize({ width: 640, height: 900 });
      await expect(page.locator('#size-warning')).toBeHidden();
    }
    expect(await page.evaluate(() => window.forkingHell.snapshot().paused)).toBe(true);
  }
  await page.locator('#main-menu').click(); await expect(page.locator('#start')).toBeEnabled();
});
