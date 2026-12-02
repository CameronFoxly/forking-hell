import { expect, test } from './browser-fixture';

test.use({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, hasTouch: true });

test('nickname input and primary action stay reachable before scrolling, with keyboard viewport changes', async ({ page }, info) => {
  test.skip(!process.env.NICKNAME_LAYOUT_URL, 'Requires the isolated no-network phone fixture.');
  test.setTimeout(45000);
  const origin = new URL(process.env.NICKNAME_LAYOUT_URL!).origin, external: string[] = [], errors: string[] = [];
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    external.push(route.request().url()); return route.abort();
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    class KeyboardViewport extends EventTarget {
      overrideHeight: number | null = null;
      offsetTop = 0;
      offsetLeft = 0;
      scale = 1;
      get width(): number { return innerWidth; }
      get height(): number { return this.overrideHeight ?? innerHeight; }
    }
    const visible = new KeyboardViewport();
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: visible });
    window.addEventListener('test-keyboard-viewport', event => {
      if (!(event instanceof CustomEvent)) return;
      visible.overrideHeight = event.detail.height;
      visible.offsetTop = event.detail.top;
      visible.dispatchEvent(new Event('resize'));
      visible.dispatchEvent(new Event('scroll'));
    });
  });
  const keyboard = async (height: number | null, top = 0): Promise<void> => {
    await page.evaluate(detail => window.dispatchEvent(new CustomEvent('test-keyboard-viewport', { detail })), { height, top });
  };
  const reachable = async (): Promise<boolean[]> => page.evaluate(() => ['nickname', 'nickname-submit'].map(id => {
    const node = document.getElementById(id)!, rect = node.getBoundingClientRect(), visible = window.visualViewport!;
    if (rect.height < 44 || rect.width < 44 || rect.top < visible.offsetTop || rect.bottom > visible.offsetTop + visible.height) return false;
    return [[rect.left + 2, rect.top + 2], [rect.right - 2, rect.bottom - 2]].every(([x, y]) =>
      node.contains(document.elementFromPoint(x!, y!)));
  }));
  const check = async (name: string): Promise<void> => {
    await expect.poll(reachable).toEqual([true, true]);
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
  };
  await page.goto(process.env.NICKNAME_LAYOUT_URL!);
  await expect(page.locator('#phone-test-open')).toBeEnabled({ timeout: 15000 });
  await page.locator('#phone-test-open').click();
  await expect(page.locator('#nickname-form')).toBeVisible();
  await check('portrait-before-focus');
  const input = page.locator('#nickname');
  await input.focus();
  await page.setViewportSize({ width: 402, height: 774 });
  await keyboard(330, 64);
  await input.fill('Portrait-1');
  await check('portrait-keyboard');
  await keyboard(200, 48);
  await check('portrait-short-keyboard');
  await keyboard(null);
  await input.blur();
  await check('portrait-dismissed');
  await page.setViewportSize({ width: 874, height: 402 });
  await expect(page.locator('#score-screen')).not.toHaveClass(/compact-results/);
  await check('landscape');
  await input.focus();
  await keyboard(190, 20);
  await check('landscape-keyboard');
  await input.fill('Bad😀');
  await page.locator('#nickname-submit').click();
  await expect(page.locator('#nickname-error')).toBeVisible();
  await check('landscape-keyboard-error');
  await input.fill('Phone Cat-1');
  const target = await page.locator('#nickname-submit').boundingBox();
  await page.touchscreen.tap(target!.x + target!.width / 2, target!.y + target!.height / 2);
  await expect(page.locator('#ranked-status')).toHaveText('Simulated submission complete. Nothing was sent.');
  await keyboard(null);
  await expect(page.locator('#again')).toBeFocused();
  await expect(page.locator('#score-screen')).not.toHaveClass(/compact-results/);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});
