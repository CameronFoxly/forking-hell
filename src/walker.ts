export function walkerFrame(time: number): number {
  // Absorb fixed-step round-off at an exact 100ms boundary.
  return ((Math.floor(time * 10 + 1e-9) % 4) + 4) % 4;
}
