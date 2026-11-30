import { describe, expect, it } from 'vitest';
import { CHUNK, encounters, hazardRadius, Simulation } from '../src/simulation';
import { DEFAULTS } from '../src/tuning';
import type { Encounter } from '../src/simulation';

const seeds = [1, 7, 19, 42, 73, 123, 456, 789, 1024, 4096, 8191, 65535, 100003, 123456, 987654, 0xffffffff];
const radius = (hazard: Encounter, patrolRange = 24): number => hazardRadius(hazard, { ...DEFAULTS.enemies, patrolRange });
const mean = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

function windowStats(start: number, end: number) {
  const gaps: number[] = [], clearances: number[] = [], counts = new Set<number>();
  let total = 0, shooters = 0;
  for (const seed of seeds) {
    const list = Array.from({ length: end - start }, (_, i) => {
      const chunk = encounters(seed, start + i);
      counts.add(chunk.length);
      return chunk;
    }).flat();
    total += list.length; shooters += list.filter(hazard => hazard.kind === 'shooter').length;
    for (let i = 1; i < list.length; i++) {
      const previous = list[i - 1]!, current = list[i]!;
      gaps.push(current.x - previous.x);
      clearances.push(current.x - previous.x - radius(previous) - radius(current));
    }
  }
  gaps.sort((a, b) => a - b);
  return {
    density: total / seeds.length / (end - start),
    shooterShare: shooters / total,
    centerGap: mean(gaps),
    edgeGap: mean(clearances),
    interquartileGap: gaps[Math.floor(gaps.length * .75)]! - gaps[Math.floor(gaps.length * .25)]!,
    counts,
  };
}

