import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';

test.use({ trace: 'off', video: 'off' });
test('local inspector reproduces retained evidence without remote requests', async ({ page }, info) => {
  const source = process.env.REPLAY_EVIDENCE, screenshot = process.env.REPLAY_SCREENSHOT;
  test.skip(!source || info.project.name !== 'chromium', 'Requires an operator-selected private export and local viewer.');
  const raw = await readFile(source!, 'utf8'), data = JSON.parse(raw);
  const errors: string[] = [], external: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (new URL(request.url()).origin !== 'http://127.0.0.1:4175') external.push(request.url()); });
  await page.goto('/');
  await expect(page.locator('#file')).toBeEnabled();
  await page.locator('#file').setInputFiles(source!);
  await expect(page.locator('#status')).toContainText('Input chain and receipts checked');
  await expect(page.locator('#nickname')).toHaveText(data.nickname);
  await expect(page.locator('#credits')).toHaveText(String(data.result.aiCredits));
  const tick = async () => Number((await page.locator('#tick').innerText()).match(/Tick (\d+)/)![1]);
  await page.locator('#step').click();
  expect(await tick()).toBe(1);
  await page.waitForTimeout(150);
  expect(await tick()).toBe(1);
  await page.locator('#speed').selectOption('0.25');
  await page.locator('#play').click();
  await expect.poll(tick).toBeGreaterThan(2);
  await page.locator('#play').click();
  const paused = await tick();
  await page.waitForTimeout(150);
  expect(await tick()).toBe(paused);
  await page.keyboard.press('.');
  expect(await tick()).toBe(paused + 1);
  await page.locator('#speed').selectOption('4');
  await page.keyboard.press('Space');
  await expect.poll(tick).toBeGreaterThan(150);
  await page.locator('#play').click();
  if (screenshot) await page.screenshot({ path: screenshot, fullPage: true });
  await page.locator('#play').click();
  await expect(page.locator('#match')).toHaveText('Exact terminal match', { timeout: 20000 });
  await expect(page.locator('#playback-credits')).toHaveText(String(data.result.aiCredits));
  expect(await tick()).toBe(data.result.tick);
  await page.locator('#restart').click();
  expect(await tick()).toBe(0);
  await expect(page.locator('#match')).toHaveText('Not yet reproduced');
  for (const [content, message] of [
    ['{', 'Cannot read replay JSON'],
    [JSON.stringify({ ...data, chunks: data.chunks.slice(1) }), 'Missing accepted input chunks'],
    [JSON.stringify({ ...data, ruleset: 'unsupported' }), 'Unsupported ruleset'],
    [JSON.stringify({ ...data, schema: 'unsupported' }), 'Unsupported replay export schema'],
  ]) {
    await page.locator('#file').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from(content!) });
    await expect(page.locator('#error')).toContainText(message!);
    await expect(page.locator('#play')).toBeDisabled();
  }
  const name = '<img src="https://invalid.example/" onerror="alert(1)">';
  await page.locator('#file').setInputFiles({ name: 'text-only.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...data, nickname: name })) });
  await expect(page.locator('#nickname')).toHaveText(name);
  expect(await page.locator('#nickname img').count()).toBe(0);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});
