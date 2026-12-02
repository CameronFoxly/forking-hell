import { expect, test } from './browser-fixture';
import { monitorPoint } from '../src/crt-math';
import { writeFileSync } from 'node:fs';

type Frame = { state?: string; seed: number; time: number; count: number;
  poses: ReturnType<Window['forkingHell']['coinCollection']>['rendered']; hashes: number[] };
declare global { interface Window { coinEntryFrames: Frame[]; coinEntryDone: boolean } }

for (const reduced of [false, true]) test(`Start retains visible coin pixels and poses, reduced effects ${reduced}`, async ({ page, isMobile }, info) => {
  await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
  await page.addInitScript(() => {
    let seed = 0x1234;
    const original = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = function<T extends ArrayBufferView>(array: T): T {
      if (array instanceof Uint32Array && array.length === 1) { array[0] = seed++; return array; }
      original(array); return array;
    };
  });
  const methods = isMobile ? ['touch'] : ['keyboard', 'pointer'];
  for (const method of methods) {
    await page.goto('/'); await expect(page.locator('#start')).toBeEnabled();
    const baseline = await page.evaluate(() => ({ coins: window.forkingHell.coinCollection(), view: window.forkingHell.diagnostics() }));
    const visible = baseline.coins.rendered.filter(coin => coin.x > 205 && coin.x < 455 && coin.y > 140 && coin.y < 190);
    expect(visible.length).toBeGreaterThan(0);
    const { view } = baseline, pitch = view.worldPixelPitch;
    const rectangles = visible.map(coin => {
      const point = view.crtActive && view.crtUniforms
        ? monitorPoint(coin.x / 480, 1 - coin.y / 270, view.crtUniforms.curvature, view.crtUniforms.hud, false)
        : [coin.x / 480, 1 - coin.y / 270];
      return { x: Math.floor(point[0]! * view.outputResolution[0]! - pitch * 8),
        y: Math.floor(point[1]! * view.outputResolution[1]! - pitch * 10),
        w: Math.ceil(pitch * 16), h: Math.ceil(pitch * 20) };
    });
    await page.evaluate(({ ids, rectangles }) => {
      window.coinEntryFrames = []; window.coinEntryDone = false;
      let settled = 0;
      const sample = () => {
        const state = window.forkingHell.snapshot(), coins = window.forkingHell.coinCollection();
        const canvas = document.querySelector('canvas')!, gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')!;
        const hashes = rectangles.map(({ x, y, w, h }) => {
          const pixels = new Uint8Array(w * h * 4); gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          let hash = 2166136261;
          for (const value of pixels) hash = Math.imul(hash ^ value, 16777619) >>> 0;
          return hash;
        });
        window.coinEntryFrames.push({ state: document.body.dataset.state, seed: state.seed, time: state.time,
          count: coins.count, poses: coins.rendered.filter(coin => ids.includes(coin.id)), hashes });
        if (document.body.dataset.state === 'playing') settled++;
        if (settled >= 6) window.coinEntryDone = true;
        else requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    }, { ids: visible.map(coin => coin.id), rectangles });
    await page.waitForFunction(() => window.coinEntryFrames.length >= 2);
    await page.screenshot({ path: info.outputPath(`${method}-before.png`) });
    if (method === 'touch') await page.locator('#start').tap();
    else if (method === 'keyboard') { await page.locator('#start').focus(); await page.keyboard.press('Enter'); }
    else await page.locator('#start').click();
    await page.waitForFunction(() => window.coinEntryDone);
    const frames = await page.evaluate(() => window.coinEntryFrames);
    writeFileSync(info.outputPath(`${method}-frames.json`), JSON.stringify(frames, null, 2));
    await page.screenshot({ path: info.outputPath(`${method}-after.png`) });
    expect(frames.some(frame => frame.state === 'playing')).toBe(true);
    if (!reduced) expect(frames.some(frame => frame.state === 'entering')).toBe(true);
    for (const frame of frames) {
      expect(frame.seed).toBe(frames[0]!.seed);
      expect(frame.time).toBe(0); expect(frame.count).toBe(0);
      expect(frame.poses).toEqual(frames[0]!.poses);
      expect(frame.hashes, `${method} ${frame.state}`).toEqual(frames[0]!.hashes);
    }
    await page.keyboard.down('KeyD'); await page.waitForTimeout(140); await page.keyboard.up('KeyD');
    expect(await page.evaluate(() => window.forkingHell.snapshot().time)).toBeGreaterThan(0);
    await page.locator('#pause').click(); await page.locator('#main-menu').click();
    await expect(page.locator('#start')).toBeEnabled();
    expect(await page.evaluate(() => window.forkingHell.snapshot().seed)).not.toBe(frames[0]!.seed);
  }
});
