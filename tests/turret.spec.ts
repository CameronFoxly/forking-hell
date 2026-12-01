import { expect, test } from './browser-fixture';

test('procedural neutral-left cannon matches the authored composition and its charge fade survives the palette pass', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Controlled renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.turretProbe);
  const results = await page.evaluate(async () => {
    const read = async (url: string, rect: number[]) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
      return context.getImageData(rect[0]!, rect[1]!, rect[2]!, rect[3]!).data;
    };
    const sheet = new Image(); sheet.src = '/assets/shooter.png'; await sheet.decode();
    const expected = (charged: boolean) => {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32;
      const context = canvas.getContext('2d')!;
      context.drawImage(sheet, charged ? 78 : 52, 0, 26, 26, 3, 3, 26, 26);
      context.drawImage(sheet, charged ? 26 : 0, 0, 26, 26, 3, 3, 26, 26);
      return context.getImageData(0, 0, 32, 32).data;
    };
    const neutral = expected(false), charged = expected(true), results = [];
    for (const charge of [0, .25, .5, .75, 1]) {
      const probe = await window.turretProbe({ angle: Math.PI, charge });
      const raw = await read(probe.authored, probe.rect), final = await read(probe.filtered, probe.rect);
      let wrong = 0, filtered = 0, changed = 0;
      for (let i = 0; i < raw.length; i++) {
        const desired = neutral[i]! + (charged[i]! - neutral[i]!) * charge;
        if (Math.abs(raw[i]! - desired) > 1) wrong++;
        if (raw[Math.floor(i / 4) * 4 + 3] && final[i] !== raw[i]) filtered++;
        if (raw[i] !== neutral[i]) changed++;
      }
      results.push({ charge, wrong, filtered, changed });
    }
    return results;
  });
  for (const result of results) {
    expect(result.wrong, JSON.stringify(result)).toBe(0);
    expect(result.filtered, JSON.stringify(result)).toBe(0);
    if (result.charge) expect(result.changed).toBeGreaterThan(30);
  }
});

test('the fixed head pivot and one-native-pixel world-up rims survive angle, zoom and physical-scale changes', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Controlled renderer fixture is not distributed.');
  test.setTimeout(60000);
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.turretProbe);
  const results = await page.evaluate(async () => {
    const read = async (url: string) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
      return { data: context.getImageData(0, 0, image.width, image.height).data, width: image.width };
    };
    const sheet = await read('/assets/shooter.png');
    const baseAlpha = (x: number, y: number) => x >= 3 && x < 29 && y >= 3 && y < 29 && sheet.data[((y - 3) * sheet.width + x - 3) * 4 + 3]! > 0;
    const results = [];
    for (const angle of [0, Math.PI / 4, Math.PI / 2, 3 * Math.PI / 4, Math.PI, -3 * Math.PI / 4, -Math.PI / 2, -Math.PI / 4]) {
      let canonical: number[] | null = null;
      for (const [zoom, scale, pan] of [[1, 1, 0], [.48, 3, 4.7]]) {
        const probe = await window.turretProbe({ angle, zoom, scale, pan });
        const raw = await read(probe.authored), screen = await read(probe.screen), final = await read(probe.filtered);
        const pixel = (x: number, y: number) => {
          if (x < 0 || x >= 32 || y < 0 || y >= 32) return [0, 0, 0, 0];
          const i = ((probe.rect[1]! + y) * raw.width + probe.rect[0]! + x) * 4;
          return [...raw.data.slice(i, i + 4)];
        };
        let baseWrong = 0, edgeWrong = 0, edges = 0, scaleWrong = 0, sampled = 0;
        const patch: number[] = [];
        for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
          const color = pixel(x, y); patch.push(...color);
          if (baseAlpha(x, y)) {
            const i = ((y - 3) * sheet.width + x - 3) * 4;
            if (color.some((value, channel) => value !== sheet.data[i + channel])) baseWrong++;
          } else if (color[3] && !baseAlpha(x, y - 1) && !baseAlpha(x, y + 1)) {
            const upper = pixel(x, y - 1)[3] === 0, lower = pixel(x, y + 1)[3] === 0;
            if (upper || lower) {
              edges++;
              const expected = upper ? [155, 125, 221] : [122, 56, 203];
              if (expected.some((value, channel) => value !== color[channel])) edgeWrong++;
            }
          }
        }
        const [left, top] = probe.screenRect, pitch = probe.pitch;
        for (let y = Math.ceil(top!); y < top! + 32 * pitch; y++) for (let x = Math.ceil(left!); x < left! + 32 * pitch; x++) {
          const localX = (x + .5 - left!) / pitch, localY = (y + .5 - top!) / pitch;
          if (localX < 0 || localX >= 32 || localY < 0 || localY >= 32 ||
            // Same final-UV edge envelope as the shared native-world regression.
            Math.abs(localX - Math.round(localX)) < 1 / 16 || Math.abs(localY - Math.round(localY)) < 1 / 16) continue;
          const sx = Math.floor(localX), sy = Math.floor(localY);
          if (!pixel(sx, sy)[3]) continue;
          const source = ((probe.rect[1]! + sy) * final.width + probe.rect[0]! + sx) * 4, output = (y * screen.width + x) * 4;
          sampled++;
          if ([0, 1, 2, 3].some(channel => screen.data[output + channel] !== final.data[source + channel])) scaleWrong++;
        }
        results.push({ angle, zoom, scale, baseWrong, edgeWrong, edges, scaleWrong, sampled,
          changed: canonical !== null && canonical.some((value, i) => value !== patch[i]) });
        canonical = patch;
      }
    }
    return results;
  });
  for (const result of results) {
    expect(result.baseWrong, JSON.stringify(result)).toBe(0);
    expect(result.edgeWrong, JSON.stringify(result)).toBe(0);
    expect(result.scaleWrong, JSON.stringify(result)).toBe(0);
    expect(result.sampled).toBeGreaterThan(100);
    expect(result.changed).toBe(false);
  }
  expect(results.reduce((sum, result) => sum + result.edges, 0)).toBeGreaterThan(100);
});

