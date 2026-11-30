import { describe, expect, it } from 'vitest';
import { starsInView } from '../src/starfield';

const view = (x = 0, y = 0, width = 1008, height = 572) => ({
  left: x - width / 2, right: x + width / 2, bottom: y - height / 2, top: y + height / 2, centerX: x, centerY: y,
});

describe('camera-driven star field', () => {
  it('moves at three distinct depth rates in both axes and exactly retraces a reversed camera', () => {
    const initial = starsInView(view()), moved = starsInView(view(100, 50));
    for (const [layer, travel] of [12, 30, 60].entries()) {
      const sample = initial.filter(star => star.layer === layer && Math.abs(star.x) < 300 && Math.abs(star.y) < 180);
      expect(sample.length).toBeGreaterThan(3);
      for (const star of sample) {
        expect(moved).toContainEqual({ layer, x: star.x + 100 - travel, y: star.y + 50 - travel / 2 });
      }
    }
    starsInView(view(1234567, -891011));
    expect(starsInView(view())).toEqual(initial);
  });

  it('keeps overlapping stars unchanged when zoom coverage grows or shrinks', () => {
    const small = view(73.25, -41.7, 550, 310), large = view(73.25, -41.7, 1608, 908);
    const overlap = starsInView(large).filter(star =>
      star.x >= small.left && star.x < small.right && star.y >= small.bottom && star.y < small.top);
    expect(overlap).toEqual(starsInView(small));
  });

  it('crosses absolute cell boundaries without a repeating viewport seam or interior pop', () => {
    for (const x of [-1608, -144, 0, 88, 112, 1608, 10000000]) {
      const before = starsInView(view(x - .01, x - .01)), after = starsInView(view(x + .01, x + .01));
      const interior = before.filter(star => Math.abs(star.x - x) < 450 && Math.abs(star.y - x) < 230);
      expect(interior.length).toBeGreaterThan(30);
      for (const star of interior) expect(after.some(next =>
        next.layer === star.layer && Math.abs(next.x - star.x) <= 1 && Math.abs(next.y - star.y) <= 1)).toBe(true);
    }
    const first = starsInView(view()), next = starsInView(view(1008));
    expect(next.map(star => ({ ...star, x: star.x - 1008 }))).not.toEqual(first);
  });

  it('uses sparse integer world pixels with bounded work even far from the origin', () => {
    for (const x of [0, -1e7, 1e7]) {
      const stars = starsInView(view(x + .37, x - .63, 1608, 908));
      expect(stars.length).toBeGreaterThan(200);
      expect(stars.length).toBeLessThan(400);
      expect(stars.every(star => Number.isInteger(star.x) && Number.isInteger(star.y))).toBe(true);
      for (const layer of [0, 1, 2]) {
        const rows = stars.filter(star => star.layer === layer).map(star => star.y);
        const rowGaps = rows.slice(1).map((y, index) => Math.abs(y - rows[index]!));
        expect(new Set(rowGaps).size).toBeGreaterThan(10);
      }
    }
  });
});
