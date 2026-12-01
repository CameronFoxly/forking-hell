import { describe, expect, it } from 'vitest';
import { Simulation, STEP } from '../src/simulation';
import { DEFAULTS } from '../src/tuning';
import { COIN_HUD, coinCountScale, coinFlightPosition, MAX_COIN_FLIGHTS } from '../src/coin-flight';

const idle = { move: 0, jump: false, branch: false, merge: false };
const ticks = (game: Simulation, n: number, move = 0, reduced = false) => {
  for (let i = 0; i < n; i++) game.step({ ...idle, move }, STEP, reduced);
};
const until = (game: Simulation, done: () => boolean, limit = 600) => {
  for (let n = 0; n < limit && !done(); n++) game.step();
  expect(done()).toBe(true);
};
function drops(depth = 1, collapseAll = true, targetCount = 1): Simulation {
  const targets = Array.from({ length: targetCount }, (_, index) => `0:${index}`);
  const game = new Simulation(42, structuredClone(DEFAULTS), (_seed, chunk) => chunk === 0
    ? Array.from({ length: Math.max(2, targetCount) }, (_, index) => ({
      id: `0:${index}`, kind: 'patrol' as const, x: index === 1 ? 360 : 232 + index * 36, phase: 0, period: 3.6,
    })) : [], () => [], () => []);
  for (let n = 0; n < depth; n++) {
    game.branch(targets); until(game, () => !game.transition);
  }
  for (const id of targets) game.stage(id);
  do {
    game.merge(); until(game, () => !game.transition);
  } while (collapseAll && game.depth);
  return game;
}

function touchCoins(game: Simulation, reduced = false): void {
  for (const coin of [...game.coins.values()]) {
    if (coin.collected) continue;
    game.player.x = coin.x;
    game.player.y = Math.max(0, coin.y - 12);
    game.player.vy = 0; game.player.grounded = game.player.y === 0;
    ticks(game, 1, 0, reduced);
  }
}

