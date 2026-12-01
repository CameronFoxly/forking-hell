export const STARTUP_SECONDS = 1.8;
const clamp = (n: number): number => Math.max(0, Math.min(1, n));
const cubic = (n: number): number => 1 - (1 - clamp(n)) ** 3;
let consumed = false;

export function startupFrame(seconds: number) {
  const reveal = clamp((seconds - .2) / .6);
  return {
    active: seconds < STARTUP_SECONDS,
    reveal: reveal === 1 ? 1 : 1 - 2 ** (-10 * reveal),
    brightness: Math.floor(cubic((seconds - .2) / 1) * 10) / 10,
    pixels: clamp((seconds - .4) / 1.4),
    shape: cubic(seconds), pulse: cubic(seconds / .3),
  };
}
export type StartupFrame = ReturnType<typeof startupFrame>;

export class StartupTimeline {
  started = consumed;
  elapsed = consumed ? STARTUP_SECONDS : 0;
  get active(): boolean { return !this.started || this.elapsed < STARTUP_SECONDS; }
  get frame(): StartupFrame { return startupFrame(this.elapsed); }
  begin(reduced: boolean): void {
    if (this.started) return;
    this.started = true;
    this.elapsed = consumed || reduced ? STARTUP_SECONDS : 0;
    consumed = true;
  }
  advance(seconds: number, reduced: boolean): void {
    if (!this.started) return;
    this.elapsed = reduced ? STARTUP_SECONDS : Math.min(STARTUP_SECONDS, this.elapsed + Math.max(0, seconds));
  }
  finish(): void { consumed = true; this.started = true; this.elapsed = STARTUP_SECONDS; }
}
