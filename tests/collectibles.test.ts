import { describe, expect, it } from 'vitest';
import { collectibles, COPILOT_DURATION, encounters, firingTime, hazardRadius, pathCoins, Simulation, STEP } from '../src/simulation';
import type { Collectible, Encounter, PathCoinSource } from '../src/simulation';
import { DEFAULTS } from '../src/tuning';
import { TutorialDemo } from '../src/tutorial';
import { copilotPose } from '../src/copilot-pickup';

const idle = { move: 0, jump: false, branch: false, merge: false };
const ticks = (game: Simulation, count: number, move = 0): void => {
  for (let n = 0; n < count; n++) game.step({ ...idle, move });
};
const boost: Collectible = { id: 'copilot:0', kind: 'copilot', x: 64, y: 30 };
const heart: Collectible = { id: 'heart:0', kind: 'heart', x: 300, y: 30 };
const fixture = (pickups = [boost], hazards: Encounter[] = [], coins: PathCoinSource = () => []) =>
  new Simulation(42, undefined, (_seed, chunk) => chunk === 0 ? hazards : [], coins, (_seed, cell) => cell ? [] : pickups);

describe('authored Copilot pickup clock and contact', () => {
  it('holds frame one for 700ms then each remaining frame for 100ms, with stepped integer hover', () => {
    const hover = [0, 1, 2, 2, 2, 2, 1, 0, -1, -2, -2, -2, -2, -1];
    for (let tick = -42; tick <= 42; tick++) {
      const phase = ((tick % 14) + 14) % 14;
      const expected = { frame: Math.max(0, phase - 6), hover: hover[phase] };
      for (const fraction of [0, .001, .05, .099999]) expect(copilotPose(tick / 10 + fraction)).toEqual(expected);
    }
    expect(copilotPose(.699999).frame).toBe(0);
    expect(copilotPose(.7).frame).toBe(1);
    expect(copilotPose(1.399999).frame).toBe(7);
    expect(copilotPose(1.4)).toEqual({ frame: 0, hover: 0 });
  });

  it('retraces, holds during idle/pause, and restores the same pose after culling without animating hearts', () => {
    const game = fixture([{ ...boost, x: 300 }]);
    game.player.x = 100;
    const poses = [];
    for (let i = 0; i < 80; i++) { poses.push(game.collectiblePose(boost)); game.step({ ...idle, move: 1 }); }
    for (let i = 79; i >= 0; i--) { game.step({ ...idle, move: -1 }); expect(game.collectiblePose(boost)).toEqual(poses[i]); }
    game.time = .55;
    const pose = game.collectiblePose(boost);
    ticks(game, 90); expect(game.collectiblePose(boost)).toEqual(pose);
    game.setPaused(true); ticks(game, 90, 1); expect(game.collectiblePose(boost)).toEqual(pose);
    game.collectiblesNear(100_000, 104_000);
    expect(game.collectiblePose(game.collectiblesNear(0, 600)[0]!)).toEqual({ ...pose, x: 300 });
    expect(game.collectiblePose(heart, -.8)).toEqual(game.collectiblePose(heart, .2));
    expect(game.clone().collectiblePose(boost)).toEqual(pose);
  });

  it('collects at the hovered center and retains the previous hover for swept boundary contact', () => {
    const raised = fixture([{ ...boost, y: 36 }]); raised.time = .2;
    raised.step(); expect(raised.copilotActive).toBe(false);
    const lowered = fixture([{ ...boost, y: 38.5 }]); lowered.time = .9;
    lowered.step(); expect(lowered.copilotRemaining).toBe(COPILOT_DURATION);
    const boundary = fixture([{ ...boost, y: 37.5 }]);
    boundary.player.x = boost.x - 22.9; boundary.time = 1.39;
    expect(boundary.collectiblePose({ ...boost, y: 37.5 }).y).toBe(36.5);
    boundary.step({ ...idle, move: 1 });
    expect(boundary.collectiblePose({ ...boost, y: 37.5 }).y).toBe(37.5);
    expect(boundary.copilotRemaining).toBe(COPILOT_DURATION);
    ticks(boundary, 300); expect(boundary.copilotActive).toBe(false);
  });
});

