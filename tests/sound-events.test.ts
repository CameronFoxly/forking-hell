import { describe, expect, it } from 'vitest';
import { Simulation, STEP } from '../src/simulation';

const idle = { move: 0, jump: false, branch: false, merge: false };
const settle = (game: Simulation) => { while (game.transition) game.step(); };

describe('accepted action sound events', () => {
  it('distinguishes launch types at acceptance, ignoring held and spent air jumps', () => {
    const game = new Simulation();
    game.step({ ...idle, jump: true }); game.step({ ...idle, jump: true });
    game.step(); game.step({ ...idle, jump: true }); game.step(); game.step({ ...idle, jump: true });
    expect(game.events).toEqual(['jump', 'air-jump']);
  });

  it('has a clean fork arrival and stages a switch only once', () => {
    const game = new Simulation();
    game.branch(['0:0']); settle(game);
    expect(game.events).toEqual(['branch']);
    expect(game.stage('0:0')).toBe(true); expect(game.stage('0:0')).toBe(false);
    expect(game.events).toEqual(['branch', 'stage']);
  });

  it.each([.12, .5])('separates merge acceptance and actual completion across a pause at %s seconds', duration => {
    const game = new Simulation();
    game.branch(); settle(game); game.events.length = 0;
    game.config.branches.collapseDuration = duration;
    expect(game.merge()).toBe(true); expect(game.merge()).toBe(false);
    expect(game.events).toEqual(['merge-start']);
    for (let n = 0; n < Math.ceil(duration / STEP) - 1; n++) game.step();
    expect(game.events).toEqual(['merge-start']);
    game.setPaused(true);
    for (let n = 0; n < 60; n++) game.step();
    expect(game.events).toEqual(['merge-start']);
    game.setPaused(false); game.step();
    expect(game.transition).toBeNull();
    expect(game.events).toEqual(['merge-start', 'merge']);
    expect(game.merge()).toBe(false);
  });

  it('does not emit a landing for a cancelled collapse', () => {
    const game = new Simulation();
    game.branch(); settle(game); game.events.length = 0;
    game.merge(); game.step(); game.gameOver = true;
    for (let n = 0; n < 60; n++) game.step();
    expect(game.events).toEqual(['merge-start']);
  });
});
