import { describe, expect, it } from 'vitest';
import { MAX_BRANCHES, Simulation } from '../src/simulation';

const idle = { move: 0, jump: false, branch: false, merge: false };
function settle(game: Simulation): void { while (game.transition) game.step(); }
function capped(): Simulation {
  const game = new Simulation(42);
  for (let depth = 1; depth <= MAX_BRANCHES; depth++) {
    expect(game.branch(['0:0', '0:1'])).toBe(true);
    settle(game);
    expect(game.depth).toBe(depth);
  }
  game.events.length = 0;
  return game;
}

describe('eight forks above Main', () => {
  it('rejects the ninth before changing lineage, pending rewards, coverage, entities or transitions', () => {
    const game = capped();
    game.stage('0:0');
    const coin = [...game.coins.values()].find(coin => coin.branchId === game.top.id)!;
    game.player.x = coin.x; game.step();
    expect(game.coinFlights.length).toBeGreaterThan(0);
    const state = () => structuredClone({
      branches: game.branches, coins: [...game.coins], shots: [...game.shots], awarded: [...game.awarded],
      chunks: [...game.chunks], flights: game.coinFlights, impacts: game.coinImpacts, pending: game.pendingCoinCount,
      bursts: game.bursts, transition: game.transition, player: game.player, time: game.time, actionTime: game.realTime,
      tutorial: game.tutorial, count: game.coinCount, combo: game.mergeCombo,
    });
    const before = state();
    for (let repeat = 0; repeat < 30; repeat++) expect(game.branch(['new-coverage'])).toBe(false);
    expect(state()).toEqual(before);
    expect(game.branches).toHaveLength(9);
    expect(game.branchLimitActive).toBe(true);
    expect(game.events.filter(event => event === 'branch-limit')).toHaveLength(1);
  });

  it('does not refresh the note or shake while the branch input is held', () => {
    const game = capped();
    game.step({ ...idle, branch: true });
    expect(game.branchLimitAge).toBe(0);
    for (let step = 0; step < 180; step++) game.step({ ...idle, branch: true });
    expect(game.branchLimitActive).toBe(false);
    expect(game.branchLimitAge).toBeCloseTo(3);
    expect(game.events.filter(event => event === 'branch-limit')).toHaveLength(1);
    expect(game.time).toBe(0);
    expect(game.depth).toBe(MAX_BRANCHES);
    game.step();
    game.step({ ...idle, branch: true });
    expect(game.branchLimitActive).toBe(true);
    expect(game.events.filter(event => event === 'branch-limit')).toHaveLength(2);
  });

  it('frees a slot on merge and never spends branch identities on rejected forks', () => {
    const game = capped(), coins = game.coins.size;
    for (let cycle = 0; cycle < 3; cycle++) {
      const previousId = game.top.id;
      expect(game.branch()).toBe(false);
      expect(game.merge()).toBe(true);
      expect(game.branchLimitActive).toBe(false);
      settle(game);
      expect(game.depth).toBe(7);
      expect(game.branch()).toBe(true);
      expect(game.top.id).toBe(previousId + 1);
      settle(game);
      expect(game.depth).toBe(8);
      expect(game.coins.size).toBe(coins);
      expect(game.branchLimitActive).toBe(false);
    }
  });

  it('ignores otherwise invalid attempts and clears limit feedback on pause and a new simulation', () => {
    const game = capped();
    game.branch();
    game.setPaused(true);
    expect(game.branch()).toBe(false);
    expect(game.branchLimitAge).toBe(Infinity);
    game.setPaused(false);
    expect(game.branchLimitActive).toBe(false);
    game.events.length = 0;
    game.gameOver = true;
    expect(game.branch()).toBe(false);
    game.gameOver = false;
    game.merge(); settle(game);
    game.branch();
    expect(game.depth).toBe(8);
    expect(game.branch()).toBe(false);
    expect(game.events).not.toContain('branch-limit');
    expect(game.branchLimitActive).toBe(false);
    expect(new Simulation().branchLimitAge).toBe(Infinity);
  });
});
