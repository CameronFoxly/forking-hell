export const COIN_ART = { width: 12, height: 16, frames: 5, cycle: Math.PI / 4 } as const;

export function coinFrame(time: number, phase: number): number {
  // Retain the old half-turn cadence and tolerate exact fixed-step boundaries.
  const tick = Math.floor((time / COIN_ART.cycle + phase / Math.PI) * COIN_ART.frames + 1e-9);
  return ((tick % COIN_ART.frames) + COIN_ART.frames) % COIN_ART.frames;
}
