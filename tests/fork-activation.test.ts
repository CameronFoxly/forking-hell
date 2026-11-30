import { describe, expect, it } from 'vitest';
import { firingTime, Simulation, STEP } from '../src/simulation';
import type { Encounter, HazardKind } from '../src/simulation';

const idle = { move: 0, jump: false, branch: false, merge: false };
const settle = (game: Simulation): void => { while (game.transition && !game.gameOver) game.step(); };
function source(hazards: Encounter[]): Simulation {
  const game = new Simulation(42, undefined, (_seed, chunk) => chunk ? [] : hazards, () => []);
  game.branch(hazards.filter(hazard => hazard.id !== 'uncovered').map(hazard => hazard.id)); settle(game);
  return game;
}
const enemy = (id: string, kind: HazardKind = 'patrol', x = 190): Encounter => ({ id, kind, x, phase: 0, period: 3.6, motionSeed: 42 });

describe('fork departure from newly reactivated switch enemies', () => {
  it.each(['patrol', 'jumper', 'shooter'] as const)('exits a %s switch without damage, then restores damage on return', kind => {
    for (const time of [0, .4, 1]) {
      const hazard = enemy('0:0', kind), game = source([hazard]);
      game.time = time;
      game.player.x = game.switchPose(1, hazard).x;
      game.step();
      expect(game.top.staged.has(hazard.id)).toBe(true);
      expect(game.player.health).toBe(3); expect(game.player.invulnerable).toBe(0);
      game.branch([hazard.id]);
      game.step(); expect(game.player.health).toBe(3);
      settle(game);
      expect(game.player.health).toBe(3); expect(game.player.invulnerable).toBe(0);
      game.merge(); settle(game);
      expect(game.player.health).toBe(2);
    }
  });

  it('handles overlapping switches independently without shielding an already-active enemy', () => {
    const a = enemy('0:0'), b = enemy('0:1');
    const covered = source([a, b]);
    covered.player.x = 190; covered.step();
    covered.branch([a.id, b.id]); settle(covered);
    expect(covered.player.health).toBe(3);
    const dangerous = source([a, enemy('uncovered')]);
    dangerous.player.x = 190;
    dangerous.branch([a.id]); dangerous.step();
    expect(dangerous.player.health).toBe(2);
  });

  it('does not shield an existing projectile during the protected upward exit', () => {
    const hazard = enemy('0:0'), shooter = { ...enemy('uncovered', 'shooter', 322), phase: .2 };
    const game = source([hazard, shooter]);
    const birth = firingTime(shooter, game.seed, game.top.id, 0);
    game.time = birth - STEP / 2;
    game.step({ ...idle, move: 1 });
    const shot = [...game.shots.values()].find(shot => shot.branchId === game.top.id)!;
    expect(shot).toBeDefined();
    const age = (hazard.x - shot.x) / shot.vx;
    expect(age).toBeGreaterThan(0); expect(age).toBeLessThan(game.config.enemies.shotLife);
    game.time = shot.birth + age - STEP;
    game.player.x = hazard.x;
    game.branch([hazard.id]); game.step({ ...idle, move: 1 });
    expect(game.shotPose(shot)).not.toBeNull();
    expect(game.player.health).toBe(2);
  });

  it('uses moving-body clearance, not a timer, and cannot re-arm after a horizontal exit and reversal', () => {
    const hazard = enemy('0:0'), game = source([hazard]);
    game.config.branches.liftDuration = 1.2; game.config.branches.liftEase = 1;
    game.config.character.speed = 200;
    game.player.x = game.switchPose(1, hazard).x;
    game.branch([hazard.id]);
    for (let n = 0; n < 5; n++) game.step({ ...idle, move: 1 });
    game.setPaused(true);
    const before = { time: game.time, y: game.playerWorldY, health: game.player.health };
    for (let n = 0; n < 120; n++) game.step({ ...idle, move: 1 });
    expect({ time: game.time, y: game.playerWorldY, health: game.player.health }).toEqual(before);
    game.setPaused(false);
    for (let n = 0; n < 180 && Math.abs(game.player.x - game.pose(hazard).x) <= 22; n++) game.step({ ...idle, move: 1 });
    expect(Math.abs(game.player.x - game.pose(hazard).x)).toBeGreaterThan(22);
    expect(game.player.health).toBe(3); expect(game.transition).not.toBeNull();
    for (let n = 0; n < 4 && game.player.health === 3; n++) game.step({ ...idle, move: -1 });
    expect(game.player.health).toBe(2);
  });
});
