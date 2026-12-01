import { expect, test } from './browser-fixture';
import { correctColor, NEUTRAL_COLOR } from '../src/color';

test.beforeEach(() => test.skip(Boolean(process.env.PREVIEW_URL), 'Color authoring and renderer fixtures are development-only.'));

test('family hue transitions take the shortest arc across half-turn and near-wrap offsets', async ({ page }, info) => {
  test.setTimeout(60000);
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.monitorProbe);
  const results = await page.evaluate(async scale => {
    const module = '/src/color.ts';
    const { correctColor, HUE_BOUNDARIES, NEUTRAL_COLOR }: typeof import('../src/color') = await import(module);
    const swatches = [[0xfc3f00, 0x00bdfc], [0x32f000, 0xbe00f0], [0x0046f0, 0xf0aa00], [0xf000c8, 0x00f028]] as const;
    const result = [];
    for (const [index, { before, after }] of HUE_BOUNDARIES.entries()) {
      const [color, halfTurn] = swatches[index]!;
      const corrections = [
        NEUTRAL_COLOR,
        ...([[180, -180], [-180, 180], [170, -170], [-170, 170]] as const).map(([start, end]) =>
          ({ ...NEUTRAL_COLOR, [before]: start, [after]: end })),
        { ...NEUTRAL_COLOR, [before]: 170, [after]: -170, tealBrightness: 25, tealSaturation: -50 },
      ];
      for (const [setting, hues] of corrections.entries()) {
        const probe = await window.monitorProbe({ color, scale, enabled: false, hues });
        const image = new Image(); image.src = probe.image; await image.decode();
        const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
        const ctx = canvas.getContext('2d')!; ctx.drawImage(image, 0, 0);
        const actual = [...ctx.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data];
        const cpu = correctColor(color, hues), expected = setting === 0 ? color : setting < 5 ? halfTurn : cpu;
        result.push({ before, after, setting, color, cpu, expected, actual,
          wanted: [expected >> 16 & 255, expected >> 8 & 255, expected & 255, 255] });
      }
    }
    return result;
  }, info.project.name === 'touch' ? 3 : 1);
  for (const result of results) {
    expect(result.cpu, `${result.before}/${result.after}, setting ${result.setting}`).toBe(result.expected);
    expect(Math.max(...result.wanted.map((value, i) => Math.abs(value - result.actual[i]!))), JSON.stringify(result)).toBeLessThanOrEqual(1);
  }
  await info.attach('hue-wrap-evidence.json', { body: Buffer.from(JSON.stringify(results, null, 2)), contentType: 'application/json' });
});

test('final hue pass maps every composed pixel once, including protected materials and CRT toggles', async ({ page }, info) => {
  test.setTimeout(120000);
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.hudProbe);
  const results = await page.evaluate(async scale => {
    const module = '/src/color.ts';
    const { correctColor, NEUTRAL_COLOR, HUE_FAMILIES, HUE_BOUNDARIES }: typeof import('../src/color') = await import(module);
    const all = { purple: 88, teal: -42.5, red: 37, gold: 110, tealBrightness: -18.5, tealSaturation: 26.5 };
    const modes: Parameters<typeof window.hudProbe>[0][] = [
      { health: 3, at: 1, content: true, coins: 123 },
      { health: 3, at: 1, content: true, coins: 123, crt: true, glow: true },
      { health: 1, at: .25, powered: true, crt: true, glow: true, reduced: true },
      { health: 3, at: 1, best: 123456, started: false },
      { health: 3, at: 1, lesson: true, content: true, crt: true },
      { health: 1, at: .25, hitFlash: 'white', invulnerable: 1 },
    ];
    const pixels = async (uri: string) => {
      const image = new Image(); image.src = uri; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext('2d')!; ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    };
    const result = [];
    for (const [mode, view] of modes.entries()) {
      const sample = (hues = NEUTRAL_COLOR) => window.hudProbe({ ...view, scale, hues });
      const original = await sample(), before = await pixels(original.image);
      const corrections = mode === 0 ? [...HUE_FAMILIES.map(family => ({ ...NEUTRAL_COLOR, [family]: all[family] })),
        ...HUE_BOUNDARIES.map(({ before, after }) => ({ ...NEUTRAL_COLOR, [before]: 170, [after]: -170 })),
        { ...NEUTRAL_COLOR, tealBrightness: 25 }, { ...NEUTRAL_COLOR, tealBrightness: -25 },
        { ...NEUTRAL_COLOR, tealSaturation: 50 }, { ...NEUTRAL_COLOR, tealSaturation: -50 }, all] : [all];
      let adjusted = '', changed = 0, wrong = 0, worst = 0;
      for (const correction of corrections) {
        adjusted = (await sample(correction)).image;
        const after = await pixels(adjusted);
        for (let i = 0; i < before.length; i += 4) {
          const color = before[i]! << 16 | before[i + 1]! << 8 | before[i + 2]!;
          const expected = correctColor(color, correction), wanted = [expected >> 16 & 255, expected >> 8 & 255, expected & 255, before[i + 3]!];
          const error = Math.max(...wanted.map((value, channel) => Math.abs(value - after[i + channel]!)));
          if (error > 1) wrong++;
          worst = Math.max(worst, error);
          if (after[i] !== before[i] || after[i + 1] !== before[i + 1] || after[i + 2] !== before[i + 2]) changed++;
        }
      }
      const reset = await pixels((await sample()).image);
      result.push({ mode, changed, wrong, worst, reset: reset.every((value, i) => value === before[i]),
        neutral: original.image, adjusted });
    }
    return result;
  }, info.project.name === 'touch' ? 3 : 1);
  for (const result of results) {
    expect(result.wrong, `mode ${result.mode}; largest error ${result.worst}`).toBe(0);
    expect(result.changed).toBeGreaterThan(100); expect(result.reset).toBe(true);
    if ([0, 1, 3, 4].includes(result.mode)) for (const kind of ['neutral', 'adjusted'] as const) {
      await info.attach(`hues-composition-${result.mode}-${kind}.png`, {
        body: Buffer.from(result[kind].split(',')[1]!, 'base64'), contentType: 'image/png',
      });
    }
  }
  await info.attach('hue-pixel-evidence.json', {
    body: Buffer.from(JSON.stringify(results.map(({ mode, changed, wrong, worst, reset }) => ({ mode, changed, wrong, worst, reset })), null, 2)),
    contentType: 'application/json',
  });
});

