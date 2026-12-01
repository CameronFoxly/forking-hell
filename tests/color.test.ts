import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { correctColor, DOM_COLORS, HUE_BOUNDARIES, hueOffset, NEUTRAL_COLOR } from '../src/color';
import { DEFAULTS, isDefaultTuning, needsRestart, parseTuning, tuningDocument } from '../src/tuning';

describe('source-family hue correction', () => {
  const adjusted = { ...NEUTRAL_COLOR, purple: 88, teal: -42.5, red: 37, gold: 110 };
  it('bypasses neutral settings exactly and preserves every neutral and channel range', () => {
    for (let gray = 0; gray <= 255; gray++) {
      const color = gray * 0x010101;
      expect(correctColor(color, { ...adjusted, tealBrightness: 100, tealSaturation: 100 })).toBe(color);
    }
    for (let r = 0; r <= 255; r += 17) for (let g = 0; g <= 255; g += 17) for (let b = 0; b <= 255; b += 17) {
      const color = r << 16 | g << 8 | b;
      expect(correctColor(color, NEUTRAL_COLOR)).toBe(color);
      const next = correctColor(color, adjusted), channels = [next >> 16 & 255, next >> 8 & 255, next & 255];
      expect(Math.min(...channels)).toBe(Math.min(r, g, b));
      expect(Math.max(...channels)).toBe(Math.max(r, g, b));
    }
  });
  it('adjusts non-exact family shades independently without classifying the shifted hue again', () => {
    for (const [family, color] of [['purple', 0x794cab], ['teal', 0x49bbb3], ['red', 0xdd3456], ['gold', 0xe9bc74]] as const) {
      const only = { ...NEUTRAL_COLOR, [family]: adjusted[family] };
      expect(correctColor(color, adjusted)).toBe(correctColor(color, only));
      expect(correctColor(color, only)).not.toBe(color);
      expect(correctColor(color, { ...adjusted, [family]: 0 })).toBe(color);
    }
    expect(correctColor(0xff0000, { ...NEUTRAL_COLOR, red: 60 })).toBe(0xffff00);
    expect(correctColor(0xff0000, { ...NEUTRAL_COLOR, red: -60 })).toBe(0xff00ff);
  });
  it('changes teal brightness and saturation independently using the source mask even after hue changes', () => {
    const source = 0x40a0a0;
    expect(correctColor(source, { ...NEUTRAL_COLOR, tealBrightness: 25 })).toBe(0x50c8c8);
    expect(correctColor(source, { ...NEUTRAL_COLOR, tealBrightness: -50 })).toBe(0x205050);
    expect(correctColor(source, { ...NEUTRAL_COLOR, tealSaturation: 50 })).toBe(0x10a0a0);
    expect(correctColor(source, { ...NEUTRAL_COLOR, tealSaturation: -50 })).toBe(0x70a0a0);
    expect(correctColor(source, { ...NEUTRAL_COLOR, tealBrightness: 100 })).toBe(0x66ffff);
    expect(correctColor(source, { ...NEUTRAL_COLOR, tealSaturation: 100 })).toBe(0x00a0a0);
    expect(correctColor(source, { ...NEUTRAL_COLOR, tealSaturation: -100, tealBrightness: 25 })).toBe(0xc8c8c8);
    expect(correctColor(source, { ...NEUTRAL_COLOR, tealBrightness: -100 })).toBe(0);
    expect(correctColor(source, { ...NEUTRAL_COLOR, teal: -180, red: 37, tealBrightness: 25, tealSaturation: 50 })).toBe(0xc81414);
    for (const color of [0x794cab, 0xdd3456, 0xe9bc74]) {
      expect(correctColor(color, { ...NEUTRAL_COLOR, tealBrightness: 100, tealSaturation: -100 })).toBe(color);
    }
    const shiftedPurple = { ...NEUTRAL_COLOR, purple: -95 };
    expect(correctColor(0x794cab, { ...shiftedPurple, tealBrightness: -100 })).toBe(correctColor(0x794cab, shiftedPurple));
  });
  it('blends original-family membership continuously and closes the red hue seam', () => {
    for (const { at } of HUE_BOUNDARIES) {
      expect(Math.abs(hueOffset(at - .001, adjusted) - hueOffset(at + .001, adjusted))).toBeLessThan(.02);
    }
    expect(hueOffset(0, adjusted)).toBe(hueOffset(360, adjusted));
  });
  it('blends equivalent half-turns and near-wrap offsets along the shortest hue arc', () => {
    const swatches = [[0xfc3f00, 0x00bdfc], [0x32f000, 0xbe00f0], [0x0046f0, 0xf0aa00], [0xf000c8, 0x00f028]] as const;
    for (const [index, { before, after }] of HUE_BOUNDARIES.entries()) {
      const [source, expected] = swatches[index]!;
      for (const [start, end] of [[180, -180], [-180, 180], [170, -170], [-170, 170]] as const) {
        expect(correctColor(source, { ...NEUTRAL_COLOR, [before]: start, [after]: end })).toBe(expected);
      }
    }
    const nearWrap = { ...NEUTRAL_COLOR, red: 170, gold: -170 };
    expect(hueOffset(9, nearWrap)).toBe(173.125);
    expect(hueOffset(21, nearWrap)).toBe(186.875);
    expect(hueOffset(15, { ...NEUTRAL_COLOR, gold: 180 })).toBe(90);
    expect(hueOffset(15, { ...NEUTRAL_COLOR, gold: -180 })).toBe(-90);
    const teal = { ...NEUTRAL_COLOR, teal: -180, gold: 180, purple: 180, tealBrightness: 25, tealSaturation: -50 };
    expect(correctColor(0x32f000, teal)).toBe(0xd740ff);
    expect(correctColor(0x0046f0, teal)).toBe(0xffc740);
  });
  it('routes every authored nonneutral DOM color through an original-color token', () => {
    const css = readFileSync('src/style.css', 'utf8');
    const tokens = [...css.matchAll(/var\(--hue-([a-f0-9]+),\s*#([a-f0-9]+)\)/g)];
    for (const [, token, source] of tokens) {
      expect(token).toBe(source); expect(DOM_COLORS).toContain(source);
    }
    const unmapped = css.replace(/var\(--hue-[a-f0-9]+,\s*#[a-f0-9]+\)/g, '');
    expect([...new Set(unmapped.match(/#[a-f0-9]{3,8}\b/g))]).toEqual(['#000']);
  });
  it('migrates complete v5 presets neutrally and validates all four independent current offsets', () => {
    const legacy: Record<string, unknown> = structuredClone(DEFAULTS); delete legacy.color;
    legacy.character = { ...DEFAULTS.character, speed: 137 };
    const source = { format: 'forking-hell-tuning', version: 5, values: legacy };
    expect(parseTuning(source)).toEqual({ ...legacy, color: NEUTRAL_COLOR });
    expect(() => parseTuning({ ...source, values: { ...legacy, color: NEUTRAL_COLOR } })).toThrow();
    const next = { ...DEFAULTS, color: adjusted };
    expect(parseTuning(tuningDocument(next))).toEqual(next);
    expect(needsRestart(DEFAULTS, next)).toBe(false); expect(isDefaultTuning(next)).toBe(false);
    for (const value of [-180, 180, -.5, .5]) expect(parseTuning(tuningDocument({
      ...DEFAULTS, color: { ...NEUTRAL_COLOR, purple: value },
    })).color.purple).toBe(value);
    for (const value of [-180.5, 180.5, NaN, Infinity]) expect(() => parseTuning(tuningDocument({
      ...DEFAULTS, color: { ...NEUTRAL_COLOR, teal: value },
    }))).toThrow();
  });
  it('migrates four-hue v6 presets without changing hues and rejects mixed or invalid teal controls', () => {
    const hues = { purple: 24.5, teal: -31, red: 55, gold: 75 };
    const source = { format: 'forking-hell-tuning', version: 6, values: { ...DEFAULTS, color: hues } };
    expect(parseTuning(source).color).toEqual({ ...hues, tealBrightness: 0, tealSaturation: 0 });
    expect(() => parseTuning({ ...source, values: { ...DEFAULTS, color: { ...hues, tealBrightness: 0 } } })).toThrow();
    for (const field of ['tealBrightness', 'tealSaturation'] as const) {
      for (const value of [-100, 100, -12.5, 12.5]) {
        expect(parseTuning(tuningDocument({ ...DEFAULTS, color: { ...NEUTRAL_COLOR, [field]: value } })).color[field]).toBe(value);
      }
      for (const value of [-100.5, 100.5, NaN, Infinity]) expect(() => parseTuning(tuningDocument({
        ...DEFAULTS, color: { ...NEUTRAL_COLOR, [field]: value },
      }))).toThrow();
    }
  });
});
