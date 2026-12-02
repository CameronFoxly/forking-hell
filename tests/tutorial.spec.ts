import { expect, test } from './browser-fixture';
import type { Page } from '@playwright/test';
import { DEFAULTS } from '../src/tuning';
import { LESSONS } from '../src/tutorial';

const demo = (page: Page) => page.evaluate(() => window.forkingHell.tutorial());
const state = (page: Page) => page.evaluate(() => window.forkingHell.snapshot());
async function next(page: Page): Promise<void> {
  await page.waitForFunction(() => window.forkingHell.tutorial()?.finished);
  await page.keyboard.press('ArrowRight');
}
async function open(page: Page): Promise<void> {
  await page.goto('/'); await page.locator('#tutorial-start').click();
  await expect(page.locator('#tutorial-next')).toBeFocused();
}

test('scripted inputs render a real shot, freeze/reverse it and jump over it before holding', async ({ page }) => {
  test.setTimeout(30000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await open(page);
  const evidence = await page.evaluate(() => new Promise<{
    directions: number[]; frozen: number[]; shotIds: string[]; jumpedAbove: boolean; pressed: string[][]; health: number[];
  }>(resolve => {
    const result = { directions: [] as number[], frozen: [] as number[], shotIds: [] as string[], jumpedAbove: false, pressed: [] as string[][], health: [] as number[] };
    let gap = Infinity, priorX: number | null = null;
    const sample = (): void => {
      const demo = window.forkingHell.tutorial()!, state = window.forkingHell.snapshot();
      const shot = window.forkingHell.projectiles().shots[0];
      result.health.push(state.health);
      if (shot) {
        result.shotIds.push(shot.id);
        const nextGap = shot.pose.x - state.x;
        if (gap > 0 && nextGap <= 0) result.jumpedAbove = state.y > shot.pose.y + 12;
        gap = nextGap;
        if (demo.lesson === 1 && demo.frame >= 18) result.frozen.push(shot.pose.x);
        if (priorX !== null && shot.pose.x !== priorX) result.directions.push(Math.sign(shot.pose.x - priorX));
        priorX = shot.pose.x;
      }
      if (demo.input.move !== 0 || demo.input.jump) {
        const expected = [...(demo.input.move > 0 ? ['right'] : demo.input.move < 0 ? ['left'] : []), ...(demo.input.jump ? ['jump'] : [])].sort();
        const actual = [...document.querySelectorAll<HTMLElement>('[data-keycap].pressed')].map(e => e.dataset.keycap!).sort();
        result.pressed.push([expected.join(), actual.join()]);
      }
      if (demo.finished && demo.lesson === 2) resolve(result);
      else {
        if (demo.finished) document.querySelector<HTMLButtonElement>('#tutorial-next')!.click();
        requestAnimationFrame(sample);
      }
    };
    requestAnimationFrame(sample);
  }));
  expect(new Set(evidence.shotIds).size).toBe(1);
  expect(new Set(evidence.frozen).size).toBe(1);
  expect(evidence.frozen.length).toBeGreaterThan(5);
  expect(evidence.directions).toContain(-1);
  expect(evidence.directions).toContain(1);
  expect(evidence.jumpedAbove).toBe(true);
  expect(new Set(evidence.health)).toEqual(new Set([3]));
  expect(evidence.pressed.length).toBeGreaterThan(20);
  for (const [expected, actual] of evidence.pressed) expect(actual).toBe(expected);
  expect(errors).toEqual([]);
  expect((await demo(page))!.lesson).toBe(2);
  const finished = await demo(page), finishedState = await state(page);
  await page.waitForTimeout(300);
  expect(await demo(page)).toEqual(finished);
  expect(await state(page)).toEqual(finishedState);
  expect((await state(page)).started).toBe(false);
  expect(await page.evaluate(() => window.forkingHell.diagnostics().worldPixelScales.every(n => n === 1))).toBe(true);
});

test('one continuous curriculum finishes back at a clean isolated intro', async ({ page }) => {
  test.setTimeout(90000);
  const preferences = { best: 765, reducedMotion: true, sound: false, music: false };
  await page.addInitScript(saved => localStorage.setItem('forking-hell:v1', JSON.stringify(saved)), preferences);
  await open(page);
  let forkTargets: readonly string[] = [];
  for (let lesson = 0; lesson < LESSONS.length; lesson++) {
    if (lesson === 3) forkTargets = await page.evaluate(() => window.forkingHell.diagnostics().visibleEncounters);
    if (lesson) await next(page);
    await expect.poll(async () => (await demo(page))?.lesson).toBe(lesson);
    if (lesson === 3) {
      await page.waitForFunction(() => window.forkingHell.snapshot().depth === 1 && !window.forkingHell.snapshot().transition);
      expect(new Set(forkTargets)).toEqual(new Set(['0:0', '0:1']));
      expect(new Set((await state(page)).covered)).toEqual(new Set(forkTargets));
    } else if (lesson === 4) {
      await page.waitForFunction(() => window.forkingHell.snapshot().staged.includes('0:1'));
      expect((await state(page)).converted).toBe(0);
    } else if (lesson === 5) {
      await page.waitForFunction(() => window.forkingHell.snapshot().converted === 1);
      expect((await state(page)).health).toBe(3);
    } else if (lesson === 6) {
      await page.waitForFunction(() => window.forkingHell.snapshot().coinCount === 3);
      expect((await state(page)).coinCount).toBe(3);
    }
    await page.waitForFunction(() => window.forkingHell.tutorial()!.finished);
    expect((await demo(page))!.lesson).toBe(lesson);
    const layout = await page.evaluate(() => window.forkingHell.diagnostics().tutorialTypography!);
    expect(layout.title.size).toBeLessThan(1);
    expect(layout.description.map(line => line.text).join(' ')).toBe(LESSONS[lesson]!.description.replaceAll('\n', ' '));
    if (lesson === 5) expect(layout.description.map(line => line.text)).toEqual([
      'S / Down to merge the branch', 'and squash the bug into AI credits',
    ]);
    if (lesson === 7) expect(layout.title.text).toBe('8/8 Ready to play!');
    for (const line of layout.description) {
      expect(line.size).toBe(layout.title.size * 2);
      expect(line.size).toBeGreaterThan(1);
      expect(line.x).toBe(layout.title.x);
      expect(line.x + line.width).toBeLessThanOrEqual(460);
      expect(line.y + line.size * 7).toBeLessThan(76);
    }
    await expect(page.locator('#tutorial-navigation-hint')).toHaveCount(0);
  }
  await page.keyboard.down('ArrowRight');
  await expect(page.locator('#start')).toBeFocused();
  await page.keyboard.down('ArrowRight'); await page.keyboard.up('ArrowRight');
  expect(await demo(page)).toBeNull();
  expect(await state(page)).toMatchObject({ started: false, coinCount: 0, depth: 0, health: 3, x: 64 });
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('forking-hell:v1')!))).toEqual(preferences);
  expect(await page.evaluate(() => window.forkingHell.diagnostics().tuning.values)).toEqual(DEFAULTS);
  await page.keyboard.press('Enter');
  expect(await state(page)).toMatchObject({ started: true, coinCount: 0, depth: 0, health: 3, x: 64 });
});

