import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/simulation';
import type { Encounter } from '../src/simulation';

const target: Encounter = { id: '0:0', kind: 'patrol', x: 240, phase: 0, period: 3.6 };
const idle = { move: 0, jump: false, branch: false, merge: false };
const scene = () => new Simulation(42, undefined, (_seed, chunk) => chunk ? [] : [target], () => [], () => []);
const settle = (game: Simulation) => { while (game.transition) game.step(); };

describe('merge commit records', () => {
  it('records a moving target exactly once at conversion, never at staging or a no-kill merge', () => {
    const game = scene();
    game.branch([target.id]); settle(game);
    game.merge(); settle(game);
    expect(game.mergeCommits.size).toBe(0);
    game.time = .73;
    game.branch([target.id]); settle(game); game.stage(target.id);
    expect(game.mergeCommits.size).toBe(0);
    game.merge();
    while (game.transition) {
      const x = game.pose(target).x;
      game.step({ ...idle, move: 1 });
      if (game.mergeCommits.size) {
        expect(game.mergeCommits.get(0)?.get(target.id)).toBe(game.pose(target).x);
        expect(game.pose(target).x).not.toBe(x);
        break;
      }
    }
    const captured = game.mergeCommits.get(0)!.get(target.id)!;
    expect(captured).not.toBe(target.x);
    settle(game);
    game.time = 8; game.branch([target.id]); settle(game); game.stage(target.id); game.merge(); settle(game);
    expect(game.mergeCommits).toEqual(new Map([[0, new Map([[target.id, captured]])]]));
    expect(game.awarded.size).toBe(1);
    expect(game.surfaceAt(0, captured).height).toBe(0);
  });

  it('keeps each recursive receiving path distinct without copying records to new forks', () => {
    const game = scene();
    for (const x of [120, 180]) { game.player.x = x; game.branch([target.id]); settle(game); }
    const receiving = game.branches[1]!.id;
    game.time = .73; game.stage(target.id); game.merge(); settle(game);
    expect(game.mergeCommits.get(receiving)?.get(target.id)).toBe(game.pose(target).x);
    expect(game.mergeCommits.has(0)).toBe(false);
    game.time = 1.2; game.merge(); settle(game);
    expect(game.mergeCommits.get(0)?.get(target.id)).toBe(game.pose(target).x);
    expect(game.mergeCommits.get(0)?.get(target.id)).not.toBe(game.mergeCommits.get(receiving)?.get(target.id));
    game.branch([target.id]); settle(game);
    expect(game.mergeCommits.has(game.top.id)).toBe(false);
    expect(game.mergeCommits.size).toBe(2);
  });

  it('survives chunk eviction, reverse time and snapshot replay without changing support or rewards', () => {
    const game = scene();
    game.time = .73; game.branch([target.id]); settle(game); game.stage(target.id);
    const snapshot = game.clone();
    for (const copy of [game, snapshot]) { copy.merge(); settle(copy); }
    expect(game).toEqual(snapshot);
    const records = structuredClone(game.mergeCommits), awards = [...game.awarded];
    for (let chunk = 1; chunk < 40; chunk++) game.nearby(chunk * 480, chunk * 480 + 400);
    game.nearby(200, 300);
    game.time = -3; game.step();
    expect(game.mergeCommits).toEqual(records);
    expect([...game.awarded]).toEqual(awards);
    const clone = game.clone();
    expect(clone.mergeCommits).toEqual(records);
    expect(clone.mergeCommits.get(0)).not.toBe(game.mergeCommits.get(0));
    expect(scene().mergeCommits.size).toBe(0);
  });
});