describe('run-stable shared collectible placement', () => {
  it('separates Copilot art and both hover envelopes from coins, including neighboring chunks and copied branches', () => {
    for (const zoom of [.6, .88, 1.4]) for (let seed = 0; seed < 40; seed++) {
      for (let cell = 0; cell < 6; cell++) for (const pickup of collectibles(seed, cell, 480 / zoom, DEFAULTS)) {
        if (pickup.kind !== 'copilot') continue;
        const chunk = Math.floor(pickup.x / 480);
        const coins = [chunk - 1, chunk, chunk + 1].flatMap(chunk => pathCoins(seed, chunk));
        for (const coin of coins) for (const height of [0, 3, 10, 58, 174]) {
          const vertical = Math.abs(pickup.y - coin.y - height);
          if (vertical < 12 + 2 + 2) {
            expect(Math.abs(pickup.x - coin.x), JSON.stringify({ seed, cell, pickup, coin, height })).toBeGreaterThanOrEqual(16);
          }
        }
      }
    }
  });

  it('emits success cues only on real acquisition, including refresh but not full-health contact or rewind', () => {
    for (const kind of ['copilot', 'heart'] as const) {
      const event = kind === 'heart' ? 'heal' : 'copilot';
      const game = fixture([{ ...boost, kind }, { ...boost, kind, id: 'second', x: 500 }]);
      if (kind === 'heart') {
        game.step(); expect(game.events).not.toContain(event);
        game.player.health = 1;
      }
      game.step(); expect(game.events.filter(e => e === event)).toHaveLength(1);
      game.events.length = 0;
      ticks(game, 90); ticks(game, 5, -1);
      expect(game.events).not.toContain(event);
      game.player.x = 500; game.step();
      expect(game.events.filter(e => e === event)).toHaveLength(1);
    }
  });
  it('keeps independently randomized quotas separated across seeds, cells and chunk seams with safe native-sized art', () => {
    for (const zoom of [.6, .88, 1.4]) for (let seed = 0; seed < 100; seed++) {
      const config = structuredClone(DEFAULTS), width = 480 / zoom;
      const placements = Array.from({ length: 12 }, (_, cell) => collectibles(seed, cell, width, config)).flat();
      expect(placements).toEqual(Array.from({ length: 12 }, (_, cell) => collectibles(seed, cell, width, config)).flat());
      for (const kind of ['copilot', 'heart']) {
        const xs = placements.filter(pickup => pickup.kind === kind).map(pickup => pickup.x);
        expect(xs.length).toBeGreaterThan(8);
        for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeGreaterThanOrEqual(2 * width);
        expect(new Set(xs.slice(1).map((x, i) => x - xs[i]!)).size).toBeGreaterThan(3);
      }
      for (const pickup of placements) {
        expect(pickup.y).toBe(pickup.kind === 'copilot' ? 14 : 30);
        for (const hazard of encounters(seed, Math.floor(pickup.x / 480))) {
          expect(Math.abs(pickup.x - hazard.x)).toBeGreaterThanOrEqual(hazardRadius(hazard) + 18);
        }
        for (const other of placements) if (other !== pickup) expect(Math.abs(other.x - pickup.x)).toBeGreaterThanOrEqual(32);
      }
    }
  });

  it('checks missing health at materialization, preserves existing hearts at full health and never moves candidates after tuning or culling', () => {
    const game = new Simulation(99);
    const width = game.openingScreenWidth;
    const first = game.collectiblesNear(0, 4000);
    expect(first.length).toBeGreaterThan(0); expect(first.every(p => p.kind === 'copilot')).toBe(true);
    game.player.health = 2;
    const withHearts = game.collectiblesNear(0, 4000);
    expect(withHearts.some(p => p.kind === 'heart')).toBe(true);
    game.config.camera.startZoom = .5; game.config.enemies.patrolRange = 1;
    game.player.health = 3;
    game.collectiblesNear(100_000, 104_000);
    expect(game.pickups.length).toBeLessThan(12);
    const byId = (a: Collectible, b: Collectible) => a.id.localeCompare(b.id);
    expect(game.collectiblesNear(0, 4000).sort(byId)).toEqual(withHearts.sort(byId));
    expect(game.openingScreenWidth).toBe(width);
    expect(game.collectiblesNear(20_000, 24_000).every(p => p.kind === 'copilot')).toBe(true);
  });

  it('never copies or respawns a claimed pickup after branches, merges, rewind, culling or repeated health changes', () => {
    for (const kind of ['copilot', 'heart'] as const) {
      const game = fixture([{ ...boost, kind, id: `${kind}:0` }]);
      game.player.health = 1; game.step();
      expect(game.pickups).toEqual([]);
      game.branch([]); while (game.transition) game.step();
      game.merge(); while (game.transition) game.step();
      game.collectiblesNear(100_000, 104_000); game.player.x = 64;
      ticks(game, 400); game.player.health = 1; game.time = -100; game.step();
      expect(game.pickups).toEqual([]);
      expect(game.copilotRemaining).toBe(0);
      expect(game.player.health).toBe(1);
    }
    const tutorial = new TutorialDemo();
    tutorial.game.player.health = 1;
    expect(tutorial.game.collectiblesNear(0, 100_000)).toEqual([]);
  });
});

