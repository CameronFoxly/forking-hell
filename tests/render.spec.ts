import { test, expect } from './browser-fixture';

test('three-layer stars remain single world texels through pan, reversal and deep zoom', async ({ page }, info) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Test-only deterministic renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html');
  await page.waitForFunction(() => Boolean(window.backgroundProbe));
  const results = await page.evaluate(async mobile => {
    const pixels = async (url: string): Promise<ImageData> => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    };
    const color = (image: ImageData, x: number, y: number): number => {
      const index = (y * image.width + x) * 4;
      return (image.data[index]! << 16) | (image.data[index + 1]! << 8) | image.data[index + 2]!;
    };
    const results = [];
    for (const scale of [1, 3]) {
      const view = { zoom: .88, x: 240.2, y: 80.7, scale, depth: 1, mobile, crt: false };
      const initial = await window.backgroundProbe(view);
      for (const zoom of [.88, .48, .3]) {
        const depth = zoom === .3 ? 8 : 1;
        const probe = await window.backgroundProbe({ ...view, zoom, depth, y: depth === 8 ? 300.7 : view.y });
        const native = await pixels(probe.native), screen = await pixels(probe.screen);
        let checked = 0, displayed = 0, wrong = 0, enlarged = 0;
        for (const star of probe.stars) {
          if (star.y < depth * 58 + 40 || probe.stars.some(other =>
            other !== star && Math.abs(other.x - star.x) <= 2 && Math.abs(other.y - star.y) <= 2)) continue;
          const x = star.x - probe.left, y = probe.top - star.y;
          if (x < 1 || y < 1 || x >= native.width - 1 || y >= native.height - 1) continue;
          const expected = star.layer === 2 ? 0x352558 : 0x221943;
          if (color(native, x, y) !== expected) wrong++;
          for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
            if (color(native, x + dx!, y + dy!) !== 0x08060f) enlarged++;
          }
          checked++;
          const left = Math.ceil(probe.x + x * probe.pitch - .5), top = Math.ceil(probe.y + y * probe.pitch - .5);
          const right = Math.ceil(probe.x + (x + 1) * probe.pitch - .5), bottom = Math.ceil(probe.y + (y + 1) * probe.pitch - .5);
          for (let py = Math.max(top, 34 * scale); py < Math.min(bottom, screen.height); py++) {
            for (let px = Math.max(left, 0); px < Math.min(right, screen.width); px++) {
              const sx = (px + .5 - probe.x) / probe.pitch, sy = (py + .5 - probe.y) / probe.pitch;
              if (Math.abs(sx - Math.round(sx)) < 1 / 16 || Math.abs(sy - Math.round(sy)) < 1 / 16) continue;
              if (color(screen, px, py) !== expected) wrong++;
              displayed++;
            }
          }
        }
        results.push({ scale, zoom, checked, displayed, wrong, enlarged });
      }
      await window.backgroundProbe({ ...view, x: 1900, y: 600 });
      const restored = await window.backgroundProbe(view);
      const beforeNative = await pixels(initial.native), afterNative = await pixels(restored.native);
      for (let y = 0; y < beforeNative.height; y++) for (let x = 0; x < beforeNative.width; x++) {
        if (color(beforeNative, x, y) !== color(afterNative, x, y)) throw new Error('Camera reversal changed a native world pixel.');
      }
      const beforeScreen = await pixels(initial.screen), afterScreen = await pixels(restored.screen);
      for (let y = 0; y < beforeScreen.height; y++) for (let x = 0; x < beforeScreen.width; x++) {
        const sx = (x + .5 - initial.x) / initial.pitch, sy = (y + .5 - initial.y) / initial.pitch;
        // Target growth can change GPU edge ties, not the underlying star or other display samples.
        if (Math.abs(sx - Math.round(sx)) < 1 / 16 || Math.abs(sy - Math.round(sy)) < 1 / 16) continue;
        if (color(beforeScreen, x, y) !== color(afterScreen, x, y)) throw new Error('Camera reversal changed a stable physical sample.');
      }
    }
    return results;
  }, info.project.name === 'touch');
  for (const result of results) {
    expect(result.checked, JSON.stringify(result)).toBeGreaterThan(10);
    // A .3-physical-pixel texel can fall between every display sample in this sparse sky patch.
    if (result.scale * result.zoom >= .48) expect(result.displayed, JSON.stringify(result)).toBeGreaterThan(3);
    expect(result.wrong, JSON.stringify(result)).toBe(0);
    expect(result.enlarged, JSON.stringify(result)).toBe(0);
  }
});

