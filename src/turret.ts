import { interceptTime } from './intercept';

export type Vector = { x: number; y: number };
export type AimSample = Vector & { time: number };
export const TURRET = { frame: 26, pivot: 13, reach: 13, texture: 32, chargeTime: .25, aimSamples: 256 } as const;
export const BARREL = { center: 5, halfLength: 8.5, halfWidth: 3.5, corner: 10.9999 } as const;

export function turretAim(pivot: Vector, target: Vector, velocity: Vector, speed: number, lifetime: number): Vector {
  const offset = { x: target.x - pivot.x, y: target.y - pivot.y };
  const time = interceptTime(offset, velocity, speed, lifetime, TURRET.reach) ?? 0;
  const x = offset.x + velocity.x * time, y = offset.y + velocity.y * time;
  const length = Math.hypot(x, y);
  return length > 0 ? { x: x / length, y: y / length } : { x: -1, y: 0 };
}

export function turretMuzzle(pivot: Vector, aim: Vector): Vector {
  return { x: pivot.x + aim.x * TURRET.reach, y: pivot.y + aim.y * TURRET.reach };
}

export function barrelContains(x: number, y: number, aim: Vector): boolean {
  const along = Math.abs(x * aim.x + y * aim.y - BARREL.center);
  const across = Math.abs(-x * aim.y + y * aim.x);
  return along < BARREL.halfLength && across < BARREL.halfWidth && along + across < BARREL.corner;
}

export function sampleAim(samples: readonly AimSample[], time: number): Vector | null {
  if (!samples.length || time < samples[0]!.time - 1e-9 || time > samples.at(-1)!.time + 1e-9) return null;
  const right = samples.findIndex(sample => sample.time >= time - 1e-9);
  const b = samples[right < 0 ? samples.length - 1 : right]!;
  if (right <= 0 || Math.abs(b.time - time) < 1e-9) return { x: b.x, y: b.y };
  const a = samples[right - 1]!, t = (time - a.time) / (b.time - a.time);
  const angle = Math.atan2(a.y, a.x);
  const delta = Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y);
  return { x: Math.cos(angle + delta * t), y: Math.sin(angle + delta * t) };
}

export function recordAim(samples: AimSample[], time: number, aim: Vector): void {
  const index = samples.findIndex(sample => sample.time >= time - 1e-9);
  const sample = { time, ...aim };
  if (index < 0) samples.push(sample);
  else if (Math.abs(samples[index]!.time - time) < 1e-9) samples[index] = sample;
  else samples.splice(index, 0, sample);
  if (samples.length > TURRET.aimSamples) {
    if (time - samples[0]!.time > samples.at(-1)!.time - time) samples.shift();
    else samples.pop();
  }
}
