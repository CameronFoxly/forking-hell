export const SPLASH_SECONDS = .3;
const clamp = (n: number): number => Math.max(0, Math.min(1, n));

export function splashFrame(seconds: number) {
  return {
    active: seconds < SPLASH_SECONDS,
    progress: clamp(seconds / SPLASH_SECONDS),
    titleX: seconds <= 0 ? 0 : -480 * clamp(seconds / .22) ** 3,
    hudY: seconds >= SPLASH_SECONDS ? 0 : -34 * (1 - clamp((seconds - .06) / .24)) ** 3,
  };
}
export type SplashFrame = ReturnType<typeof splashFrame>;

export class SplashTimeline {
  elapsed = SPLASH_SECONDS;
  private beganAt = 0;
  get active(): boolean { return this.elapsed < SPLASH_SECONDS; }
  get frame(): SplashFrame { return splashFrame(this.elapsed); }
  begin(now: number, reduced: boolean): void {
    if (this.active) return;
    this.beganAt = now;
    this.elapsed = reduced ? SPLASH_SECONDS : 0;
  }
  advance(now: number, reduced: boolean): void {
    if (this.active) this.elapsed = reduced ? SPLASH_SECONDS : Math.min(SPLASH_SECONDS, Math.max(0, (now - this.beganAt) / 1000));
  }
  finish(): void { this.elapsed = SPLASH_SECONDS; }
}
