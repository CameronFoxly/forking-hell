import { expect, test } from './browser-fixture';
import type { Page } from '@playwright/test';
import { DEFAULTS } from '../src/tuning';

async function navigate(page: Page, selector: string, key = 'Tab'): Promise<void> {
  for (let n = 0; n < 45; n++) {
    if (await page.locator(selector).evaluate(node => node === document.activeElement)) return;
    await page.keyboard.press(key);
  }
  await expect(page.locator(selector)).toBeFocused();
}

async function countedIntro(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(crypto, 'getRandomValues', { value: (array: Uint32Array) => {
      document.documentElement.dataset.starts = String(Number(document.documentElement.dataset.starts ?? 0) + 1);
      array[0] = 123; return array;
    } });
  });
  await page.goto('/');
  await expect(page.locator('#start')).toBeEnabled();
}

for (const size of [
  { name: 'desktop', width: 1280, height: 800, touch: false },
  { name: 'landscape', width: 844, height: 390, touch: true },
  { name: 'portrait', width: 402, height: 874, touch: true },
  { name: 'narrow portrait', width: 320, height: 740, touch: true },
]) {
  test.describe(`horizontal menu ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, hasTouch: size.touch,
      deviceScaleFactor: size.touch ? 3 : 1 });
    test('main menu keeps three actions on one reachable row', async ({ page }, info) => {
      await page.route('https://detgnlgsdehntggaakxn.supabase.co/**', route => route.abort());
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto('/');
      await expect(page.locator('#start')).toBeEnabled();
      await expect(page.locator('#ranked-menu-status')).toHaveText('Local best only');
      await expect(page.locator('.intro-buttons button')).toHaveText(['Start the game →', 'Tutorial', 'High scores']);
      await expect.poll(() => page.evaluate(() => {
        const buttons = [...document.querySelectorAll<HTMLButtonElement>('.intro-buttons button')];
        const bounds = buttons.map(button => button.getBoundingClientRect());
        const status = document.getElementById('ranked-menu-status')!.getBoundingClientRect();
        return buttons.length === 3 && buttons.every((button, index) => {
          const box = bounds[index]!;
          return box.height >= 44 && box.width >= 44 && Math.abs(box.top - bounds[0]!.top) < 1 &&
            (index === 0 || box.left > bounds[index - 1]!.right) &&
            box.left >= 0 && box.right <= innerWidth && box.top >= 0 && status.top >= box.bottom + 4 &&
            button.scrollWidth <= button.clientWidth &&
            [[box.left + 2, box.top + 2], [box.right - 2, box.bottom - 2]]
              .every(([x, y]) => button.contains(document.elementFromPoint(x!, y!)));
        });
      })).toBe(true);
      await page.screenshot({ path: info.outputPath('horizontal-menu.png') });
      await page.locator('#start').focus();
      for (const [key, id] of [['Tab', 'tutorial-start'], ['Tab', 'leaderboard-open'],
        ['Shift+Tab', 'tutorial-start'], ['ArrowLeft', 'start'], ['ArrowRight', 'tutorial-start']] as const) {
        await page.keyboard.press(key);
        await expect(page.locator(`#${id}`)).toBeFocused();
      }
      await page.keyboard.press('Enter');
      await expect(page.locator('body')).toHaveAttribute('data-state', 'tutorial');
      await page.keyboard.press('Escape');
      await expect(page.locator('#tutorial-start')).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await expect(page.locator('#leaderboard-open')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('#leaderboard-panel')).toBeVisible();
      await page.locator('#leaderboard-close').click();
      await expect(page.locator('#leaderboard-open')).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await expect(page.locator('#start')).toBeFocused();
      if (size.touch) {
        const box = (await page.locator('#start').boundingBox())!;
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      } else await page.keyboard.press('Enter');
      await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
      expect(errors).toEqual([]);
    });
  });
}

