import type { CharacterFrame } from './character';
import type { Simulation } from './simulation';
import type { Tuning } from './tuning';

export type CharacterLighting = {
  enabled: boolean; feedback: boolean; x: number; y: number; flipped: boolean; frame: CharacterFrame;
  distance: number; settings: Tuning['characterLighting'];
};
type Pixels = { width: number; height: number; data: Uint8ClampedArray };

export function groundDistance(game: Simulation): number {
  return Math.max(0, game.playerWorldY - game.surfaceAt(game.depth, game.player.x).height);
}

export function lightingStrength(distance: number, settings: Tuning['characterLighting']): number {
  const proximity = Math.max(0, Math.min(1, 1 - distance / settings.falloffDistance));
  return settings.minBrightness + (settings.maxBrightness - settings.minBrightness) * proximity ** settings.falloffPower;
}

export function validateCharacterLighting(base: Pixels, mask: Pixels): void {
  if (base.width !== 130 || base.height !== 135 || mask.width !== base.width || mask.height !== base.height) {
    throw new Error('Character base and lighting sheets must both be 130 x 135 with matching atlas rectangles.');
  }
  let registered = 0;
  for (let i = 0; i < mask.data.length; i += 4) {
    if (!mask.data[i + 3]) continue;
    const white = Math.min(mask.data[i]!, mask.data[i + 1]!, mask.data[i + 2]!) >= 240;
    const black = Math.max(mask.data[i]!, mask.data[i + 1]!, mask.data[i + 2]!) <= 15;
    if (!white && !black) throw new Error('Character lighting artwork must contain only white lighting regions, black or transparency.');
    if (white && base.data[i + 3]) registered++;
  }
  if (!registered) throw new Error('Character lighting artwork has no white pixels registered over the visible base sheet.');
}

export const LIGHTING_UNIFORMS = `
uniform sampler2D uCharacterSampler;
uniform sampler2D uLightingSampler;
uniform float uCharacterEnabled;
uniform float uCharacterFeedback;
uniform vec2 uCharacterPosition;
uniform vec4 uCharacterFrame;
uniform float uCharacterFlip;
uniform float uGroundDistance;
uniform vec4 uLightSettings;
uniform vec3 uGroundColor;
`;

// The final character material blends over existing tints and their palette pass.
// The untinted character retains its authored colors; the world keeps its palette.
// Phaser's framebuffer UVs and uploaded image samplers are bottom-origin;
// character bounds and authored atlas rectangles are top-origin.
export const LIGHTING_FRAGMENT = `
vec2 characterLight(vec2 pixel) {
    vec2 local = vec2(pixel.x, uResolution.y - 1.0 - pixel.y) - uCharacterPosition;
    if (uCharacterEnabled > 0.5 && all(greaterThanEqual(local, vec2(0.0))) &&
        all(lessThan(local, uCharacterFrame.zw))) {
        if (uCharacterFlip > 0.5) local.x = uCharacterFrame.z - 1.0 - local.x;
        vec2 atlasUV = (uCharacterFrame.xy + local + 0.5) / vec2(130.0, 135.0);
        atlasUV.y = 1.0 - atlasUV.y;
        vec4 base = texture2D(uCharacterSampler, atlasUV);
        if (base.a > 0.0) {
            vec4 mask = texture2D(uLightingSampler, atlasUV);
            float white = step(240.0 / 255.0, min(mask.r, min(mask.g, mask.b))) * mask.a;
            float proximity = pow(clamp(1.0 - uGroundDistance / uLightSettings.z, 0.0, 1.0), uLightSettings.w);
            float strength = mix(uLightSettings.x, uLightSettings.y, proximity) * white;
            return vec2(1.0, strength);
        }
    }
    return vec2(0.0);
}
`;
