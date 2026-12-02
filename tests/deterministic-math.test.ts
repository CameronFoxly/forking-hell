import { expect, it } from 'vitest';
import { atan2, cos, exp, hypot, pow, sin } from '../src/deterministic-math';

it('keeps deterministic motion calculations at binary64-scale error over gameplay ranges', () => {
  for (let n = -2000; n <= 2000; n++) {
    const angle = n * .271;
    expect(Math.abs(sin(angle) - Math.sin(angle))).toBeLessThan(3e-14);
    expect(Math.abs(cos(angle) - Math.cos(angle))).toBeLessThan(3e-14);
    expect(Math.abs(atan2(sin(angle), cos(angle)) - Math.atan2(sin(angle), cos(angle)))).toBeLessThan(1e-15);
  }
  for (let n = 0; n <= 1000; n++) {
    const x = n / 1000;
    expect(Math.abs(pow(x, 4.7) - x ** 4.7)).toBeLessThan(1e-15);
    expect(Math.abs(exp(-x * 10) - Math.exp(-x * 10))).toBeLessThan(5e-16);
    expect(Math.abs(hypot(n, n * .37) - Math.hypot(n, n * .37))).toBeLessThan(5e-13);
  }
  expect(Object.is(atan2(-0, 1), -0)).toBe(true);
  expect(atan2(-0, -1)).toBe(-Math.PI);
  expect(pow(0, 4.7)).toBe(0);
});
