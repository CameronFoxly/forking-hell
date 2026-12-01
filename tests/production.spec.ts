import { expect, test } from './browser-fixture';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

async function observeMusic(page: Page): Promise<void> {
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
}

test('production removes Tune at build time while keeping menu, tutorial, gameplay and audio preferences', async ({ page }) => {
  test.skip(!process.env.PREVIEW_URL, 'Runs against a built production preview, including its Pages subpath.');
  await observeMusic(page);
  const active = () => page.evaluate(() => window.musicProbe.sources.filter(s => s.active).length);
  const response = await page.goto('./?tune=1&dev=true');
  expect(await response!.text()).not.toContain('tuning-panel');
  const icon = await page.locator('link[rel="icon"]').getAttribute('href');
  expect(icon).toMatch(/^\.\/favicon\.png\?v=[a-f0-9]{12}$/);
  const favicon = await page.request.get(new URL(icon!, page.url()).href);
  expect(favicon.ok()).toBe(true);
  expect(await favicon.body()).toEqual(readFileSync('public/favicon.png'));
  const dimensions = await page.evaluate(async () => {
    const image = new Image(); image.src = document.querySelector<HTMLLinkElement>('link[rel="icon"]')!.href;
    await image.decode(); return [image.naturalWidth, image.naturalHeight];
  });
  expect(dimensions).toEqual([116, 116]);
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

test('extracted HTML5 runs inside a sandboxed responsive iframe with real input and gesture-gated music', async ({ page, context }, info) => {
  test.skip(!process.env.PREVIEW_URL, 'Runs against the actual extracted production archive.');
  test.setTimeout(90000);
  await observeMusic(page);
  const failures: string[] = [];
  page.on('pageerror', error => failures.push(error.message));
  page.on('response', response => { if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`); });
  const source = new URL('./', process.env.PREVIEW_URL).href;
  const host = new URL('__embed-check.html', source).href;
  await page.route(host, route => route.fulfill({ contentType: 'text/html',
    body: `<meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body{margin:0;background:#111}iframe{display:block;border:0;width:min(960px,100vw);height:min(600px,100dvh)}</style><iframe title="Forking Hell" sandbox="allow-scripts allow-same-origin allow-pointer-lock" allow="autoplay; fullscreen" src="${source}"></iframe>` }));
  await page.goto(host);
  expect((await page.locator('iframe').boundingBox())!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  const frame = page.frameLocator('iframe');
  await expect(frame.locator('#start')).toBeEnabled();
  const child = page.frames().find(candidate => candidate.parentFrame() && candidate.url() === source)!;
  const active = () => child.evaluate(() => window.musicProbe.sources.filter(s => s.active).length);
  expect(await active()).toBe(0);
  await expect(frame.locator('#tuning-toggle, #tuning-panel')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('embedded-menu.png') });
  await frame.locator('#tutorial-start').click();
  await expect(frame.locator('body')).toHaveAttribute('data-state', 'tutorial');
  await expect(frame.locator('#tutorial-next')).toHaveAttribute('aria-disabled', 'false');
  expect(await active()).toBe(0);
  await frame.locator('#tutorial-exit').click(); await frame.locator('#start').click();
  await expect(frame.locator('body')).toHaveAttribute('data-state', 'playing');
  await expect.poll(active, { timeout: 15000 }).toBe(1);
  if (info.project.name === 'touch') {
    const right = await frame.locator('[data-control="right"]').boundingBox();
    const jump = await frame.locator('[data-control="jump"]').boundingBox();
    const client = await context.newCDPSession(page);
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [right!, jump!].map((box, id) => ({
      x: box.x + box.width / 2, y: box.y + box.height / 2, id,
    })) });
    await page.waitForTimeout(250);
    expect(await child.evaluate(() => window.forkingHell.snapshot().y)).toBeGreaterThan(0);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await client.detach();
  } else {
    await frame.locator('#game').focus();
    await page.keyboard.down('ArrowRight'); await page.waitForTimeout(150); await page.keyboard.up('ArrowRight');
  }
  expect(await child.evaluate(() => window.forkingHell.snapshot().x)).toBeGreaterThan(64);
  await page.screenshot({ path: info.outputPath('embedded-game.png') });
  await frame.locator('#pause').click(); expect(await active()).toBe(0);
  const time = await child.evaluate(() => window.forkingHell.snapshot().time);
  await page.waitForTimeout(150); expect(await child.evaluate(() => window.forkingHell.snapshot().time)).toBe(time);
  await frame.locator('#resume').click(); await expect.poll(active).toBe(1);
  await frame.locator('#pause').click(); await frame.locator('#music').uncheck();
  await frame.locator('#resume').click(); expect(await active()).toBe(0);
  if (info.project.name === 'touch') {
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(async () => (await page.locator('iframe').boundingBox())!.width).toBe(390);
    await expect(frame.locator('[data-control="jump"]')).toBeVisible();
    await expect.poll(() => child.evaluate(() => {
      const box = document.querySelector('canvas')!.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth + .5 && box.top >= 0 && box.bottom <= innerHeight + .5;
    })).toBe(true);
    await page.screenshot({ path: info.outputPath('embedded-portrait.png') });
  }
  expect(failures).toEqual([]);
});
