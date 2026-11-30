import { expect, test } from './browser-fixture';

for (const reducedMotion of [false, true]) test(`real hits show ordered silhouettes then blink, reduced effects ${reducedMotion}`, async ({ page }) => {
  await page.addInitScript(reducedMotion => {
    localStorage.setItem('forking-hell:v1', JSON.stringify({ reducedMotion, sound: true, bestCoins: 0 }));
    Object.defineProperty(crypto, 'getRandomValues', { value: (array: Uint32Array) => { array[0] = 42; return array; } });
  }, reducedMotion);
  await page.goto('/'); await page.locator('#start').click();
  const observation = page.evaluate(() => new Promise<{
    phase: 'white' | 'red' | null; white: number; red: number; area: number; health: number;
  }[]>(resolve => {
    const frames: { phase: 'white' | 'red' | null; white: number; red: number; area: number; health: number }[] = [];
    const sample = (): void => {
      const state = window.forkingHell.snapshot();
      if (state.health === 2) {
        const { cameraOrigin, zoom, physicalPixelScale: scale } = window.forkingHell.diagnostics();
        const x = cameraOrigin[0]! + Math.round(state.x) * zoom, y = cameraOrigin[1]! - Math.round(state.y) * zoom;
        const left = Math.floor((x - 13 * zoom) * scale), bottom = Math.ceil(y * scale);
        const width = Math.ceil(26 * zoom * scale), height = Math.ceil(27 * zoom * scale);
        const canvas = document.querySelector('canvas')!, gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')!;
        const pixels = new Uint8Array(width * height * 4);
        gl.readPixels(left, canvas.height - bottom, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        let white = 0, red = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          const r = pixels[i]!, g = pixels[i + 1]!, b = pixels[i + 2]!;
          if (r > 205 && g > 195 && b > 210) white++;
          if (r > 185 && g < 180 && b < 200) red++;
        }
        frames.push({ phase: state.animation.hitFlash, white, red, area: width * height, health: state.health });
      }
      if (frames.length === 4) resolve(frames);
      else requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }));
  await page.keyboard.down('ArrowRight');
  const frames = await observation;
  await page.keyboard.up('ArrowRight');
  if (reducedMotion) expect(frames.map(frame => frame.phase)).toEqual([null, null, null, null]);
  else {
    expect(frames.map(frame => frame.phase)).toEqual(['white', 'red', null, null]);
    expect(frames[0]!.white).toBeGreaterThan(frames[1]!.white * 2 + 20);
    expect(frames[1]!.red).toBeGreaterThan(frames[0]!.red * 2 + 20);
    expect(frames[0]!.white).toBeLessThan(frames[0]!.area * .8);
    expect(frames[1]!.red).toBeLessThan(frames[1]!.area * .8);
  }
  await page.keyboard.press('Escape');
  const paused = await page.evaluate(() => window.forkingHell.snapshot());
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => window.forkingHell.snapshot())).toEqual(paused);
  await page.locator('#restart').click();
  await page.waitForFunction(() => window.forkingHell.snapshot().health === 3 && window.forkingHell.snapshot().animation.hitFlash === null);
});
