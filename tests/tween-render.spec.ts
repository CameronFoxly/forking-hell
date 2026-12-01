import { expect, test } from './browser-fixture';

test('early, mid and late eased connectors meet the commit center and platform band', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Test-only renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html');
  await page.waitForFunction(() => Boolean(window.tweenProbe));
  const samples = await page.evaluate(async () => {
    const samples = [];
    for (const kind of ['branch', 'merge'] as const) for (const nested of [false, true, 'backtracked'] as const) for (const zoom of [.88, .48]) for (const progress of [.15, .5, .95]) {
      const p = await window.tweenProbe(kind, progress, nested, zoom);
      const image = new Image(); image.src = p.image; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext('2d')!; ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, image.width, image.height).data;
      const color = (x: number, y: number): number => {
        const i = ((y + p.top) * image.width + x - p.left) * 4;
        return (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
      };
      samples.push({
        kind, nested, zoom, progress, worldY: p.worldY,
        colors: p.points.map(([x, y]) => color(x!, y!)),
        cores: p.points.map(([x, y]) => [-2, -1, 0, 1, 2, 3].some(offset => color(x!, y! + offset) === 0xf5ecff)),
        end: color(p.end[0]!, p.end[1]! + 1),
        aboveEnd: color(p.end[0]! + 1, p.end[1]! - 1),
        center: color(p.foot[0]!, p.foot[1]! + 1),
      });
    }
    return samples;
  });
  for (const p of samples) {
    expect(p.colors.every(color => color === 0x75f6ec || color === 0xf5ecff), JSON.stringify(p)).toBe(true);
    expect(p.cores, JSON.stringify(p)).toEqual([true, true]);
    expect(p.end).toBe(0xf5ecff);
    expect(p.center).toBe(0x6951a6);
    expect(p.aboveEnd).not.toBe(0x75f6ec);
  }
});

test('merge landing shake is pixel-aligned, paused/reduced safely, and excluded from motion velocity', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Test-only renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html');
  await page.waitForFunction(() => Boolean(window.shakeProbe));
  const result = await page.evaluate(() => window.shakeProbe());
  expect(result.before).toBe(0); expect(result.midair).toBe(0); expect(result.landed).toBe(0);
  expect(Math.abs(result.pulse)).toBeCloseTo(2);
  expect(result.paused).toBe(result.pulse); expect(result.reduced).toBe(0);
  expect(result.expired).toBe(0); expect(result.restarted).toBe(0);
  expect(result.motion).toBe(0); expect(result.time).toBe(0);
});