test('procedural barrel pixels determine fork eligibility at viewport edges without counting padded targets', async ({ page }) => {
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
    for (const scale of [1, 3]) for (const zoom of [.88, .3]) for (const side of ['left', 'right', 'top', 'bottom']) for (const offset of [-30, 10, 30]) {
      const probe = await window.forkViewProbe(zoom, scale, side, offset, 'shooter');
      const before = await read(probe.baseline), after = await read(probe.image);
      let changed = 0;
      for (let i = 0; i < before.length; i += 4) if (before[i] !== after[i] || before[i + 1] !== after[i + 1] || before[i + 2] !== after[i + 2]) changed++;
      results.push({ scale, zoom, side, offset, changed, visible: probe.visible, covered: probe.covered, afterPan: probe.afterPan, rendered: probe.rendered });
    }
    return results;
  });
  for (const result of results) {
    expect(result.visible, JSON.stringify(result)).toBe(result.changed > 0);
    expect(result.covered).toBe(result.visible); expect(result.afterPan).toBe(result.covered);
  }
  expect(results.some(result => !result.visible && result.rendered > 0)).toBe(true);
  expect(results.some(result => result.visible)).toBe(true);
});

test('staged coloration and inactive opacity keep the same native turret silhouette', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Controlled renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.turretProbe);
  const result = await page.evaluate(async () => {
    const sample = async (activated: boolean, opacity: number) => {
      const probe = await window.turretProbe({ angle: 3 * Math.PI / 4, charge: .75, activated, opacity });
      const image = new Image(); image.src = probe.authored; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const reader = canvas.getContext('2d')!; reader.drawImage(image, 0, 0);
      return [...reader.getImageData(probe.rect[0]!, probe.rect[1]!, 32, 32).data];
    };
    return { plain: await sample(false, 1), staged: await sample(true, 1), inactive: await sample(true, .25) };
  });
  let changed = 0;
  for (let i = 0; i < result.plain.length; i += 4) {
    expect(result.staged[i + 3]).toBe(result.plain[i + 3]);
    expect(result.inactive[i + 3]).toBe(result.plain[i + 3] ? Math.floor(255 * .25) : 0);
    if (result.plain[i] !== result.staged[i]) changed++;
  }
  expect(changed).toBeGreaterThan(100);
});

test('turret asset and shader failures reach the explicit error UI', async ({ page }) => {
  await page.route('**/assets/shooter.png', route => route.abort());
  await page.goto('/'); await expect(page.locator('#error-message')).toContainText('artwork could not load');
  await page.unroute('**/assets/shooter.png');
  await page.route('**/assets/shooter.json', async route => {
    const response = await route.fetch(), atlas = await response.json();
    atlas.frames['shooter_01 0.aseprite'].frame.w = 25;
    await route.fulfill({ json: atlas });
  });
  await page.reload(); await expect(page.locator('#error-message')).toContainText('untrimmed 26 x 26');
  await page.unroute('**/assets/shooter.json');
  await page.route('**/src/turret-shader.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('vec4 color = vec4(0.0);', 'invalid_shader_type color;') });
  });
  await page.reload(); await expect(page.locator('#error')).toBeVisible();
  await expect(page.locator('#start')).toBeDisabled(); await expect(page.locator('#error-message')).not.toBeEmpty();
});
