import { expect, test } from './browser-fixture';

test('all world coin frames retain authored RGBA, native registration and pitch without added shimmer', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Controlled renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.coinArtProbe);
  const results = await page.evaluate(async () => {
    const read = async (url: string) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    };
    const sheet = await read('/assets/coin.png'), results = [];
    for (let frame = 0; frame < 5; frame++) for (const [zoom, scale, kind] of [[1, 1, 'path'], [.6, 3, 'path'], [1.25, 3, 'drop']] as const) {
      const view = { time: ((frame + .5) / 5 - 1) * Math.PI / 4, zoom, scale, kind, reenter: true };
      const probe = await window.coinArtProbe(view);
      const authored = await read(probe.authored), filtered = await read(probe.filtered), screen = await read(probe.screen);
      const background = await read((await window.coinArtProbe({ ...view, visible: false })).filtered);
      const legacyGlint = await read((await window.coinArtProbe({ ...view, actionTime: Math.PI / 6, shimmer: 1 })).filtered);
      const [left, top] = probe.rect;
      let nativeWrong = 0, paletteWrong = 0, physicalWrong = 0, outsideChanged = 0, shimmerChanged = 0, checked = 0;
      for (let y = -2; y < 14; y++) for (let x = -2; x < 12; x++) {
        const source = (y * 50 + frame * 10 + x) * 4, target = ((top! + y) * filtered.width + left! + x) * 4;
        const inside = x >= 0 && x < 10 && y >= 0 && y < 12;
        if (inside && [0, 1, 2, 3].some(channel => authored.data[target + channel] !== sheet.data[source + channel])) nativeWrong++;
        if (inside && sheet.data[source + 3]) {
          if ([0, 1, 2].some(channel => filtered.data[target + channel] !== sheet.data[source + channel])) paletteWrong++;
        } else if ([0, 1, 2, 3].some(channel => filtered.data[target + channel] !== background.data[target + channel])) outsideChanged++;
        if ([0, 1, 2, 3].some(channel => filtered.data[target + channel] !== legacyGlint.data[target + channel])) shimmerChanged++;
      }
      const [sx, sy] = probe.screenRect, pitch = probe.pitch;
      for (let y = Math.ceil(sy!); y < sy! + 12 * pitch; y++) for (let x = Math.ceil(sx!); x < sx! + 10 * pitch; x++) {
        const u = (x + .5 - sx!) / pitch, v = (y + .5 - sy!) / pitch;
        if (u < 0 || u >= 10 || v < 0 || v >= 12 || Math.abs(u - Math.round(u)) < 1 / 16 || Math.abs(v - Math.round(v)) < 1 / 16) continue;
        const source = ((top! + Math.floor(v)) * filtered.width + left! + Math.floor(u)) * 4, target = (y * screen.width + x) * 4;
        if ([0, 1, 2, 3].some(channel => filtered.data[source + channel] !== screen.data[target + channel])) physicalWrong++;
        checked++;
      }
      results.push({ frame, actual: probe.frame, zoom, scale, kind, nativeWrong, paletteWrong, physicalWrong, outsideChanged, shimmerChanged,
        unchanged: probe.unchanged, nativeScales: probe.pixelScales.every(value => value === 1), checked });
    }
    return results;
  });
  for (const result of results) {
    expect(result.actual).toBe(result.frame);
    for (const key of ['nativeWrong', 'paletteWrong', 'physicalWrong', 'outsideChanged', 'shimmerChanged'] as const) expect(result[key], JSON.stringify(result)).toBe(0);
    expect(result.nativeScales).toBe(true); expect(result.unchanged).toBe(true); expect(result.checked).toBeGreaterThan(100);
  }
});

