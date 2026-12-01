type Vector = { x: number; y: number };

export function interceptTime(offset: Vector, velocity: Vector, speed: number, lifetime: number, launchDistance = 0): number | null {
  const velocitySquared = velocity.x ** 2 + velocity.y ** 2;
  const a = velocitySquared - speed ** 2;
  const b = 2 * (offset.x * velocity.x + offset.y * velocity.y - speed * launchDistance);
  const c = offset.x ** 2 + offset.y ** 2 - launchDistance ** 2;
  if (c <= 0 || speed <= 0 || lifetime <= 0) return null;
  let roots: number[];
  if (Math.abs(a) <= 1e-10 * Math.max(1, velocitySquared, speed ** 2)) {
    if (b === 0) return null;
    roots = [-c / b];
  } else {
    const discriminant = b * b - 4 * a * c;
    if (discriminant < -1e-10 * Math.max(1, b * b, Math.abs(4 * a * c))) return null;
    // This form avoids subtracting nearly equal numbers for distant/equal-speed targets.
    const q = -.5 * (b + (b < 0 ? -1 : 1) * Math.sqrt(Math.max(0, discriminant)));
    roots = q === 0 ? [-b / (2 * a)] : [q / a, c / q];
  }
  const valid = roots.filter(time => Number.isFinite(time) && time > 0 && time <= lifetime);
  return valid.length ? Math.min(...valid) : null;
}
