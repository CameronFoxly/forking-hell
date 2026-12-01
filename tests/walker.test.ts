import { describe, expect, it } from 'vitest';
import { Simulation, STEP, type Input } from '../src/simulation';
import { walkerFrame } from '../src/walker';

const idle: Input = { move: 0, jump: false, branch: false, merge: false };

describe('authored walker timing', () => {
  it('uses four exact 100ms frames with signed wrap and stable boundary rounding', () => {
    for (let tick = -24; tick <= 24; tick++) {
      const time = tick / 10, expected = ((tick % 4) + 4) % 4;
      expect(walkerFrame(time)).toBe(expected);
      expect(walkerFrame(time + .09999)).toBe(expected);
      expect(walkerFrame(time - .00001)).toBe((expected + 3) % 4);
    }
    expect(walkerFrame(.3 - Number.EPSILON)).toBe(3);
  });

  it('preserves the current phase when movement reverses, freezes, jumps or pauses', () => {
    const game = new Simulation(42, undefined, () => [], () => [], () => []);
    game.player.x = 500;
    const step = (seconds: number, input: Partial<Input> = {}) => {
      for (let i = 0; i < Math.round(seconds / STEP); i++) game.step({ ...idle, ...input });
      return walkerFrame(game.time);
    };
    expect(step(.25, { move: 1 })).toBe(2);
    expect(step(STEP, { move: -1 })).toBe(2);
    expect(step(.05, { move: -1 })).toBe(1);
    const time = game.time;
    expect(step(.15, { jump: true })).toBe(1);
    expect(game.time).toBe(time);
    expect(game.player.y).toBeGreaterThan(0);
    game.setPaused(true);
    expect(step(.5, { move: 1 })).toBe(1);
    expect(game.time).toBe(time);
    game.setPaused(false);
    expect(step(.05 + STEP, { move: 1 })).toBe(2);
    expect(game.time).toBeCloseTo(.25);
  });

  it('follows fixed-step forward and backward replay without drift or a patrol-period dependency', () => {
    const game = new Simulation(42, undefined, () => [], () => [], () => []);
    game.player.x = 500;
    for (let tick = 0; tick < 12; tick++) {
      for (let i = 0; i < Math.round(.1 / STEP); i++) game.step({ ...idle, move: 1 });
      expect(walkerFrame(game.time)).toBe((tick + 1) % 4);
    }
    game.config.enemies.patrolSpeed *= 2;
    for (let tick = 11; tick >= 0; tick--) {
      for (let i = 0; i < Math.round(.1 / STEP); i++) game.step({ ...idle, move: -1 });
      expect(walkerFrame(game.time)).toBe(tick % 4);
    }
  });
});
