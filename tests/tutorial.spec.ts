import { expect, test } from './browser-fixture';
import type { Page } from '@playwright/test';
import { DEFAULTS } from '../src/tuning';

const demo = (page: Page) => page.evaluate(() => window.forkingHell.tutorial());
const state = (page: Page) => page.evaluate(() => window.forkingHell.snapshot());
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
        if (demo.frame >= 75 && demo.frame < 120) result.frozen.push(shot.pose.x);
        if (priorX !== null && shot.pose.x !== priorX) result.directions.push(Math.sign(shot.pose.x - priorX));
        priorX = shot.pose.x;
      }
      if (demo.input.move !== 0 || demo.input.jump) {
        const expected = [...(demo.input.move > 0 ? ['right'] : demo.input.move < 0 ? ['left'] : []), ...(demo.input.jump ? ['jump'] : [])].sort();
        const actual = [...document.querySelectorAll<HTMLElement>('[data-keycap].pressed')].map(e => e.dataset.keycap!).sort();
        result.pressed.push([expected.join(), actual.join()]);
      }
      if (demo.finished) resolve(result);
      else requestAnimationFrame(sample);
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
  expect((await demo(page))!.lesson).toBe(0);
  const finished = await demo(page), finishedState = await state(page);
  await page.waitForTimeout(300);
  expect(await demo(page)).toEqual(finished);
  expect(await state(page)).toEqual(finishedState);
  expect((await state(page)).started).toBe(false);
  expect(await page.evaluate(() => window.forkingHell.diagnostics().worldPixelScales.every(n => n === 1))).toBe(true);
});

test('each lesson establishes its own prerequisites and finishes back at a clean intro', async ({ page }) => {
  test.setTimeout(45000);
  const preferences = { best: 765, reducedMotion: true, sound: false, music: false };
  await page.addInitScript(saved => localStorage.setItem('forking-hell:v1', JSON.stringify(saved)), preferences);
  await open(page);
  for (let lesson = 1; lesson < 5; lesson++) {
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await demo(page))?.lesson).toBe(lesson);
    if (lesson === 1) {
      await page.waitForFunction(() => window.forkingHell.snapshot().depth === 1 && !window.forkingHell.snapshot().transition);
      expect((await state(page)).covered).toEqual(['0:0']);
    } else if (lesson === 2) {
      await page.waitForFunction(() => window.forkingHell.snapshot().staged.includes('0:0'));
      expect((await state(page)).converted).toBe(0);
    } else if (lesson === 3) {
      await page.waitForFunction(() => window.forkingHell.snapshot().converted === 1);
      expect((await state(page)).health).toBe(3);
    } else {
      await page.waitForFunction(() => window.forkingHell.snapshot().coins === 75);
      expect((await state(page)).score).toBeGreaterThanOrEqual(175);
    }
    await page.waitForFunction(() => window.forkingHell.tutorial()!.finished);
    expect((await demo(page))!.lesson).toBe(lesson);
  }
  await page.keyboard.down('ArrowRight');
  await expect(page.locator('#start')).toBeFocused();
  await page.keyboard.down('ArrowRight'); await page.keyboard.up('ArrowRight');
  expect(await demo(page)).toBeNull();
  expect(await state(page)).toMatchObject({ started: false, score: 0, depth: 0, health: 3, x: 64 });
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('forking-hell:v1')!))).toEqual(preferences);
  expect(await page.evaluate(() => window.forkingHell.diagnostics().tuning.values)).toEqual(DEFAULTS);
  await page.keyboard.press('Enter');
  expect(await state(page)).toMatchObject({ started: true, score: 0, depth: 0, health: 3, x: 64 });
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
  await page.keyboard.press('Shift+Tab'); await expect(page.locator('#tutorial-exit')).toBeFocused();
  await page.keyboard.press('ArrowDown'); await expect(page.locator('#tutorial-next')).toBeFocused();
  for (let index = 0; index < 4; index++) {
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
  await page.keyboard.press('Shift+Tab'); await expect(page.locator('#start')).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await state(page)).toMatchObject({ started: true, depth: 0, y: 0, x: 64 });
  expect(await page.locator('[data-keycap].pressed').count()).toBe(0);
});

