import { expect, test } from './browser-fixture';
import { DEFAULTS, tuningDocument } from '../src/tuning';
import { firstShooter, SHOOTER_SEED } from './encounter-fixtures';
import { firingTime, PLAYER_HURT_HEIGHT, PLAYER_HURT_WIDTH } from '../src/simulation';

test('a real full-speed upper runner meets the led first shot but can jump away from its committed course', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(crypto, 'getRandomValues', { value: (array: Uint32Array) => { array[0] = 42; return array; } });
  });
  for (const dodge of [false, true]) {
    await page.goto('/'); await page.locator('#start').click();
    await page.keyboard.press('KeyW');
    await page.waitForFunction(() => window.forkingHell.snapshot().depth === 1 && !window.forkingHell.snapshot().transition);
    expect(await page.evaluate(() => window.forkingHell.snapshot().covered)).toContain('0:1');
    const observation = page.evaluate(({ height, halfWidth, halfHeight }) => new Promise<{ closest: number; health: number; births: number[]; aimCount: number }>(resolve => {
      let closest = Infinity;
      const aims = new Set<string>(), births = new Set<number>();
      const sample = (): void => {
        const state = window.forkingHell.snapshot();
        const shot = window.forkingHell.projectiles().shots.find(shot => shot.id === '0/0:1/0');
        if (shot) {
          births.add(shot.birth); aims.add(`${shot.vx}/${shot.vy}`);
          closest = Math.min(closest, Math.max(Math.abs(state.x - shot.pose.x) / halfWidth, Math.abs(state.y + height + 13.5 - shot.pose.y) / halfHeight));
        }
        if (state.time >= 1.65 || state.gameOver) resolve({ closest, health: state.health, births: [...births], aimCount: aims.size });
        else requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    }), { height: DEFAULTS.branches.height, halfWidth: PLAYER_HURT_WIDTH / 2 + 2, halfHeight: PLAYER_HURT_HEIGHT / 2 + 2 });
    await page.keyboard.down('ArrowRight');
    if (dodge) {
      await page.waitForFunction(() => window.forkingHell.snapshot().time >= .84);
      await page.keyboard.down('Space');
    }
    const result = await observation;
    await page.keyboard.up('ArrowRight'); await page.keyboard.up('Space');
    expect(result.births).toHaveLength(1); expect(result.births[0]).toBeLessThan(.3);
    expect(result.aimCount).toBe(1);
    expect(result.closest <= 1).toBe(!dodge);
    expect(result.health).toBe(dodge ? 3 : 2);
  }
});

test('branching from a touched switch preserves all three hearts with no prior hit protection', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(crypto, 'getRandomValues', { value: (array: Uint32Array) => { array[0] = 42; return array; } });
  });
  await page.goto('/'); await page.locator('#start').click();
  const config = structuredClone(DEFAULTS);
  // Delay projectiles beyond the approach so no post-hit invulnerability can mask the body bug.
  config.enemies.firingRate = .25;
  await page.locator('#tuning-toggle').click();
  await page.locator('#tuning-file').setInputFiles({ name: 'isolate-switch-body.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(tuningDocument(config))) });
  await page.locator('#tuning-apply').click(); await page.locator('#tuning-close').click(); await page.locator('#game').focus();
  await page.keyboard.press('KeyW');
  await page.waitForFunction(() => window.forkingHell.snapshot().depth === 1 && !window.forkingHell.snapshot().transition);
  await page.keyboard.down('ArrowRight');
  await page.evaluate(() => new Promise<void>(resolve => {
    const sample = (): void => {
      const game = window.forkingHell.snapshot();
      const target = window.forkingHell.diagnostics().encounterPoses.find(hazard => hazard.id === '0:0')!;
      if (game.x >= target.x - 4) {
        document.getElementById('game')!.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true }));
        resolve();
      } else requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }));
  await page.keyboard.up('ArrowRight');
  await page.waitForTimeout(200);
  const before = await page.evaluate(() => ({
    ...window.forkingHell.snapshot(),
    targetX: window.forkingHell.diagnostics().encounterPoses.find(hazard => hazard.id === '0:0')!.x,
  }));
  expect(before.gameOver).toBe(false);
  expect(before.health).toBe(3);
  expect(await page.evaluate(() => window.forkingHell.projectiles().shots)).toEqual([]);
  expect(before.staged).toContain('0:0');
  expect(Math.abs(before.x - before.targetX)).toBeLessThan(18);
  await page.keyboard.press('KeyW');
  await page.waitForFunction(() => window.forkingHell.snapshot().depth === 2 && !window.forkingHell.snapshot().transition);
  expect(await page.evaluate(() => window.forkingHell.snapshot().health)).toBe(before.health);
});

