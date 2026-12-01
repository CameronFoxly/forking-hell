import { expect, test } from './browser-fixture';

test('all authored walker frames retain registration, colors, signed timing and native pitch on living branch copies', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Controlled renderer fixture is not distributed.');
  test.setTimeout(60000);
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.walkerProbe);
  const results = await page.evaluate(async () => {
    const read = async (url: string) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    };
    const sheet = await read('/assets/walker.png'), results = [];
    for (const [time, frame] of [[0, 0], [.1, 1], [.2, 2], [.3, 3], [.4, 0], [.3, 3], [.2, 2], [.1, 1], [-.1, 3], [-.4, 0]]) {
      for (const [zoom, scale] of [[1, 1], [.48, 3]]) {
        const probe = await window.walkerProbe({ time: time!, zoom, scale });
        const raw = await read(probe.authored), filtered = await read(probe.filtered), screen = await read(probe.screen);
        const rect = probe.rects[0]!, screenRect = probe.screenRects[0]!;
        let nativeWrong = 0, paletteWrong = 0, physicalWrong = 0, checked = 0;
        for (let y = 0; y < 26; y++) for (let x = 0; x < 26; x++) {
          const source = (y * 104 + frame! * 26 + x) * 4, target = ((rect[1]! + y) * raw.width + rect[0]! + x) * 4;
          for (let channel = 0; channel < 4; channel++) {
            if (raw.data[target + channel] !== sheet.data[source + channel]) nativeWrong++;
            if (sheet.data[source + 3] && filtered.data[target + channel] !== sheet.data[source + channel]) paletteWrong++;
          }
        }
        const [left, top] = screenRect, pitch = probe.pitch;
        for (let y = Math.ceil(top!); y < top! + 26 * pitch; y++) for (let x = Math.ceil(left!); x < left! + 26 * pitch; x++) {
          const sx = (x + .5 - left!) / pitch, sy = (y + .5 - top!) / pitch;
          if (sx < 0 || sx >= 26 || sy < 0 || sy >= 26 ||
            Math.abs(sx - Math.round(sx)) < 1 / 16 || Math.abs(sy - Math.round(sy)) < 1 / 16) continue;
          const source = ((rect[1]! + Math.floor(sy)) * filtered.width + rect[0]! + Math.floor(sx)) * 4;
          const target = (y * screen.width + x) * 4;
          if ([0, 1, 2, 3].some(channel => screen.data[target + channel] !== filtered.data[source + channel])) physicalWrong++;
          checked++;
        }
        results.push({ time, frame, zoom, scale, nativeWrong, paletteWrong, physicalWrong, checked });
      }
    }
    for (const opacity of [1, .25]) for (const frame of [0, 1, 2, 3]) {
      const probe = await window.walkerProbe({ time: frame * .1, depth: 2, activated: true, opacity, period: 1.7, speed: 2.3 });
      const raw = await read(probe.authored);
      let nativeWrong = 0, changed = 0;
      for (const rect of probe.rects) for (let y = 0; y < 26; y++) for (let x = 0; x < 26; x++) {
        const source = (y * 104 + frame * 26 + x) * 4, target = ((rect[1]! + y) * raw.width + rect[0]! + x) * 4;
        const rgb = (sheet.data[source]! << 16) | (sheet.data[source + 1]! << 8) | sheet.data[source + 2]!;
        const color = rgb === 0xa88ae1 ? 0x75f6ec : rgb === 0xdbc3fb ? 0xf5ecff : rgb;
        if (raw.data[target + 3] !== (sheet.data[source + 3] ? Math.floor(255 * opacity) : 0)) nativeWrong++;
        if (opacity === 1 && [16, 8, 0].some((shift, channel) => raw.data[target + channel] !== ((color >> shift) & 255))) nativeWrong++;
        if (color !== rgb) changed++;
      }
      if (probe.rects.length !== 2 || probe.switches !== 1 || changed < 50) throw new Error('Walker copies/staging did not survive the artwork replacement.');
      results.push({ frame, opacity, nativeWrong });
    }
    const converted = await window.walkerProbe({ time: .25, depth: 1, activated: true, merges: 1 });
    if (!converted.converted || converted.rects.length || converted.authoredVisible || converted.switches) throw new Error('Converted walker left a body or stale authored mask.');
    return results;
  });
  for (const result of results) {
    expect(result.nativeWrong, JSON.stringify(result)).toBe(0);
    if ('paletteWrong' in result) {
      expect(result.paletteWrong, JSON.stringify(result)).toBe(0);
      expect(result.physicalWrong, JSON.stringify(result)).toBe(0);
      expect(result.checked).toBeGreaterThan(100);
    }
  }
});

test('walker fork coverage uses each current frame and its grounded transparent margins', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Controlled renderer fixture is not distributed.');
  test.setTimeout(60000);
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.forkViewProbe);
  const results = await page.evaluate(async () => {
    const read = async (url: string) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height).data;
    };
    const results = [];
    for (const time of [0, .1, .2, .3]) for (const [zoom, scale] of [[.88, 1], [.3, 3]]) {
      for (const side of ['left', 'right', 'top', 'bottom']) for (const offset of [-30, 10, 30]) {
        const probe = await window.forkViewProbe(zoom!, scale!, side, offset, 'patrol', time);
        const before = await read(probe.baseline), after = await read(probe.image);
        let changed = 0;
        for (let i = 0; i < before.length; i += 4) if (before[i] !== after[i] || before[i + 1] !== after[i + 1] || before[i + 2] !== after[i + 2]) changed++;
        results.push({ time, zoom, scale, side, offset, changed, visible: probe.visible, covered: probe.covered, afterPan: probe.afterPan });
      }
    }
    return results;
  });
  for (const result of results) {
    expect(result.visible, JSON.stringify(result)).toBe(result.changed > 0);
    expect(result.covered).toBe(result.visible); expect(result.afterPan).toBe(result.covered);
  }
});

test('missing walker artwork reports the existing explicit load error', async ({ page }) => {
  await page.route('**/assets/walker.png', route => route.abort());
  await page.goto('/');
  await expect(page.locator('#error-message')).toContainText('artwork could not load');
  await expect(page.locator('#start')).toBeDisabled();
});