for (const key of ['Enter', 'Space']) {
  test(`${key} starts once and is consumed until release`, async ({ page }) => {
    await countedIntro(page);
    await page.keyboard.down('KeyD');
    await page.keyboard.down(key);
    await page.waitForFunction(() => window.forkingHell.snapshot().started);
    await expect(page.locator('#game')).toBeFocused();
    await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
    await page.keyboard.down('KeyD');
    await page.keyboard.down(key); await page.keyboard.down(key);
    await page.waitForTimeout(120);
    expect(await page.evaluate(() => {
      const state = window.forkingHell.snapshot();
      return { starts: document.documentElement.dataset.starts, x: state.x, y: state.y, depth: state.depth, paused: state.paused, scroll: [scrollX, scrollY] };
    })).toEqual({ starts: '1', x: 64, y: 0, depth: 0, paused: false, scroll: [0, 0] });
    expect(await page.locator('.pressed').count()).toBe(0);
    await page.keyboard.up(key); await page.keyboard.up('KeyD');
    if (key === 'Space') {
      await page.keyboard.down(key); await page.waitForFunction(() => window.forkingHell.snapshot().y > 0); await page.keyboard.up(key);
    }
    await page.keyboard.down('KeyD'); await page.waitForFunction(() => window.forkingHell.snapshot().x > 64); await page.keyboard.up('KeyD');
  });

  test(`${key} activates the arrow-selected Tutorial without repeat navigation`, async ({ page }) => {
    await countedIntro(page);
    await expect(page.locator('#start')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#tutorial-start')).toBeFocused();
    await page.keyboard.down(key);
    await expect(page.locator('body')).toHaveAttribute('data-state', 'tutorial');
    await page.waitForFunction(() => window.forkingHell.tutorial()?.finished);
    await page.keyboard.down(key); await page.keyboard.down(key);
    expect(await page.evaluate(() => window.forkingHell.tutorial()?.lesson)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.dataset.starts)).toBeUndefined();
    await page.keyboard.up(key);
    await page.keyboard.press('Escape');
    await expect(page.locator('#tutorial-start')).toBeFocused();
    await page.keyboard.press('KeyW'); await page.keyboard.press('KeyQ');
    expect(await page.evaluate(() => window.forkingHell.snapshot().started)).toBe(false);
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#start')).toBeFocused();
    await page.keyboard.press(key);
    await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
    await page.keyboard.press('Escape'); await page.locator('#main-menu').click();
    await expect(page.locator('#start')).toBeFocused();
    expect(await page.evaluate(() => window.forkingHell.snapshot())).toMatchObject({ started: false, x: 64, y: 0, depth: 0 });
  });
}

