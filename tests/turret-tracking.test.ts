import { describe, expect, it } from 'vitest';
import { encounters, firingTime, Simulation, STEP } from '../src/simulation';
import { aimDelta, trackAim } from '../src/turret';
import type { Vector } from '../src/turret';

const idle = { move: 0, jump: false, branch: false, merge: false };
const shooter = encounters(42, 0)[1]!;
const delta = (a: Vector, b: Vector): number => Math.abs(Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y));
const direct = (game: Simulation): Vector => {
  const pivot = game.shooterPivot(0, shooter);
  const x = game.player.x - pivot.x, y = game.playerWorldY + 13.5 - pivot.y, length = Math.hypot(x, y);
  return { x: x / length, y: y / length };
};
const scene = () => {
  const game = new Simulation(42, undefined, (_seed, chunk) => chunk ? [] : [shooter], () => [], () => []);
  game.player.x = shooter.x - 80; game.player.invulnerable = 100;
  return game;
};
function runTo(game: Simulation, time: number): void {
  for (let n = 0; Math.abs(time - game.time) > 1e-10 && n < 1000; n++) {
    game.step({ ...idle, move: Math.sign(time - game.time) }, Math.min(STEP, Math.abs(time - game.time)));
  }
  expect(game.time).toBeCloseTo(time, 9);
}

