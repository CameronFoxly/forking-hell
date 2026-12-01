import { describe, expect, it } from 'vitest';
import { COPILOT_DURATION, Simulation, STEP } from '../src/simulation';
import type { Collectible, Encounter } from '../src/simulation';

const idle = { move: 0, jump: false, branch: false, merge: false };
const shooter: Encounter = { id: '0:0', kind: 'shooter', x: 300, phase: .05, period: 3.2 };
const boost: Collectible = { id: 'copilot:0', kind: 'copilot', x: 64, y: 14 };
function powered(reduced = false) {
  const game = new Simulation(42, undefined, (_seed, chunk) => chunk ? [] : [shooter], () => [],
    (_seed, cell) => cell ? [] : [boost, { ...boost, id: 'copilot:1', x: 500 }]);
  game.step(idle, STEP, reduced);
  const acquiredAt = game.realTime;
  for (let i = 0; i < 5; i++) game.step({ ...idle, move: 1 }, STEP, reduced);
  const shot = [...game.shots.values()].find(shot => game.shotPose(shot))!;
  expect(shot).toBeDefined();
  const touch = () => { const pose = game.shotPose(shot)!; game.player.x = pose.x; game.player.y = Math.max(0, pose.y - 13.5); };
  return { game, acquiredAt, touch };
}

describe('Copilot damage protection', () => {
  it('guards same-step acquisition against concurrent real projectile contacts', () => {
    const pickup = { ...boost, x: 500 };
    const game = new Simulation(42, undefined, (_seed, chunk) => chunk ? [] : [shooter, { ...shooter, id: '0:1' }],
      () => [], (_seed, cell) => cell ? [] : [pickup]);
    for (let i = 0; i < 8; i++) game.step({ ...idle, move: 1 });
    const shot = [...game.shots.values()].find(shot => game.shotPose(shot))!;
    expect(shot).toBeDefined();
    game.player.x = game.shotPose(shot)!.x; pickup.x = game.player.x; game.player.health = 1;
    game.step();
    expect(game.copilotRemaining).toBe(COPILOT_DURATION);
    expect(game.player.health).toBe(1); expect(game.gameOver).toBe(false); expect(game.events).not.toContain('hit');
    for (const move of [-1, 0, 1]) {
      game.player.x = game.shotPose(shot)!.x; game.step({ ...idle, move });
      expect(game.player.health).toBe(1);
    }
  });

  it.each([false, true])('blocks real frozen projectile damage without recoil, hit cues or fatal health loss, reduced=%s', reduced => {
    const { game, touch } = powered(reduced);
    game.player.health = 1; game.events.length = 0;
    for (let i = 0; i < 180; i++) {
      touch(); game.step(idle, STEP, reduced);
      expect(game.player.health).toBe(1); expect(game.gameOver).toBe(false);
    }
    expect(game.events).not.toContain('hit'); expect(game.events).not.toContain('over');
    expect(game.player.invulnerable).toBe(0);
  });

  it.each([false, true])('holds the complete 250ms after visual expiry, then permits damage, reduced=%s', reduced => {
    const { game, acquiredAt, touch } = powered(reduced);
    game.player.health = 1;
    game.realTime = acquiredAt + COPILOT_DURATION;
    expect(game.copilotRemaining).toBe(0);
    for (let i = 0; i < 15; i++) {
      touch(); game.step(idle, STEP, reduced);
      expect(game.player.health).toBe(1); expect(game.gameOver).toBe(false);
      expect(game.copilotRemaining).toBe(0);
    }
    expect(game.realTime - acquiredAt - COPILOT_DURATION).toBeCloseTo(.25, 10);
    touch(); game.step(idle, STEP, reduced);
    expect(game.player.health).toBe(0); expect(game.gameOver).toBe(true);
  });

  it('freezes grace while paused and refreshes the normal visual period without stacking or leaking into a new run', () => {
    const { game, acquiredAt, touch } = powered();
    game.realTime = acquiredAt + COPILOT_DURATION + .2;
    game.setPaused(true);
    for (let i = 0; i < 600; i++) { touch(); game.step(); }
    expect(game.realTime).toBe(acquiredAt + COPILOT_DURATION + .2);
    game.setPaused(false); game.player.x = 500; game.player.y = 0; game.step();
    expect(game.copilotRemaining).toBeCloseTo(COPILOT_DURATION, 10);
    touch(); game.step(); expect(game.player.health).toBe(3);
    const reset = new Simulation(42, undefined, () => [{ ...shooter, kind: 'patrol', x: 64 }], () => [], () => []);
    reset.config.enemies.patrolRange = 0; reset.step();
    expect(reset.player.health).toBe(2); expect(reset.copilotRemaining).toBe(0);
  });
});
