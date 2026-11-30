import { describe, expect, it } from 'vitest';
import { interceptTime } from '../src/intercept';
import { encounters, firingTime, PLAYER_HEIGHT, PLAYER_HURT_HEIGHT, PLAYER_HURT_WIDTH, Simulation } from '../src/simulation';
import { DEFAULTS } from '../src/tuning';

describe('fixed-velocity interception', () => {
  it('finds the earliest positive root, including stationary, equal-speed and almost equal-speed targets', () => {
    for (const [offset, velocity, speed, expected] of [
      [{ x: 100, y: 0 }, { x: 0, y: 0 }, 100, 1],
      [{ x: 100, y: 0 }, { x: -100, y: 0 }, 100, .5],
      [{ x: 100, y: 0 }, { x: -200, y: 0 }, 100, 1 / 3],
      [{ x: 100, y: 0 }, { x: -100.000000001, y: 0 }, 100, .5],
    ] as const) expect(interceptTime(offset, velocity, speed, 3)).toBeCloseTo(expected, 8);
  });

  it('rejects unreachable, expired and coincident intercepts so direct aim can be used safely', () => {
    expect(interceptTime({ x: 100, y: 0 }, { x: 100, y: 0 }, 100, 3)).toBeNull();
    expect(interceptTime({ x: 100, y: 0 }, { x: 0, y: 200 }, 100, 3)).toBeNull();
    expect(interceptTime({ x: 400, y: 0 }, { x: 0, y: 0 }, 100, 3)).toBeNull();
    expect(interceptTime({ x: 0, y: 0 }, { x: 0, y: 0 }, 100, 3)).toBeNull();
  });

  it('meets moving targets at the configured speed with meaningful vertical separation', () => {
    for (const velocity of [{ x: 121, y: 0 }, { x: 121, y: 35 }, { x: 160, y: -20 }]) {
      const offset = { x: -240, y: 116 };
      const time = interceptTime(offset, velocity, 128, 2.8)!;
      expect(time).toBeGreaterThan(0); expect(time).toBeLessThanOrEqual(2.8);
      expect(Math.hypot(offset.x + velocity.x * time, offset.y + velocity.y * time)).toBeCloseTo(128 * time, 8);
    }
  });
});

describe('deterministic projectile pressure', () => {
  it('varies bounded intervals by source and cycle without rerolling positive or negative history', () => {
    const source = encounters(42, 0)[1]!;
    const schedules: number[][] = [];
    for (const owner of [0, 1, 123]) {
      const times = Array.from({ length: 80 }, (_, i) => firingTime(source, 42, owner, i - 40));
      expect([...times].reverse()).toEqual(Array.from({ length: 80 }, (_, i) => firingTime(source, 42, owner, 39 - i)));
      const intervals = times.slice(1).map((time, i) => time - times[i]!);
      expect(new Set(intervals.map(time => time.toFixed(6))).size).toBeGreaterThan(60);
      for (const interval of intervals) {
        expect(interval).toBeGreaterThanOrEqual(source.period * .76 - 1e-9);
        expect(interval).toBeLessThanOrEqual(source.period * 1.24 + 1e-9);
      }
      schedules.push(times);
    }
    expect(schedules[0]).not.toEqual(schedules[1]);
    const slow = encounters(42, 0, { ...DEFAULTS.enemies, firingRate: 1 })[1]!;
    expect(firingTime(slow, 42, 0, 4)).toBeCloseTo(firingTime(source, 42, 0, 4) * DEFAULTS.enemies.firingRate);
  });

  it('hits a full-speed upper-lane course at several separations, while jumping after emission evades the first shot', () => {
    for (const [depth, height] of [[1, 40], [1, 58], [2, 58], [2, 80]]) for (const dodge of [false, true]) {
      const config = structuredClone(DEFAULTS); config.branches.height = height!;
      const shooter = encounters(42, 0)[1]!;
      const game = new Simulation(42, config, (_seed, chunk) => chunk ? [] : [shooter], () => []);
      for (let n = 0; n < depth!; n++) { game.branch([shooter.id]); while (game.transition) game.step(); }
      let closest = Infinity, jumpAt = Infinity;
      for (let frame = 0; frame < 180; frame++) {
        game.step({ move: 1, jump: dodge && game.time >= jumpAt && game.time < jumpAt + .65, branch: false, merge: false });
        const first = game.shots.get(`0/${shooter.id}/0`);
        if (!first) continue;
        jumpAt = first.birth + (first.x - (64 + config.character.speed * first.birth)) / (config.character.speed - first.vx) - .35;
        expect(first.birth).toBeLessThan(.3);
        expect(Math.hypot(first.vx, first.vy)).toBeCloseTo(config.enemies.shotSpeed);
        const pose = game.shotPose(first);
        if (pose) closest = Math.min(closest, Math.max(
          Math.abs(game.player.x - pose.x) / (PLAYER_HURT_WIDTH / 2 + 2),
          Math.abs(game.playerWorldY + PLAYER_HEIGHT / 2 - pose.y) / (PLAYER_HURT_HEIGHT / 2 + 2),
        ));
      }
      expect(closest <= 1, `${depth} layers x ${height}px; jumping=${dodge}`).toBe(!dodge);
      if (!dodge) expect(game.player.health).toBeLessThan(3);
    }
  });
});
