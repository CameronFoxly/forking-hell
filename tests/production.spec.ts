import { expect, test } from './browser-fixture';

test('production removes Tune at build time while keeping menu, tutorial, gameplay and audio preferences', async ({ page }) => {
  test.skip(!process.env.PREVIEW_URL, 'Runs against a built production preview, including its Pages subpath.');
  await page.addInitScript(() => {
    window.musicProbe = { sources: [], effects: 0 };
    const create = AudioContext.prototype.createBufferSource;
    AudioContext.prototype.createBufferSource = function () {
      const node = create.call(this), record = { node, active: false, offset: 0 };
      window.musicProbe.sources.push(record);
      const start = node.start.bind(node), stop = node.stop.bind(node), disconnect = node.disconnect.bind(node);
      node.start = (...args) => { record.active = true; start(...args); };
      node.stop = (...args) => { record.active = false; stop(...args); };
      node.disconnect = () => { record.active = false; disconnect(); };
      return node;
    };
  });
  const active = () => page.evaluate(() => window.musicProbe.sources.filter(s => s.active).length);
  const response = await page.goto('./?tune=1&dev=true');
  expect(await response!.text()).not.toContain('tuning-panel');
  const script = await page.locator('script[type="module"]').getAttribute('src');
  const bundle = await page.request.get(new URL(script!, page.url()).href);
  expect(bundle.ok()).toBe(true);
  expect(await bundle.text()).not.toContain('tuning-export');
  await expect(page.locator('#tuning-toggle, #tuning-panel, #tuning-file')).toHaveCount(0);
  await expect(page.locator('#start')).toBeEnabled();
  await page.keyboard.press('KeyT'); expect(await active()).toBe(0);
  await page.locator('#tutorial-start').click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'tutorial');
  await page.waitForFunction(() => window.forkingHell.tutorial()?.finished);
  expect(await active()).toBe(0);
  await page.locator('#tutorial-pause').click(); await expect(page.locator('#music')).toBeChecked();
  await page.locator('#main-menu').click(); expect(await active()).toBe(0);
  await page.locator('#start').click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  await expect.poll(active, { timeout: 15000 }).toBe(1);
  expect(await page.evaluate(() => window.forkingHell.diagnostics().recordEligible)).toBe(true);
  await page.keyboard.down('ArrowRight'); await page.waitForTimeout(120); await page.keyboard.up('ArrowRight');
  expect(await page.evaluate(() => window.forkingHell.snapshot().x)).toBeGreaterThan(64);
  await page.locator('#pause').click(); expect(await active()).toBe(0);
  await page.locator('#music').uncheck(); await page.locator('#resume').click();
  expect(await active()).toBe(0);
  await page.locator('#pause').click(); await page.locator('#main-menu').click();
  await expect(page.locator('#start')).toBeFocused();
});
