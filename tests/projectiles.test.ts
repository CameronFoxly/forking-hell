import { describe, expect, it } from 'vitest';
import { encounters, firingTime, Simulation, STEP } from '../src/simulation';
import type { Encounter } from '../src/simulation';
import { firstShooter, SHOOTER_SEED } from './encounter-fixtures';

const right = { move: 1, jump: false, branch: false, merge: false };
function settle(game: Simulation): void {
  for (let n = 0; n < 120 && game.transition; n++) game.step();
  expect(game.transition).toBeNull();
}
function scene(depth: number) {
  const shooter = firstShooter();
  const game = new Simulation(SHOOTER_SEED, undefined, (seed, chunk, enemies, jumpers) =>
    encounters(seed, chunk, enemies, jumpers).filter(hazard => hazard.id === shooter.id));
  game.player.x = shooter.x - 100;
  game.player.invulnerable = 100;
  for (let d = 0; d < depth; d++) { game.branch([shooter.id]); settle(game); }
  return { game, shooter };
}
function emit(game: Simulation, birth: number): void {
  game.time = birth - STEP / 2; game.step(right);
}
function emitCopies(game: Simulation, shooter: Encounter): void {
  for (const birth of game.branches.slice(0, -1).map(branch => firingTime(shooter, game.seed, branch.id, 0)).sort((a, b) => a - b)) emit(game, birth);
}