describe('five action-second Copilot boost', () => {
  it.each([-1, 1])('stages swept moving switches at 2x speed from side %i exactly once and preserves merge lineage', direction => {
    const target: Encounter = { id: '0:0', kind: 'patrol', x: 232, phase: Math.PI - direction * Math.PI / 18, period: 3.6 };
    const game = fixture([boost], [target]);
    game.config.character.speed = 240; game.config.enemies.patrolRange = 60; game.config.enemies.patrolSpeed = 3;
    game.step();
    expect(game.stage(target.id)).toBe(false);
    game.branch([target.id]); while (game.transition) game.step();
    const start = game.switchPose(game.depth, target);
    game.player.x = start.x - direction * 18.4;
    expect(Math.abs(game.player.x - start.x)).toBeGreaterThan(18);
    game.step({ ...idle, move: direction }, 1 / 30);
    expect(Math.abs(game.player.x - game.switchPose(game.depth, target).x)).toBeGreaterThan(18);
    expect(game.copilotActive).toBe(true);
    expect(game.top.staged.has(target.id)).toBe(true);
    expect(game.events.filter(event => event === 'stage')).toHaveLength(1);
    expect(game.bursts.filter(burst => burst.kind === 'stage')).toHaveLength(1);
    expect(game.stagedLineages().get(target.id)).toBe(1);
    game.step({ ...idle, move: -direction }, 1 / 30);
    expect(game.stage(target.id)).toBe(false);
    expect(game.events.filter(event => event === 'stage')).toHaveLength(1);
    game.merge(); while (game.transition) game.step();
    expect(game.isConverted(0, target.id)).toBe(true);
    expect(game.awarded.size).toBe(1);
    expect(game.player.health).toBe(3);
  });

  it('stages during powered body/projectile overlap, destroys the body and remains immune to the projectile', () => {
    const target: Encounter = { id: '0:0', kind: 'patrol', x: 190, phase: 0, period: 3.6 };
    const shooter: Encounter = { id: '0:2', kind: 'shooter', x: 322, phase: .2, period: 3.2 };
    const game = fixture([boost], [target, { ...target, id: '0:1' }, shooter]);
    game.config.enemies.patrolRange = 0;
    game.step(); game.branch([target.id]); while (game.transition) game.step();
    expect(game.stage('0:1')).toBe(false);
    game.time = firingTime(shooter, game.seed, game.top.id, 0) - STEP;
    game.step({ ...idle, move: 1 });
    const shot = [...game.shots.values()].find(shot => shot.branchId === game.top.id)!;
    expect(shot).toBeDefined();
    game.time = shot.birth + (target.x - shot.x) / shot.vx;
    expect(game.shotPose(shot)!.x).toBeCloseTo(target.x);
    game.player.x = target.x;
    game.step();
    expect(game.copilotActive).toBe(true);
    expect(game.player.health).toBe(3); expect(game.player.invulnerable).toBe(0);
    expect(game.events).not.toContain('hit');
    expect(game.isConverted(1, '0:1')).toBe(true);
    expect([...game.top.staged]).toEqual([target.id]);
    expect(game.events.filter(event => event === 'stage')).toHaveLength(1);
    game.player.x = 100;
    game.merge(); while (game.transition) game.step();
    expect(game.isConverted(0, target.id)).toBe(true);
    expect(game.isConverted(0, '0:1')).toBe(false);
    expect(game.isConverted(0, shooter.id)).toBe(false);
  });

  it('leaves jumps and branch timing unchanged, and a boosted player blocked at the map edge still freezes environmental time', () => {
    const normal = fixture([]), powered = fixture();
    normal.step(); powered.step();
    for (let n = 0; n < 90; n++) {
      const input = { ...idle, jump: n < 35 };
      normal.step(input); powered.step(input);
      expect([powered.player.y, powered.player.vy, powered.player.grounded]).toEqual([normal.player.y, normal.player.vy, normal.player.grounded]);
    }
    normal.branch([]); powered.branch([]);
    while (normal.transition) {
      normal.step(); powered.step();
      expect(powered.transition).toEqual(normal.transition);
      expect(powered.playerWorldY).toBe(normal.playerWorldY);
    }
    const blocked = fixture();
    blocked.step(); blocked.player.x = blocked.mapStart + 13;
    ticks(blocked, 60, -1);
    expect(blocked.player.x).toBe(blocked.mapStart + 13); expect(blocked.time).toBe(0);
    expect(blocked.copilotRemaining).toBeCloseTo(4);
  });

  it.each([-1, 1])('doubles controlled displacement and signed time in direction %i without changing the action clock', direction => {
    const game = fixture();
    game.player.x = 64; game.step();
    game.player.x = 2000;
    const start = game.player.x, time = game.time, action = game.realTime;
    ticks(game, 300, direction);
    expect(game.player.x - start).toBeCloseTo(direction * game.config.character.speed * 10, 7);
    expect(game.time - time).toBeCloseTo(direction * 10, 7);
    expect(game.realTime - action).toBeCloseTo(5, 9);
    expect(game.copilotRemaining).toBe(0);
    const expired = game.player.x; game.step({ ...idle, move: direction });
    expect(game.player.x - expired).toBeCloseTo(direction * game.config.character.speed * STEP);
  });

  it('expires while idle, freezes on pause, refreshes rather than stacks, and clears on a new simulation', () => {
    const game = fixture([boost, { ...boost, id: 'copilot:1', x: 500 }]);
    game.step(); ticks(game, 60);
    const remaining = game.copilotRemaining, at = game.realTime;
    game.setPaused(true); ticks(game, 600, -1);
    expect(game.copilotRemaining).toBe(remaining); expect(game.realTime).toBe(at);
    game.setPaused(false); game.player.x = 500; game.step();
    expect(game.copilotRemaining).toBe(COPILOT_DURATION);
    ticks(game, 299);
    expect(game.copilotActive).toBe(true);
    game.step(); expect(game.copilotActive).toBe(false); expect(game.player.invulnerable).toBe(0);
    expect(fixture().copilotActive).toBe(false);
    game.gameOver = true; expect(game.collectiblesNear(0, 2000)).toEqual([]);
  });

  it('permanently destroys a touched body without recoil, but a fresh body hurts after expiry', () => {
    const hazard: Encounter = { id: '0:0', kind: 'patrol', x: 232, phase: 0, period: 3.6 };
    const game = fixture([boost], [hazard]); game.step(); game.player.x = 232;
    ticks(game, 299);
    expect(game.player.health).toBe(3); expect(game.player.x).toBe(232);
    expect(game.isConverted(0, hazard.id)).toBe(true);
    game.step();
    expect(game.copilotRemaining).toBe(0); expect(game.player.health).toBe(3);
    const departing = fixture([boost], [hazard]); departing.config.enemies.patrolRange = 0;
    departing.step(); ticks(departing, 300); departing.player.x = 232; departing.step();
    expect(departing.copilotRemaining).toBe(0); expect(departing.player.health).toBe(3);
    expect(departing.isConverted(0, hazard.id)).toBe(false);
    ticks(departing, 14); expect(departing.player.health).toBe(3);
    departing.step(); expect(departing.player.health).toBe(2);
  });

  it('ignores actual frozen projectiles while powered, without activating recoil or ordinary post-hit protection', () => {
    const shooter: Encounter = { id: '0:0', kind: 'shooter', x: 300, phase: .05, period: 3.2 };
    const game = fixture([boost], [shooter]);
    game.step(); ticks(game, 5, 1);
    const shot = [...game.shots.values()].find(s => game.shotPose(s))!;
    expect(shot).toBeDefined();
    game.player.x = game.shotPose(shot)!.x;
    game.step();
    expect(game.copilotActive).toBe(true);
    expect(game.player.health).toBe(3); expect(game.player.invulnerable).toBe(0);
    const x = game.player.x, time = game.time;
    game.step();
    expect(game.player.x).toBe(x); expect(game.time).toBe(time);
    game.player.x = game.shotPose(shot)!.x; game.step();
    expect(game.player.health).toBe(3);
    game.realTime += COPILOT_DURATION + .25;
    game.step(); expect(game.player.health).toBe(2);
  });

  it('attracts cross-branch and newly materialized coins through contact, flights and exactly-once arrival credit', () => {
    const coins: PathCoinSource = (_seed, chunk) => chunk > 4 ? [] : [{ id: `path:${chunk}`, x: chunk * 480 + 400, y: 13, phase: 0 }];
    const game = fixture([{ ...boost, x: 200 }], [], coins);
    game.branch([]); while (game.transition) game.step();
    expect(game.copilotActive).toBe(false);
    game.merge(); while (game.transition) game.step();
    game.player.x = 200; game.step();
    expect(game.copilotActive).toBe(true);
    game.branch([]); while (game.transition) game.step();
    game.player.x = 1200; game.step();
    expect([...game.coins.values()].some(c => c.attraction && c.branchId === 0)).toBe(true);
    expect([...game.coins.values()].some(c => c.attraction && c.branchId !== 0)).toBe(true);
    expect([...game.coins.values()].some(c => c.originId === 'path:4' && c.attraction)).toBe(true);
    expect(game.coinCount).toBe(0);
    const incoming = [...game.coins.values()].map(coin => ({ coin, y: game.coinWorldY(coin) }));
    game.merge();
    game.setPaused(true); ticks(game, 60);
    for (const { coin, y } of incoming) expect(game.coinWorldY(coin)).toBe(y);
    game.setPaused(false);
    for (let n = 0; n < 180 && !game.coinFlights.length; n++) game.step();
    expect(game.coinFlights.length).toBeGreaterThan(0);
    expect(game.events).toContain('pickup'); expect(game.coinCount).toBe(0);
    ticks(game, 240);
    expect(game.coinCount).toBe(5);
    expect(game.events.filter(e => e === 'pickup')).toHaveLength(5);
    expect(game.events.filter(e => e === 'coin')).toHaveLength(5);
    game.player.x = 64; ticks(game, 120);
    expect(game.coinCount).toBe(5);
  });

  it('keeps far materialized coins continuous across merge and releases unclaimed attraction safely on expiry', () => {
    const game = fixture([boost], [], (_seed, chunk) => chunk === 0 ? [{ id: 'far', x: 10000, y: 13, phase: 0 }] : []);
    game.step(); game.branch([]); ticks(game, 60);
    const coin = [...game.coins.values()][0]!;
    expect(coin.attraction).toBeDefined();
    game.merge();
    while (game.transition) {
      const x = coin.x, y = game.coinWorldY(coin);
      game.step();
      expect(Math.hypot(coin.x - x, game.coinWorldY(coin) - y)).toBeLessThanOrEqual(720 * STEP + .001);
    }
    while (game.copilotRemaining > STEP * 1.1) game.step();
    const y = game.coinWorldY(coin), x = coin.x;
    game.step();
    expect(coin.attraction).toBeUndefined(); expect(coin.kind).toBe('drop');
    expect(coin.x).toBe(x); expect(game.coinWorldY(coin)).toBeCloseTo(y);
    expect(Math.abs(coin.vx)).toBeLessThanOrEqual(160);
    expect(game.coinCount).toBe(0);
  });
});

