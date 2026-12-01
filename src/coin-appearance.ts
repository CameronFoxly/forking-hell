const FACE = Math.acos(.875);

export function coinAppearance(time: number, phase: number): { width: number; shine: number | null } {
  const angle = time * 4 + phase;
  const width = Math.max(.25, Math.round(Math.abs(Math.cos(angle)) * 4) / 4);
  const facing = ((angle + Math.PI / 2) % Math.PI + Math.PI) % Math.PI - Math.PI / 2;
  const pose = Math.max(0, Math.min(4, Math.floor((facing + FACE) / (2 * FACE) * 5 + 1e-9)));
  return { width, shine: width === 1 ? -3 + pose * 2 : null };
}
