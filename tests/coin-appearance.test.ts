import { describe, expect, it } from 'vitest';
import { COIN_ART, coinFrame } from '../src/coin-appearance';
import { Simulation } from '../src/simulation';

describe('authored coin animation', () => {
  it('holds all five frames in order over the existing rotation period, including exact boundaries', () => {
    for (let i = 0; i < 5; i++) {
      for (const cycle of [-20, -1, 0, 1, 20]) for (const held of [0, .001, .5, .999]) {
        expect(coinFrame((cycle + (i + held) / 5) * COIN_ART.cycle, 0)).toBe(i);
      }
    }
    expect(coinFrame(-.001, 0)).toBe(4);
    expect(coinFrame(Math.PI / 4, 0)).toBe(0);
  });

  it('replays the same discrete poses across negative time, cycles and arbitrary phase offsets', () => {
    for (let tick = -25; tick <= 25; tick++) {
      const time = tick / 29;
      expect(coinFrame(time, 0)).toEqual(coinFrame(time - 3 * COIN_ART.cycle, 0));
      expect(coinFrame(time, .37)).toEqual(coinFrame(time + .37 / 4, 0));
    }
    const samples = Array.from({ length: 60 }, (_, i) => coinFrame((i - 30) / 60, .25));
    expect(new Set(samples).size).toBe(5);
    expect(Array.from({ length: 60 }, (_, i) => coinFrame((29 - i) / 60, .25))).toEqual([...samples].reverse());
  });

  it('holds through idle and explicit pause without depending on the action clock', () => {
    const game = new Simulation(42, undefined, () => [], () => [], () => []);
    game.time = -.02;
    const before = coinFrame(game.time, 0);
    for (let i = 0; i < 120; i++) game.step();
    expect(game.realTime).toBeGreaterThan(1.9);
    expect(coinFrame(game.time, 0)).toEqual(before);
    game.setPaused(true);
    for (let i = 0; i < 60; i++) game.step({ move: 1, jump: false, branch: false, merge: false });
    expect(coinFrame(game.time, 0)).toEqual(before);
  });
});
