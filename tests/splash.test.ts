import { expect, it } from 'vitest';
import { splashFrame, SplashTimeline } from '../src/splash';

it('slides the full title left before the overlapping HUD entry settles at exactly 300ms', () => {
  expect(splashFrame(0)).toEqual({ active: true, progress: 0, titleX: 0, hudY: -34 });
  expect(splashFrame(.06).hudY).toBe(-34);
  expect(splashFrame(.11).titleX).toBe(-60);
  expect(splashFrame(.18).hudY).toBeCloseTo(-4.25);
  expect(splashFrame(.22).titleX).toBe(-480);
  expect(splashFrame(.3)).toEqual({ active: false, progress: 1, titleX: -480, hudY: 0 });
});

it('uses presentation time, ignores repeated starts, and clears cleanly for the next menu entry', () => {
  const entry = new SplashTimeline();
  entry.begin(1000, false); entry.advance(1100, false);
  entry.begin(1100, false); entry.advance(1220, false);
  expect(entry.elapsed).toBe(.22);
  entry.advance(1300, false); expect(entry.active).toBe(false);
  entry.begin(2000, false); expect(entry.elapsed).toBe(0);
  entry.finish(); expect(entry.frame.hudY).toBe(0);
});

it('skips spatial travel for reduced motion, including a change during entry', () => {
  const entry = new SplashTimeline();
  entry.begin(0, true); expect(entry.active).toBe(false);
  entry.begin(1000, false); entry.advance(1100, true);
  expect(entry.frame).toEqual({ active: false, progress: 1, titleX: -480, hudY: 0 });
});
