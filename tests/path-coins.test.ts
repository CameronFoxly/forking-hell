import { describe, expect, it } from 'vitest';
import { CHUNK, encounters, hazardRadius, pathCoins, Simulation, STEP } from '../src/simulation';
import { DEFAULTS } from '../src/tuning';

const idle = { move: 0, jump: false, branch: false, merge: false };
function ticks(game: Simulation, n: number, move = 0): void {
  for (let i = 0; i < n; i++) game.step({ ...idle, move });
}
function settled(game: Simulation): void {
  while (game.transition) game.step();
}

describe('floating coin layout and fork ownership', () => {
  it('generates repeatable, varied, reachable placements outside full enemy motion envelopes', () => {
    const heights = new Set<number>(), gaps = new Set<number>();
    for (const seed of [1, 19, 42, 456, 65535]) for (const distance of [0, 32, 80]) {
      const enemies = { ...DEFAULTS.enemies, patrolRange: 60 }, jumpers = { ...DEFAULTS.jumpers, distance };
      for (let chunk = 0; chunk < 50; chunk++) {
        const coins = pathCoins(seed, chunk, enemies, jumpers);
        expect(coins).toEqual(pathCoins(seed, chunk, enemies, jumpers));
        expect(coins.length).toBeGreaterThan(0);
        for (const [i, coin] of coins.entries()) {
          expect(coin.y).toBeGreaterThanOrEqual(13); expect(coin.y).toBeLessThanOrEqual(50);
          expect(coin.x).toBeGreaterThanOrEqual(chunk * CHUNK);
          expect(coin.x).toBeLessThan((chunk + 1) * CHUNK);
          for (const hazard of encounters(seed, chunk, enemies, jumpers)) {
            expect(Math.abs(coin.x - hazard.x) - hazardRadius(hazard, enemies, jumpers)).toBeGreaterThanOrEqual(17.5);
          }
          heights.add(coin.y);
          if (i) gaps.add(coin.x - coins[i - 1]!.x);
        }
      }
    }
    expect(heights.size).toBe(4); expect(gaps.size).toBeGreaterThan(20);
    expect(pathCoins(1, 1)).not.toEqual(pathCoins(2, 1));
  });

  it('bobs on signed world time, freezes and exactly retraces without gravity or automatic collection', () => {
    const game = new Simulation(42), coin = [...game.coins.values()][0]!;
    const original = { x: coin.x, y: coin.y }, start = game.coinY(coin);
    ticks(game, 10, 1);
    const forward = game.coinY(coin);
    expect(forward).not.toBe(start);
    ticks(game, 120);
    expect(game.coinY(coin)).toBe(forward);
    ticks(game, 10, -1);
    expect(game.coinY(coin)).toBeCloseTo(start, 10);
    expect({ x: coin.x, y: coin.y }).toEqual(original);
    expect(coin.vx).toBe(0); expect(coin.vy).toBe(0);
    expect(game.coinCount).toBe(0); expect(game.coinFlights).toHaveLength(0);
  });

  it('duplicates only the source layer at each fork, preserves originals, and never mints on an empty merge', () => {
    const game = new Simulation(42);
    game.step();
    const originals = [...game.coins.values()].map(coin => ({ ...coin }));
    game.branch(); settled(game);
    const layer1 = [...game.coins.values()].filter(coin => coin.branchId === game.top.id);
    expect(layer1).toHaveLength(originals.length);
    expect(game.coins.size).toBe(originals.length * 2);
    for (const original of originals) {
      expect(game.coins.get(original.id)).toEqual(original);
      expect(layer1.some(copy => copy.id !== original.id && copy.x === original.x && copy.y === original.y && copy.phase === original.phase)).toBe(true);
    }
    game.branch(); settled(game);
    expect(game.coins.size).toBe(originals.length * 3);
    const ids = [...game.coins.keys()].sort();
    game.merge(); settled(game); game.merge(); settled(game);
    expect([...game.coins.keys()].sort()).toEqual(ids);
    expect([...game.coins.values()].every(coin => coin.branchId === 0)).toBe(true);
    game.branch();
    expect(game.coins.size).toBe(originals.length * 6);
  });

  it('does not clone a picked-up/flying coin or resurrect it after cache eviction and rewind', () => {
    const game = new Simulation(42);
    ticks(game, 12);
    const coin = [...game.coins.values()].find(coin => coin.kind === 'path' && coin.y === 13)!;
    const before = game.coins.size;
    game.player.x = coin.x; game.step();
    expect(game.coinFlights.some(flight => flight.id === coin.id)).toBe(true);
    game.branch(); settled(game);
    expect(game.coins.size).toBe((before - 1) * 2);
    expect([...game.coins.values()].some(copy => copy.x === coin.x && copy.y === coin.y)).toBe(false);
    ticks(game, 60);
    expect(game.coinCount).toBe(1);
    for (let chunk = 20; chunk < 60; chunk++) game.nearby(chunk * CHUNK, (chunk + 1) * CHUNK);
    expect(game.chunks.size).toBeLessThanOrEqual(24);
    game.player.x = 40 * CHUNK; game.step();
    game.player.x = coin.x; ticks(game, 30, -1); ticks(game, 30, 1);
    expect(game.coins.has(coin.id)).toBe(false);
    expect([...game.coins.values()].some(copy => copy.x === coin.x && copy.y === coin.y)).toBe(false);
    expect(game.coinCount).toBe(1);
  });

  it('gives new path sections independent coins on every extant branch with stable IDs', () => {
    const game = new Simulation(19);
    game.branch(); settled(game); game.branch(); settled(game);
    game.player.x = 12 * CHUNK; game.step();
    const future = [...game.coins.values()].filter(coin => coin.x >= 12 * CHUNK && coin.x < 13 * CHUNK);
    expect(new Set(future.map(coin => coin.branchId))).toEqual(new Set(game.branches.map(branch => branch.id)));
    const ids = future.map(coin => coin.id).sort();
    game.player.x = 40 * CHUNK; game.step();
    game.player.x = 12 * CHUNK; game.step();
    expect([...game.coins.values()].filter(coin => coin.x >= 12 * CHUNK && coin.x < 13 * CHUNK).map(coin => coin.id).sort()).toEqual(ids);
  });

  it('copies bouncing conversion drops with their velocity, not pending contacts or HUD flights', () => {
    const game = new Simulation(42, undefined, undefined, () => []);
    game.branch(['0:0']); settled(game); game.branch(['0:0']); settled(game);
    game.stage('0:0'); game.merge(); settled(game);
    const originals = [...game.coins.values()].map(coin => ({ ...coin }));
    expect(originals).toHaveLength(3);
    game.branch();
    const copies = [...game.coins.values()].filter(coin => coin.branchId === game.top.id);
    expect(copies).toHaveLength(3);
    for (const original of originals) {
      expect(copies.some(copy => copy.x === original.x && copy.y === original.y && copy.vx === original.vx && copy.vy === original.vy && copy.kind === 'drop')).toBe(true);
    }
    settled(game); game.merge(); settled(game);
    expect(game.coins.size + game.coinFlights.length + game.coinCount).toBe(6);
    ticks(game, 400);
    for (const coin of [...game.coins.values()]) {
      game.player.x = coin.x; game.player.y = Math.max(0, coin.y - 12); game.player.vy = 0;
      game.player.grounded = game.player.y === 0; game.step(idle, STEP);
    }
    const pending = game.pendingCoinCount;
    expect(pending).toBeGreaterThan(0);
    game.branch();
    expect([...game.coins.values()].filter(coin => coin.branchId === game.top.id)).toHaveLength(0);
  });
});