test('all intro arrows select visible choices, while Tab and unrelated keys remain native', async ({ page }) => {
  await countedIntro(page);
  await expect(page.locator('#start')).toBeFocused();
  for (const [key, id] of [
    ['ArrowRight', 'tutorial-start'], ['ArrowDown', 'start'], ['ArrowLeft', 'tutorial-start'], ['ArrowUp', 'start'],
    ['Tab', 'tutorial-start'], ['Shift+Tab', 'start'],
  ] as const) {
    await page.keyboard.press(key);
    await expect(page.locator(`#${id}`)).toBeFocused();
    expect(await page.locator(`#${id}`).evaluate(node => getComputedStyle(node).outlineStyle)).toBe('solid');
    expect(await page.evaluate(() => window.forkingHell.snapshot().started)).toBe(false);
  }
  await page.keyboard.down('ArrowDown'); await page.keyboard.down('ArrowDown'); await page.keyboard.up('ArrowDown');
  await expect(page.locator('#start')).toBeFocused();
  for (const selector of ['#start', '#tutorial-start', '#game']) {
    await page.locator(selector).focus();
    for (const key of ['KeyQ', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Digit1']) await page.keyboard.press(key);
    expect(await page.evaluate(() => window.forkingHell.snapshot().started)).toBe(false);
    expect(await page.evaluate(() => window.forkingHell.tutorial())).toBeNull();
  }
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#start')).toBeFocused();
});

test('modified Space never starts when the modifier is released first', async ({ page }) => {
  await countedIntro(page);
  await page.keyboard.down('Control'); await page.keyboard.down('Space');
  await page.keyboard.up('Control'); await page.keyboard.down('Space'); await page.keyboard.up('Space');
  expect(await page.evaluate(() => window.forkingHell.snapshot().started)).toBe(false);
  await page.keyboard.press('Space');
  expect(await page.evaluate(() => window.forkingHell.snapshot().started)).toBe(true);
});

test('intro navigation, shortcuts, composition and Tune editing never start behind a menu', async ({ page }) => {
  test.setTimeout(60000);
  await countedIntro(page);
  for (const key of ['Shift', 'Control', 'Alt', 'Meta', 'F8', 'Control+Enter', 'Control+ArrowRight', 'Alt+ArrowRight']) {
    await page.keyboard.press(key);
    expect(await page.evaluate(() => window.forkingHell.snapshot().started), key).toBe(false);
  }
  expect(await page.evaluate(() => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'q', code: 'KeyQ', isComposing: true, bubbles: true, cancelable: true,
  })))).toBe(true);
  await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => window.forkingHell.snapshot().started)).toBe(false);
  await navigate(page, '#tuning-toggle', 'Shift+Tab'); await page.keyboard.press('Enter');
  for (const section of ['jumpBurst', 'doubleJumpBurst', 'jumpTrail']) {
    await navigate(page, `#tuning-sections details:has(#tune-${section}-${section === 'jumpTrail' ? 'rate' : 'count'}) summary`, 'ArrowDown');
    await page.keyboard.press('Space'); await page.keyboard.press('Tab');
    const field = page.locator(`#tune-${section}-${section === 'jumpTrail' ? 'rate' : 'count'}`);
    await expect(field).toBeFocused();
    await page.keyboard.press('Control+A'); await page.keyboard.type('12'); await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowRight');
    expect(await page.evaluate(() => window.forkingHell.snapshot().started)).toBe(false);
    await navigate(page, `#tuning-sections details:has(#tune-${section}-${section === 'jumpTrail' ? 'rate' : 'count'}) summary`, 'Shift+Tab');
  }
  await navigate(page, '#tuning-export', 'ArrowUp');
  const downloading = page.waitForEvent('download'); await page.keyboard.press('Space');
  expect((await downloading).suggestedFilename()).toBe('forking-hell-tuning-v7.json');
  await navigate(page, '#tuning-reset', 'ArrowDown'); await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.forkingHell.diagnostics().tuning.values)).toEqual(DEFAULTS);
  await page.keyboard.press('Escape');
  await expect(page.locator('#tuning-toggle')).toBeFocused();
  await page.keyboard.press('KeyQ');
  expect(await page.evaluate(() => window.forkingHell.snapshot().started)).toBe(false);
  await navigate(page, '#start'); await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.forkingHell.snapshot().started)).toBe(true);
});

test('keys during loading are not queued and the clickable start action remains available', async ({ page }) => {
  let release!: () => void;
  const loading = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/assets/octocat.png', async route => { await loading; await route.continue(); });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#start')).toBeDisabled();
  await expect(page.locator('#tutorial-start')).toBeDisabled();
  await page.keyboard.down('ArrowRight'); await page.keyboard.press('Enter'); await page.keyboard.press('Space');
  release();
  await expect(page.locator('#start')).toBeEnabled();
  await expect(page.locator('#tutorial-start')).toBeEnabled();
  await page.keyboard.down('ArrowRight'); await page.waitForTimeout(100);
  expect(await page.evaluate(() => window.forkingHell.snapshot().started)).toBe(false);
  await page.keyboard.up('ArrowRight');
  await page.locator('#start').click();
  expect(await page.evaluate(() => window.forkingHell.snapshot().started)).toBe(true);
  expect(await page.evaluate(() => window.forkingHell.snapshot().x)).toBe(64);
});