describe('distance-based encounter progression', () => {
  it('eases early density while preserving irregular progression and the later challenge', () => {
    const early = windowStats(0, 8), middle = windowStats(12, 20), late = windowStats(40, 48);
    expect(early.density).toBeGreaterThan(2.6);
    expect(early.density).toBeLessThan(3.5859375 * .9);
    expect(early.centerGap).toBeGreaterThan(127.995 * 1.1);
    expect(late.density).toBeGreaterThanOrEqual(4.71875 * .98);
    expect(middle.density).toBeGreaterThan(early.density * 1.15);
    expect(late.density).toBeGreaterThan(middle.density * 1.08);
    expect(middle.shooterShare).toBeGreaterThan(early.shooterShare);
    expect(late.shooterShare).toBeGreaterThan(middle.shooterShare);
    expect(early.centerGap).toBeGreaterThan(middle.centerGap * 1.1);
    expect(middle.centerGap).toBeGreaterThan(late.centerGap * 1.08);
    expect(early.edgeGap).toBeGreaterThan(late.edgeGap * 1.3);
    for (const window of [early, middle, late]) {
      expect(window.counts.size).toBeGreaterThan(1);
      expect(window.interquartileGap).toBeGreaterThan(window.centerGap * .2);
    }
  });

  it('uses only crawlers/shooters/jumpers and introduces the same fair early shooter after the opening crawler', () => {
    for (const seed of seeds) {
      const opening = encounters(seed, 0);
      expect(opening.map(h => h.kind)).toEqual(['patrol', 'shooter']);
      expect(opening[0]!.x - radius(opening[0]!)).toBeGreaterThan(150);
      expect(opening[1]!.x).toBeLessThan(330);
      expect(opening[1]!.x - opening[0]!.x - radius(opening[0]!) - radius(opening[1]!)).toBeGreaterThanOrEqual(40);
      for (let chunk = 0; chunk < 80; chunk++) {
        expect(encounters(seed, chunk).every(h => ['patrol', 'shooter', 'jumper'].includes(h.kind))).toBe(true);
      }
    }
    const fast = encounters(42, 0, { ...DEFAULTS.enemies, firingRate: 4 })[1]!;
    expect(fast.period).toBe(3.2 / 4);
    expect(encounters(42, 0, { ...DEFAULTS.enemies, shotSpeed: 30 }).map(h => h.x)).toEqual([232, 322]);
  });
  it.each([0, 24, 60])('preserves full motion-envelope clearance inside and across chunks at patrol radius %i', patrolRange => {
    const settings = { ...DEFAULTS.enemies, patrolRange };
    for (const seed of seeds) {
      let previous: Encounter | undefined;
      for (let chunk = 0; chunk < 80; chunk++) {
        const list = encounters(seed, chunk, settings);
        expect(list.length).toBeGreaterThanOrEqual(1);
        expect(list.length).toBeLessThanOrEqual(5);
        for (const hazard of list) {
          expect(hazard.x - radius(hazard, patrolRange)).toBeGreaterThanOrEqual(chunk * CHUNK + 20);
          expect(hazard.x + radius(hazard, patrolRange)).toBeLessThanOrEqual((chunk + 1) * CHUNK - 20);
          if (previous) {
            expect(hazard.x - previous.x - radius(hazard, patrolRange) - radius(previous, patrolRange)).toBeGreaterThanOrEqual(40);
            expect(hazard.x - previous.x).toBeLessThanOrEqual(640);
          }
          previous = hazard;
        }
      }
    }
  });

  it.each([0, 80])('fits tuned jumper distance %i including maximum crawler envelopes across chunk seams', distance => {
    const enemies = { ...DEFAULTS.enemies, patrolRange: 60 }, jumpers = { ...DEFAULTS.jumpers, distance, height: 80 };
    for (const seed of seeds) {
      let previous: Encounter | undefined;
      let nonShooters = 0;
      for (let chunk = 0; chunk < 80; chunk++) for (const hazard of encounters(seed, chunk, enemies, jumpers)) {
        nonShooters = hazard.kind === 'shooter' ? 0 : nonShooters + 1;
        expect(nonShooters).toBeLessThan(3);
        expect(hazard.x - hazardRadius(hazard, enemies, jumpers)).toBeGreaterThanOrEqual(chunk * CHUNK + 20);
        expect(hazard.x + hazardRadius(hazard, enemies, jumpers)).toBeLessThanOrEqual((chunk + 1) * CHUNK - 20);
        if (previous) expect(hazard.x - previous.x - hazardRadius(hazard, enemies, jumpers) - hazardRadius(previous, enemies, jumpers)).toBeGreaterThanOrEqual(40);
        previous = hazard;
      }
    }
  });

  it('guarantees a shooter in every sliding triple, including seams and arbitrary query order', () => {
    for (const patrolRange of [0, 24, 60]) for (const seed of seeds) {
      const settings = { ...DEFAULTS.enemies, patrolRange };
      const chunks = new Map<number, Encounter[]>();
      for (let chunk = 79; chunk >= 0; chunk--) chunks.set(chunk, encounters(seed, chunk, settings));
      const list = [...chunks.entries()].sort(([a], [b]) => a - b).flatMap(([, hazards]) => hazards);
      for (let i = 2; i < list.length; i++) {
        expect(list.slice(i - 2, i + 1).some(hazard => hazard.kind === 'shooter'), `${seed}: ${list[i]!.id}`).toBe(true);
      }
      encounters(seed, 100_000, settings);
      for (const chunk of [1, 0, 79, 12, 40]) expect(encounters(seed, chunk, settings)).toEqual(chunks.get(chunk));
    }
  });

  it('regenerates exact identities after distant queries, rewind and recursive branch actions', () => {
    const game = new Simulation(123);
    const first = game.nearby(6 * CHUNK, 9 * CHUNK);
    for (let chunk = 40; chunk < 80; chunk++) game.nearby(chunk * CHUNK, (chunk + 1) * CHUNK);
    expect(game.chunks.size).toBeLessThanOrEqual(24);
    game.player.x = 7 * CHUNK;
    game.branch(); while (game.transition) game.step();
    game.branch(); while (game.transition) game.step();
    game.merge(); while (game.transition) game.step();
    for (let n = 0; n < 90; n++) game.step({ move: -1, jump: false, branch: false, merge: false });
    expect(game.nearby(6 * CHUNK, 9 * CHUNK)).toEqual(first);
    expect(encounters(123, 12)).not.toEqual(encounters(456, 12));
    expect(encounters(123, -1)).toEqual([]);
  });
});