test('HUD uses static native art and flights use native rotation; reduced effects hold the first world frame', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Controlled renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.coinArtProbe);
  const results = await page.evaluate(async () => {
    const read = async (url: string) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    };
    const icon = await read('/assets/coin-static.png'), strip = await read('/assets/coin.png'), results = [];
    for (const time of [-.6, 0, .4]) for (const [zoom, scale] of [[1, 1], [.6, 3], [1.25, 3]] as const) {
      const probe = await window.coinArtProbe({ time, zoom, scale, flightAge: .15 });
      const screen = await read(probe.screen);
      for (const [kind, rect] of [['hud', probe.hudRect], ['flight', probe.flightRect!]] as const) {
        const source = kind === 'hud' ? icon : strip;
        const offset = kind === 'hud' ? 0 : probe.flightFrame! * 10;
        let wrong = 0, checked = 0, opaque = 0;
        const [left, top] = rect;
        for (let y = 0; y < 12; y++) for (let x = 0; x < 10; x++) {
          const at = (y * source.width + offset + x) * 4;
          if (!source.data[at + 3]) continue;
          opaque++;
          const target = (Math.floor(top! + (y + .5) * scale) * screen.width + Math.floor(left! + (x + .5) * scale)) * 4;
          if ([0, 1, 2, 3].some(channel => screen.data[target + channel] !== source.data[at + channel])) wrong++;
          checked++;
        }
        results.push({ kind, time, zoom, scale, wrong, checked, opaque });
      }
    }
    const a = await window.coinArtProbe({ time: 0, reduced: true, kind: 'drop' });
    const b = await window.coinArtProbe({ time: .4, actionTime: 9, shimmer: 1, reduced: true, kind: 'drop' });
    return { results, reducedHeld: a.authored === b.authored && a.frame === 0 && b.frame === 0 };
  });
  for (const result of results.results) {
    expect(result.wrong, JSON.stringify(result)).toBe(0);
    expect(result.checked).toBe(result.opaque);
    expect(result.opaque).toBeGreaterThan(20);
  }
  expect(results.reducedHeld).toBe(true);
});

test('missing or malformed coin artwork uses the explicit game error screen', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Asset interception requires the controlled development entry.');
  await page.route('**/assets/coin.png', route => route.abort());
  await page.goto('/'); await expect(page.locator('#error-message')).toContainText('artwork could not load');
  await page.unroute('**/assets/coin.png');
  await page.route('**/assets/coin-static.png', async route => {
    const response = await page.request.get('/assets/coin.png');
    await route.fulfill({ contentType: 'image/png', body: await response.body() });
  });
  await page.reload(); await expect(page.locator('#error-message')).toContainText('coin-static artwork must be a 10 x 12 image');
});

test('authored world, HUD and flight pixels still receive the common color correction', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Controlled renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.coinArtProbe);
  const results = await page.evaluate(async () => {
    const module = '/src/color.ts';
    const { NEUTRAL_COLOR, correctColor }: typeof import('../src/color') = await import(module);
    const read = async (url: string) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    };
    const view = { time: .05, flightAge: .15 }, hues = { ...NEUTRAL_COLOR, gold: 90 };
    const baseline = await window.coinArtProbe(view), before = await read(baseline.screen);
    const after = await read((await window.coinArtProbe({ ...view, hues })).screen);
    const results = [];
    for (const [kind, rect] of [['world', baseline.screenRect], ['hud', baseline.hudRect], ['flight', baseline.flightRect!]] as const) {
      const source = await read(kind === 'hud' ? '/assets/coin-static.png' : '/assets/coin.png');
      const offset = kind === 'flight' ? baseline.flightFrame! * 10 : 0;
      let changed = 0, wrong = 0, whiteChanged = 0;
      for (let y = 0; y < 12; y++) for (let x = 0; x < 10; x++) {
        const from = (y * source.width + offset + x) * 4;
        if (!source.data[from + 3]) continue;
        const at = (Math.floor(rect[1]! + y + .5) * before.width + Math.floor(rect[0]! + x + .5)) * 4;
        const color = before.data[at]! << 16 | before.data[at + 1]! << 8 | before.data[at + 2]!;
        const expected = correctColor(color, hues), wanted = [expected >> 16 & 255, expected >> 8 & 255, expected & 255];
        if (wanted.some((value, channel) => Math.abs(value - after.data[at + channel]!) > 1)) wrong++;
        if (wanted.some((value, channel) => value !== before.data[at + channel])) changed++;
        if (color === 0xffffff && wanted.some((value, channel) => value !== after.data[at + channel])) whiteChanged++;
      }
      results.push({ kind, changed, wrong, whiteChanged });
    }
    return { results, reset: (await window.coinArtProbe(view)).screen === baseline.screen };
  });
  for (const result of results.results) {
    expect(result.changed).toBeGreaterThan(20);
    expect(result.wrong, result.kind).toBe(0);
    expect(result.whiteChanged, result.kind).toBe(0);
  }
  expect(results.reset).toBe(true);
});