test('size recovery and notices keep keyboard focus, preserve start gating and restore the intro', async ({ page }) => {
  await page.addInitScript(() => { Element.prototype.requestFullscreen = async () => { throw new Error('Denied for recovery test'); }; });
  await page.setViewportSize({ width: 120, height: 320 });
  await page.goto('/');
  await expect(page.locator('#size-fullscreen')).toBeFocused();
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('KeyQ');
  expect(await page.evaluate(() => window.forkingHell.snapshot().started)).toBe(false);
  await page.keyboard.press('Enter');
  await expect(page.locator('#notice')).toBeVisible();
  await page.keyboard.press('Tab'); await expect(page.locator('#dismiss-notice')).toBeFocused();
  await page.keyboard.press('Tab'); await expect(page.locator('#size-fullscreen')).toBeFocused();
  await page.keyboard.press('Shift+Tab'); await expect(page.locator('#dismiss-notice')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#notice')).toBeHidden();
  await expect(page.locator('#size-fullscreen')).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('#start')).toBeFocused();
  expect(await page.evaluate(() => window.forkingHell.snapshot().started)).toBe(false);
});

test('artwork errors focus and contain Reload, and keyboard recovery does not auto-start', async ({ page }) => {
  let recovered = false;
  await page.route('**/assets/octocat.png', route => recovered ? route.continue() : route.abort());
  await page.goto('/');
  await expect(page.locator('#reload')).toBeFocused();
  await page.keyboard.press('Tab'); await expect(page.locator('#reload')).toBeFocused();
  await page.keyboard.press('Shift+Tab'); await expect(page.locator('#reload')).toBeFocused();
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('KeyQ');
  await expect(page.locator('#start')).toBeDisabled();
  await expect(page.locator('#tutorial-start')).toBeDisabled();
  recovered = true;
  await Promise.all([page.waitForEvent('domcontentloaded'), page.keyboard.press('Enter')]);
  await expect(page.locator('#start')).toBeEnabled();
  expect(await page.evaluate(() => window.forkingHell.snapshot().started)).toBe(false);
});

test('game-over controls are keyboard-contained and held activation cannot restart twice', async ({ page }) => {
  await countedIntro(page); await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  await page.keyboard.down('KeyD');
  await page.waitForFunction(() => window.forkingHell.snapshot().gameOver, undefined, { timeout: 12000 });
  await page.keyboard.up('KeyD');
  await expect(page.locator('#again')).toBeFocused();
  for (const key of ['Tab', 'Shift+Tab', 'ArrowUp', 'ArrowDown', 'Escape']) {
    await page.keyboard.press(key); await expect(page.locator('#again')).toBeFocused();
  }
  expect(await page.locator('#again').evaluate(node => getComputedStyle(node).outlineStyle)).toBe('solid');
  await page.keyboard.down('Enter'); await page.keyboard.down('Enter'); await page.keyboard.up('Enter');
  await expect(page.locator('#game')).toBeFocused();
  expect(await page.evaluate(() => ({ starts: document.documentElement.dataset.starts, state: window.forkingHell.snapshot() })))
    .toMatchObject({ starts: '2', state: { gameOver: false, x: 64, health: 3, coinCount: 0 } });
});

test('pause arrows navigate in both axes without leaking held keys or overriding editable controls', async ({ page }) => {
  await page.goto('/'); await page.locator('#start').click(); await page.locator('#pause').click();
  await expect(page.locator('#resume')).toBeFocused();
  await page.keyboard.press('ArrowLeft'); await expect(page.locator('#music')).toBeFocused();
  await page.keyboard.press('ArrowRight'); await expect(page.locator('#resume')).toBeFocused();
  await page.keyboard.press('ArrowDown'); await expect(page.locator('#restart')).toBeFocused();
  await page.keyboard.press('ArrowUp'); await expect(page.locator('#resume')).toBeFocused();
  await page.evaluate(() => {
    const range = document.createElement('input'); range.id = 'native-test-range'; range.type = 'range'; range.value = '50';
    document.getElementById('pause-panel')!.append(range); range.focus();
  });
  await page.keyboard.press('ArrowRight'); await expect(page.locator('#native-test-range')).toHaveValue('51');
  await page.keyboard.press('ArrowLeft'); await expect(page.locator('#native-test-range')).toHaveValue('50');
  await page.locator('#native-test-range').evaluate(e => e.remove()); await page.locator('#resume').focus();
  await page.keyboard.down('ArrowRight'); await expect(page.locator('#restart')).toBeFocused();
  await page.keyboard.press('Escape');
  const before = await page.evaluate(() => window.forkingHell.snapshot());
  await page.keyboard.down('ArrowRight'); await page.waitForTimeout(120);
  expect(await page.evaluate(() => window.forkingHell.snapshot().x)).toBe(before.x);
  await page.keyboard.up('ArrowRight'); await page.keyboard.down('ArrowRight'); await page.waitForTimeout(120); await page.keyboard.up('ArrowRight');
  expect(await page.evaluate(() => window.forkingHell.snapshot().x)).toBeGreaterThan(before.x);
});