test('tutorial entry pans right without camera drift or changing the normal camera', async ({ page }) => {
  await page.goto('/'); await expect(page.locator('#start')).toBeFocused();
  const normal = await page.evaluate(() => window.forkingHell.diagnostics().cameraOrigin);
  const samples = await page.evaluate(() => new Promise<{ origin: number; progress: number; frame: number }[]>(resolve => {
    const samples: { origin: number; progress: number; frame: number }[] = [];
    document.querySelector<HTMLButtonElement>('#tutorial-start')!.click();
    const sample = (): void => {
      const d = window.forkingHell.diagnostics(), demo = window.forkingHell.tutorial()!;
      samples.push({ origin: d.cameraOrigin[0]!, progress: d.splash.progress, frame: demo.frame });
      if (!d.splash.active) resolve(samples); else requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }));
  expect(samples.some(sample => sample.progress > 0 && sample.progress < 1)).toBe(true);
  expect(samples.every(sample => sample.frame === 0)).toBe(true);
  for (let n = 1; n < samples.length; n++) expect(samples[n]!.origin).toBeLessThanOrEqual(samples[n - 1]!.origin);
  const framed = await page.evaluate(() => window.forkingHell.diagnostics());
  expect((normal[0]! - framed.cameraOrigin[0]!) / framed.zoom).toBeCloseTo(64);
  expect(new Set(framed.visibleEncounters)).toEqual(new Set(['0:0', '0:1']));
  await next(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => window.forkingHell.diagnostics().cameraOrigin)).toEqual(framed.cameraOrigin);
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => window.forkingHell.diagnostics().cameraOrigin)).toEqual(normal);
});