describe('projectile emission and permanent source lifetime', () => {
  it('does not backfill pre-existing flight when a copy is forked while time is held', () => {
    const { game, shooter } = scene(1);
    game.time = shooter.phase + .5;
    game.branch([shooter.id]); const copy = game.top.id; settle(game);
    expect([...game.shots.values()].filter(shot => shot.branchId === copy)).toEqual([]);
  });

  it.each(['branch', 'merge'] as const)('records lower-copy muzzles during a nested %s, not the moving top lane', kind => {
    const { game, shooter } = scene(2);
    if (kind === 'branch') game.branch([shooter.id]); else game.merge();
    for (let n = 0; n < 5; n++) game.step();
    const depth = game.depth - 1, copy = game.branches[depth]!.id;
    const eventAge = game.transition!.age + STEP / 2;
    const pivotY = game.surfaceAt(depth, shooter.x, eventAge).height + 13;
    const birth = firingTime(shooter, game.seed, copy, 0);
    emit(game, birth);
    const shot = [...game.shots.values()].find(s => s.branchId === copy && s.birth === birth)!;
    const speed = Math.hypot(shot.vx, shot.vy);
    expect(shot.x).toBeCloseTo(shooter.x + 13 * shot.vx / speed, 8);
    expect(shot.y).toBeCloseTo(pivotY + 13 * shot.vy / speed, 8);
    expect(game.shooterMuzzle(depth, shooter, birth, eventAge)).toEqual({ x: shot.x, y: shot.y });
    const launch = { ...shot };
    game.step();
    expect(shot).toEqual(launch);
  });

  it.each(['crossing', 'boundary'])('re-emits a living copy at the birth %s on-axis, preserving a reachable cached direction', boundary => {
    const { game, shooter } = scene(1);
    game.branch([shooter.id]); game.step();
    const copy = game.branches[1]!.id;
    const birth = firingTime(shooter, game.seed, copy, 0);
    emit(game, birth);
    const shot = [...game.shots.values()].find(s => s.branchId === copy && s.birth === birth)!;
    const launch = { ...shot };
    settle(game);
    expect(shot).toEqual(launch);
    const count = game.shots.size;
    game.time = boundary === 'crossing' ? birth - STEP : birth; game.step();
    if (boundary === 'crossing') emit(game, birth); else game.step(right);
    expect(game.shots.size).toBe(count);
    expect(game.shots.get(shot.id)).toBe(shot);
    const speed = Math.hypot(shot.vx, shot.vy), pose = game.turretPose(1, shooter, birth);
    expect(shot.x).toBeCloseTo(shooter.x + 13 * shot.vx / speed);
    expect(shot.y).toBeCloseTo(game.surfaceAt(1, shooter.x).height + 13 + 13 * shot.vy / speed);
    expect(shot.vx / speed).toBeCloseTo(pose.aim.x, 8); expect(shot.vy / speed).toBeCloseTo(pose.aim.y, 8);
    if (boundary === 'crossing') {
      expect(shot.vx).toBe(launch.vx); expect(shot.vy).toBe(launch.vy);
    }
  });

  it.each(['birth', 'expiry'])('keeps converted-source flight only until %s, without ghost replay or affecting main', boundary => {
    const { game, shooter } = scene(2);
    emitCopies(game, shooter);
    const parent = [...game.shots.values()].find(s => s.branchId === game.branches[1]!.id)!;
    const main = [...game.shots.values()].find(s => s.branchId === 0)!;
    game.stage(shooter.id); game.merge(); settle(game);
    expect(game.shotPose(parent)).not.toBeNull();
    game.time = boundary === 'birth' ? parent.birth : parent.birth + game.config.enemies.shotLife; game.step();
    game.time = parent.birth + .2; game.step();
    expect(game.shotPose(parent)).toBeNull();
    expect(game.shotsNear(shooter.x - 300, shooter.x + 300, -300, 300).has(parent)).toBe(false);
    expect(game.shotPose(main)).not.toBeNull();
    game.player.x = parent.x + parent.vx * .2;
    game.player.invulnerable = 0; const health = game.player.health;
    game.step({ ...right, move: -1 }); expect(game.player.health).toBe(health);
    for (let c = 30; c < 70; c++) game.nearby(c * 480, (c + 1) * 480);
    const count = game.shots.size;
    const next = firingTime(shooter, game.seed, 0, 1);
    emit(game, next);
    expect(game.shots.size).toBe(count + 1);
    expect([...game.shots.values()].filter(s => s.birth === next).map(s => s.branchId)).toEqual([0]);
  });

  it('does not revive shots that had already expired when their source was destroyed', () => {
    const { game, shooter } = scene(2);
    emitCopies(game, shooter);
    const shot = [...game.shots.values()].find(s => s.branchId === game.branches[1]!.id)!;
    game.time = shot.birth + game.config.enemies.shotLife + .2;
    game.stage(shooter.id); game.merge(); settle(game);
    game.time = shot.birth + game.config.enemies.shotLife - .1; game.step();
    expect(game.shotPose(shot)).toBeNull();
  });

  it('keeps top copies absent, stages at ordinary switch height, and keeps main dangerous', () => {
    const { game, shooter } = scene(1);
    expect(game.isOrdinaryActive(1, shooter)).toBe(false);
    expect(game.isOrdinaryActive(0, shooter)).toBe(true);
    emit(game, firingTime(shooter, game.seed, 0, 0));
    expect([...game.shots.values()].map(shot => shot.branchId)).toEqual([0]);
    game.player.x = shooter.x; game.player.invulnerable = 0;
    game.step();
    expect(game.top.staged.has(shooter.id)).toBe(true);
    expect(game.player.health).toBe(3);
    const main = scene(0).game;
    main.player.x = shooter.x; main.player.invulnerable = 0; main.step();
    expect(main.player.health).toBe(2);
  });

  it('retires absent-top replay without converting the living copy and re-enables it only on a genuine lower-source crossing', () => {
    const { game, shooter } = scene(2);
    emitCopies(game, shooter);
    const parent = game.branches[1]!.id;
    const shot = [...game.shots.values()].find(shot => shot.branchId === parent)!;
    game.merge(); settle(game);
    expect(game.isConverted(1, shooter.id)).toBe(false);
    expect(game.shotPose(shot)).not.toBeNull();
    const next = firingTime(shooter, game.seed, 0, 1);
    emit(game, next);
    expect([...game.shots.values()].filter(shot => shot.birth === next).map(shot => shot.branchId)).toEqual([0]);
    game.time = shot.birth; game.step();
    expect(game.shotPose(shot)).toBeNull();
    emit(game, shot.birth);
    expect(game.shotPose(shot)).toBeNull();
    game.branch([shooter.id]); settle(game);
    expect(game.shotPose(shot)).toBeNull();
    emit(game, shot.birth);
    expect(game.shots.get(shot.id)).toBe(shot);
    expect(game.shotPose(shot)).not.toBeNull();
    expect([...game.shots.values()].some(shot => shot.branchId === game.top.id)).toBe(false);
  });

  it('lets removed-copy airborne flight finish, then clears every index without reusing its owner', () => {
    const { game, shooter } = scene(2);
    emitCopies(game, shooter); const removed = game.branches[1]!.id;
    const shot = [...game.shots.values()].find(shot => shot.branchId === removed)!;
    game.merge(); settle(game); game.merge(); settle(game);
    expect(game.depth).toBe(0);
    expect(game.shotPose(shot)).not.toBeNull();
    game.time = shot.birth + game.config.enemies.shotLife; game.step();
    expect([...game.shots.values()].some(s => s.branchId === removed)).toBe(false);
    expect([...game.shotsNear(shooter.x - 300, shooter.x + 300, -300, 300)].some(s => s.branchId === removed)).toBe(false);
    game.branch([shooter.id]); settle(game);
    expect(game.top.id).not.toBe(removed);
    expect([...game.shots.values()].some(s => s.branchId === game.top.id)).toBe(false);
    const next = firingTime(shooter, game.seed, 0, 1);
    emit(game, next);
    expect([...game.shots.values()].some(s => s.branchId === game.top.id)).toBe(false);
    expect([...game.shots.values()].some(s => s.branchId === 0 && s.birth === next)).toBe(true);
  });
});