test('keyboard-only menus preserve native editing and restore clean gameplay input', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#start')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#game')).toBeFocused();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  await page.keyboard.down('KeyD');
  await expect(page.locator('[data-keycap="right"]')).toHaveClass(/pressed/);
  await page.keyboard.press('Escape');
  await page.keyboard.up('KeyD');
  await expect(page.locator('#resume')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#music')).toBeFocused();
  await expect(page.locator('#music')).toBeChecked();
  await page.keyboard.press('Space');
  await expect(page.locator('#music')).not.toBeChecked();
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#sound')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.locator('#sound')).not.toBeChecked();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('#main-menu')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#reduced')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#game')).toBeFocused();
  expect(await page.locator('.pressed').count()).toBe(0);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  // Fullscreen is hidden in the narrow touch layout; seek Tune with native Tab order.
  for (let i = 0; i < 3 && !await page.locator('#tuning-toggle').evaluate(e => e === document.activeElement); i++) await page.keyboard.press('Shift+Tab');
  await expect(page.locator('#tuning-toggle')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#tuning-sections summary').first()).toBeFocused();
  const characterSection = page.locator('#tuning-sections details').filter({ has: page.locator('#tune-character-speed') }).locator('summary');
  for (let i = 0; i < 20 && !await characterSection.evaluate(e => e === document.activeElement); i++) await page.keyboard.press('ArrowDown');
  await expect(characterSection).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await expect(page.locator('#tune-character-speed')).toBeFocused();
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('Tab');
  expect(await page.evaluate(() => window.forkingHell.diagnostics().tuning.values.character.speed)).toBe(DEFAULTS.character.speed + 1);
  await page.keyboard.press('ArrowRight');
  expect(await page.evaluate(() => window.forkingHell.diagnostics().tuning.values.character.speed)).toBe(DEFAULTS.character.speed + 2);
  await page.keyboard.press('Escape');
  await expect(page.locator('#tuning-toggle')).toBeFocused();
  await expect(page.locator('#tuning-panel')).toBeHidden();
  await page.keyboard.press('Tab');
  if (await page.locator('#fullscreen').evaluate(e => e === document.activeElement)) await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.locator('#game')).toBeFocused();
  const before = await page.evaluate(() => window.forkingHell.snapshot());
  await page.waitForTimeout(80);
  expect(await page.evaluate(() => window.forkingHell.snapshot().x)).toBe(before.x);
  await page.keyboard.press('Escape'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.forkingHell.snapshot().coinCount)).toBe(0);
});

