import { expect, test } from './browser-fixture';
import { DEFAULTS } from '../src/tuning';

test('real shader registers every authored clip and facing, preserving unmasked colors and transparent margins', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Renderer fixture is not distributed.');
  test.setTimeout(60000);
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.lightingProbe);
  const results = await page.evaluate(async () => {
    const read = async (url: string, rect?: number[]) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const reader = canvas.getContext('2d')!; reader.drawImage(image, 0, 0);
      return reader.getImageData(rect?.[0] ?? 0, rect?.[1] ?? 0, rect?.[2] ?? image.width, rect?.[3] ?? image.height).data;
    };
    const atlas = await fetch('/assets/octocat.json').then(response => response.json());
    const mask = await read('/assets/octocat-lighting.png'), sheet = await read('/assets/octocat.png');
    const results = [];
    for (const [clip, count] of [['Idle', 5], ['Walk', 5], ['Jump_Up', 4], ['JumpDown', 4], ['Land', 1]] as const) {
      for (let index = 0; index < count; index++) for (const facing of [-1, 1] as const) {
        const key = `GameSet_01 #${clip}${clip === 'Land' ? '' : ` ${index}`}.aseprite`;
        const frame = atlas.frames[key].frame;
        const near = await window.lightingProbe({ clip, index, facing, settings: { maxBrightness: 1, minBrightness: 0 } });
        const zero = await window.lightingProbe({ clip, index, facing, settings: { maxBrightness: 0, minBrightness: 0 } });
        const raw = await read(near.native, near.rect), lit = await read(near.filtered, near.rect), off = await read(zero.filtered, zero.rect);
        let litPixels = 0, wrong = 0, outside = 0;
        for (let y = 0; y < 27; y++) for (let x = 0; x < 26; x++) {
          const i = (y * 26 + x) * 4;
          const source = ((frame.y + y) * 130 + frame.x + (facing < 0 ? 25 - x : x)) * 4;
          const visible = !!sheet[source + 3], white = !!mask[source + 3] && Math.min(...mask.slice(source, source + 3)) >= 240;
          if (!visible && white) outside++;
          if (visible && white) litPixels++;
          const expected = visible && white ? [117, 246, 236] : [...raw.slice(i, i + 3)];
          for (let channel = 0; channel < 3; channel++) {
            if (Math.abs(lit[i + channel]! - expected[channel]!) > 1 || off[i + channel] !== raw[i + channel]) wrong++;
            if (visible && off[i + channel] !== sheet[source + channel]) wrong++;
          }
          if (lit[i + 3] !== raw[i + 3] || off[i + 3] !== raw[i + 3]) wrong++;
        }
        results.push({ clip, index, facing, litPixels, wrong, outside, passes: near.passes });
      }
    }
    return results;
  });
  expect(results).toHaveLength(38);
  for (const result of results) {
    expect(result.wrong, JSON.stringify(result)).toBe(0);
    expect(result.litPixels).toBeGreaterThan(0);
    expect(result.passes).toBeGreaterThan(0);
  }
  expect(results.reduce((sum, result) => sum + result.outside, 0)).toBe(6);
});