describe('physical healing hearts', () => {
  it('heals exactly one, never consumes at full health, and neither scores nor grants protection', () => {
    const game = fixture([heart]);
    game.step(); expect(game.pickups).toEqual([]);
    game.player.health = 1; game.step(); expect(game.pickups).toEqual([heart]);
    game.player.health = 3; game.player.x = heart.x; game.step();
    expect(game.pickups).toEqual([heart]); expect(game.player.health).toBe(3);
    game.player.health = 1; game.step();
    expect(game.player.health).toBe(2); expect(game.pickups).toEqual([]);
    expect(game.player.invulnerable).toBe(0); expect(game.coinCount).toBe(0);
    game.player.health = 1; ticks(game, 60);
    expect(game.player.health).toBe(1);
  });

  it.each([false, true])('uses swept physical contact at boosted=%s speed and never magnetizes hearts', powered => {
    const game = fixture(powered ? [boost, heart] : [heart]);
    game.player.health = 2; game.step(); ticks(game, 60);
    expect(game.pickups).toEqual([heart]); expect(game.player.health).toBe(2);
    game.config.character.speed = 2400;
    game.player.x = heart.x - 25;
    game.step({ ...idle, move: 1 });
    expect(game.player.x).toBeGreaterThan(heart.x + 13);
    expect(game.player.health).toBe(3); expect(game.pickups).toEqual([]);
  });
});
