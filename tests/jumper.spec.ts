import { expect, test } from './browser-fixture';
import { encounters, hazardPose } from '../src/simulation';

test('real controls encounter, freeze, rewind and refork a seeded moving jumper', async ({ page }) => {
  test.setTimeout(30000);
  const target = encounters(19, 1).find(hazard => hazard.kind === 'jumper')!;
  await page.addInitScript(() => {
    Object.defineProperty(crypto, 'getRandomValues', { value: (array: Uint32Array) => { array[0] = 19; return array; } });
  });
  await page.goto('/'); await page.locator('#start').click();
  for (const depth of [1, 2]) {
    await page.keyboard.press('KeyW');
    await page.waitForFunction(depth => window.forkingHell.snapshot().depth === depth && !window.forkingHell.snapshot().transition, depth);
  }
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(() => window.forkingHell.snapshot().x >= 340);
  await page.keyboard.up('ArrowRight');
  await page.waitForFunction(id => window.forkingHell.diagnostics().visibleEncounters.includes(id), target.id);
  expect((await page.evaluate(() => window.forkingHell.snapshot())).covered).not.toContain(target.id);
  await page.keyboard.press('KeyW');
  await page.waitForFunction(() => window.forkingHell.snapshot().depth === 3 && !window.forkingHell.snapshot().transition);
  expect((await page.evaluate(() => window.forkingHell.snapshot())).covered).toContain(target.id);
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(id => window.forkingHell.diagnostics().encounterPoses.find(hazard => hazard.id === id)!.y > 25, target.id);
  await page.keyboard.up('ArrowRight');
  const frozen = await page.evaluate(id => ({
    state: window.forkingHell.snapshot(),
    pose: window.forkingHell.diagnostics().encounterPoses.find(hazard => hazard.id === id)!,
  }), target.id);
  await page.waitForTimeout(200);
  expect(await page.evaluate(id => window.forkingHell.diagnostics().encounterPoses.find(hazard => hazard.id === id)!, target.id)).toEqual(frozen.pose);
  await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(220); await page.keyboard.up('ArrowLeft');
  const reversed = await page.evaluate(id => ({
    state: window.forkingHell.snapshot(),
    pose: window.forkingHell.diagnostics().encounterPoses.find(hazard => hazard.id === id)!,
  }), target.id);
  expect(reversed.state.time).toBeLessThan(frozen.state.time);
  expect(reversed.pose.x).toBeCloseTo(hazardPose(target, reversed.state.time).x, 7);
  expect(reversed.pose.y).toBeCloseTo(hazardPose(target, reversed.state.time).y, 7);
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(id => window.forkingHell.snapshot().staged.includes(id), target.id);
  await page.keyboard.up('ArrowRight'); await page.keyboard.press('KeyS');
  await page.waitForFunction(() => window.forkingHell.snapshot().depth === 2 && !window.forkingHell.snapshot().transition);
  expect((await page.evaluate(() => window.forkingHell.snapshot())).converted).toBeGreaterThan(0);
  expect((await page.evaluate(() => window.forkingHell.snapshot())).gameOver).toBe(false);
});
