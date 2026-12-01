import type { Tuning } from './tuning';

export const MONITOR_FIT = .94;
export const MONITOR_RADIUS = .055;
export function monitorPoint(x: number, y: number, curvature: number, hud: number, started: boolean): [number, number] {
  const sx = x * 2 - 1, sy = y * 2 - 1;
  let px = sx, py = sy;
  const smooth = (a: number, b: number, value: number): number => {
    const t = Math.max(0, Math.min(1, (value - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let i = 0; i < 12; i++) {
    const outputY = .5 + py * MONITOR_FIT / 2;
    const band = smooth(.27, .31, outputY) * (1 - smooth(.83, .87, outputY));
    const treatment = hud + (1 - hud) * (started ? band : 0);
    const stretch = 1 + curvature * (px * px + py * py) * .5 * treatment;
    px = sx / stretch; py = sy / stretch;
  }
  return [.5 + px * MONITOR_FIT / 2, .5 + py * MONITOR_FIT / 2];
}

export function monitorAperture(width: number, height: number, curvature: number): [number, number][] {
  const aspect = width / height, radius = MONITOR_RADIUS;
  // Keep the native DOM clip inside both shader and CSS antialiasing fringes.
  const inner = Math.max(0, radius - 3 / height);
  const corners = [
    [radius / aspect, radius, Math.PI], [1 - radius / aspect, radius, Math.PI * 1.5],
    [1 - radius / aspect, 1 - radius, 0], [radius / aspect, 1 - radius, Math.PI * .5],
  ] as const;
  const points: [number, number][] = [];
  const add = (x: number, y: number) => {
    // The strongest warp is inside every HUD/world treatment band, including their transition.
    const [u, v] = monitorPoint(x, y, curvature, 1, false);
    points.push([u, 1 - v]);
  };
  for (const [index, [cx, cy, angle]] of corners.entries()) {
    for (let i = 0; i < 16; i++) {
      const theta = angle + Math.PI * .5 * i / 16;
      add(cx + inner * Math.cos(theta) / aspect, cy + inner * Math.sin(theta));
    }
    const [nx, ny, nextAngle] = corners[(index + 1) % 4]!;
    const ax = cx + inner * Math.cos(angle + Math.PI * .5) / aspect, ay = cy + inner * Math.sin(angle + Math.PI * .5);
    const bx = nx + inner * Math.cos(nextAngle) / aspect, by = ny + inner * Math.sin(nextAngle);
    for (let i = 0; i < 16; i++) add(ax + (bx - ax) * i / 16, ay + (by - ay) * i / 16);
  }
  return points;
}

export type EffectView = {
  width: number; height: number; cssWidth: number; cssHeight: number;
  worldPixelPitch: number; mobile: boolean; reducedMotion: boolean; started: boolean;
};

export function monitorUniforms(config: Tuning['crt'], view: EffectView) {
  if ([view.width, view.height, view.cssWidth, view.cssHeight, view.worldPixelPitch].some(n => !Number.isFinite(n) || n <= 0)) {
    throw new Error('CRT viewport and pixel pitch must be positive finite values.');
  }
  const density = view.height / view.cssHeight;
  const optical = config.opticalEnabled ? (view.mobile ? config.opticalMobile : config.opticalDesktop) : 0;
  const uniforms = {
    resolution: [view.width, view.height], cssSize: [view.cssWidth, view.cssHeight],
    optical: view.reducedMotion ? Math.min(optical, 0.25) : optical,
    scanline: config.scanlinesEnabled ? (view.reducedMotion ? Math.min(config.scanlineStrength * 0.5, 0.125) : config.scanlineStrength) : 0,
    scanPeriod: Math.max(2, Math.round(config.scanlinePeriod * density)),
    glow: config.glowEnabled && config.glowThreshold < 1 ? (view.reducedMotion ? Math.min(config.glowStrength, 0.08) : config.glowStrength) : 0,
    glowRadius: view.reducedMotion ? Math.min(view.worldPixelPitch * config.glowRadius, density * 3) : view.worldPixelPitch * config.glowRadius,
    threshold: config.glowThreshold, curvature: config.curvatureEnabled && !view.reducedMotion ? config.curvature : 0,
    hud: config.hudStrength, splash: view.started ? 0 : 1,
  };
  return { ...uniforms, reflection: view.reducedMotion ? .35 : 1, active: !!config.enabled };
}

type Pose = { x: number; y: number; frame: number; time: number | undefined; fringe: Fringe };
export type MotionFrame = {
  seconds: number; zoom: number; cssWorldPixel: number; mobile: boolean;
  active: boolean; viewport: string; poseTime?: number;
};
export type Fringe = { x: number; y: number; alpha: number };
export const MAX_MOTION_OBJECTS = 512;
const ZERO: Fringe = { x: 0, y: 0, alpha: 0 };

export class MotionTracker {
  private poses = new Map<unknown, Pose>();
  private frame = 0;
  private context: MotionFrame | null = null;
  private settings: Tuning['motion'] | null = null;
  private accepted = 0;
  get size(): number { return this.poses.size; }
  reset(): void { this.poses.clear(); this.context = null; }
  forget(id: unknown): void { this.poses.delete(id); }

  begin(context: MotionFrame, settings: Tuning['motion']): void {
    const previous = this.context;
    if (!context.active || !settings.enabled || context.seconds <= 0 || context.seconds > 0.1 ||
      !Number.isFinite(context.seconds) || !Number.isFinite(context.zoom) || context.zoom <= 0 ||
      !Number.isFinite(context.cssWorldPixel) || context.cssWorldPixel <= 0 ||
      (previous && (previous.viewport !== context.viewport || Math.abs(Math.log(context.zoom / previous.zoom)) > 0.2))) this.reset();
    this.context = context; this.settings = settings; this.frame++; this.accepted = 0;
  }

  sample(id: unknown, x: number, y: number): Fringe {
    const context = this.context, settings = this.settings;
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      this.forget(id); throw new Error('Motion pose must contain finite world coordinates.');
    }
    if (!context || !settings || !settings.enabled || !context.active ||
      context.seconds <= 0 || context.seconds > 0.1 || !Number.isFinite(context.seconds) ||
      !Number.isFinite(context.cssWorldPixel) || context.cssWorldPixel <= 0 ||
      !Number.isFinite(context.zoom) || context.zoom <= 0 || this.accepted++ >= MAX_MOTION_OBJECTS) return ZERO;
    const previous = this.poses.get(id);
    const pose: Pose = { x, y, frame: this.frame, time: context.poseTime, fringe: ZERO };
    this.poses.set(id, pose);
    if (!previous || previous.frame !== this.frame - 1) return ZERO;
    const dx = x - previous.x, dy = y - previous.y;
    const elapsed = context.poseTime !== undefined && previous.time !== undefined ? context.poseTime - previous.time : context.seconds;
    if (elapsed === 0 && dx === 0 && dy === 0) return pose.fringe = previous.fringe;
    if (!Number.isFinite(elapsed) || elapsed <= 0 || elapsed > 0.1) return ZERO;
    const distance = Math.hypot(dx, dy), speed = distance / elapsed;
    if (distance > 32 || speed > 1200 || distance === 0) return ZERO;
    const cap = Math.min(settings.maxWorldPixels, (context.mobile ? settings.maxMobileCss : settings.maxDesktopCss) / context.cssWorldPixel);
    const length = Math.min(cap, speed * settings.exposureMs / 1000);
    let sx = Math.round(dx / distance * length), sy = Math.round(dy / distance * length);
    while (Math.hypot(sx, sy) > cap) {
      if (Math.abs(sx) >= Math.abs(sy)) sx -= Math.sign(sx);
      else sy -= Math.sign(sy);
    }
    return pose.fringe = { x: sx, y: sy, alpha: (sx || sy) ? settings.strength * Math.min(1, speed / 90) : 0 };
  }
  end(): void { for (const [id, pose] of this.poses) if (pose.frame !== this.frame) this.poses.delete(id); }
}