test('shader lighting fades monotonically and keeps camera, pause and reduced mode independent', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.lightingProbe);
  const result = await page.evaluate(async () => {
    const sample = async (view: Parameters<typeof window.lightingProbe>[0]) => {
      const probe = await window.lightingProbe(view), image = new Image(); image.src = probe.filtered; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const reader = canvas.getContext('2d')!; reader.drawImage(image, 0, 0);
      const [x, y, width, height] = probe.rect;
      return { pixels: [...reader.getImageData(x!, y!, width!, height!).data], distance: probe.distance, strength: probe.strength, enabled: probe.enabled };
    };
    const curve = [];
    for (const distance of [0, 16, 32, 48, 64]) curve.push(await sample({
      distance, settings: { maxBrightness: .9, minBrightness: .1, falloffDistance: 64, falloffPower: 1 },
    }));
    const unchanged = [];
    for (const view of [{ zoom: .48, scale: 3, pan: 4.7 }, { depth: 3 }, { reduced: true }, { at: 100 }]) unchanged.push(await sample({ distance: 24, ...view }));
    return { curve, reference: await sample({ distance: 24 }), unchanged,
      hidden: await sample({ invulnerable: 1, at: .2 }),
      hiddenMax: await sample({ invulnerable: 1, at: .2, settings: { minBrightness: 1, maxBrightness: 1 } }),
      power: await sample({ distance: 32, settings: { maxBrightness: .9, minBrightness: .1, falloffDistance: 64, falloffPower: 2 } }),
      near: await sample({ distance: 0 }), far: await sample({ distance: 64 }) };
  });
  expect(result.near.pixels).not.toEqual(result.far.pixels);
  for (const value of result.unchanged) expect(value).toEqual(result.reference);
  expect(result.hidden.enabled).toBe(false);
  expect(result.hiddenMax.enabled).toBe(false);
  expect(result.hiddenMax.pixels).toEqual(result.hidden.pixels);
  const all = [...result.curve, result.power];
  for (let pixel = 0; pixel < all[0]!.pixels.length; pixel++) {
    const near = result.curve[0]!.pixels[pixel]!, far = result.curve.at(-1)!.pixels[pixel]!;
    if (near === far) continue;
    for (const value of all) {
      const expected = far + (near - far) * (value.strength - .1) / .8;
      expect(Math.abs(value.pixels[pixel]! - expected)).toBeLessThanOrEqual(2);
    }
  }
  expect(result.power.strength).toBeCloseTo(.3);
});

test('final masked lighting remains above hit, low-health and powered colors at near, mid and far distances', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Renderer fixture is not distributed.');
  test.setTimeout(60000);
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.lightingProbe);
  const results = await page.evaluate(async () => {
    const read = async (url: string, rect: number[]) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const reader = canvas.getContext('2d')!; reader.drawImage(image, 0, 0);
      return [...reader.getImageData(rect[0]!, rect[1]!, rect[2]!, rect[3]!).data];
    };
    const mask = await read('/assets/octocat-lighting.png', [0, 0, 26, 27]);
    const base = await read('/assets/octocat.png', [0, 0, 26, 27]);
    const palette = [0x08060f, 0x221943, 0x352558, 0x6951a6, 0xa17be3, 0xd5b0ff, 0x75f6ec, 0xf5ecff, 0xffd394, 0xff799d];
    const quantize = (rgb: number[]) => {
      const best = palette.reduce((best, candidate) => {
        const distance = (color: number) => [16, 8, 0].reduce((sum, shift, channel) => sum + (((color >> shift) & 255) - rgb[channel]!) ** 2, 0);
        return distance(candidate) < distance(best) ? candidate : best;
      });
      return [best >> 16 & 255, best >> 8 & 255, best & 255];
    };
    const states = [
      { name: 'hit-white', feedback: true, view: { hitFlash: 'white' as const } },
      { name: 'hit-red', feedback: true, view: { hitFlash: 'red' as const } },
      { name: 'low-red', feedback: true, view: { health: 1, at: .25 } },
      { name: 'low-normal', feedback: false, view: { health: 1, at: .75 } },
      { name: 'power-purple', feedback: true, view: { powered: true, at: .25 } },
      { name: 'power-teal', feedback: true, view: { powered: true, at: .65 } },
      { name: 'power-white', feedback: true, view: { powered: true, at: 1.05 } },
      { name: 'power-reduced', feedback: true, view: { powered: true, reduced: true, at: .25 } },
      { name: 'power-reduced-later', feedback: true, view: { powered: true, reduced: true, at: 2.5 } },
    ];
    const results = [];
    for (const state of states) for (const distance of [0, 39, 78]) {
      const off = await window.lightingProbe({ ...state.view, distance, settings: { minBrightness: 0, maxBrightness: 0 } });
      const on = await window.lightingProbe({ ...state.view, distance });
      const raw = await read(off.native, off.rect), zero = await read(off.filtered, off.rect), lit = await read(on.filtered, on.rect);
      let wrong = 0, changed = 0;
      for (let i = 0; i < base.length; i += 4) {
        const visible = !!base[i + 3], white = !!mask[i + 3] && Math.min(...mask.slice(i, i + 3)) >= 240;
        const underlying = state.feedback ? quantize(raw.slice(i, i + 3)) : raw.slice(i, i + 3);
        for (let channel = 0; channel < 3; channel++) {
          if (zero[i + channel] !== underlying[channel]) wrong++;
          const expected = zero[i + channel]! + (visible && white ? ([117, 246, 236][channel]! - zero[i + channel]!) * on.strength : 0);
          if (Math.abs(lit[i + channel]! - expected) > 1) wrong++;
          if (lit[i + channel] !== zero[i + channel]) changed++;
        }
        if (lit[i + 3] !== zero[i + 3]) wrong++;
      }
      results.push({ name: state.name, distance, wrong, changed, strength: on.strength, pixels: lit });
    }
    return results;
  });
  for (const result of results) {
    expect(result.wrong, `${result.name} at ${result.distance}`).toBe(0);
    if (result.distance < 78) expect(result.changed).toBeGreaterThan(0);
    else expect(result.changed).toBe(0);
  }
  const near = (name: string) => results.find(result => result.name === name && result.distance === 0)!.pixels;
  expect(near('power-purple')).not.toEqual(near('power-teal'));
  expect(near('power-teal')).not.toEqual(near('power-white'));
  expect(near('low-red')).not.toEqual(near('low-normal'));
  expect(near('power-reduced')).toEqual(near('power-reduced-later'));
});

