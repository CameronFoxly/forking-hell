import { expect, test } from './browser-fixture';
import { writeFileSync } from 'node:fs';

test('opaque coin edges touch rendered flat and ramped ground without penetration at every pose', async ({ page }, info) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Controlled renderer fixture is not distributed.');
  test.setTimeout(120000);
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.coinArtProbe);
  const result = await page.evaluate(async () => {
    const read = async (url: string) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    };
    const results = [], captures = [];
    for (const [depth, offset, zoom, scale] of [[0, .4, 1, 1], [1, 12.2, .6, 3], [3, 16.7, 1.25, 3], [3, 25.2, .7, 2]] as const) {
      for (let frame = 0; frame < 5; frame++) {
        const view = { time: (frame + .5) * Math.PI / 20, depth, offset, zoom, scale, height: 5, kind: 'drop' as const };
        const probe = await window.coinArtProbe(view), mask = await read(probe.authored);
        const background = await read((await window.coinArtProbe({ ...view, visible: false })).filtered);
        const [left, top, width, height] = probe.groundScan;
        let overlap = 0, contact = 0, minGap = Infinity, opaque = 0;
        for (let x = left!; x < left! + width!; x++) {
          let ground = Infinity, bottom = -Infinity;
          for (let y = top!; y < top! + height!; y++) {
            const at = (y * background.width + x) * 4;
            const color = background.data[at]! << 16 | background.data[at + 1]! << 8 | background.data[at + 2]!;
            if ([0x75f6ec, 0xf5ecff, 0x6951a6].includes(color)) ground = Math.min(ground, y);
          }
          for (let y = top!; y < top! + height!; y++) if (mask.data[(y * mask.width + x) * 4 + 3]) {
            opaque++; bottom = Math.max(bottom, y + 1);
            if (y >= ground) overlap++;
          }
          if (bottom > -Infinity) {
            const gap = ground - bottom; minGap = Math.min(minGap, gap);
            if (gap === 0) contact++;
          }
        }
        results.push({ depth, offset, zoom, scale, frame, overlap, contact, minGap, opaque, unchanged: probe.unchanged });
        if (frame === 0) captures.push({ name: `ground-depth-${depth}-offset-${offset}.png`, image: probe.screen });
      }
    }
    return { results, captures };
  });
  writeFileSync(info.outputPath('contact.json'), JSON.stringify(result.results, null, 2));
  for (const capture of result.captures) writeFileSync(info.outputPath(capture.name), Buffer.from(capture.image.split(',')[1]!, 'base64'));
  for (const row of result.results) {
    expect(row.overlap, JSON.stringify(row)).toBe(0);
    expect(row.minGap, JSON.stringify(row)).toBe(0);
    expect(row.contact, JSON.stringify(row)).toBeGreaterThan(0);
    expect(row.opaque).toBeGreaterThan(20); expect(row.unchanged).toBe(true);
  }
});
