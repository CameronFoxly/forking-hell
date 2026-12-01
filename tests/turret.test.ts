import { describe, expect, it } from 'vitest';
import { encounters, firingPeriod, firingTime, firingWindow, Simulation, STEP } from '../src/simulation';
import { recordAim, sampleAim, TURRET, turretAim, turretMuzzle } from '../src/turret';
import type { AimSample } from '../src/turret';
import { interceptTime } from '../src/intercept';

const right = { move: 1, jump: false, branch: false, merge: false };
const shooter = encounters(42, 0)[1]!;
const scene = () => {
  const game = new Simulation(42, undefined, (_seed, chunk) => chunk ? [] : [shooter], () => [], () => []);
  game.player.invulnerable = 100;
  return game;
};

describe('signed turret aiming and charge', () => {
  it('uses the exact branch-jittered firing boundary for a 0.75-second fade and immediate reset', () => {
    for (const seed of [0, 42, 731]) for (const branch of [0, 1, 7]) for (const cycle of [-5, 0, 3]) {
      const birth = firingTime(shooter, seed, branch, cycle);
      for (const [before, charge] of [[.8, 0], [.75, 0], [.375, .5], [1e-7, 1 - 1e-7 / .75]]) {
        const window = firingWindow(shooter, seed, branch, birth - before!);
        expect(window.birth).toBe(birth); expect(window.charge).toBeCloseTo(charge!, 8);
      }
      const fired = firingWindow(shooter, seed, branch, birth);
      expect(fired.charge).toBe(0);
      expect(fired.birth).toBe(firingTime(shooter, seed, branch, cycle + 1));
    }
  });

  it('reserves the full fade even for fast jittered schedules and emits on that same schedule', () => {
    for (const period of [.12, .75, .9, shooter.period, 3.2]) for (const branch of [0, 1, 7]) {
      const source = { ...shooter, period };
      for (let cycle = -40; cycle <= 40; cycle++) {
        const birth = firingTime(source, 42, branch, cycle), previous = firingTime(source, 42, branch, cycle - 1);
        expect(birth - previous).toBeGreaterThanOrEqual(.75 - 1e-9);
        expect(firingWindow(source, 42, branch, birth - .75).charge).toBeCloseTo(0, 8);
        expect(firingWindow(source, 42, branch, birth - .375).charge).toBeCloseTo(.5, 8);
        expect(firingWindow(source, 42, branch, birth - 1e-7).charge).toBeCloseTo(1 - 1e-7 / .75, 8);
        expect(firingWindow(source, 42, branch, birth).charge).toBe(0);
      }
      if (period >= .75 / .76) expect(firingPeriod(source)).toBe(period);
    }
    const rapid = { ...shooter, period: .12 }, game = new Simulation(42, undefined, (_seed, chunk) => chunk ? [] : [rapid], () => [], () => []);
    game.player.invulnerable = 100;
    for (let cycle = 0; cycle < 4; cycle++) {
      const birth = firingTime(rapid, 42, 0, cycle);
      game.time = birth - STEP / 2; game.step(right);
      expect(game.shots.get(`0/${rapid.id}/${cycle}`)?.birth).toBe(birth);
      expect(game.shots.size).toBe(cycle + 1);
    }
  });

  it('preserves the already-slow schedule exactly', () => {
    const source = { ...shooter, id: 'charge-test', phase: .6, period: 1.6 };
    expect([-1, 0, 1, 3].map(cycle => firingTime(source, 42, 4, cycle))).toEqual([
      -1.0544113961137858, .5662736682724845, 2.0084498116375067, 5.514264649164459,
    ]);
  });

  it('freezes aim and warning during stationary jumping, retraces signed steps, and renders read-only', () => {
    const game = scene(), trace = [];
    for (let n = 0; n < 45; n++) {
      game.step({ ...right, jump: n > 10 && n < 26 });
      trace.push({ time: game.time, ...game.turretPose(0, shooter) });
    }
    const frozen = game.turretPose(0, shooter), time = game.time;
    for (let n = 0; n < 25; n++) game.step({ ...right, move: 0, jump: true });
    expect(game.time).toBe(time);
    expect(game.turretPose(0, shooter)).toEqual(frozen);
    const count = game.shots.size, snapshot = game.clone();
    for (let n = 0; n < 10; n++) game.turretPose(0, shooter);
    expect(game).toEqual(snapshot); expect(game.shots.size).toBe(count);
    for (let n = trace.length - 2; n >= 0; n--) {
      game.step({ ...right, move: -1 });
      expect(game.time).toBeCloseTo(trace[n]!.time, 8);
      const pose = game.turretPose(0, shooter);
      expect(pose.aim.x).toBeCloseTo(trace[n]!.aim.x, 8);
      expect(pose.aim.y).toBeCloseTo(trace[n]!.aim.y, 8);
      expect(pose.charge).toBeCloseTo(trace[n]!.charge, 8);
    }
  });

  it('retains a bounded local aiming trace in either temporal direction', () => {
    const samples: AimSample[] = [];
    for (let i = 0; i < 1000; i++) recordAim(samples, i / 60, { x: Math.cos(i / 60), y: Math.sin(i / 60) });
    expect(samples).toHaveLength(TURRET.aimSamples);
    expect(sampleAim(samples, 999 / 60)!.x).toBeCloseTo(Math.cos(999 / 60), 8);
    for (let i = 998; i >= 0; i--) {
      const aim = sampleAim(samples, i / 60) ?? { x: 1, y: 0 };
      recordAim(samples, i / 60, aim);
    }
    expect(samples).toHaveLength(TURRET.aimSamples);
    expect(sampleAim(samples, 0)).not.toBeNull();
  });
});

