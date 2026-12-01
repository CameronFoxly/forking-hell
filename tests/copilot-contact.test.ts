import { describe, expect, it } from 'vitest';
import { COPILOT_DURATION, firingTime, Simulation, STEP } from '../src/simulation';
import type { Collectible, Encounter, HazardKind } from '../src/simulation';

const idle = { move: 0, jump: false, branch: false, merge: false };
const boost: Collectible = { id: 'copilot:0', kind: 'copilot', x: 64, y: 14 };
const target: Encounter = { id: '0:0', kind: 'patrol', x: 232, phase: 0, period: 4 };
const scene = (hazard = target, pickups = [boost]) => {
  const game = new Simulation(42, undefined, (_seed, chunk) => chunk ? [] : [hazard], () => [],
    (_seed, cell) => cell ? [] : pickups);
  game.config.enemies.patrolRange = 0;
  return game;
};
const ticks = (game: Simulation, n: number, move = 0) => {
  for (let i = 0; i < n; i++) game.step({ ...idle, move });
};
const settle = (game: Simulation) => { while (game.transition) game.step(); };
const drops = (game: Simulation) => [...game.coins.values()].filter(coin => coin.kind === 'drop');

describe('Copilot contact destruction', () => {
  it.each<HazardKind>(['patrol', 'jumper', 'spinner', 'shooter', 'gate'])('converts a touching %s even during normal hit protection, with no direct credit or graph mark', kind => {
    const hazard = { ...target, kind }, game = scene(hazard);
    game.step();
    const pose = game.pose(hazard);
    game.player.x = pose.x; game.player.y = pose.y; game.player.grounded = false;
    game.player.invulnerable = 1;
    game.step();
    expect(game.isConverted(0, hazard.id)).toBe(true);
    expect(game.player.health).toBe(3);
    expect(game.events.filter(event => event === 'destroy')).toHaveLength(1);
    expect(game.events).not.toContain('hit');
    expect(drops(game)).toHaveLength(3);
    expect(new Set(drops(game).map(coin => coin.originId)).size).toBe(3);
    expect(game.awarded).toEqual(new Set(['0/0:0']));
    expect(game.coinCount).toBe(0);
    expect(game.mergeCommits.size).toBe(0);
    expect(game.top.staged.size).toBe(0);
    game.time = -3; game.step(); game.time = 3; game.step();
    expect(game.events.filter(event => event === 'destroy')).toHaveLength(1);
    expect(game.awarded.size).toBe(1);
  });

  it('lets a boosted walker contact and break a solid gate instead of stopping outside its hurt box', () => {
    const hazard: Encounter = { ...target, kind: 'gate', x: 300 };
    const normal = scene(hazard, []); normal.player.x = 274;
    ticks(normal, 6, 1);
    expect(normal.player.x).toBe(274); expect(normal.time).toBe(0);
    const powered = scene(hazard); powered.step(); powered.player.x = 274;
    ticks(powered, 6, 1);
    expect(powered.player.x).toBeGreaterThan(290);
    expect(powered.isConverted(0, hazard.id)).toBe(true);
    expect(powered.player.health).toBe(3);
  });

  it('uses the retracted four-pixel gate, not its expanded body, for powered contact', () => {
    const hazard: Encounter = { ...target, kind: 'gate', phase: -Math.PI / 2 };
    const game = scene(hazard); game.step();
    game.player.x = target.x; game.player.y = 8; game.player.grounded = false;
    game.step();
    expect(game.pose(hazard).active).toBe(false);
    expect(game.isConverted(0, hazard.id)).toBe(false);
    game.player.y = 0; game.player.grounded = true; game.step();
    expect(game.isConverted(0, hazard.id)).toBe(true);
    expect(game.player.health).toBe(3);
  });

  it('does not destroy a hidden switch body or the body protected during departure from that switch', () => {
    const game = scene(); game.step(); game.branch([target.id]); settle(game);
    game.player.x = target.x; game.step();
    expect(game.top.staged.has(target.id)).toBe(true);
    expect(game.awarded.size).toBe(0);
    game.branch([target.id]); settle(game);
    expect(game.isConverted(1, target.id)).toBe(false);
    expect(game.awarded.size).toBe(0);
    expect(game.player.health).toBe(3);
  });

  it.each([.25, .5, .75, 1])('uses pickup fraction 0.5 rather than retroactive immunity for a body first touched at %f', entry => {
    const travel = 120 * STEP;
    const hazard = { ...target, x: 64 + 19 + travel * entry };
    const game = scene(hazard, [{ ...boost, x: 64 + 23 + travel * .5 }]);
    game.config.character.speed = 120;
    game.step({ ...idle, move: 1 });
    expect(game.copilotRemaining).toBe(COPILOT_DURATION);
    expect(game.player.health).toBe(entry < .5 ? 2 : 3);
    expect(game.isConverted(0, hazard.id)).toBe(true);
    expect(game.events.filter(event => event === 'destroy')).toHaveLength(1);
    expect(drops(game)[1]!.x).toBe(hazard.x);
  });

  it.each([.25, .5, .75])('clips destruction to the powered half of an expiry step for contact at %f', entry => {
    const game = scene(); game.config.character.speed = 120; game.step();
    game.realTime += COPILOT_DURATION - STEP / 2;
    const travel = game.config.character.speed * STEP * 1.5;
    game.player.x = target.x - 19 - travel * entry;
    game.step({ ...idle, move: 1 });
    expect(game.copilotRemaining).toBe(0);
    expect(game.isConverted(0, target.id)).toBe(entry < .5);
    expect(game.player.health).toBe(3);
    expect(drops(game)).toHaveLength(entry < .5 ? 3 : 0);
  });

  it('keeps offensive expiry-to-refresh gaps but protects health during the damage grace period', () => {
    const travel = 120 * STEP * 1.25, start = target.x - 19 - travel * .5;
    const game = scene(target, [boost, { ...boost, id: 'copilot:1', x: start + 23 + travel * .75 }]);
    game.config.character.speed = 120; game.step();
    game.realTime += COPILOT_DURATION - STEP / 4; game.player.x = start;
    game.step({ ...idle, move: 1 });
    expect(game.copilotRemaining).toBe(COPILOT_DURATION);
    expect(game.player.health).toBe(3);
    expect(game.isConverted(0, target.id)).toBe(true);
    expect(game.events).not.toContain('hit');
    expect(game.events.at(-1)).toBe('destroy');
  });

  it('pops from the actual airborne jumper and leaves a visible physical launch before magnet pickup and arrival credit', () => {
    const hazard: Encounter = { ...target, kind: 'jumper' }, game = scene(hazard);
    game.step(); game.time = .8;
    const pose = game.pose(hazard);
    game.player.x = pose.x; game.player.y = pose.y; game.player.grounded = false;
    game.step();
    const coins = drops(game), initial = coins.map(coin => game.coinWorldY(coin));
    expect(initial).toEqual([pose.y + 17, pose.y + 19, pose.y + 21]);
    expect(game.bursts.find(burst => burst.kind === 'merge')?.worldY).toBe(pose.y + 12);
    expect(coins.every(coin => !coin.attraction)).toBe(true);
    expect(game.coinCount).toBe(0);
    ticks(game, 6);
    expect(coins.every((coin, i) => !coin.attraction && game.coinWorldY(coin) > initial[i]!)).toBe(true);
    expect(game.coinCount).toBe(0);
    ticks(game, 120);
    expect(game.coinCount).toBe(3);
    expect(game.events.filter(event => event === 'pickup')).toHaveLength(3);
    expect(game.events.filter(event => event === 'coin')).toHaveLength(3);
  });

  it('retains airborne shooter rays without bypassing Copilot immunity and never fires again after contact or rewind', () => {
    const hazard: Encounter = { ...target, kind: 'shooter', phase: .05 }, game = scene(hazard);
    game.step(); ticks(game, 4, 1);
    const shot = [...game.shots.values()].find(shot => game.shotPose(shot))!;
    expect(shot).toBeDefined();
    const ray = { x: shot.x, y: shot.y, vx: shot.vx, vy: shot.vy, birth: shot.birth }, count = game.shots.size;
    game.player.x = hazard.x; game.step();
    expect(game.isConverted(0, hazard.id)).toBe(true);
    expect(game.shotPose(shot)).not.toBeNull();
    expect(shot).toMatchObject(ray);
    game.player.x = game.shotPose(shot)!.x; game.step();
    expect(game.player.health).toBe(3);
    ticks(game, 130, 1); ticks(game, 160, -1); ticks(game, 160, 1);
    expect(game.shots.size).toBe(count);
    expect(game.shotPose(shot)).toBeNull();
    expect(shot).toMatchObject(ray);
    expect(game.awarded.size).toBe(1);
  });

  it.each([.25, .5, .75])('allows only births strictly before the mid-step source kill, with a scheduled birth at %f', birthFraction => {
    const hazard: Encounter = { ...target, kind: 'shooter', phase: .05 }, game = scene(hazard);
    game.config.character.speed = 120; game.step();
    const birth = firingTime(hazard, game.seed, 0, 0);
    game.time = birth - 2 * STEP * birthFraction;
    game.player.x = hazard.x - 19 - game.config.character.speed * STEP;
    game.step({ ...idle, move: 1 });
    expect(game.isConverted(0, hazard.id)).toBe(true);
    const shot = game.shots.get(`0/${hazard.id}/0`);
    if (birthFraction < .5) {
      expect(shot?.birth).toBe(birth);
      expect(game.shotPose(shot!)).not.toBeNull();
    } else expect(shot).toBeUndefined();
  });

  it('preserves separate-copy reward lineage without auto-staging, extra merge marks or rewind rewards', () => {
    const game = scene(); game.step();
    game.branch([]); settle(game);
    game.player.x = target.x; game.step();
    const copy = game.top.id;
    expect(game.isConverted(0, target.id)).toBe(false);
    expect(game.isConverted(1, target.id)).toBe(true);
    expect(game.top.staged.size).toBe(0);
    expect(game.mergeCommits.size).toBe(0);
    expect([...game.awarded]).toEqual([`${copy}/${target.id}`]);
    game.player.x = 100; game.branch([target.id]); settle(game);
    expect(game.stage(target.id)).toBe(false);
    game.merge(); settle(game); game.merge(); settle(game);
    expect(game.isConverted(0, target.id)).toBe(false);
    expect(game.awarded.size).toBe(1);
    game.branch([target.id]); settle(game); game.stage(target.id);
    game.merge(); settle(game);
    expect([...game.awarded]).toEqual([`${copy}/${target.id}`, `0/${target.id}`]);
    expect(game.mergeCommits.size).toBe(1);
    expect(game.mergeCommits.get(0)?.has(target.id)).toBe(true);
    const snapshot = game.clone();
    for (const copy of [game, snapshot]) { copy.time = -10; ticks(copy, 60, 1); }
    expect(game).toEqual(snapshot);
    expect(game.awarded.size).toBe(2);
  });
});
