import { interceptTime } from './intercept';
import { hypot, atan2, cos, sin } from './deterministic-math';

export type Vector = { x: number; y: number };
export type AimSample = Vector & { time: number };
export type TurretTrack = { time: number; aim: Vector; samples: AimSample[]; firedAt: number | null; revision: number; changedGeometry: boolean; settling: boolean };
export const TURRET = { frame: 26, pivot: 13, reach: 13, texture: 32, chargeTime: .75, aimSamples: 256, turnSpeed: 4 * Math.PI } as const;
export const BARREL = { center: 5, halfLength: 8.5, halfWidth: 3.5, corner: 10.9999 } as const;

export function turretAim(pivot: Vector, target: Vector, velocity: Vector, speed: number, lifetime: number): Vector {
  const offset = { x: target.x - pivot.x, y: target.y - pivot.y };
  const time = interceptTime(offset, velocity, speed, lifetime, TURRET.reach) ?? 0;
  const x = offset.x + velocity.x * time, y = offset.y + velocity.y * time;
  const length = hypot(x, y);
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

export function aimDelta(from: Vector, to: Vector): number {
  return atan2(from.x * to.y - from.y * to.x, from.x * to.x + from.y * to.y);
}

export function blendAim(from: Vector, to: Vector, mix: number): Vector {
  const angle = atan2(from.y, from.x) + aimDelta(from, to) * mix;
  return { x: cos(angle), y: sin(angle) };
}

export function trackAim(from: Vector, direct: Vector, prediction: Vector, charge: number, seconds: number,
  commitment?: { aim: Vector; remaining: number }): Vector {
  const desired = blendAim(direct, prediction, charge * charge * (3 - 2 * charge));
  const limit = TURRET.turnSpeed * seconds;
  let turn = Math.max(-limit, Math.min(limit, aimDelta(from, desired)));
  if (commitment) {
    const goal = aimDelta(from, commitment.aim), reach = Math.max(0, commitment.remaining) * TURRET.turnSpeed;
    if (reach < Math.PI) {
      // Reserve enough rotation to meet a recorded birth without a last-tick snap.
      const lo = Math.max(-limit, goal - reach), hi = Math.min(limit, goal + reach);
      turn = lo <= hi ? Math.max(lo, Math.min(hi, turn)) : Math.sign(goal) * limit;
    }
  }
  const angle = atan2(from.y, from.x) + turn;
  return { x: cos(angle), y: sin(angle) };
}

export function sampleAim(samples: readonly AimSample[], time: number): Vector | null {
  if (!samples.length || time < samples[0]!.time - 1e-9 || time > samples.at(-1)!.time + 1e-9) return null;
  const right = samples.findIndex(sample => sample.time >= time - 1e-9);
  const b = samples[right < 0 ? samples.length - 1 : right]!;
  if (right <= 0 || Math.abs(b.time - time) < 1e-9) return { x: b.x, y: b.y };
  const a = samples[right - 1]!, t = (time - a.time) / (b.time - a.time);
  return blendAim(a, b, t);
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