test('Tutorial activation and fresh-key advancement preserve native navigation and never leak held keys', async ({ page }) => {
  await page.goto('/'); await expect(page.locator('#start')).toBeFocused();
  await page.keyboard.press('Tab'); await expect(page.locator('#tutorial-start')).toBeFocused();
  await page.keyboard.down('Space');
  await page.keyboard.down('Space');
  expect((await demo(page))!.lesson).toBe(0);
  await page.keyboard.up('Space');
  await page.keyboard.down('Control'); await page.keyboard.down('Space');
  await page.keyboard.up('Control'); await page.keyboard.down('Space'); await page.keyboard.up('Space');
  expect((await demo(page))!.lesson).toBe(0);
  for (const key of ['Shift', 'Control', 'Alt', 'Meta', 'Control+Enter', 'Control+ArrowRight', 'F8', 'KeyQ', 'KeyW', 'KeyS', 'KeyD']) {
    await page.keyboard.press(key);
    expect((await demo(page))!.lesson).toBe(0);
  }
  await page.evaluate(() => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'q', code: 'KeyQ', isComposing: true, bubbles: true, cancelable: true,
  })));
  await page.keyboard.up('KeyQ');
  expect((await demo(page))!.lesson).toBe(0);
  await expect(page.locator('#tutorial-next')).toBeFocused();
  await page.keyboard.press('Shift+Tab'); await expect(page.locator('#tutorial-exit')).toBeFocused();
  await page.keyboard.press('ArrowDown'); await expect(page.locator('#tutorial-next')).toBeFocused();
  for (let index = 0; index < 4; index++) {
    await page.waitForFunction(() => window.forkingHell.tutorial()?.finished);
    await page.keyboard.down('ArrowRight'); await page.keyboard.down('ArrowRight'); await page.keyboard.down('ArrowRight');
    expect((await demo(page))!.lesson).toBe(index + 1);
    await page.keyboard.up('ArrowRight');
  }
  await page.keyboard.down('Escape'); await page.keyboard.down('Escape');
  await expect(page.locator('#tutorial-start')).toBeFocused();
  expect(await demo(page)).toBeNull();
  expect((await state(page)).started).toBe(false);
  await page.keyboard.up('Escape');
  await page.keyboard.press('Enter');
  expect((await demo(page))!.lesson).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#tutorial-start')).toBeFocused();
  await page.keyboard.press('Shift+Tab'); await expect(page.locator('#start')).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await state(page)).toMatchObject({ started: true, depth: 0, y: 0, x: 64 });
  expect(await page.locator('[data-keycap].pressed').count()).toBe(0);
});

test('Left replays, early Left goes back, pointer controls match, and paused time does not consume the window', async ({ page, isMobile }) => {
  await open(page);
  await next(page); await next(page);
  const replayBox = (await page.locator('#tutorial-replay').boundingBox())!;
  await page.locator('#tutorial-pause').focus();
  await page.waitForFunction(() => window.forkingHell.tutorial()!.finished);
  await page.keyboard.down('ArrowLeft'); await page.keyboard.down('ArrowLeft');
  await page.keyboard.up('ArrowLeft');
  await page.keyboard.press('Enter');
  expect((await demo(page))!.lesson).toBe(2);
  const elapsed = (await demo(page))!.elapsed;
  expect(elapsed).toBeLessThan(1);
  await page.waitForTimeout(1100);
  expect((await demo(page))!.elapsed).toBe(elapsed);
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowLeft');
  expect((await demo(page))!.lesson).toBe(1);
  // Dispatch a fresh native pointer immediately, without spending the one-second
  // window waiting for the test runner's multi-frame actionability checks.
  if (isMobile) await page.touchscreen.tap(replayBox.x + replayBox.width / 2, replayBox.y + replayBox.height / 2);
  else await page.mouse.click(replayBox.x + replayBox.width / 2, replayBox.y + replayBox.height / 2);
  expect((await demo(page))!.lesson).toBe(0);
  await page.keyboard.press('ArrowLeft');
  expect((await demo(page))!.lesson).toBe(0);
  await page.waitForFunction(() => window.forkingHell.tutorial()!.finished);
  if (isMobile) await page.locator('#tutorial-replay').tap(); else await page.locator('#tutorial-replay').click();
  expect((await demo(page))!.elapsed).toBeLessThan(1);
});