test('Left replays, early Left goes back, pointer controls match, and paused time does not consume the window', async ({ page, isMobile }) => {
  await open(page);
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => window.forkingHell.tutorial()!.elapsed > 1.1);
  await page.keyboard.down('ArrowLeft'); await page.keyboard.down('ArrowLeft');
  expect((await demo(page))!.lesson).toBe(2);
  expect((await demo(page))!.elapsed).toBeLessThan(1);
  await page.keyboard.up('ArrowLeft');
  const replayBox = (await page.locator('#tutorial-replay').boundingBox())!;
  await page.locator('#tutorial-pause').focus();
  await page.keyboard.press('ArrowLeft');
  expect((await demo(page))!.lesson).toBe(1);
  await page.keyboard.press('Enter');
  const elapsed = (await demo(page))!.elapsed;
  expect(elapsed).toBeLessThan(1);
  await page.waitForTimeout(1100);
  expect((await demo(page))!.elapsed).toBe(elapsed);
  await page.keyboard.press('Enter');
  // Dispatch a fresh native pointer immediately, without spending the one-second
  // window waiting for the test runner's multi-frame actionability checks.
  if (isMobile) await page.touchscreen.tap(replayBox.x + replayBox.width / 2, replayBox.y + replayBox.height / 2);
  else await page.mouse.click(replayBox.x + replayBox.width / 2, replayBox.y + replayBox.height / 2);
  expect((await demo(page))!.lesson).toBe(0);
  await page.keyboard.press('ArrowLeft');
  expect((await demo(page))!.lesson).toBe(0);
  await page.waitForFunction(() => window.forkingHell.tutorial()!.elapsed > 1.1);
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

test('lesson captions stay screen-centered and camera framing is identical across Next, Replay, Previous and holds', async ({ page }) => {
  test.setTimeout(40000);
  await open(page);
  const camera = await page.evaluate(() => {
    const view = window.forkingHell.diagnostics();
    return [view.zoom, ...view.cameraOrigin];
  });
  const still = async (): Promise<void> => {
    await page.waitForTimeout(80);
    expect(await page.evaluate(() => {
      const view = window.forkingHell.diagnostics();
      return [view.zoom, ...view.cameraOrigin];
    })).toEqual(camera);
  };
  const titlePixels = (): Promise<number[]> => page.evaluate(() => {
    const canvas = document.querySelector('canvas')!, gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')!;
    const scale = window.forkingHell.diagnostics().physicalPixelScale;
    const pixels = new Uint8Array(480 * 12 * scale * scale * 4);
    gl.readPixels(0, canvas.height - 59 * scale, 480 * scale, 12 * scale, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const white = [];
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i]! > 180 && pixels[i + 1]! > 180 && pixels[i + 2]! > 180) white.push(i / 4);
    return white;
  });
  const title = await titlePixels();
  expect(title.length).toBeGreaterThan(30);
  const scale = await page.evaluate(() => window.forkingHell.diagnostics().physicalPixelScale);
  const columns = title.map(pixel => pixel % (480 * scale) / scale);
  expect(Math.abs((Math.min(...columns) + Math.max(...columns)) / 2 - 240)).toBeLessThan(3);
  await page.waitForFunction(() => window.forkingHell.tutorial()!.frame > 48);
  await still(); expect(await titlePixels()).toEqual(title);
  await page.keyboard.press('ArrowRight'); await still();
  await page.waitForFunction(() => window.forkingHell.snapshot().depth === 1 && !window.forkingHell.snapshot().transition);
  await still(); await page.keyboard.press('ArrowRight'); await still();
  await page.waitForFunction(() => window.forkingHell.tutorial()!.finished); await still();
  await page.keyboard.press('ArrowRight'); await still();
  await page.keyboard.press('ArrowLeft'); await still();
  expect((await demo(page))!.lesson).toBe(2);
  await page.waitForFunction(() => window.forkingHell.tutorial()!.elapsed > 1.1);
  await page.keyboard.press('ArrowLeft'); await still();
  expect((await demo(page))!.lesson).toBe(2);
});

test('tutorial focus loss, pause and viewport recovery freeze both clocks until explicit resume', async ({ page }) => {
  await open(page);
  await page.waitForFunction(() => window.forkingHell.tutorial()!.frame >= 40);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const frozen = await demo(page);
  await page.waitForTimeout(140);
  expect(await demo(page)).toEqual(frozen);
  expect((await state(page)).paused).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  expect((await state(page)).paused).toBe(true);
  await expect(page.locator('#resume')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.waitForFunction(frame => window.forkingHell.tutorial()!.frame > frame, frozen!.frame);
  await page.waitForFunction(() => window.forkingHell.tutorial()!.input.jump);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const airborne = await state(page);
  expect(airborne.airJumpAvailable).toBe(true);
  await page.locator('#resume').click();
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
      if (isMobile) await page.locator('#tutorial-next').tap(); else await page.locator('#tutorial-next').click();
    }
    expect((await demo(page))!.lesson).toBe(repeat);
    if (isMobile) await page.locator('#tutorial-exit').tap(); else await page.keyboard.press('Escape');
    expect(await demo(page)).toBeNull();
  }
  expect(await page.locator('canvas').count()).toBe(1);
  await page.locator('#start').click();
  expect((await state(page)).score).toBe(0);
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
    await page.locator('#tutorial-next').tap();
  }
  expect((await demo(page))!.lesson).toBe(2);
});
