import { expect, test } from './browser-fixture';

test('coin shine is opaque pure white, two native pixels wide and silhouette-clipped after palette composition', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Controlled renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.coinShineProbe);
  const results = await page.evaluate(async () => {
    const read = async (url: string) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    };
    const results = [], face = Math.acos(.875);
    for (let pose = -1; pose < 5; pose++) for (const [zoom, scale, kind] of [[1, 1, 'path'], [.6, 3, 'path'], [1.25, 3, 'drop']] as const) {
      const time = pose < 0 ? Math.PI / 8 : (-face + (pose + .5) * 2 * face / 5) / 4;
      const probe = await window.coinShineProbe({ time: time - Math.PI / 4, zoom, scale, kind, reenter: true });
      const mask = probe.mask ? await read(probe.mask) : null, filtered = await read(probe.filtered), screen = await read(probe.screen);
      let geometryWrong = 0, paletteWrong = 0, physicalWrong = 0, whites = 0, checked = 0;
      const [left, top] = probe.rect;
      for (let y = -1; y < 9; y++) for (let x = -1; x < 9; x++) {
        const row = y - 4, column = x - 4, edge = row >= -2 && row < 2 ? 4 : 3;
        const band = -3 + pose * 2 - Math.floor(y / 2);
        const expected = pose >= 0 && y >= 0 && y < 8 && column >= -edge && column < edge && column >= band && column < band + 2;
        const at = ((top! + y) * filtered.width + left! + x) * 4;
        const alpha = mask ? mask.data[at + 3] : 0;
        if (alpha !== (expected ? 255 : 0) || (expected && mask && [0, 1, 2].some(channel => mask.data[at + channel] !== 255))) geometryWrong++;
        const white = [0, 1, 2, 3].every(channel => filtered.data[at + channel] === 255);
        if (white !== expected) paletteWrong++;
        if (white) whites++;
      }
      const [sx, sy] = probe.screenRect, pitch = probe.pitch;
      for (let y = Math.ceil(sy!); y < sy! + 8 * pitch; y++) for (let x = Math.ceil(sx!); x < sx! + 8 * pitch; x++) {
        const u = (x + .5 - sx!) / pitch, v = (y + .5 - sy!) / pitch;
        if (u < 0 || u >= 8 || v < 0 || v >= 8 || Math.abs(u - Math.round(u)) < 1 / 16 || Math.abs(v - Math.round(v)) < 1 / 16) continue;
        const source = ((top! + Math.floor(v)) * filtered.width + left! + Math.floor(u)) * 4;
        const target = (y * screen.width + x) * 4;
        if ([0, 1, 2, 3].some(channel => filtered.data[source + channel] !== screen.data[target + channel])) physicalWrong++;
        checked++;
      }
      results.push({ pose, zoom, scale, kind, geometryWrong, paletteWrong, physicalWrong, whites, checked, unchanged: probe.unchanged });
    }
    const plain = await window.coinShineProbe({ time: 0, shimmer: 0 }), glint = await window.coinShineProbe({ time: 0, shimmer: .65 });
    const a = await read(plain.filtered), b = await read(glint.filtered), [left, top] = plain.rect;
    const at = ((top! + 1) * a.width + left! + 2) * 4;
    const reduced = await window.coinShineProbe({ time: 0, reduced: true });
    return { results, glintChanges: [0, 1, 2].some(channel => a.data[at + channel] !== b.data[at + channel]),
      reducedHasShine: reduced.mask !== null };
  });
  for (const result of results.results) {
    expect(result.geometryWrong, JSON.stringify(result)).toBe(0);
    expect(result.paletteWrong, JSON.stringify(result)).toBe(0);
    expect(result.physicalWrong, JSON.stringify(result)).toBe(0);
    expect(result.whites).toBeLessThanOrEqual(16);
    expect(result.whites).toBe(result.pose < 0 ? 0 : [10, 14, 16, 12, 4][result.pose]);
    expect(result.checked).toBeGreaterThan(30); expect(result.unchanged).toBe(true);
  }
  expect(results.glintChanges).toBe(true);
  expect(results.reducedHasShine).toBe(false);
});
