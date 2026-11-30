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
  it('generates repeatable, horizontally varied walking-height coins outside enemy motion envelopes', () => {
    const heights = new Set<number>(), gaps = new Set<number>();
    for (const seed of [1, 19, 42, 456, 65535]) for (const distance of [0, 32, 80]) {
      const enemies = { ...DEFAULTS.enemies, patrolRange: 60 }, jumpers = { ...DEFAULTS.jumpers, distance };
      for (let chunk = 0; chunk < 50; chunk++) {
        const coins = pathCoins(seed, chunk, enemies, jumpers);
        expect(coins).toEqual(pathCoins(seed, chunk, enemies, jumpers));
        expect(coins.length).toBeGreaterThan(0);
        for (const [i, coin] of coins.entries()) {
          expect(coin.y).toBe(13);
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
    expect(heights).toEqual(new Set([13])); expect(gaps.size).toBeGreaterThan(20);
    expect(pathCoins(1, 1)).not.toEqual(pathCoins(2, 1));
  });

  it('allows grounded pickup throughout the idle cycle on main and nested ramps', () => {
    for (const depth of [0, 1, 2]) for (let phase = 0; phase < 24; phase++) {
      const game = new Simulation(42, undefined, () => [], (_seed, chunk) => chunk ? [] : [
        { id: 'ramp-coin', x: 52, y: 13, phase: 0 },
      ]);
      for (let n = 0; n < depth; n++) { game.branch(); settled(game); }
      game.player.x = 0; ticks(game, 12);
      game.time = phase / 24 * Math.PI * 2 / 2.6;
      game.player.x = 52;
      expect(game.player.grounded).toBe(true);
      game.step();
      expect(game.coinFlights).toHaveLength(1);
      expect(game.coinFlights[0]!.originId).toBe('ramp-coin');
      expect(game.coins.size).toBe(0);
      ticks(game, 45);
      expect(game.coinCount).toBe(1);
    }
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

  it('reunites nested fork copies without manufacturing coins across repeated empty merges', () => {
    const game = new Simulation(42);
    game.step();
    const originals = [...game.coins.values()].map(coin => ({ ...coin }));
    for (let cycle = 0; cycle < 4; cycle++) {
      for (let depth = 1; depth <= 3; depth++) {
        game.branch(); settled(game);
        expect(game.coins.size).toBe(originals.length * (depth + 1));
        expect(new Set([...game.coins.values()].map(coin => coin.originId)).size).toBe(originals.length);
      }
      for (let depth = 2; depth >= 0; depth--) {
        game.merge(); settled(game);
        expect(game.coins.size).toBe(originals.length * (depth + 1));
      }
      expect([...game.coins.values()]).toEqual(originals);
      expect(game.coinCount).toBe(0);
    }
  });

  it('claims a partially collected lineage across siblings, flights, merges and later forks', () => {
    const game = new Simulation(42);
    game.step();
    const total = game.coins.size;
    game.branch(); settled(game); game.branch(); settled(game);
    const coin = [...game.coins.values()].find(coin => coin.branchId === game.top.id)!;
    game.player.x = coin.x; game.step();
    expect(game.coinCount).toBe(0);
    expect(game.coinFlights.map(flight => flight.originId)).toEqual([coin.originId]);
    expect(game.coins.size).toBe((total - 1) * 3);
    expect([...game.coins.values()].some(copy => copy.originId === coin.originId)).toBe(false);
    game.merge(); settled(game); game.merge(); settled(game);
    expect(game.coins.size).toBe(total - 1);
    ticks(game, 45);
    expect(game.coinCount).toBe(1);
    game.branch(); settled(game); game.merge(); settled(game);
    expect(game.coins.size).toBe(total - 1);
    expect(game.coinCount).toBe(1);
  });

  it('reserves each origin on contact, including paused queues and flights during branch removal', () => {
    const game = new Simulation(42, undefined, () => [], (_seed, chunk) => chunk ? [] : [120, 124, 128].map((x, i) => ({
      id: `pile:${i}`, x, y: 13, phase: 0,
    })));
    game.branch(); settled(game); game.branch(); settled(game);
    game.player.x = 124; game.step();
    expect(game.coinFlights).toHaveLength(1);
    expect(game.pendingCoinCount).toBe(2);
    expect(game.coins.size).toBe(2);
    expect(game.coinCount).toBe(0);
    expect(game.events.filter(event => event === 'pickup')).toHaveLength(3);
    expect(game.events).not.toContain('coin');
    game.setPaused(true); ticks(game, 60, -1);
    expect(game.pendingCoinCount).toBe(2); expect(game.coinCount).toBe(0);
    game.setPaused(false); game.branch();
    expect([...game.coins.values()].filter(coin => coin.branchId === game.top.id)).toEqual([]);
    settled(game);
    expect(new Set(game.coinFlights.map(flight => flight.originId)).size).toBe(3);
    while (game.depth) { game.merge(); settled(game); }
    ticks(game, 60, -1); ticks(game, 60, 1);
    expect(game.coinCount).toBe(3);
    expect(game.events.filter(event => event === 'coin')).toHaveLength(3);
    expect(game.events.filter(event => event === 'pickup')).toHaveLength(3);
    expect(game.coins.size).toBe(0);
    expect(game.coinsNear(-1000, 1000)).toEqual([]);
    game.branch(); settled(game); game.merge(); settled(game);
    expect(game.coinCount).toBe(3); expect(game.coins.size).toBe(0);
  });

  it('keeps unrelated overlapping coins distinct instead of deduplicating positions', () => {
    const game = new Simulation(42, undefined, () => [], (_seed, chunk) => chunk ? [] : ['a', 'b'].map(id => ({
      id, x: 124, y: 13, phase: 0,
    })));
    game.branch(); settled(game); game.merge(); settled(game);
    expect(game.coins.size).toBe(2);
    game.player.x = 124; game.step(); ticks(game, 48);
    expect(game.coinCount).toBe(2);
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

  it('shares provenance for future path sections and never regenerates consumed sibling copies', () => {
    const game = new Simulation(19);
    game.branch(); settled(game); game.branch(); settled(game);
    game.player.x = 12 * CHUNK; game.step();
    const future = [...game.coins.values()].filter(coin => coin.x >= 12 * CHUNK && coin.x < 13 * CHUNK);
    expect(new Set(future.map(coin => coin.branchId))).toEqual(new Set(game.branches.map(branch => branch.id)));
    const ids = future.map(coin => coin.id).sort();
    const originals = pathCoins(19, 12);
    expect(new Set(future.map(coin => coin.originId))).toEqual(new Set(originals.map(coin => coin.id)));
    expect(future.length).toBe(originals.length * 3);
    game.player.x = 40 * CHUNK; game.step();
    game.player.x = 12 * CHUNK; game.step();
    expect([...game.coins.values()].filter(coin => coin.x >= 12 * CHUNK && coin.x < 13 * CHUNK).map(coin => coin.id).sort()).toEqual(ids);
    ticks(game, 12);
    const coin = future.find(coin => coin.branchId === game.top.id)!;
    game.player.x = coin.x; game.step();
    expect(game.coinFlights.some(flight => flight.originId === coin.originId)).toBe(true);
    while (game.depth) { game.merge(); settled(game); }
    ticks(game, 45);
    expect(game.coinCount).toBe(1);
    game.player.x = 80 * CHUNK; game.step();
    for (let chunk = 60; chunk < 100; chunk++) game.nearby(chunk * CHUNK, (chunk + 1) * CHUNK);
    game.player.x = coin.x; ticks(game, 20, -1); ticks(game, 20, 1);
    game.branch(); settled(game); game.merge(); settled(game);
    expect([...game.coins.values()].some(copy => copy.originId === coin.originId)).toBe(false);
    expect(game.coinCount).toBe(1);
  });

  it('reunites forked drops but preserves child-only survivors and separately earned conversion drops', () => {
    const game = new Simulation(42, undefined, undefined, () => []);
    game.branch(['0:0']); settled(game); game.branch(['0:0']); settled(game);
    game.stage('0:0'); game.merge(); settled(game);
    const originals = [...game.coins.values()].map(coin => ({ ...coin }));
    expect(originals).toHaveLength(3);
    game.branch();
    const copies = [...game.coins.values()].filter(coin => coin.branchId === game.top.id);
    expect(copies).toHaveLength(3);
    for (const original of originals) {
      expect(copies.some(copy => copy.originId === original.originId && copy.x === original.x && copy.y === original.y && copy.vx === original.vx && copy.vy === original.vy && copy.kind === 'drop')).toBe(true);
    }
    settled(game); game.merge(); settled(game);
    expect(game.coins.size).toBe(3);
    game.merge(); settled(game);
    expect(game.coins.size + game.coinFlights.length + game.coinCount).toBe(6);
    expect(new Set([...game.coins.values()].map(coin => coin.originId)).size).toBe(6);
    for (const original of originals) expect(game.coins.get(original.id)?.branchId).toBe(0);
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
