import { describe, expect, it } from 'vitest';
import { encounters, hazardPose, jumperTiming, Simulation, STEP } from '../src/simulation';
import type { Encounter, Input } from '../src/simulation';
import { DEFAULTS } from '../src/tuning';

const jumper: Encounter = { id: '0:0', kind: 'jumper', x: 240, phase: 0, period: 4, motionSeed: 123 };
const idle: Input = { move: 0, jump: false, branch: false, merge: false };
const create = (): Simulation => new Simulation(123, undefined, (_seed, chunk) => chunk === 0 ? [jumper] : []);
function settle(game: Simulation): void {
  for (let n = 0; n < 120 && game.transition; n++) game.step();
  expect(game.transition).toBeNull();
}

describe('environmental-time jumpers', () => {
  it.each([1.5, 4, 7])('plays every authored dwell around the actual apex for period %s', period => {
    const source = { ...jumper, period }, { flight, total } = jumperTiming(source);
    const ready = DEFAULTS.jumpers.jiggleDuration, apex = ready + flight / 2;
    expect(flight).toBe(Math.max(.45, period / 5));
    const spans = [
      [0, ready, 2], [ready, ready + .033, 3], [ready + .033, ready + .066, 4], [ready + .066, apex, 5],
      [apex, apex + .033, 6], [apex + .033, apex + .066, 7], [apex + .066, apex + .099, 8],
      [apex + .099, apex + .299, 7], [apex + .299, total, 1],
    ];
    for (const hop of [-3, -1, 0, 1, 2]) for (const [start, end, frame] of spans) {
      for (const time of [start!, (start! + end!) / 2, end! - .000001]) {
        expect(hazardPose(source, hop * total + time).spriteFrame! + 1).toBe(frame);
      }
    }
    expect(total - ready - flight).toBeCloseTo(.16);
    expect(hazardPose(source, apex).y).toBeCloseTo(60);
    expect(hazardPose(source, apex + .0001).y).toBeLessThan(60);
    if (flight / 2 < .299) {
      expect(hazardPose(source, ready + flight).spriteFrame).toBe(6);
      expect(hazardPose(source, apex + .299 - .000001).y).toBe(0);
    }
  });

  it('jiggles, arcs and lands continuously within its envelope, including negative-time cycle seams', () => {
    const interval = .005;
    const maxVerticalStep = 4 * DEFAULTS.jumpers.height / jumperTiming(jumper).flight * interval;
    const poses = Array.from({ length: 2401 }, (_, n) => hazardPose(jumper, -4 + n * interval));
    expect(poses.some(pose => pose.frame === 'ready' && pose.x !== jumper.x && pose.y === 0)).toBe(true);
    expect(Math.max(...poses.map(pose => pose.y))).toBeCloseTo(DEFAULTS.jumpers.height);
    expect(poses.some(pose => pose.frame === 'air' && pose.x > jumper.x)).toBe(true);
    for (let n = 0; n < poses.length; n++) {
      expect(Math.abs(poses[n]!.x - jumper.x)).toBeLessThanOrEqual(DEFAULTS.jumpers.distance + 4);
      expect(poses[n]!.y).toBeGreaterThanOrEqual(0);
      if (n) {
        expect(Math.abs(poses[n]!.x - poses[n - 1]!.x)).toBeLessThan(1);
        expect(Math.abs(poses[n]!.y - poses[n - 1]!.y)).toBeLessThanOrEqual(maxVerticalStep + 1e-8);
      }
    }
  });

  it('uses the stronger four-pixel wind-up envelope without clipping its outer ready pose', () => {
    const game = create(), { total } = jumperTiming(jumper);
    const ready = game.config.jumpers.jiggleDuration, peak = ready * 5 / 12;
    expect(game.pose(jumper, peak).x - jumper.x).toBeCloseTo(4 * Math.sin(5 * Math.PI / 12));
    expect(game.pose(jumper, peak).spriteFrame).toBe(1);
    expect(game.pose(jumper, 0).x).toBe(jumper.x);
    expect(game.pose(jumper, ready).x).toBe(jumper.x);
    const edge = Array.from({ length: 400 }, (_, i) => ({ time: total + i * ready / 400, pose: game.pose(jumper, total + i * ready / 400) }))
      .sort((a, b) => b.pose.x - a.pose.x)[0]!;
    expect(edge.pose.x - jumper.x).toBeGreaterThan(game.config.jumpers.distance + 3.8);
    expect(game.nearby(edge.pose.x - .1, edge.pose.x + .1)).toContainEqual(jumper);
    game.time = edge.time; game.player.x = edge.pose.x; game.step();
    expect(game.player.health).toBe(2);
  });

  it('freezes midair on idle and retraces the exact arc when actual player motion reverses', () => {
    const game = create();
    game.player.x = 800; game.time = .307;
    const forward = [];
    for (let n = 0; n < 50; n++) { forward.push(game.pose(jumper)); game.step({ ...idle, move: 1 }); }
    const held = game.pose(jumper);
    for (let n = 0; n < 60; n++) game.step();
    expect(game.pose(jumper)).toEqual(held);
    expect(held.y).toBeGreaterThan(0);
    for (const pose of forward.reverse()) {
      game.step({ ...idle, move: -1 });
      expect(game.pose(jumper).x).toBeCloseTo(pose.x, 8);
      expect(game.pose(jumper).y).toBeCloseTo(pose.y, 8);
      expect(game.pose(jumper).frame).toBe(pose.frame);
      expect(game.pose(jumper).spriteFrame).toBe(pose.spriteFrame);
    }
    game.setPaused(true);
    const paused = game.clone();
    game.step({ ...idle, move: 1 });
    expect(game).toEqual(paused);
    expect(game.pose(jumper)).toEqual(paused.pose(jumper));
  });

  it('collides at the airborne body, not the ground below', () => {
    const ground = create();
    ground.time = .8; ground.player.x = ground.pose(jumper).x;
    ground.step(); expect(ground.player.health).toBe(3);
    const airborne = create();
    airborne.time = .8; airborne.player.x = airborne.pose(jumper).x;
    airborne.player.y = airborne.pose(jumper).y; airborne.player.grounded = false;
    airborne.step(); expect(airborne.player.health).toBe(2);
  });

  it('lets the default lower-path leap hit a player at the upper commit switch, unlike the former shorter arc', () => {
    for (const formerHeight of [40, undefined]) {
      const game = create();
      if (formerHeight !== undefined) game.config.jumpers.height = formerHeight;
      game.branch([jumper.id]); settle(game);
      game.time = game.config.jumpers.jiggleDuration + jumperTiming(jumper, game.config.jumpers).flight / 2;
      game.player.x = game.switchPose(1, jumper).x;
      game.step();
      expect(game.player.health).toBe(formerHeight === undefined ? 2 : 3);
      expect(game.top.staged.has(jumper.id)).toBe(true);
      expect(game.isOrdinaryActive(0, jumper)).toBe(true);
      expect(game.isOrdinaryActive(1, jumper)).toBe(false);
      const health = game.player.health;
      game.player.y = game.pose(jumper).y; game.player.grounded = false; game.player.invulnerable = 0;
      game.step();
      expect(game.player.health).toBe(health);
    }
  });

  it('stages the upper switch while Copilot permanently destroys the touching lower jumper', () => {
    const game = new Simulation(123, undefined, (_seed, chunk) => chunk === 0 ? [jumper] : [], () => [],
      (_seed, cell) => cell ? [] : [{ id: 'copilot:0', kind: 'copilot', x: 64, y: 30 }]);
    game.step(); game.branch([jumper.id]); settle(game);
    game.time = game.config.jumpers.jiggleDuration + jumperTiming(jumper, game.config.jumpers).flight / 2;
    game.player.x = game.switchPose(1, jumper).x;
    game.step();
    expect(game.copilotActive).toBe(true);
    expect(game.top.staged.has(jumper.id)).toBe(true);
    expect(game.player.health).toBe(3); expect(game.player.invulnerable).toBe(0);
    expect(game.events).not.toContain('hit');
    expect(game.isConverted(0, jumper.id)).toBe(true);
    expect(game.mergeCommits.size).toBe(0);
    while (game.copilotActive) game.step();
    expect(game.player.health).toBe(3);
    expect(game.events.filter(event => event === 'stage')).toHaveLength(1);
  });

  it('keeps a reachable moving switch, stages by contact and converts each receiving copy once', () => {
    const game = create();
    for (let n = 0; n < 2; n++) { game.branch([jumper.id]); settle(game); }
    game.time = .8;
    const pose = game.pose(jumper), target = game.switchPose(2, jumper);
    expect(target.x).toBe(pose.x);
    expect(target.y).toBe(game.surfaceAt(2, pose.x).height + 15);
    game.player.x = target.x; game.step();
    expect(game.top.staged.has(jumper.id)).toBe(true);
    game.player.x = 160;
    for (let n = 0; n < 2; n++) { game.merge(); settle(game); }
    expect(game.awarded.size).toBe(2);
    expect(game.isConverted(0, jumper.id)).toBe(true);
    expect([...game.coins.values()].filter(coin => coin.kind === 'drop')).toHaveLength(6);
    const health = game.player.health;
    game.player.x = game.pose(jumper).x; game.player.y = game.pose(jumper).y;
    game.player.grounded = false; game.player.invulnerable = 0;
    game.step();
    expect(game.isOrdinaryActive(0, jumper)).toBe(false);
    expect(game.player.health).toBe(health);
  });

  it.each([
    { jiggleDuration: 0, height: 0, distance: 0 },
    { jiggleDuration: .4, height: 40, distance: 32 },
    { jiggleDuration: 1.5, height: 80, distance: 80 },
  ])('honors tuned arcs $height/$distance and jiggle duration $jiggleDuration without rerolling', settings => {
    const { flight, total } = jumperTiming(jumper, settings);
    const signs: number[] = [];
    for (let hop = -20; hop < 20; hop++) {
      const start = hazardPose(jumper, hop * total, DEFAULTS.enemies, settings);
      const peak = hazardPose(jumper, hop * total + settings.jiggleDuration + flight / 2, DEFAULTS.enemies, settings);
      const end = hazardPose(jumper, (hop + 1) * total - .01, DEFAULTS.enemies, settings);
      expect(peak.y).toBeCloseTo(settings.height, 8);
      expect(Math.abs(end.x - start.x)).toBeCloseTo(settings.distance, 8);
      expect(Math.abs(peak.x - jumper.x)).toBeLessThanOrEqual(settings.distance + 4);
      expect(hazardPose(jumper, hop * total - .000001, DEFAULTS.enemies, settings).x).toBeCloseTo(start.x, 3);
      if (settings.jiggleDuration) {
        expect(hazardPose(jumper, hop * total + settings.jiggleDuration / 2, DEFAULTS.enemies, settings).frame).toBe('ready');
      }
      signs.push(Math.sign(end.x - start.x));
    }
    if (settings.distance) {
      expect(signs).toContain(-1); expect(signs).toContain(1);
      expect(signs.some((value, index) => index > 0 && value === signs[index - 1])).toBe(true);
    }
    const original = encounters(123, 6);
    expect(encounters(123, 6)).toEqual(original);
  });
  it('queries the full hop reach across chunk edges even with zero crawler range', () => {
    const boundary = { ...jumper, id: '1:0', x: 482 };
    const game = new Simulation(1, undefined, (_seed, chunk) => chunk === 1 ? [boundary] : []);
    game.config.enemies.patrolRange = 0;
    expect(game.nearby(460, 470)).toContainEqual(boundary);
    game.time = 2 * jumperTiming(boundary).total + DEFAULTS.jumpers.jiggleDuration + jumperTiming(boundary).flight / 2;
    expect(game.pose(boundary).y).toBeGreaterThan(0);
    const time = game.time;
    game.setPaused(true); game.step(idle, STEP);
    expect(game.time).toBe(time);
  });
});