test('nested moving shooters render flight from the exact fractional muzzle, not a target lane', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Test-only deterministic renderer fixture is not distributed.');
  await page.goto('/tests/render-fixture.html'); await page.waitForFunction(() => Boolean(window.muzzleProbe));
  for (const kind of ['branch', 'merge'] as const) {
    const colors = await page.evaluate(async kind => {
      const probe = await window.muzzleProbe(kind);
      const image = new Image(); image.src = probe.image; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
      return probe.points.map(point => [...context.getImageData(Math.round(point.x) - probe.left, probe.top - Math.round(point.y), 1, 1).data]);
    }, kind);
    expect(colors.length).toBe(kind === 'branch' ? 3 : 2);
    for (const color of colors) expect(color).toEqual([255, 211, 148, 255]);
  }
});

test('keyboard-driven nested lift, rewind, merge and recross never emit from a converted source', async ({ page }) => {
  test.setTimeout(45000);
  await page.addInitScript(seed => {
    Object.defineProperty(crypto, 'getRandomValues', { value: (array: Uint32Array) => { array[0] = seed; return array; } });
  }, SHOOTER_SEED);
  await page.goto('/'); await page.locator('#tuning-toggle').click();
  const config = structuredClone(DEFAULTS);
  config.character.speed = 90;
  config.enemies.firingRate = 1; config.enemies.shotSpeed = 86;
  config.branches.liftDuration = .8; config.branches.collapseDuration = .2;
  const shooter = firstShooter(SHOOTER_SEED, config.enemies);
  const eventXs = [0, 1, 2].map(owner => 64 + config.character.speed * firingTime(shooter, SHOOTER_SEED, owner, 0));
  const before = Math.min(...eventXs) - 12, after = Math.max(...eventXs) + 12;
  await page.locator('#tuning-file').setInputFiles({ name: 'projectiles.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(tuningDocument(config))) });
  await page.locator('#tuning-apply').click(); await page.locator('#tuning-close').click(); await page.locator('#game').focus();
  for (let n = 0; n < 2; n++) {
    await page.keyboard.press('KeyW');
    await page.waitForFunction(depth => window.forkingHell.snapshot().depth === depth && window.forkingHell.snapshot().transition === null, n + 1);
  }
  await page.keyboard.down('KeyD');
  await page.waitForFunction(x => window.forkingHell.snapshot().x >= x, before);
  await page.keyboard.up('KeyD');
  await page.keyboard.press('KeyW');
  await page.waitForFunction(() => window.forkingHell.snapshot().depth === 3);
  await page.keyboard.down('KeyD');
  await page.waitForFunction(x => window.forkingHell.snapshot().x >= x, after);
  await page.keyboard.up('KeyD');
  const emitted = await page.evaluate(() => window.forkingHell.projectiles());
  expect(emitted.shots.filter(shot => shot.sourceId === shooter.id)).toHaveLength(3);
  expect(emitted.sources.filter(source => source.sourceId === shooter.id && source.active)).toHaveLength(3);
  await page.keyboard.down('KeyA'); await page.waitForFunction(x => window.forkingHell.snapshot().x <= x, before); await page.keyboard.up('KeyA');
  await page.keyboard.down('KeyD'); await page.waitForFunction(x => window.forkingHell.snapshot().x >= x, after); await page.keyboard.up('KeyD');
  const replay = await page.evaluate(() => window.forkingHell.projectiles());
  for (const shot of replay.shots.filter(shot => shot.sourceId === shooter.id)) {
    const source = replay.sources.find(source => source.id === `${shot.branchId}/${shot.sourceId}`)!;
    const speed = Math.hypot(shot.vx, shot.vy);
    expect(shot.x).toBeCloseTo(source.pivot.x + 13 * shot.vx / speed);
    expect(shot.y).toBeCloseTo(source.pivot.y + 13 * shot.vy / speed);
  }
  await page.keyboard.down('KeyD'); await page.waitForFunction(x => window.forkingHell.snapshot().x >= x - 10, shooter.x);
  await page.waitForFunction(id => window.forkingHell.snapshot().staged.includes(id), shooter.id);
  await page.keyboard.up('KeyD');
  await page.keyboard.press('KeyS');
  await page.waitForFunction(() => window.forkingHell.snapshot().depth === 2 && window.forkingHell.snapshot().transition === null);
  const converted = await page.evaluate(id => window.forkingHell.projectiles().sources.find(source => source.sourceId === id && source.converted)!.branchId, shooter.id);
  await page.keyboard.down('KeyA'); await page.waitForFunction(x => window.forkingHell.snapshot().x <= x, before); await page.keyboard.up('KeyA');
  await page.keyboard.down('KeyD'); await page.waitForFunction(x => window.forkingHell.snapshot().x >= x, after); await page.keyboard.up('KeyD');
  const final = await page.evaluate(() => ({ snapshot: window.forkingHell.snapshot(), ...window.forkingHell.projectiles() }));
  expect(final.snapshot.gameOver).toBe(false);
  expect(final.shots.some(shot => shot.branchId === converted && shot.sourceId === shooter.id)).toBe(false);
  expect(final.shots.some(shot => shot.branchId === 0 && shot.sourceId === shooter.id)).toBe(true);
});
