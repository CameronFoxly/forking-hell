import type { Tuning } from './tuning';

export type ColorCorrection = Tuning['color'];
export const NEUTRAL_COLOR = { purple: 0, teal: 0, tealBrightness: 0, tealSaturation: 0, red: 0, gold: 0 };
export const HUE_FAMILIES = ['purple', 'teal', 'red', 'gold'] as const;
type HueFamily = typeof HUE_FAMILIES[number];
export const HUE_BLEND = 12;
export const HUE_BOUNDARIES: { at: number; before: HueFamily; after: HueFamily }[] = [
  { at: 15, before: 'red', after: 'gold' },
  { at: 107.5, before: 'gold', after: 'teal' },
  { at: 222.5, before: 'teal', after: 'purple' },
  { at: 310, before: 'purple', after: 'red' },
];
export const DOM_COLORS = ['000', 'f5ecff', '352558', '75f6ec', '6951a6', '221943',
  'd5b0ff', 'a17be3', '08060f', '08060ff5', '221943e8', 'ff799d'] as const;

export function neutralColor(settings: ColorCorrection): boolean {
  return HUE_FAMILIES.every(family => settings[family] === 0) && settings.tealBrightness === 0 && settings.tealSaturation === 0;
}

function familyCorrection(hue: number, settings: ColorCorrection): { offset: number; teal: number } {
  for (const boundary of HUE_BOUNDARIES) {
    if (hue >= boundary.at + HUE_BLEND) continue;
    const t = Math.max(0, Math.min(1, (hue - boundary.at + HUE_BLEND) / (HUE_BLEND * 2)));
    const blend = t * t * (3 - 2 * t);
    const before = settings[boundary.before];
    let delta = settings[boundary.after] - before;
    // Keep signed half-turn ties; unwrap only differences longer than half a turn.
    if (delta > 180) delta -= 360; else if (delta < -180) delta += 360;
    return {
      offset: before + delta * blend,
      teal: boundary.before === 'teal' ? 1 - blend : boundary.after === 'teal' ? blend : 0,
    };
  }
  return { offset: settings.red, teal: 0 };
}

export function hueOffset(hue: number, settings: ColorCorrection): number { return familyCorrection(hue, settings).offset; }

export function correctColor(color: number, settings: ColorCorrection): number {
  if (neutralColor(settings)) return color;
  const r = color >> 16 & 255, g = color >> 8 & 255, b = color & 255;
  let low = Math.min(r, g, b), chroma = Math.max(r, g, b) - low;
  if (chroma === 0) return color;
  const hue = ((r >= g && r >= b ? (g - b) / chroma : g >= b ? (b - r) / chroma + 2 : (r - g) / chroma + 4) * 60 + 360) % 360;
  const source = familyCorrection(hue, settings), value = low + chroma;
  const saturation = Math.max(0, Math.min(1, chroma / value * (1 + settings.tealSaturation * source.teal / 100)));
  const brightness = Math.max(0, Math.min(255, value * (1 + settings.tealBrightness * source.teal / 100)));
  chroma = brightness * saturation; low = brightness - chroma;
  const shifted = ((hue + source.offset) % 360 + 360) % 360 / 60;
  const x = chroma * (1 - Math.abs(shifted % 2 - 1));
  const rgb = shifted < 1 ? [chroma, x, 0] : shifted < 2 ? [x, chroma, 0] :
    shifted < 3 ? [0, chroma, x] : shifted < 4 ? [0, x, chroma] : shifted < 5 ? [x, 0, chroma] : [chroma, 0, x];
  return Math.round(rgb[0]! + low) << 16 | Math.round(rgb[1]! + low) << 8 | Math.round(rgb[2]! + low);
}

export function applyDomColors(settings: ColorCorrection, root = document.documentElement): void {
  for (const source of DOM_COLORS) {
    const name = `--hue-${source}`;
    if (neutralColor(settings)) { root.style.removeProperty(name); continue; }
    const hex = source.length === 3 ? [...source].map(c => c + c).join('') : source;
    const color = correctColor(Number.parseInt(hex.slice(0, 6), 16), settings).toString(16).padStart(6, '0');
    root.style.setProperty(name, `#${color}${hex.slice(6)}`);
  }
}
