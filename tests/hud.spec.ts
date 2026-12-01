import { expect, test } from './browser-fixture';

test('only the credited numeric count grows, keeping its baseline through 9-to-10 and pause', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Deterministic renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.hudProbe);
  for (const scale of [1, 3]) {
    const samples = await page.evaluate(async scale => {
      const sample = async (coins: number, at: number, impactAt?: number, reduced = false, steps = 0) => {
        const result = await window.hudProbe({ coins, at, impactAt, reduced, steps, scale, health: 3, best: 999 });
        const image = new Image(); image.src = result.image; await image.decode();
        const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
        const ctx = canvas.getContext('2d')!; ctx.drawImage(image, 0, 0);
        const patch = (x: number, y: number, width: number, height: number) =>
          [...ctx.getImageData(x * scale, y * scale, width * scale, height * scale).data];
        const pixels = patch(178, 7, 70, 15), occupied: { x: number; y: number }[] = [];
        for (let i = 0; i < pixels.length; i += 4) {
          const color = (pixels[i]! << 16) | (pixels[i + 1]! << 8) | pixels[i + 2]!;
          if (color === 0xffd394 || color === 0xf5ecff) occupied.push({ x: i / 4 % (70 * scale), y: Math.floor(i / 4 / (70 * scale)) });
        }
        return { scale: result.numberScale, unchanged: result.unchanged,
          stationary: [...patch(10, 10, 144, 14), ...patch(290, 10, 180, 14)],
          pixels, left: Math.min(...occupied.map(p => p.x)), top: Math.min(...occupied.map(p => p.y)),
          right: Math.max(...occupied.map(p => p.x)), bottom: Math.max(...occupied.map(p => p.y)) };
      };
      return { peak9: await sample(9, 1, 1), peak10: await sample(10, 1, 1), settled: await sample(9, 1.25, 1),
        half: await sample(9, 1.125, 1), paused: await sample(9, 1, 1, false, 120),
        reduced: await sample(9, 1, 1, true), initial: await sample(9, 1), reset: await sample(0, 0) };
    }, scale);
    expect(samples.peak9.scale).toBe(1.2); expect(samples.peak10.scale).toBe(1.2);
    expect(samples.half.scale).toBeCloseTo(1.025); expect(samples.settled.scale).toBe(1);
    expect(samples.reduced.scale).toBe(1); expect(samples.initial.scale).toBe(1); expect(samples.reset.scale).toBe(1);
    expect(samples.paused.pixels).toEqual(samples.peak9.pixels);
    expect(samples.peak9.left).toBe(samples.settled.left);
    expect(samples.peak9.bottom).toBe(samples.settled.bottom);
    expect(samples.peak10.bottom).toBe(samples.peak9.bottom);
    expect(samples.peak9.top).toBeLessThan(samples.settled.top);
    expect(samples.peak10.right).toBeGreaterThan(samples.peak9.right);
    for (const sample of Object.values(samples)) {
      expect(sample.unchanged).toBe(true);
      expect(sample.stationary).toEqual(samples.initial.stationary);
    }
  }
});

