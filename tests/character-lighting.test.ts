import { describe, expect, it } from 'vitest';
import { groundDistance, lightingStrength, validateCharacterLighting } from '../src/character-lighting';
import { Simulation } from '../src/simulation';
import { DEFAULTS } from '../src/tuning';

describe('active-ground character lighting', () => {
  it('uses a bounded monotone world-distance curve with meaningful distance, power and mix endpoints', () => {
    const settings = { minBrightness: .1, maxBrightness: .9, falloffDistance: 64, falloffPower: 1 };
    const values = [-10, 0, 16, 32, 48, 64, 128].map(distance => lightingStrength(distance, settings));
    values.forEach((value, index) => expect(value).toBeCloseTo([.9, .9, .7, .5, .3, .1, .1][index]!, 10));
    expect(lightingStrength(32, { ...settings, falloffPower: 2 })).toBeCloseTo(.3);
    expect(lightingStrength(32, { ...settings, falloffPower: .5 })).toBeGreaterThan(.5);
    expect(lightingStrength(32, { ...settings, falloffDistance: 32 })).toBe(.1);
    expect(lightingStrength(0, { ...settings, minBrightness: 0, maxBrightness: 0 })).toBe(0);
    expect(lightingStrength(100, { ...settings, minBrightness: 1, maxBrightness: 1 })).toBe(1);
  });

  it('follows actual support on main, nested forks, ramps, backtracking and every lift/merge frame independently of camera', () => {
    const game = new Simulation(42, undefined, () => [], () => [], () => []);
    const check = () => {
      for (const height of [0, 16, 56]) {
        game.player.y = height;
        const distance = groundDistance(game);
        expect(distance).toBeCloseTo(height, 10);
        for (const zoom of [.6, .88, 1.25]) {
          game.config.camera.startZoom = zoom;
          expect(groundDistance(game)).toBe(distance);
        }
      }
      game.player.y = 0;
    };
    check();
    for (let depth = 1; depth <= 3; depth++) {
      game.player.x += 64;
      game.branch([]);
      while (game.transition) { check(); game.step(); }
      const x = game.player.x;
      for (const offset of [-40, -20, -12, 0, 20]) { game.player.x = x + offset; check(); }
      game.player.x = x;
    }
    while (game.depth) {
      game.merge();
      while (game.transition) { check(); game.step(); }
    }
    expect(lightingStrength(groundDistance(game), DEFAULTS.characterLighting)).toBe(DEFAULTS.characterLighting.maxBrightness);
  });

  it('accepts authored off-white masks, clips silhouette overflow and rejects mismatched or invalid artwork', () => {
    const base = { width: 130, height: 135, data: new Uint8ClampedArray(130 * 135 * 4) };
    const mask = { ...base, data: new Uint8ClampedArray(base.data.length) };
    base.data.set([65, 59, 108, 255]);
    mask.data.set([249, 251, 249, 255, 249, 251, 249, 255]);
    expect(() => validateCharacterLighting(base, mask)).not.toThrow();
    expect(() => validateCharacterLighting(base, { ...mask, width: 135 })).toThrow('matching atlas');
    mask.data.set([255, 0, 0, 255]);
    expect(() => validateCharacterLighting(base, mask)).toThrow('only white');
    mask.data.fill(0);
    expect(() => validateCharacterLighting(base, mask)).toThrow('registered');
  });
});
