import { test, expect } from './browser-fixture';
import { writeFileSync } from 'node:fs';
import { replayFixture } from './replay-fixture';

test('normal controls fork the shared visible world after the gated entrance', async ({ page }) => {
  await page.goto('/');
  await page.locator('#start:enabled').click();
  await page.waitForFunction(() => document.body.dataset.state === 'playing');
  for (const depth of [1, 2]) {
    await page.keyboard.press('KeyW');
    await page.waitForFunction(depth => window.forkingHell.snapshot().depth === depth && !window.forkingHell.snapshot().transition, depth);
    const snapshot = await page.evaluate(() => window.forkingHell.snapshot());
    expect(snapshot.covered).toContain('0:0');
    expect(snapshot.time).toBe(0);
    expect(snapshot.health).toBe(3);
  }
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(() => window.forkingHell.snapshot().x > 120);
  await page.keyboard.up('ArrowRight');
  await page.locator('#pause').click();
  const paused = await page.evaluate(() => window.forkingHell.snapshot());
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => window.forkingHell.snapshot())).toEqual(paused);
});

for (const mode of ['travel', 'forks'] as const) {
  test(`ranked ${mode} has exact Node/browser and rendered/headless checkpoint parity`, async ({ page }, info) => {
    test.setTimeout(90000);
    await page.goto('/tests/render-fixture.html');
    await page.waitForFunction(() => !!window.replayRenderProbe);
    const expected = replayFixture(11, 1800, mode);
    const actual = await page.evaluate(mode => window.replayRenderProbe(mode, 7), mode);
    writeFileSync(info.outputPath('node.json'), expected.final);
    for (const [name, checkpoint] of Object.entries(actual)) writeFileSync(info.outputPath(`${name}.json`), checkpoint);
    for (const [name, checkpoint] of Object.entries(actual)) {
      expect(checkpoint === expected.final, `${name} checkpoint must match exactly`).toBe(true);
    }
    writeFileSync(info.outputPath('coverage.json'), JSON.stringify(expected.stats, null, 2));
  });
}