test('last-heart phases preserve sprite detail, hit precedence, protection and action-clock lifecycle', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Deterministic renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.hudProbe);
  const result = await page.evaluate(async () => {
    const sample = async (view: Parameters<typeof window.hudProbe>[0]) => {
      const result = await window.hudProbe(view), image = new Image(); image.src = result.image; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext('2d')!; ctx.drawImage(image, 0, 0);
      const colors = (x: number, y: number, w: number, h: number) => {
        const data = ctx.getImageData(x, y, w, h).data, values = [];
        for (let i = 0; i < data.length; i += 4) values.push((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
        return values;
      };
      return { cat: colors(147, 157, 26, 27), heart: colors(40, 12, 7, 9),
        rest: colors(53, 12, 427, 9), action: result.actionTime, time: result.worldTime };
    };
    const normal = await sample({ health: 2, at: .75 });
    const on = await sample({ health: 1, at: .25 }), off = await sample({ health: 1, at: .75 });
    const hidden = await sample({ health: 1, at: .2, invulnerable: 1 });
    const protectedOn = await sample({ health: 1, at: .25, invulnerable: 1 });
    const white = await sample({ health: 1, at: .2, invulnerable: 1, hitFlash: 'white' });
    const red = await sample({ health: 1, at: .2, invulnerable: 1, hitFlash: 'red' });
    const reducedOn = await sample({ health: 1, at: .25, reduced: true, invulnerable: 1, hitFlash: 'white' });
    const reducedOff = await sample({ health: 1, at: .75, reduced: true, invulnerable: 1 });
    const paused = await sample({ health: 1, at: .25, steps: 90 });
    const idle = await sample({ health: 1, at: .25, steps: 90, paused: false });
    const reverse = await sample({ health: 1, at: .25, worldTime: -100 });
    const dead = await sample({ health: 0, at: .25, gameOver: true });
    const over = await sample({ health: 1, at: .25, gameOver: true });
    const reset = await sample({ health: 3, at: .25 });
    const source = new Image(); source.src = '/assets/octocat.png'; await source.decode();
    const sheet = document.createElement('canvas'); sheet.width = source.width; sheet.height = source.height;
    const reader = sheet.getContext('2d')!; reader.drawImage(source, 0, 0);
    const alpha = reader.getImageData(0, 0, 26, 27).data;
    const transparentChanged = on.cat.filter((color, i) => !alpha[i * 4 + 3] && color !== off.cat[i]).length;
    return { normal, on, off, hidden, protectedOn, white, red, reducedOn, reducedOff, paused, idle, reverse, dead, over, reset, transparentChanged };
  });
  const redPixels = (pixels: number[]) => pixels.filter(color => color === 0xff799d).length;
  expect(result.off.cat).toEqual(result.normal.cat);
  expect(redPixels(result.on.cat)).toBeGreaterThan(30);
  expect(redPixels(result.off.cat)).toBe(0);
  expect(new Set(result.on.cat).size).toBeGreaterThan(3);
  expect(result.transparentChanged).toBe(0);
  expect(redPixels(result.on.heart)).toBeGreaterThan(20); expect(redPixels(result.off.heart)).toBe(0);
  expect(result.on.rest).toEqual(result.off.rest);
  expect(result.hidden.cat).not.toEqual(result.on.cat);
  expect(redPixels(result.hidden.cat)).toBe(0); expect(result.protectedOn.cat).toEqual(result.on.cat);
  expect(result.white.cat.filter(color => color === 0xf5ecff).length).toBeGreaterThan(100);
  expect(redPixels(result.red.cat)).toBeGreaterThan(redPixels(result.on.cat));
  expect(result.reducedOn.cat).toEqual(result.on.cat); expect(result.reducedOff.cat).toEqual(result.on.cat);
  expect(result.reducedOff.heart).toEqual(result.on.heart);
  expect(result.paused).toEqual(result.on);
  expect(result.idle.cat).toEqual(result.off.cat); expect(result.idle.action).toBeCloseTo(1.75); expect(result.idle.time).toBe(0);
  expect(result.reverse.cat).toEqual(result.on.cat);
  for (const state of [result.dead, result.over, result.reset]) expect(state.cat).toEqual(result.normal.cat);
});