test('Main menu cancels pending runs, preserves earned best and supports tutorial return with music', async ({ page }, info) => {
  test.setTimeout(90000);
  await page.addInitScript(() => {
    localStorage.setItem('forking-hell:v1', localStorage.getItem('forking-hell:v1') ??
      JSON.stringify({ bestCoins: 0, sound: false, soundtrackEnabled: true, reducedMotion: false }));
    Object.defineProperty(crypto, 'getRandomValues', { value: (array: Uint32Array) => { array[0] = 42; return array; } });
    const create = AudioContext.prototype.createBufferSource;
    AudioContext.prototype.createBufferSource = function () {
      const source = create.call(this), start = source.start.bind(source), stop = source.stop.bind(source);
      let active = false;
      const count = (delta: number) => {
        document.documentElement.dataset.musicActive = String(Number(document.documentElement.dataset.musicActive ?? 0) + delta);
      };
      source.start = (...args) => { active = true; count(1); start(...args); };
      source.stop = (...args) => { if (active) { active = false; count(-1); } stop(...args); };
      return source;
    };
  });
  const music = () => page.evaluate(() => Number(document.documentElement.dataset.musicActive ?? 0));
  const best = () => page.evaluate(() => JSON.parse(localStorage.getItem('forking-hell:v1')!).bestCoins as number);
  const mainMenu = async () => {
    if (info.project.name === 'touch') await page.locator('#main-menu').tap();
    else await page.locator('#main-menu').click();
    await expect(page.locator('#start')).toBeVisible(); await expect(page.locator('#start')).toBeFocused();
    expect(await music()).toBe(0);
    expect(await page.evaluate(() => window.forkingHell.snapshot())).toMatchObject({
      started: false, health: 3, coinCount: 0, depth: 0, transition: null, branchLimit: false,
    });
    expect(await page.evaluate(() => window.forkingHell.coinCollection())).toMatchObject({ pending: 0, flights: [] });
  };
  await page.goto('/'); await page.locator('#start').click(); await expect.poll(music, { timeout: 15000 }).toBe(1);
  await page.keyboard.down('KeyD');
  await page.evaluate(() => new Promise<void>(resolve => {
    let branching = false;
    const sample = (): void => {
      if (!branching && window.forkingHell.coinCollection().flights.length > 0) {
        document.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyD', key: 'd', bubbles: true }));
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w', bubbles: true }));
        branching = true;
      }
      if (branching && window.forkingHell.snapshot().transition) {
        document.querySelector<HTMLButtonElement>('#pause')!.click();
        document.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w', bubbles: true }));
        resolve();
      } else requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }));
  await page.keyboard.up('KeyD');
  expect(await page.evaluate(() => window.forkingHell.snapshot().coinCount)).toBe(0);
  expect((await page.evaluate(() => window.forkingHell.coinCollection())).flights.length).toBeGreaterThan(0);
  await page.keyboard.down('KeyD');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  await expect(page.locator('#main-menu')).toBeFocused(); await page.keyboard.press('Enter');
  await expect(page.locator('#start')).toBeFocused();
  await page.keyboard.down('KeyD'); await page.waitForTimeout(100);
  expect(await page.evaluate(() => window.forkingHell.snapshot().started)).toBe(false);
  await page.keyboard.up('KeyD'); await page.waitForTimeout(800);
  expect(await best()).toBe(0); expect(await music()).toBe(0);
  expect(await page.evaluate(() => window.forkingHell.coinCollection())).toMatchObject({ pending: 0, flights: [] });
  await page.locator('#tutorial-start').click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'tutorial'); expect(await music()).toBe(0);
  for (let lesson = 0; lesson < 7; lesson++) {
    await page.waitForFunction(() => window.forkingHell.tutorial()?.finished);
    await page.keyboard.press('ArrowRight');
  }
  await page.waitForFunction(() => window.forkingHell.snapshot().coinCount > 0);
  await page.locator('#tutorial-pause').click(); await mainMenu(); expect(await best()).toBe(0);
  await page.locator('#start').click(); await expect.poll(music).toBe(1);
  await page.keyboard.down('KeyD');
  await page.waitForFunction(() => window.forkingHell.coinCollection().flights.length > 0);
  await page.keyboard.up('KeyD');
  await page.waitForFunction(() => window.forkingHell.snapshot().coinCount === 1);
  await page.locator('#pause').click(); await mainMenu(); expect(await best()).toBe(1);
  await page.reload(); await page.locator('#start').click(); await expect.poll(music, { timeout: 15000 }).toBe(1);
  expect(await best()).toBe(1);
  expect(await page.evaluate(() => window.forkingHell.snapshot())).toMatchObject({ health: 3, coinCount: 0, depth: 0, transition: null });
  await page.locator('#pause').click();
  await expect(page.locator('#music')).toBeChecked(); await expect(page.locator('#sound')).not.toBeChecked();
});