describe('contact-only pickup and HUD arrival transactions', () => {
  it('leaves settled untouched coins on the map indefinitely, including offscreen and under reversed time', () => {
    const game = drops();
    ticks(game, 480);
    expect([...game.coins.values()].every(coin => coin.y === 5 && coin.vx === 0 && coin.vy === 0)).toBe(true);
    const coins = structuredClone([...game.coins.values()]);
    ticks(game, 30, -1); ticks(game, 30, 1); ticks(game, 600);
    game.player.x = 1_000_000; ticks(game, 600);
    expect([...game.coins.values()]).toEqual(coins);
    expect(game.coinFlights).toHaveLength(0); expect(game.pendingCoinCount).toBe(0);
    expect(game.coinCount).toBe(0);
    expect(coinCountScale(game.realTime, game.coinImpacts)).toBe(1);
    expect(game.events).not.toContain('coin');
  });

  it('launches once on contact but removes reward ownership and credits only on HUD arrival', () => {
    const game = drops();
    ticks(game, 480);
    touchCoins(game);
    const flight = game.coinFlights[0]!;
    expect(flight).toBeDefined();
    expect(game.coinCount).toBe(0);
    expect(game.coins.has(flight.id)).toBe(false);
    until(game, () => game.coinCount > 0);
    expect(game.realTime - flight.startedAt).toBeCloseTo(flight.duration);
    expect(game.coinCount).toBe(1);
    expect(coinCountScale(game.realTime, game.coinImpacts)).toBe(1.2);
    expect(game.coinImpacts[0]!.id).toBe(flight.id);
    until(game, () => game.coinCount === 3);
    ticks(game, 300);
    expect(game.events.filter(event => event === 'coin')).toHaveLength(3);
    expect(game.coins.size).toBe(0); expect(game.coinFlights).toHaveLength(0);
    expect(game.coinImpacts).toHaveLength(0);
    expect(game.coinsNear(-1000, 1000)).toEqual([]);
  });

  it('pops immediately at credit, settles over 250ms and retriggers without accumulating scale', () => {
    const impacts = [{ at: 4 }];
    expect(coinCountScale(4, impacts)).toBe(1.2);
    expect(coinCountScale(4.125, impacts)).toBeCloseTo(1.025);
    expect(coinCountScale(4.25, impacts)).toBe(1);
    expect(coinCountScale(4.3, impacts)).toBe(1);
    impacts.push({ at: 4.125 }, { at: 4.125 });
    expect(coinCountScale(4.125, impacts)).toBe(1.2);
    expect(coinCountScale(4.25, impacts)).toBeCloseTo(1.025);
    expect(coinCountScale(4.375, impacts)).toBe(1);
    expect(coinCountScale(4.125, impacts, true)).toBe(1);
    expect(coinCountScale(0, [])).toBe(1);
    expect(coinCountScale(0, impacts)).toBe(1);
  });

  it('preserves the credited pulse through pause and tutorial cloning without a render-owned timer', () => {
    const game = drops();
    ticks(game, 480); touchCoins(game); until(game, () => game.coinCount > 0);
    game.setPaused(true);
    const restored = game.clone(), before = structuredClone(restored.coinImpacts);
    ticks(restored, 120);
    expect(coinCountScale(restored.realTime, restored.coinImpacts)).toBe(1.2);
    expect(restored.coinImpacts).toEqual(before);
    expect(coinCountScale(game.realTime, game.coinImpacts)).toBe(1.2);
    const fresh = new Simulation();
    expect(coinCountScale(fresh.realTime, fresh.coinImpacts)).toBe(1);
  });

  it('also accepts airborne contact without awarding at launch', () => {
    const game = drops(), coin = [...game.coins.values()][0]!;
    ticks(game, 10);
    game.player.x = coin.x; coin.y = 14; coin.vy = -40;
    game.step();
    expect(game.coinFlights.some(flight => flight.id === coin.id)).toBe(true);
    expect(game.coinCount).toBe(0);
    ticks(game, 44);
    expect(game.coinCount).toBeGreaterThanOrEqual(1);
  });

  it('freezes flight on pause, continues under held/reversed world time, and never undoes credit', () => {
    const game = drops();
    ticks(game, 480); touchCoins(game);
    game.setPaused(true);
    const held = structuredClone([game.realTime, [...game.coins.values()], game.coinFlights, game.coinCount]);
    ticks(game, 120, -1);
    expect([game.realTime, [...game.coins.values()], game.coinFlights, game.coinCount]).toEqual(held);
    game.setPaused(false);
    ticks(game, 45, -1);
    expect(game.time).toBeLessThan(0);
    expect(game.coinCount).toBeGreaterThan(0);
    until(game, () => game.coinCount === 3);
    const score = game.coinCount;
    ticks(game, 90, 1); ticks(game, 90, -1);
    expect(game.coinCount).toBe(score);
    expect(game.events.filter(event => event === 'coin')).toHaveLength(3);
  });

  it('keeps an airborne pickup independent of a disappearing branch and preserves separate conversion rewards', () => {
    const game = drops(2, false);
    ticks(game, 480); touchCoins(game);
    const flight = game.coinFlights[0]!, position = { x: flight.x, y: flight.y };
    expect(flight.y).toBeGreaterThan(game.lane);
    game.merge(); until(game, () => !game.transition);
    game.player.x = 64; game.player.y = 0; game.player.grounded = true;
    expect(game.depth).toBe(0);
    expect({ x: flight.x, y: flight.y }).toEqual(position);
    ticks(game, 480);
    expect(game.coinCount).toBe(3);
    touchCoins(game); until(game, () => game.coinCount === 6);
    expect(game.awarded.size).toBe(2);
    expect(game.events.filter(event => event === 'coin')).toHaveLength(6);
  });

  it('queues overlapping contacts without losing rewards and keeps flights and bursts bounded even offscreen', () => {
    const game = drops(8, true, 5);
    ticks(game, 480);
    touchCoins(game);
    game.player.x = 1_000_000;
    for (let n = 0; n < 2400 && game.coinCount < 120; n++) {
      game.step();
      expect(game.coinPhysicsCount).toBeLessThanOrEqual(96);
      expect(game.coinPairChecks).toBeLessThanOrEqual(96 * 32);
      expect(game.coinFlights.length).toBeLessThanOrEqual(MAX_COIN_FLIGHTS);
      expect(game.coinImpacts.length).toBeLessThanOrEqual(6);
      expect(game.coins.size + game.coinFlights.length + game.coinCount).toBe(120);
    }
    expect(game.coinCount).toBe(120);
    expect(game.pendingCoinCount).toBe(0);
    expect(game.events.filter(event => event === 'coin')).toHaveLength(120);
  });

  it('cancels unpaid arrivals on game over and starts a new simulation without stale flights', () => {
    const game = drops();
    ticks(game, 480); touchCoins(game);
    game.player.x = 360; game.player.health = 1;
    game.step();
    expect(game.gameOver).toBe(true);
    expect(game.coinFlights).toHaveLength(0); expect(game.coinImpacts).toHaveLength(0);
    expect(game.pendingCoinCount).toBe(0);
    ticks(game, 600);
    expect(game.coinCount).toBe(0);
    const fresh = drops();
    expect(fresh.coinCount).toBe(0); expect(fresh.coinFlights).toHaveLength(0);
  });

  it('uses a brief non-travelling reduced-motion pickup, retaining arrival-time credit', () => {
    const game = drops();
    ticks(game, 480); touchCoins(game, true);
    const flight = game.coinFlights[0]!;
    expect(flight.reduced).toBe(true);
    expect(game.coinCount).toBe(0);
    expect(coinFlightPosition({ ...flight, age: .04 }, { x: 80, y: 180 }).x).toBe(80);
    ticks(game, 12, 0, true);
    expect(game.coinCount).toBeGreaterThan(0);
  });

  it('accelerates into the same fixed HUD target after camera pan/zoom or offscreen entry', () => {
    const flight = { id: 'a', originId: 'a', x: 20, y: 5, startedAt: 0, age: 0, duration: .7, reduced: false, rotationTime: 0, phase: 0 };
    for (const origin of [{ x: 220, y: 220 }, { x: -10000, y: 400 }, { x: 700, y: -200 }]) {
      const a = coinFlightPosition(flight, origin);
      const b = coinFlightPosition({ ...flight, age: .35 }, origin);
      const c = coinFlightPosition({ ...flight, age: .7 }, origin);
      expect(c).toEqual({ ...COIN_HUD, alpha: 1 });
      expect(Math.abs(b.x - a.x)).toBeLessThan(Math.abs(c.x - b.x));
      expect(a.x).toBeGreaterThanOrEqual(5); expect(a.x).toBeLessThanOrEqual(475);
    }
  });

  it('pulls toward the HUD in the first frames without teleporting or overshooting close origins', () => {
    const flight = { id: 'a', originId: 'a', x: 20, y: 5, startedAt: 0, age: 0, duration: .7, reduced: false, rotationTime: 0, phase: 0 };
    for (const origin of [{ x: 235, y: 174 }, { x: 70, y: 39 }, { x: 475, y: 265 }]) {
      const positions = [0, STEP, 3 * STEP, .175, .35, .525, .7].map(age => coinFlightPosition({ ...flight, age }, origin));
      expect(positions[0]).toEqual({ ...origin, alpha: 1 });
      const remaining = positions.map(position => Math.hypot(position.x - COIN_HUD.x, position.y - COIN_HUD.y));
      expect(remaining[1]).toBeLessThan(remaining[0]!);
      expect(Math.hypot(positions[1]!.x - origin.x, positions[1]!.y - origin.y)).toBeGreaterThanOrEqual(1);
      expect(Math.hypot(positions[2]!.x - origin.x, positions[2]!.y - origin.y)).toBeGreaterThanOrEqual(2);
      const quarters = [0, 3, 4, 5, 6].map(index => positions[index]!);
      const distance = quarters.slice(1).map((position, index) =>
        Math.hypot(position.x - quarters[index]!.x, position.y - quarters[index]!.y));
      for (let n = 1; n < distance.length; n++) expect(distance[n]).toBeGreaterThan(distance[n - 1]!);
      for (let step = 0; step <= 42; step++) {
        const position = coinFlightPosition({ ...flight, age: step * STEP }, origin);
        expect(position.y).toBeGreaterThanOrEqual(COIN_HUD.y);
        expect(position.y).toBeLessThanOrEqual(origin.y);
      }
    }
  });
});