test('high score uses live personal coins, excludes demos and right-aligns short and long values', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Deterministic renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.hudProbe);
  const result = await page.evaluate(async () => {
    const sample = async (best: number, coins: number, lesson = false, health = 3, recordEligible = true) => {
      const result = await window.hudProbe({ health, at: .25, best, coins, lesson, recordEligible });
      const image = new Image(); image.src = result.image; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext('2d')!; ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(220, 12, 260, 7).data, occupied: number[] = [];
      for (let i = 0; i < pixels.length; i += 4) if (pixels[i]! > 50) occupied.push(220 + i / 4 % 260);
      return { pixels: [...pixels], left: Math.min(...occupied), right: Math.max(...occupied) };
    };
    return { saved: await sample(12, 0), live: await sample(0, 12), passed: await sample(12, 13),
      reference: await sample(13, 0), demo: await sample(12, 999, true), low: await sample(12, 0, false, 1),
      tuned: await sample(12, 999, false, 3, false),
      short: await sample(0, 0), long: await sample(Number.MAX_SAFE_INTEGER, 0) };
  });
  expect(result.live.pixels).toEqual(result.saved.pixels);
  expect(result.passed.pixels).toEqual(result.reference.pixels);
  expect(result.passed.pixels).not.toEqual(result.saved.pixels);
  expect(result.demo.pixels).toEqual(result.saved.pixels);
  expect(result.tuned.pixels).toEqual(result.saved.pixels);
  expect(result.low.pixels).toEqual(result.saved.pixels);
  for (const value of Object.values(result)) {
    // The pixel font's final "1" has a one-column right side bearing.
    expect(value.right).toBeGreaterThanOrEqual(466); expect(value.right).toBeLessThanOrEqual(467);
    expect(value.left).toBeGreaterThan(290);
  }
  expect(result.long.left).toBeLessThan(result.short.left);
});

test('maximum AI Credit totals leave clear space before the high score even at full arrival pop', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Deterministic renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.hudProbe);
  const result = await page.evaluate(async () => {
    const sample = await window.hudProbe({ health: 3, at: .25, impactAt: .25,
      coins: Number.MAX_SAFE_INTEGER, best: Number.MAX_SAFE_INTEGER });
    const image = new Image(); image.src = sample.image; await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
    const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
    const gap = context.getImageData(294, 10, 10, 12).data;
    return { scale: sample.numberScale, gap: Array.from(gap).filter((_, i) => i % 4 !== 3) };
  });
  expect(result.scale).toBe(1.2);
  expect(Math.max(...result.gap)).toBeLessThan(50);
});

test('menu high score has three right-aligned rows and a double-size gold number', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Deterministic renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.hudProbe);
  for (const best of [1, 123456, Number.MAX_SAFE_INTEGER]) {
    const rows = await page.evaluate(async best => {
      const sample = await window.hudProbe({ health: 3, at: 0, started: false, best });
      const image = new Image(); image.src = sample.image; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
      return [36, 49, 69].map((y, index) => {
        const data = context.getImageData(248, y, 220, index === 1 ? 14 : 7).data;
        const purple = [], gold = [], occupiedRows = [];
        for (let i = 0; i < data.length; i += 4) {
          const color = data[i]! << 16 | data[i + 1]! << 8 | data[i + 2]!;
          if (color === 0xa17be3) purple.push(248 + i / 4 % 220);
          if (color === 0xffd394) gold.push(248 + i / 4 % 220);
          if ([0xa17be3, 0xffd394].includes(color)) occupiedRows.push(Math.floor(i / 4 / 220));
        }
        return { purple, gold, height: Math.max(...occupiedRows) - Math.min(...occupiedRows) + 1 };
      });
    }, best);
    for (const index of [0, 2]) {
      expect(rows[index]!.purple.length).toBeGreaterThan(10);
      expect(rows[index]!.gold).toEqual([]);
      expect(Math.max(...rows[index]!.purple)).toBeLessThan(452);
      expect(rows[1]!.height).toBe(rows[index]!.height * 2);
    }
    expect(rows[1]!.gold.length).toBeGreaterThan(0);
    expect(rows[1]!.purple).toEqual([]);
    expect(Math.max(...rows[1]!.gold)).toBeLessThan(452);
    expect(Math.min(...rows[1]!.gold)).toBeGreaterThan(248);
  }
});
