import { describe, expect, it } from 'vitest';
import { coinAppearance } from '../src/coin-appearance';
import { Simulation } from '../src/simulation';

describe('signed coin rotation and shine', () => {
  it('keeps the existing quarter-width rotation and confines five stepped poses to the face-forward interval', () => {
    const face = Math.acos(.875);
    for (let i = 0; i < 5; i++) {
      for (const held of [.001, .5, .999]) {
        expect(coinAppearance((-face + (i + held) * 2 * face / 5) / 4, 0)).toEqual({ width: 1, shine: -3 + i * 2 });
      }
    }
    for (let i = -500; i <= 500; i++) {
      const time = i / 113, phase = .83;
      const value = coinAppearance(time, phase);
      expect(value.width).toBe(Math.max(.25, Math.round(Math.abs(Math.cos(time * 4 + phase)) * 4) / 4));
      expect(value.shine === null).toBe(value.width !== 1);
    }
    expect(coinAppearance(Math.PI / 8, 0)).toEqual({ width: .25, shine: null });
  });

  it('replays the same discrete poses across negative time, cycles and arbitrary phase offsets', () => {
    for (let tick = -25; tick <= 25; tick++) {
      const time = tick / 29;
      expect(coinAppearance(time, 0)).toEqual(coinAppearance(time - 3 * Math.PI / 4, 0));
      expect(coinAppearance(time, .37)).toEqual(coinAppearance(time + .37 / 4, 0));
    }
    const samples = Array.from({ length: 60 }, (_, i) => coinAppearance((i - 30) / 120, .25));
    expect(Array.from({ length: 60 }, (_, i) => coinAppearance((29 - i) / 120, .25))).toEqual([...samples].reverse());
  });

  it('holds through idle and explicit pause without depending on the action clock', () => {
    const game = new Simulation(42, undefined, () => [], () => [], () => []);
    game.time = -.02;
    const before = coinAppearance(game.time, 0);
    for (let i = 0; i < 120; i++) game.step();
    expect(game.realTime).toBeGreaterThan(1.9);
    expect(coinAppearance(game.time, 0)).toEqual(before);
    game.setPaused(true);
    for (let i = 0; i < 60; i++) game.step({ move: 1, jump: false, branch: false, merge: false });
    expect(coinAppearance(game.time, 0)).toEqual(before);
  });
});