test('world texels survive zoom and slow panning until the final physical display sample', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Test-only deterministic renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html');
  await page.waitForFunction(() => Boolean(window.renderProbe));
  const results = await page.evaluate(async () => {
    const palette = [0x08060f, 0x221943, 0x352558, 0x6951a6, 0xa17be3, 0xd5b0ff, 0x75f6ec, 0xf5ecff, 0xffd394, 0xff799d];
    async function pixels(url: string): Promise<ImageData> {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    }
    const color = (image: ImageData, x: number, y: number): number => {
      const i = (y * image.width + x) * 4;
      return (image.data[i]! << 16) | (image.data[i + 1]! << 8) | image.data[i + 2]!;
    };
    const quantize = (c: number): number => c === 0x14102b ? 0x08060f : palette.reduce((best, candidate) => {
      const distance = (p: number): number => [16, 8, 0].reduce((sum, shift) => sum + (((c >> shift) & 255) - ((p >> shift) & 255)) ** 2, 0);
      return distance(candidate) < distance(best) ? candidate : best;
    });

    const samples = [];
    for (const scale of [1, 3]) for (const zoom of [.88, .875, .87, .65, .645, .64, .48, .3]) for (const pan of [0, .2, .6, 1.2]) {
      const probe = await window.renderProbe(zoom, pan, scale);
      const native = await pixels(probe.native), filtered = await pixels(probe.filtered), screen = await pixels(probe.screen);
      const patches: number[][] = [];
      const differences: object[] = [];
      let mismatches = 0, nativeMismatches = 0, checked = 0, sourceInk = 0;
      for (const [left, top, width, height] of [[147, -27, 26, 27], [219, -27, 26, 27], [270, 0, 24, 7]]) {
        const patch = [];
        for (let y = top!; y < top! + height!; y++) for (let x = left!; x < left! + width!; x++) {
          patch.push(color(native, x - probe.left, y + probe.top));
          if (color(native, x - probe.left, y + probe.top) === 0x001c4d) sourceInk++;
          const raw = color(native, x - probe.left, y + probe.top);
          if (left !== 147 && color(filtered, x - probe.left, y + probe.top) !== (left === 219 ? raw : quantize(raw))) nativeMismatches++;
        }
        patches.push(patch);
        const x0 = Math.ceil(probe.x + (left! - probe.left) * probe.pitch);
        const y0 = Math.ceil(probe.y + (top! + probe.top) * probe.pitch);
        const x1 = Math.floor(probe.x + (left! + width! - probe.left) * probe.pitch);
        const y1 = Math.floor(probe.y + (top! + height! + probe.top) * probe.pitch);
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          const sx = (x + .5 - probe.x) / probe.pitch, sy = (y + .5 - probe.y) / probe.pitch;
          // Only the final physical sample admits GPU texture-coordinate ties.
          if (Math.abs(sx - Math.round(sx)) < 1 / 16 || Math.abs(sy - Math.round(sy)) < 1 / 16) continue;
          if (color(screen, x, y) !== color(filtered, Math.floor(sx), Math.floor(sy))) {
            mismatches++;
            if (differences.length < 8) differences.push({ x, y, sx, sy, actual: color(screen, x, y), expected: color(filtered, Math.floor(sx), Math.floor(sy)) });
          }
          checked++;
        }
      }
      samples.push({ scale, zoom, pan, mismatches, nativeMismatches, checked, sourceInk, patches, differences, resolution: [native.width, native.height], filter: probe.filter });
    }
    return samples;
  });
  for (const result of results) {
    expect(result.filter).toEqual(result.resolution);
    expect(result.patches).toEqual(results[0]!.patches);
    expect(result.nativeMismatches).toBe(0);
    expect(result.sourceInk).toBeGreaterThan(0);
    expect(result.checked).toBeGreaterThan(40);
    expect(result.mismatches, JSON.stringify({ zoom: result.zoom, pan: result.pan, scale: result.scale, differences: result.differences })).toBe(0);
  }
});

test('parent junctions stay solid and only staged ancestor sprites change palette', async ({ page }) => {
      test.skip(Boolean(process.env.PREVIEW_URL), 'Test-only deterministic renderer fixture is not distributed.');
      await page.goto('/tests/render-fixture.html');
      await page.waitForFunction(() => Boolean(window.junctionProbe));
      const results = await page.evaluate(async () => {
        const results = [];
        for (const staged of [false, true]) for (const merges of [0, 1, 2]) for (const pan of [0, .4, 1.2]) {
          const probe = await window.junctionProbe(staged, merges, pan);
          const image = new Image(); image.src = probe.image; await image.decode();
          const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
          const ctx = canvas.getContext('2d')!; ctx.drawImage(image, 0, 0);
          const rgba = ctx.getImageData(0, 0, image.width, image.height).data;
          const pixel = (x: number, y: number): number => {
            const i = ((y + probe.top) * image.width + x - probe.left) * 4;
            return (rgba[i]! << 16) | (rgba[i + 1]! << 8) | rgba[i + 2]!;
          };
          const rows = probe.forks.map(fork => Array.from({ length: fork.end - fork.x - 7 }, (_, i) => pixel(fork.x + i + 7, fork.y + 4)));
          const patches = [232, 370].map(x => {
            const pixels = [];
            for (let y = -27; y < 0; y++) for (let dx = -13; dx < 13; dx++) pixels.push(pixel(x + dx, y));
            return pixels;
          });
          results.push({ staged, merges, pan, rows, patches, supports: probe.supports, danger: probe.danger, converted: probe.converted });
        }
        return results;
      });
      for (const result of results) {
        for (const row of result.rows) expect(row.every(color => color === 0x352558)).toBe(true);
        expect(result.supports[0]).toBe(0);
        if (!result.merges) expect(result.supports[1]).toBe(58);
        const unstaged = results.find(other => !other.staged && other.merges === result.merges && other.pan === result.pan)!;
        expect(result.patches[1]).toEqual(unstaged.patches[1]);
        if (result.staged && result.merges < 2) {
          expect(result.danger).toBe(true);
          expect(result.converted).toBe(false);
          expect(result.patches[0]).not.toEqual(unstaged.patches[0]);
          expect(result.patches[0]).toContain(0x75f6ec);
          const mapped = unstaged.patches[0]!.map(c => c === 0xa17be3 ? 0x75f6ec : c === 0xd5b0ff ? 0xf5ecff : c);
          expect(result.patches[0]).toEqual(mapped);
        }
        if (result.staged && result.merges === 2) expect(result.converted).toBe(true);
      }
});
