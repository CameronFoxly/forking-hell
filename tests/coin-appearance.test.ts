import { describe, expect, it } from 'vitest';
import { COIN_ART, coinDropTop, coinFrame } from '../src/coin-appearance';
import { Simulation } from '../src/simulation';

describe('authored coin animation', () => {
  it('bottom-registers falling drops continuously before, at and after contact without changing native pixels', () => {
    const bottom = [10, 11, 12, 12, 12, 12, 12, 12, 11, 10];
    for (const support of [0, 58, 174]) {
      const positions = [20, 1, .51, .49, .01, 0].map(clearance => coinDropTop(120, support + clearance, bottom, () => support));
      expect(positions).toEqual([-support - 32, -support - 13, -support - 13, -support - 12, -support - 12, -support - 12]);
      expect(coinDropTop(120, support - 10, bottom)).toBe(-support - 2);
    }
  });

  it('uses the opaque per-column silhouette against snapped ramp endpoints rather than a center radius', () => {
    for (const bottom of [[10, 11, 12, 12, 12, 12, 12, 12, 11, 10], [0, 0, 0, 12, 12, 12, 12, 0, 0, 0]]) {
      for (const left of [100, 103, 105]) {
        const ground = (x: number) => Math.min(58, Math.max(0, (x - 90) * 58 / 24));
        const top = coinDropTop(left, ground(left + 5), bottom, ground);
        const gaps = bottom.flatMap((edge, column) => edge ? [
          -Math.max(Math.round(ground(left + column)), Math.round(ground(left + column + 1))) - top - edge,
        ] : []);
        expect(Math.min(...gaps)).toBe(0);
        expect(gaps.every(gap => gap >= 0)).toBe(true);
      }
    }
  });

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

  it('carries contact rotation through a queued flight while environmental time reverses', () => {
    const game = new Simulation(42, undefined, () => [], (_seed, chunk) => chunk ? [] : [
      { id: 'one', x: 64, y: 13, phase: .4 }, { id: 'two', x: 65, y: 13, phase: 1.2 },
    ], () => []);
    game.time = .1;
    for (let i = 0; i < 8; i++) game.step();
    const pending = [...game.coins.values()].find(coin => coin.pickupAt)!;
    expect(game.coinFlights).toHaveLength(1);
    const contact = { ...pending.pickupAt! };
    game.time = -.5;
    for (let i = 0; i < 4; i++) game.step();
    const flight = game.coinFlights.find(flight => flight.id === pending.id)!;
    expect(flight.phase).toBe(pending.phase);
    expect(flight.rotationTime + flight.age).toBeCloseTo(contact.worldTime + game.realTime - contact.actionTime, 10);
    expect(flight.rotationTime).not.toBe(game.time);
    expect(game.coinCount).toBe(0);
  });
});
