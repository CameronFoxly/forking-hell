import { expect, test } from './browser-fixture';

test('powered palette overrides the last-heart character warning, freezes on pause and has a steady reduced-effects mode', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Deterministic renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.hudProbe);
  const result = await page.evaluate(async () => {
    const sample = async (at: number, powered = true, reduced = false, steps = 0) => {
      const state = await window.hudProbe({ health: 1, at, powered, reduced, steps });
      const image = new Image(); image.src = state.image; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const reader = canvas.getContext('2d')!; reader.drawImage(image, 0, 0);
      const colors = (x: number, y: number, w: number, h: number) => {
        const rgba = reader.getImageData(x, y, w, h).data, out = [];
        for (let n = 0; n < rgba.length; n += 4) out.push((rgba[n]! << 16) | (rgba[n + 1]! << 8) | rgba[n + 2]!);
        return out;
      };
      return { cat: colors(147, 157, 26, 27), timer: colors(10, 36, 104, 22), hud: colors(53, 12, 427, 9) };
    };
    return {
      purple: await sample(.25), teal: await sample(.25 + 1 / 12), white: await sample(.25 + 2 / 12), paused: await sample(.25, true, false, 120),
      beforeFirst: await sample(1 / 12 - 1e-6), first: await sample(1 / 12),
      beforeSecond: await sample(2 / 12 - 1e-6), second: await sample(2 / 12), repeated: await sample(3 / 12),
      reducedA: await sample(.25, true, true), reducedB: await sample(1.05, true, true),
      expired: await sample(5.25), warning: await sample(.25, false), normal: await sample(.75, false),
    };
  });
  expect(result.purple.cat).not.toEqual(result.teal.cat);
  expect(result.beforeFirst.cat).toEqual(result.purple.cat);
  expect(result.first.cat).toEqual(result.teal.cat);
  expect(result.beforeSecond.cat).toEqual(result.teal.cat);
  expect(result.second.cat).toEqual(result.white.cat);
  expect(result.repeated.cat).toEqual(result.purple.cat);
  expect(result.teal.cat).not.toEqual(result.white.cat);
  expect(result.white.cat.filter(color => color === 0xf5ecff).length).toBeGreaterThan(100);
  expect(result.purple.cat).not.toEqual(result.warning.cat);
  expect(result.expired.cat).toEqual(result.warning.cat);
  expect(result.reducedA.cat).toEqual(result.reducedB.cat);
  expect(result.paused).toEqual(result.purple);
  for (const phase of [result.teal, result.white, result.expired]) expect(phase.hud).toEqual(result.purple.hud);
  const cyan = (pixels: number[]) => pixels.filter(color => color === 0x75f6ec).length;
  expect(cyan(result.purple.timer)).toBeGreaterThan(cyan(result.white.timer));
  expect(result.expired.timer).toEqual(result.warning.timer);
});

  test('a physical heart immediately clears the last-heart tint and lights the second HUD heart', async ({ page }) => {
    test.skip(Boolean(process.env.PREVIEW_URL), 'Deterministic renderer fixture is not distributed.');
    await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => !!window.hudProbe);
    const result = await page.evaluate(async () => {
      const sample = async (health: number, heal = false) => {
        const state = await window.hudProbe({ health, heal, at: .25 });
        const image = new Image(); image.src = state.image; await image.decode();
        const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
        const reader = canvas.getContext('2d')!; reader.drawImage(image, 0, 0);
        return { health: state.health, face: [...reader.getImageData(147, 157, 26, 12).data],
          heart: [...reader.getImageData(53, 12, 7, 9).data] };
      };
      return { before: await sample(1), healed: await sample(1, true), normal: await sample(2) };
    });
    expect(result.healed).toEqual(result.normal);
    expect(result.before.face).not.toEqual(result.healed.face);
    expect(result.before.heart).not.toEqual(result.healed.heart);
  });

  test('real pickup supports enabling music mid-boost, muting, menu exit, tutorial and a clean new run', async ({ page }) => {
    test.setTimeout(60000);
    await page.addInitScript(() => {
      localStorage.setItem('forking-hell:v1', JSON.stringify({ soundtrackEnabled: false }));
      Object.defineProperty(crypto, 'getRandomValues', { value: (array: Uint32Array) => { array[0] = 11; return array; } });
      window.musicProbe = { sources: [], effects: 0 };
      const create = AudioContext.prototype.createBufferSource;
      AudioContext.prototype.createBufferSource = function () {
        const node = create.call(this), record = { node, active: false, offset: 0 };
        window.musicProbe.sources.push(record);
        const start = node.start.bind(node), disconnect = node.disconnect.bind(node);
        node.start = (when, offset, duration) => { record.active = true; record.offset = offset ?? 0; start(when, offset, duration); };
        node.disconnect = () => { record.active = false; disconnect(); };
        return node;
      };
    });
    const active = () => page.evaluate(() => window.musicProbe.sources.filter(source => source.active).map(source => source.node.buffer!.duration));
    await page.goto('/'); await page.locator('#start').click();
    await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
    await page.keyboard.down('KeyD');
    await page.waitForFunction(() => {
      if (window.forkingHell.snapshot().copilotRemaining <= 0) return false;
      document.getElementById('pause')!.click();
      return true;
    });
    await page.keyboard.up('KeyD');
    const held = await page.evaluate(() => window.forkingHell.snapshot());
    expect(held.copilotRemaining).toBeGreaterThan(0);
    expect(await active()).toEqual([]);
    await page.locator('#music').check(); await page.waitForTimeout(100);
    expect(await page.evaluate(() => window.forkingHell.snapshot())).toEqual(held);
    expect(await active()).toEqual([]);
    const playing = await page.evaluate(async () => {
      document.getElementById('resume')!.click();
      const start = performance.now();
      while (!window.musicProbe.sources.some(source => source.active)) {
        if (performance.now() - start > 15000) throw new Error('Music did not start.');
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      document.getElementById('pause')!.click();
      return { duration: window.musicProbe.sources.at(-1)!.node.buffer!.duration, state: window.forkingHell.snapshot() };
    });
    expect(playing.duration).toBeCloseTo(32 * 4 * 60 / 224, 3);
    expect(playing.state.x).toBe(held.x);
    expect(playing.state.copilotRemaining).toBeGreaterThan(0);
    await page.locator('#music').uncheck();
    const muted = await page.evaluate(async () => {
      document.getElementById('resume')!.click();
      await new Promise(resolve => requestAnimationFrame(resolve));
      const active = window.musicProbe.sources.filter(source => source.active).length;
      document.getElementById('pause')!.click();
      return active;
    });
    expect(muted).toBe(0);
    await page.locator('#music').check();
    const remaining = await page.evaluate(() => window.forkingHell.snapshot().copilotRemaining);
    expect(remaining).toBeGreaterThan(0);
    await page.locator('#main-menu').click();
    expect(await active()).toEqual([]);
    expect(await page.evaluate(() => window.forkingHell.snapshot().copilotRemaining)).toBe(0);
    await page.locator('#tutorial-start').click();
    await expect(page.locator('body')).toHaveAttribute('data-state', 'tutorial');
    expect(await active()).toEqual([]);
    expect(await page.evaluate(() => window.forkingHell.collectibles().pickups)).toEqual([]);
    await page.locator('#tutorial-pause').click(); await page.locator('#main-menu').click(); await page.locator('#start').click();
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => window.forkingHell.snapshot())).toMatchObject({ x: 64, health: 3, copilotRemaining: 0, depth: 0, coinCount: 0 });
  });