test('disposable browser audio never connects to an output destination', async ({ page }) => {
  await page.goto('/');
  const peak = await page.evaluate(async () => {
    const audio = new OfflineAudioContext(1, 128, 44100);
    const tone = audio.createOscillator();
    tone.connect(audio.destination); tone.start();
    const result = await audio.startRendering();
    return Math.max(...result.getChannelData(0).map(Math.abs));
  });
  expect(peak).toBe(0);
});

test('every consecutive rendered boundary is identical outside caption UI, including replay incoming frames', async ({ page }, info) => {
  test.setTimeout(120000);
  await open(page);
  const result = await page.evaluate(() => new Promise<{
    boundaries: { lesson: number; pixels: number; state: boolean; initialFrame: number }[];
    replays: { lesson: number; pixels: number; state: boolean }[];
  }>(resolve => {
    const canvas = document.querySelector('canvas')!, gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')!;
    const scale = window.forkingHell.diagnostics().physicalPixelScale;
    const capture = () => {
      const pixels = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const view = window.forkingHell.diagnostics();
      return { pixels, state: JSON.stringify([window.forkingHell.snapshot(), window.forkingHell.projectiles(),
        window.forkingHell.coinCollection(), view.zoom, view.cameraOrigin]) };
    };
    const differences = (a: ReturnType<typeof capture>, b: ReturnType<typeof capture>) => {
      let changed = 0;
      const positions: number[][] = [];
      for (let i = 0; i < a.pixels.length; i += 4) {
        const row = (canvas.height - 1 - Math.floor(i / 4 / canvas.width)) / scale;
        if (row >= 34 && row < 80) continue;
        if (a.pixels[i] !== b.pixels[i] || a.pixels[i + 1] !== b.pixels[i + 1] || a.pixels[i + 2] !== b.pixels[i + 2]) {
          changed++;
          if (positions.length < 20) positions.push([(i / 4 % canvas.width) / scale, row]);
        }
      }
      return { pixels: changed, positions, state: a.state === b.state };
    };
    const result = { boundaries: [] as { lesson: number; pixels: number; state: boolean; initialFrame: number }[],
      replays: [] as { lesson: number; pixels: number; state: boolean }[] };
    const incoming = new Map<number, ReturnType<typeof capture>>(), replayed = new Set<number>();
    let end: ReturnType<typeof capture> | null = null, replay = false;
    const sample = (): void => {
      const demo = window.forkingHell.tutorial()!;
      if (end) {
        const frame = capture();
        if (replay) result.replays.push({ lesson: demo.lesson, ...differences(incoming.get(demo.lesson)!, frame) });
        else result.boundaries.push({ lesson: demo.lesson, ...differences(end, frame), initialFrame: demo.frame });
        incoming.set(demo.lesson, frame); end = null; replay = false;
      }
      if (demo.finished) {
        if ([1, 4, 5, 7].includes(demo.lesson) && !replayed.has(demo.lesson)) {
          replayed.add(demo.lesson); end = capture(); replay = true;
          document.querySelector<HTMLButtonElement>('#tutorial-replay')!.click();
        } else if (demo.lesson === demo.total - 1) { resolve(result); return; }
        else {
          end = capture();
          document.querySelector<HTMLButtonElement>('#tutorial-next')!.click();
        }
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }));
  await info.attach('boundary-comparisons.json', { body: JSON.stringify(result, null, 2), contentType: 'application/json' });
  expect(result.boundaries).toHaveLength(LESSONS.length - 1);
  for (const boundary of result.boundaries) expect(boundary, JSON.stringify(boundary)).toMatchObject({ pixels: 0, state: true, initialFrame: 0 });
  expect(result.replays).toHaveLength(4);
  for (const replay of result.replays) expect(replay).toMatchObject({ pixels: 0, state: true });
});

test('tutorial focus loss keeps playing while manual pause and viewport safety still hold', async ({ page }) => {
  test.setTimeout(60000);
  await open(page);
  await page.waitForFunction(() => window.forkingHell.tutorial()!.frame >= 40);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const prior = await demo(page);
  await page.waitForFunction(frame => window.forkingHell.tutorial()!.frame > frame, prior!.frame);
  expect((await state(page)).paused).toBe(false);
  await expect(page.locator('#pause-panel')).toBeHidden();
  await page.locator('#tutorial-pause').click();
  const frozen = await demo(page);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(140);
  expect(await demo(page)).toEqual(frozen);
  expect((await state(page)).paused).toBe(true);
  await expect(page.locator('#resume')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.waitForFunction(frame => window.forkingHell.tutorial()!.frame > frame, frozen!.frame);
  await next(page); await next(page);
  await page.waitForFunction(() => window.forkingHell.tutorial()!.input.jump);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const airborne = await state(page);
  expect(airborne.airJumpAvailable).toBe(true);
  expect(airborne.paused).toBe(false);
  await next(page);
  await page.waitForFunction(() => window.forkingHell.snapshot().y === 0);
  expect((await state(page)).airJumpAvailable).toBe(true);
  expect((await state(page)).health).toBe(3);
  await page.setViewportSize({ width: 120, height: 320 });
  await expect(page.locator('#size-warning')).toBeVisible();
  const resized = await demo(page);
  await page.keyboard.press('KeyQ'); await page.waitForTimeout(100);
  expect(await demo(page)).toEqual(resized);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('#size-warning')).toBeHidden();
  expect((await state(page)).paused).toBe(true);
  await page.locator('#resume').click();
  await page.locator('#tutorial-pause').click();
  await expect(page.locator('#restart')).toBeHidden();
  await page.keyboard.press('Escape');
  expect(await demo(page)).toBeNull();
  await expect(page.locator('#tutorial-start')).toBeFocused();
});

test('touch next/exit controls remain reachable and demo entry does not change tuning', async ({ page, isMobile }) => {
  test.setTimeout(60000);
  await page.goto('/');
  await page.locator('#tuning-toggle').click();
  await page.locator('#tuning-sections summary').first().click();
  await page.locator('#tune-character-speed').fill('140'); await page.locator('#tune-character-speed').press('Tab');
  await page.locator('#tuning-close').click();
  for (let repeat = 0; repeat < 5; repeat++) {
    if (isMobile) await page.locator('#tutorial-start').tap(); else await page.locator('#tutorial-start').click();
    await expect(page.locator('#key-diagram')).toBeVisible();
    await expect(page.locator('#touch-controls')).toBeHidden();
    for (const id of ['tutorial-next', 'tutorial-pause', 'tutorial-exit']) {
      const box = await page.locator(`#${id}`).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    for (let n = 0; n < repeat; n++) {
      await page.waitForFunction(() => window.forkingHell.tutorial()?.finished);
      if (isMobile) await page.locator('#tutorial-next').tap(); else await page.locator('#tutorial-next').click();
    }
    expect((await demo(page))!.lesson).toBe(repeat);
    if (isMobile) await page.locator('#tutorial-exit').tap(); else await page.keyboard.press('Escape');
    expect(await demo(page)).toBeNull();
  }
  expect(await page.locator('canvas').count()).toBe(1);
  await page.locator('#start').click();
  expect((await state(page)).coinCount).toBe(0);
  expect(await page.evaluate(() => window.forkingHell.diagnostics().tuning.values.character.speed)).toBe(140);
  await page.keyboard.press('Escape'); await page.locator('#restart').click();
  expect((await state(page)).depth).toBe(0);
});

test('portrait tutorial navigation stays outside the animated action with full touch targets', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Portrait pixel layout uses the DPR3 touch profile.');
  await open(page);
  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 480 }]) {
    await page.setViewportSize(viewport);
    await expect(page.locator('#size-warning')).toBeHidden();
    const canvas = (await page.locator('canvas').boundingBox())!, game = (await page.locator('#game').boundingBox())!;
    for (const id of ['tutorial-replay', 'tutorial-next', 'tutorial-pause', 'tutorial-exit']) {
      const box = (await page.locator(`#${id}`).boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.y).toBeGreaterThan(canvas.y + canvas.height);
      expect(box.y + box.height).toBeLessThanOrEqual(game.y + game.height);
    }
    await page.waitForFunction(() => window.forkingHell.tutorial()?.finished);
    await page.locator('#tutorial-next').tap();
  }
  expect((await demo(page))!.lesson).toBe(2);
});