test('four lighting sliders apply live, validate together, export/reset and migrate complete v4 presets losslessly', async ({ page }) => {
  await page.goto('/'); await page.locator('#start').click(); await page.locator('#tuning-toggle').click();
  await page.getByText('Character lighting', { exact: true }).click();
  const read = () => page.evaluate(() => window.forkingHell.diagnostics().tuning);
  const edited = { maxBrightness: .8, minBrightness: .2, falloffDistance: 80, falloffPower: 2 };
  for (const [key, value] of Object.entries(edited)) {
    const number = page.locator(`#tune-characterLighting-${key}`);
    await number.fill(String(value)); await number.press('Tab');
    await expect(number.locator('..').locator('input[type=range]')).toHaveValue(String(value));
  }
  expect((await read()).values.characterLighting).toEqual(edited);
  await expect(page.locator('#tuning-apply')).toBeHidden();
  await page.locator('#tune-characterLighting-minBrightness').fill('.9');
  await page.locator('#tune-characterLighting-minBrightness').press('Tab');
  await expect(page.locator('#tuning-status')).toContainText('Min brightness cannot exceed');
  expect((await read()).values.characterLighting).toEqual(edited);
  const download = page.waitForEvent('download'); await page.locator('#tuning-export').click();
  const exported = await download, stream = await exported.createReadStream(), parts: Buffer[] = [];
  for await (const part of stream!) parts.push(Buffer.from(part));
  expect(exported.suggestedFilename()).toBe('forking-hell-tuning-v7.json');
  expect(JSON.parse(Buffer.concat(parts).toString())).toEqual(await read());
  const legacy: Record<string, unknown> = structuredClone(DEFAULTS); delete legacy.characterLighting; delete legacy.color;
  legacy.character = { ...DEFAULTS.character, speed: 137 };
  await page.locator('#tuning-file').setInputFiles({ name: 'v4.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'forking-hell-tuning', version: 4, values: legacy })) });
  await expect(page.locator('#tuning-status')).toContainText('Migrated version 4');
  expect((await read()).values).toEqual({ ...legacy, characterLighting: DEFAULTS.characterLighting, color: DEFAULTS.color });
  await page.locator('#tuning-reset').click();
  expect((await read()).values).toEqual(DEFAULTS);
});

test('missing or mismatched lighting assets and shader failures reach the explicit error screen', async ({ page }) => {
  await page.route('**/assets/octocat-lighting.png', route => route.abort());
  await page.goto('/'); await expect(page.locator('#error')).toBeVisible();
  await expect(page.locator('#error-message')).toContainText('artwork could not load');
  await page.unroute('**/assets/octocat-lighting.png');
  await page.route('**/assets/octocat-lighting.png', route => route.fulfill({ path: 'public/assets/hazards.png' }));
  await page.reload(); await expect(page.locator('#error-message')).toContainText('both be 130 x 135');
  await page.unroute('**/assets/octocat-lighting.png');
  await page.route('**/src/pixel.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('vec3 best;', 'invalid_shader_type best;') });
  });
  await page.reload(); await expect(page.locator('#error')).toBeVisible();
  await expect(page.locator('#start')).toBeDisabled();
  await expect(page.locator('#error-message')).not.toBeEmpty();
});