test('live color controls cover DOM and all modes, round-trip/reset and retain run isolation', async ({ page }, info) => {
  test.setTimeout(90000);
  await page.addInitScript(() => localStorage.setItem('forking-hell:v1', JSON.stringify({ bestCoins: 123456, soundtrackEnabled: false })));
  await page.goto('/'); await expect(page.locator('#start')).toBeEnabled();
  await page.mouse.move(0, 0);
  await page.screenshot({ path: info.outputPath('hues-menu-neutral.png') });
  await page.locator('#tuning-toggle').click();
  await page.getByText('Color correction', { exact: true }).click();
  const colors = () => page.evaluate(() => {
    const selectors = ['body', '.brand p', '#start', '#pause-panel', '#pause-panel p', '.settings', '#coins-total',
      '#tutorial-replay', '#tutorial-next', '[data-control="jump"]', '#key-diagram', '.keycap', '#tuning-panel', '#tuning-status'];
    const touch = document.getElementById('touch-controls')!, display = touch.style.display;
    // WebKit can cache inherited variables beneath display:none until revealed.
    touch.style.display = 'block';
    try {
      return selectors.map(selector => {
        const style = getComputedStyle(document.querySelector(selector)!);
        return [style.color, style.backgroundColor, style.borderTopColor].map(color => color.match(/[\d.]+/g)!.map(Number));
      });
    } finally { touch.style.display = display; }
  });
  const before = await colors(), hues = { purple: 43.5, teal: -42.5, red: 37, gold: 75.5, tealBrightness: -18.5, tealSaturation: -26.5 };
  for (const [key, value] of Object.entries(hues)) {
    const number = page.locator(`#tune-color-${key}`), range = number.locator('..').locator('input[type=range]');
    await expect(range).toHaveAttribute('step', '0.5');
    await range.evaluate((element, value) => {
      const input = element as HTMLInputElement; input.value = String(value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
    await expect(number).toHaveValue(String(value));
  }
  const expected = before.map(element => element.map(([r = 0, g = 0, b = 0, ...alpha]) => {
    const color = correctColor(r << 16 | g << 8 | b, hues);
    return [color >> 16 & 255, color >> 8 & 255, color & 255, ...alpha];
  }));
  expect(await colors()).toEqual(expected);
  await page.locator('#tune-color-teal').evaluate(element => element.closest('.tuning-field')!.scrollIntoView({ block: 'start' }));
  await page.screenshot({ path: info.outputPath('teal-controls.png') });
  expect(await page.evaluate(() => window.forkingHell.diagnostics().tuning.values.color)).toEqual(hues);
  await expect(page.locator('#tuning-apply')).toBeHidden();
  await page.locator('#tune-color-red').fill('181'); await page.locator('#tune-color-red').press('Tab');
  await expect(page.locator('#tuning-status')).toContainText('must be a finite number');
  const errorColor = correctColor(0xff799d, hues);
  await expect(page.locator('#tuning-status')).toHaveCSS('color', `rgb(${errorColor >> 16 & 255}, ${errorColor >> 8 & 255}, ${errorColor & 255})`);
  const download = page.waitForEvent('download'); await page.locator('#tuning-export').click();
  const exported = await download, stream = await exported.createReadStream(), parts: Buffer[] = [];
  for await (const part of stream!) parts.push(Buffer.from(part));
  const preset = Buffer.concat(parts);
  expect(JSON.parse(preset.toString()).values.color).toEqual(hues);
  expect(exported.suggestedFilename()).toBe('forking-hell-tuning-v7.json');
  await page.locator('#tuning-reset').click(); expect(await colors()).toEqual(before);
  const legacy = JSON.parse(preset.toString());
  legacy.version = 6; delete legacy.values.color.tealBrightness; delete legacy.values.color.tealSaturation;
  await page.locator('#tuning-file').setInputFiles({ name: 'v6.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacy)) });
  await expect(page.locator('#tuning-status')).toContainText('Migrated version 6');
  expect(await page.evaluate(() => window.forkingHell.diagnostics().tuning.values.color)).toEqual({ ...hues, tealBrightness: 0, tealSaturation: 0 });
  await page.locator('#tuning-file').setInputFiles({ name: 'colors.json', mimeType: 'application/json', buffer: preset });
  await expect.poll(colors).toEqual(expected);
  await page.locator('#tuning-close').click(); await page.mouse.move(0, 0);
  await page.screenshot({ path: info.outputPath('hues-menu-adjusted.png') });
  await page.locator('#tutorial-start').click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'tutorial');
  for (let n = 1; n < 6; n++) {
    await expect(page.locator('#tutorial-next')).toHaveAttribute('aria-disabled', 'false');
    await page.locator('#tutorial-next').click();
  }
  await expect(page.locator('#tutorial-next')).toHaveAttribute('aria-disabled', 'false');
  await page.mouse.move(0, 0);
  await page.screenshot({ path: info.outputPath('hues-tutorial-adjusted.png') });
  expect(await colors()).toEqual(expected);
  await page.locator('#tutorial-pause').click();
  await expect(page.locator('#pause-panel')).toBeVisible();
  await page.screenshot({ path: info.outputPath('hues-pause-adjusted.png') });
  await page.locator('#main-menu').click(); await page.locator('#start').click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  expect(await page.evaluate(() => window.forkingHell.diagnostics().recordEligible)).toBe(false);
  await page.screenshot({ path: info.outputPath('hues-game-adjusted.png') });
  await page.locator('#pause').click(); await page.locator('#reduced').check();
  await page.locator('#resume').click();
  await page.screenshot({ path: info.outputPath('hues-reduced-adjusted.png') });
  await page.locator('#tuning-toggle').click(); await page.locator('#tuning-reset').click();
  await page.locator('#tuning-close').click();
  expect(await page.evaluate(() => window.forkingHell.diagnostics().tuning.values.color)).toEqual(NEUTRAL_COLOR);
  expect(await page.evaluate(() => window.forkingHell.diagnostics().recordEligible)).toBe(false);
  await page.locator('#pause').click(); await page.locator('#restart').click();
  await expect.poll(() => page.evaluate(() => window.forkingHell.diagnostics().recordEligible)).toBe(true);
  if (info.project.name === 'touch') {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#pause').click(); await page.locator('#main-menu').click();
    await page.locator('#tuning-toggle').click();
    await page.locator('#tuning-file').setInputFiles({ name: 'colors.json', mimeType: 'application/json', buffer: preset });
    await expect.poll(() => page.evaluate(() => window.forkingHell.diagnostics().tuning.values.color)).toEqual(hues);
    await page.locator('#tune-color-teal').evaluate(element => element.closest('.tuning-field')!.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: info.outputPath('hues-portrait-editor.png') });
    await page.locator('#tuning-close').click(); await page.mouse.move(0, 0);
    await page.screenshot({ path: info.outputPath('hues-portrait-menu-adjusted.png') });
    await page.locator('#start').click(); await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
    await page.screenshot({ path: info.outputPath('hues-portrait-game-adjusted.png') });
    await page.locator('#pause').click();
    await page.screenshot({ path: info.outputPath('hues-portrait-pause-adjusted.png') });
  }
});
