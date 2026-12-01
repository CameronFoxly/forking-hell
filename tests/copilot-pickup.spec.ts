import { expect, test } from './browser-fixture';
import { writeFileSync } from 'node:fs';

test('generated Copilot space remains visibly separate from main and copied coins through their motion', async ({ page }, info) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Controlled renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.placementProbe);
  for (const depth of [0, 2]) for (const time of [-.9, 0, .4, .8]) {
    const result = await page.evaluate(({ depth, time }) => window.placementProbe(depth, time), { depth, time });
    expect(result.coins.length).toBeGreaterThan(0);
    for (const coin of result.coins) {
      if (Math.abs(coin.y - result.pickup.y) < 12 * result.zoom) expect(Math.abs(coin.x - result.pickup.x)).toBeGreaterThanOrEqual(16 * result.zoom);
    }
    if (time === 0) writeFileSync(info.outputPath(`copilot-separated-depth-${depth}.png`), Buffer.from(result.image.split(',')[1]!, 'base64'));
  }
});

test('Copilot frames and stepped hover retain authored RGBA, centered registration and native pitch', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Controlled renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.pickupProbe);
  const results = await page.evaluate(async () => {
    const read = async (url: string) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    };
    const sheet = await read('/assets/copilot.png'), results = [];
    for (let tick = 0; tick < 14; tick++) for (const [zoom, scale, reverse] of [[1, 1, false], [.48, 3, true]] as const) {
      const probe = await window.pickupProbe(tick / 10 - (reverse ? 1.4 : 0), zoom, scale, true);
      const raw = await read(probe.authored), filtered = await read(probe.filtered), screen = await read(probe.screen);
      const background = await read((await window.pickupProbe(tick / 10 - (reverse ? 1.4 : 0), zoom, scale, true, false)).filtered);
      const frame = Math.max(0, tick - 6), [left, top] = probe.rect;
      let nativeWrong = 0, paletteWrong = 0, physicalWrong = 0, checked = 0, outsideChanged = 0;
      for (let y = -8; y < 21; y++) for (let x = -6; x < 24; x++) {
        const source = (y * 144 + frame * 18 + x) * 4;
        if (x >= 0 && x < 18 && y >= 0 && y < 12 && sheet.data[source + 3]) continue;
        const target = ((top! + y) * filtered.width + left! + x) * 4;
        if ([0, 1, 2, 3].some(channel => filtered.data[target + channel] !== background.data[target + channel])) outsideChanged++;
      }
      for (let y = 0; y < 12; y++) for (let x = 0; x < 18; x++) {
        const source = (y * 144 + frame * 18 + x) * 4, target = ((top! + y) * raw.width + left! + x) * 4;
        if ([0, 1, 2, 3].some(channel => raw.data[target + channel] !== sheet.data[source + channel])) nativeWrong++;
        if (sheet.data[source + 3] && [0, 1, 2].some(channel => filtered.data[target + channel] !== sheet.data[source + channel])) paletteWrong++;
      }
      const [sx, sy] = probe.screenRect, pitch = probe.pitch;
      for (let y = Math.ceil(sy!); y < sy! + 12 * pitch; y++) for (let x = Math.ceil(sx!); x < sx! + 18 * pitch; x++) {
        const u = (x + .5 - sx!) / pitch, v = (y + .5 - sy!) / pitch;
        if (u < 0 || u >= 18 || v < 0 || v >= 12 ||
          Math.abs(u - Math.round(u)) < 1 / 16 || Math.abs(v - Math.round(v)) < 1 / 16) continue;
        const source = ((top! + Math.floor(v)) * filtered.width + left! + Math.floor(u)) * 4, target = (y * screen.width + x) * 4;
        if ([0, 1, 2, 3].some(channel => filtered.data[source + channel] !== screen.data[target + channel])) physicalWrong++;
        checked++;
      }
      results.push({ tick, zoom, scale, frame: probe.pose.frame, y: probe.pose.y, unchanged: probe.unchanged, nativeWrong, paletteWrong, physicalWrong, outsideChanged, checked });
    }
    return results;
  });
  for (const result of results) {
    expect(result.frame).toBe(Math.max(0, result.tick - 6)); expect(result.unchanged).toBe(true);
    expect(result.nativeWrong, JSON.stringify(result)).toBe(0);
    expect(result.paletteWrong, JSON.stringify(result)).toBe(0);
    expect(result.physicalWrong, JSON.stringify(result)).toBe(0);
    expect(result.outsideChanged, JSON.stringify(result)).toBe(0);
    expect(result.y).toBeGreaterThanOrEqual(12); expect(result.y).toBeLessThanOrEqual(16);
    expect(result.checked).toBeGreaterThan(100);
  }
});

test('missing or malformed Copilot artwork uses the explicit game error screen', async ({ page }) => {
  await page.route('**/assets/copilot.png', route => route.abort());
  await page.goto('/'); await expect(page.locator('#error-message')).toContainText('artwork could not load');
  await page.unroute('**/assets/copilot.png');
  await page.route('**/assets/copilot.json', async route => {
    const response = await route.fetch(), atlas = await response.json();
    atlas.frames['copilot 0.aseprite'].frame.w = 17;
    await route.fulfill({ json: atlas });
  });
  await page.reload(); await expect(page.locator('#error-message')).toContainText('untrimmed 18 x 12');
});
