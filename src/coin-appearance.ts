export const COIN_ART = { width: 10, height: 12, frames: 5, cycle: Math.PI / 4 } as const;
export const COIN_REST_HEIGHT = 5;

export function coinBottomProfiles(source: ImageData): number[][] {
  return Array.from({ length: COIN_ART.frames }, (_, frame) => {
    const bottom = Array<number>(COIN_ART.width).fill(0);
    for (let x = 0; x < COIN_ART.width; x++) for (let y = 0; y < COIN_ART.height; y++) {
      if (source.data[(y * source.width + frame * COIN_ART.width + x) * 4 + 3]) bottom[x] = y + 1;
    }
    if (!bottom.some(Boolean)) throw new Error(`coin frame ${frame} must contain visible artwork.`);
    return bottom;
  });
}

export function coinDropTop(left: number, footY: number, bottom: readonly number[], ground?: (x: number) => number): number {
  let top = -Math.round(footY) - Math.max(...bottom);
  if (ground) for (let column = 0; column < bottom.length; column++) {
    if (!bottom[column]) continue;
    // Match the graph's endpoint-snapped stair steps, including the uphill side.
    const surface = -Math.max(Math.round(ground(left + column)), Math.round(ground(left + column + 1)));
    top = Math.min(top, surface - bottom[column]!);
  }
  return top;
}

export function coinFrame(time: number, phase: number): number {
  // Retain the old half-turn cadence and tolerate exact fixed-step boundaries.
  const tick = Math.floor((time / COIN_ART.cycle + phase / Math.PI) * COIN_ART.frames + 1e-9);
  return ((tick % COIN_ART.frames) + COIN_ART.frames) % COIN_ART.frames;
}