describe('continuous turret tracking', () => {
  it.each(['branch', 'merge'] as const)('tracks a stationary %s instead of waiting for another shot', kind => {
    const game = scene();
    if (kind === 'merge') { game.branch([]); while (game.transition) game.step(); }
    game.step({ ...idle, move: 1 });
    const time = game.time, before = game.turretPose(0, shooter).aim;
    game[kind]();
    let previous = before, movement = 0;
    while (game.transition) {
      game.step();
      const aim = game.turretPose(0, shooter).aim, turn = delta(previous, aim);
      expect(turn).toBeLessThanOrEqual(4 * Math.PI * STEP + 1e-8);
      movement += turn; previous = aim;
    }
    expect(game.time).toBe(time);
    expect(movement).toBeGreaterThan(.2);
    for (let n = 0; n < 2; n++) {
      game.step();
      expect(delta(previous, game.turretPose(0, shooter).aim)).toBeLessThanOrEqual(4 * Math.PI * STEP + 1e-8);
      previous = game.turretPose(0, shooter).aim;
    }
    expect(delta(game.turretPose(0, shooter).aim, direct(game))).toBeLessThan(.03);
  });

  it('limits angular movement through airborne prediction, side crossings and actual firing boundaries', () => {
    const game = scene();
    game.player.x = shooter.x - 60;
    const seen = new Set<string>();
    let previous = game.turretPose(0, shooter).aim, maxTurn = 0, births = 0;
    for (let n = 0; n < 180; n++) {
      game.step({ ...idle, move: n < 90 ? 1 : -1, jump: n >= 2 && n < 22 });
      const pose = game.turretPose(0, shooter);
      maxTurn = Math.max(maxTurn, delta(previous, pose.aim));
      for (const shot of game.shots.values()) if (!seen.has(shot.id)) {
        seen.add(shot.id); births++;
        const speed = Math.hypot(shot.vx, shot.vy), aim = { x: shot.vx / speed, y: shot.vy / speed };
        expect(delta(previous, aim)).toBeLessThanOrEqual(4 * Math.PI * STEP + 1e-8);
        const birthPose = game.turretPose(0, shooter, shot.birth);
        expect(shot.x).toBeCloseTo(birthPose.muzzle.x, 8);
        expect(shot.y).toBeCloseTo(birthPose.muzzle.y, 8);
        expect(delta(aim, birthPose.aim)).toBeLessThan(1e-8);
      }
      previous = pose.aim;
    }
    expect(births).toBeGreaterThan(0);
    expect(maxTurn).toBeLessThanOrEqual(4 * Math.PI * STEP + 1e-8);
  });

  it('takes the short arc across the angle seam and blends toward prediction before firing', () => {
    const vector = (angle: number): Vector => ({ x: Math.cos(angle), y: Math.sin(angle) });
    const from = vector(Math.PI - .02), to = vector(-Math.PI + .02);
    const wrapped = trackAim(from, to, to, 0, STEP);
    expect(aimDelta(from, wrapped)).toBeCloseTo(.04, 8);
    const direct = vector(Math.PI), prediction = vector(Math.PI / 2);
    let aim = direct;
    for (let n = 1; n <= 45; n++) {
      const next = trackAim(aim, direct, prediction, n / 45, STEP);
      expect(delta(aim, next)).toBeLessThanOrEqual(4 * Math.PI * STEP + 1e-8);
      expect(delta(next, prediction)).toBeLessThan(delta(aim, prediction));
      aim = next;
    }
    expect(delta(aim, prediction)).toBeLessThan(1e-8);
  });

  it('keeps surviving and newly materialized sources continuous through moving nested transitions and reversals', () => {
    const game = scene();
    const poses = () => new Map(game.branches.flatMap((branch, depth) =>
      game.isOrdinaryActive(depth, shooter) ? [[branch.id, game.turretPose(depth, shooter).aim] as const] : []));
    for (let n = 0; n < 180; n++) {
      if (n === 5 || n === 30) game.branch([]);
      if (n === 60 || n === 90) game.merge();
      const before = poses();
      game.step({ ...idle, move: n % 17 < 8 ? 1 : n % 17 < 12 ? -1 : 0, jump: n > 100 && n < 115 });
      for (const [id, aim] of poses()) if (before.has(id)) {
        expect(delta(before.get(id)!, aim)).toBeLessThanOrEqual(4 * Math.PI * STEP + 1e-8);
      }
    }
    expect(game.depth).toBe(0);
  });

  it('retargets only a genuine changed-geometry rebirth that cannot reach the cached ray, then replays it exactly', () => {
    const game = scene();
    game.branch([]); while (game.transition) game.step();
    const birth = firingTime(shooter, game.seed, 0, 0);
    runTo(game, birth + STEP / 4);
    const shot = game.shots.get(`0/${shooter.id}/0`)!;
    const original = { ...shot }, count = game.shots.size;
    runTo(game, birth - .0001);
    game.merge(); while (game.transition) game.step();
    for (let n = 0; n < 3; n++) game.step();
    expect(shot).toEqual(original);
    const before = game.turretPose(0, shooter).aim;
    expect(delta(before, { x: original.vx, y: original.vy })).toBeGreaterThan(.1);
    game.step({ ...idle, move: 1 }, .0002);
    expect(game.shots.get(shot.id)).toBe(shot);
    expect(game.shots.size).toBeLessThanOrEqual(count);
    expect(shot.vy).not.toBe(original.vy);
    const pose = game.turretPose(0, shooter, birth), speed = Math.hypot(shot.vx, shot.vy);
    expect(delta(before, pose.aim)).toBeLessThanOrEqual(4 * Math.PI * .0001 + 1e-8);
    expect(shot.x).toBeCloseTo(pose.muzzle.x, 8); expect(shot.y).toBeCloseTo(pose.muzzle.y, 8);
    expect(shot.vx / speed).toBeCloseTo(pose.aim.x, 8); expect(shot.vy / speed).toBeCloseTo(pose.aim.y, 8);
    const changed = { ...shot }, replay = game.clone();
    for (const simulation of [game, replay]) {
      runTo(simulation, birth - .0001); runTo(simulation, birth + .0001);
      expect(simulation.shots.get(shot.id)).toEqual(changed);
    }
    expect(game).toEqual(replay);
  });

  it.each([0, .0001])('keeps already-born flight fixed while support moves %s seconds after birth, without duplicate emission', offset => {
    const game = scene(), birth = firingTime(shooter, game.seed, 0, 0);
    runTo(game, birth - .0001);
    game.step({ ...idle, move: 1 }, .0001 + offset + 1e-12);
    const shot = game.shots.get(`0/${shooter.id}/0`)!;
    expect(shot).toBeDefined();
    const original = { ...shot }, count = game.shots.size, time = game.time;
    game.branch([]); while (game.transition) game.step();
    for (let n = 0; n < 3; n++) game.step();
    expect(game.time).toBe(time);
    expect(shot).toEqual(original);
    expect(delta(game.turretPose(0, shooter).aim, { x: shot.vx, y: shot.vy })).toBeGreaterThan(.2);
    game.step({ ...idle, move: 1 });
    expect(shot).toEqual(original); expect(game.shots.size).toBe(count);
    game.setPaused(true);
    const paused = game.clone(); game.step({ ...idle, branch: true, move: 1 });
    expect(game).toEqual(paused);
  });

  it('restores a cached ray after its local aiming state was evicted', () => {
    const game = scene(), birth = firingTime(shooter, game.seed, 0, 0);
    runTo(game, birth + .01);
    const shot = game.shots.get(`0/${shooter.id}/0`)!, original = { ...shot }, x = game.player.x;
    game.player.x += 1200; game.step();
    game.player.x = x; game.time = birth - .0001;
    game.step({ ...idle, move: 1 }, .0002);
    expect(shot.vx).toBe(original.vx); expect(shot.vy).toBe(original.vy);
    expect(game.shots.get(shot.id)).toBe(shot);
  });
});
