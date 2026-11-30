import { describe, expect, it } from 'vitest';
import { firingTime, PLAYER_HEIGHT, PLAYER_WIDTH, Simulation, STEP } from '../src/simulation';
import type { Encounter } from '../src/simulation';

const idle = { move: 0, jump: false, branch: false, merge: false };
const body: Encounter = { id: '0:0', kind: 'patrol', x: 232, phase: 0, period: 3.6 };
const ticks = (game: Simulation, count: number, move = 0): void => {
  for (let n = 0; n < count; n++) game.step({ ...idle, move });
};
const bodyGame = (hazards = [body]): Simulation =>
  new Simulation(42, undefined, (_seed, chunk) => chunk ? [] : hazards, () => []);

function projectileGame() {
  const shooter: Encounter = { id: '1:0', kind: 'shooter', x: 600, phase: .2, period: 3.2 };
  const game = new Simulation(42, undefined, (_seed, chunk) => chunk === 1 ? [shooter] : [], () => []);
  game.player.x = 400;
  game.time = firingTime(shooter, game.seed, 0, 0) - STEP / 2;
  game.step({ ...idle, move: 1 });
  const shot = [...game.shots.values()][0]!;
  expect(shot).toBeDefined();
  game.time = shot.birth + .8;
  const pose = game.shotPose(shot)!;
  game.player.x = pose.x;
  return { game, pose };
}

describe('smaller hurtbox and scoped directional recoil', () => {
  it.each([-1, 1])('forgives body and projectile edges on side %i but still accepts definite hits', side => {
    for (const [offset, health] of [[20.5, 3], [18, 2]]) {
      const game = bodyGame();
      game.player.x = body.x + side * offset!;
      game.step();
      expect(game.player.health).toBe(health);
    }
    for (const [offset, health] of [[14, 3], [11, 2]]) {
      const { game, pose } = projectileGame();
      game.player.x = pose.x + side * offset!;
      game.step();
      expect(game.player.health).toBe(health);
    }
  });

  it('insets the top and bottom damage edges without changing movement or support dimensions', () => {
    for (const [height, health] of [[16, 3], [13, 2]]) {
      const game = bodyGame();
      game.player.x = body.x; game.player.y = height!; game.player.grounded = false;
      game.step(); expect(game.player.health).toBe(health);
    }
    for (const [offset, health] of [[14, 3], [11, 2]]) {
      const { game, pose } = projectileGame();
      game.player.y = pose.y + offset! - PLAYER_HEIGHT / 2; game.player.grounded = false;
      game.step(); expect(game.player.health).toBe(health);
    }
  });

  it.each(['body', 'projectile'] as const)('pushes away from a %s once, decays quickly and never changes world time', kind => {
    for (const side of [-1, 1]) {
      const game = kind === 'body' ? bodyGame() : projectileGame().game;
      game.player.x += kind === 'body' ? body.x - game.player.x + side * 2 : side * 2;
      game.step();
      expect(game.player.health).toBe(2);
      const x = game.player.x, time = game.time;
      game.setPaused(true); ticks(game, 60);
      expect(game.player.x).toBe(x);
      game.setPaused(false); ticks(game, 1);
      expect(game.player.x - x).toBeCloseTo(side * 4.4666667);
      ticks(game, 6);
      expect(Math.abs(game.player.x - x)).toBeGreaterThan(17);
      expect(Math.abs(game.player.x - x)).toBeLessThan(17.28);
      ticks(game, 1);
      expect(game.player.x - x).toBeCloseTo(side * 17.28);
      expect(game.time).toBe(time); expect(game.direction).toBe(0);
      expect(game.player.health).toBe(2);
      expect(game.events.filter(event => event === 'hit')).toHaveLength(1);
      const stopped = game.player.x; ticks(game, 10);
      expect(game.player.x).toBe(stopped);
      ticks(game, 1, side);
      expect(game.time - time).toBeCloseTo(side * STEP);
    }
  });

  it('keeps input-controlled time forward even when recoil briefly moves the player backward', () => {
    const game = bodyGame();
    game.player.x = body.x - 2;
    game.step();
    const x = game.player.x;
    game.step({ ...idle, move: 1 });
    expect(game.player.x).toBeLessThan(x);
    expect(game.time).toBeCloseTo(STEP); expect(game.direction).toBe(1);
  });

  it('ignores repeated overlap during protection and accepts fresh recoil after it expires', () => {
    const game = bodyGame();
    game.player.x = body.x - 2;
    game.step(); ticks(game, 20);
    game.player.x = body.x - 2;
    game.step(); ticks(game, 3);
    expect(game.player.x).toBe(body.x - 2);
    expect(game.player.health).toBe(2);
    game.player.x = body.x - 40;
    while (game.player.invulnerable > 0) game.step();
    game.player.x = body.x - 2;
    game.step(); ticks(game, 20);
    expect(game.player.health).toBe(1);
    expect(game.player.x).toBeCloseTo(body.x - 2 - 17.28);
    expect(game.events.filter(event => event === 'hit')).toHaveLength(2);
  });

  it('respects the map edge and solid gates and has a stable coincident fallback', () => {
    const game = bodyGame();
    game.player.x = body.x;
    game.step(); ticks(game, 20);
    expect(game.player.x).toBeCloseTo(body.x - 17.28);
    const edge = bodyGame();
    const min = edge.mapStart + PLAYER_WIDTH / 2;
    const bounded = bodyGame([{ ...body, x: min + 3 }]);
    bounded.player.x = min + 2; bounded.step(); ticks(bounded, 20);
    expect(bounded.player.x).toBe(min); expect(bounded.time).toBe(0);
    const gate: Encounter = { id: '0:1', kind: 'gate', x: 300, phase: 0, period: 3.2 };
    const blocked = bodyGame([{ ...body, x: 271 }, gate]);
    blocked.player.x = 273; blocked.step(); ticks(blocked, 20);
    expect(blocked.player.x).toBe(274); expect(blocked.time).toBe(0);
  });

  it('follows ramp support during recoil, and restart/game-over leave no active impulse', () => {
    const ramp = bodyGame([{ ...body, x: 52 }]);
    ramp.player.invulnerable = 100;
    ramp.branch([]);
    while (ramp.transition) ramp.step();
    ramp.player.invulnerable = 0; ramp.player.x = 52;
    ramp.step(); ticks(ramp, 20);
    expect(ramp.player.x).toBeCloseTo(52 - 17.28);
    expect(ramp.player.grounded).toBe(true);
    expect(ramp.player.y).toBe(0);
    expect(ramp.playerWorldY).toBe(ramp.surfaceAt(ramp.depth, ramp.player.x).height);
    const dead = bodyGame();
    dead.player.x = body.x; dead.player.health = 1; dead.step();
    ticks(dead, 20); expect(dead.player.x).toBe(body.x);
    const fresh = bodyGame(); ticks(fresh, 20);
    expect(fresh.player.x).toBe(64);
  });
});