describe('barrel-tip prediction', () => {
  it('solves interception from the 13px axial muzzle, rather than leading from the head then moving the launch', () => {
    const pivot = { x: 300, y: 71 };
    for (const [target, velocity] of [
      [{ x: 70, y: 130 }, { x: 121, y: 35 }],
      [{ x: 420, y: 20 }, { x: -110, y: -40 }],
    ] as const) {
      const time = interceptTime({ x: target.x - pivot.x, y: target.y - pivot.y }, velocity, 128, 2.8, 13)!;
      expect(time).toBeGreaterThan(0);
      const aim = turretAim(pivot, target, velocity, 128, 2.8), muzzle = turretMuzzle(pivot, aim);
      expect(muzzle.x + aim.x * 128 * time).toBeCloseTo(target.x + velocity.x * time, 8);
      expect(muzzle.y + aim.y * 128 * time).toBeCloseTo(target.y + velocity.y * time, 8);
    }
    expect(interceptTime({ x: 113, y: 0 }, { x: -100, y: 0 }, 100, 3, 13)).toBeCloseTo(.5, 8);
  });

  it.each([-1, 1])('launches on-axis for a player on side %s, grounded, airborne or on an upper branch', side => {
    for (const mode of ['ground', 'air', 'branch']) {
      const game = scene();
      game.player.x = shooter.x + side * 100;
      if (mode === 'branch') { game.branch([]); while (game.transition) game.step(); }
      if (mode === 'air') { game.player.y = 42; game.player.vy = 120; game.player.grounded = false; }
      const birth = firingTime(shooter, game.seed, 0, 0);
      game.time = birth - STEP / 2; game.step(right);
      const shot = game.shots.get(`0/${shooter.id}/0`)!;
      expect(shot).toBeDefined();
      const pose = game.turretPose(0, shooter, birth), speed = Math.hypot(shot.vx, shot.vy);
      expect(speed).toBeCloseTo(game.config.enemies.shotSpeed, 8);
      expect(Math.hypot(shot.x - pose.pivot.x, shot.y - pose.pivot.y)).toBeCloseTo(13, 8);
      expect(shot.x).toBeCloseTo(pose.muzzle.x, 8); expect(shot.y).toBeCloseTo(pose.muzzle.y, 8);
      expect(shot.vx / speed).toBeCloseTo(pose.aim.x, 8); expect(shot.vy / speed).toBeCloseTo(pose.aim.y, 8);
      expect(game.turretPose(0, shooter, birth).charge).toBe(0);
    }
  });
});
