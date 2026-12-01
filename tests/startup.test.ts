import { describe, expect, it, vi } from 'vitest';
import { startupFrame } from '../src/startup';
import { MONITOR_FIT, monitorPoint } from '../src/crt-math';

describe('reference power-on tracks', () => {
  it('reveals from 200 to 800ms, brightens in ten steps by 1200ms and resolves by 1800ms', () => {
    expect(startupFrame(.2).reveal).toBe(0);
    expect(startupFrame(.5).reveal).toBeCloseTo(1 - 2 ** -5);
    expect(startupFrame(.8).reveal).toBe(1);
    expect(startupFrame(.2).brightness).toBe(0);
    expect(startupFrame(.7).brightness).toBe(.8);
    expect(startupFrame(1.2).brightness).toBe(1);
    expect(startupFrame(.4).pixels).toBe(0);
    expect(startupFrame(1.1).pixels).toBeCloseTo(.5);
    expect(startupFrame(.3).pulse).toBe(1);
    expect(startupFrame(.5).shape).toBe(.875);
    expect(startupFrame(1.799).active).toBe(true);
    expect(startupFrame(1.8).active).toBe(false);
  });
  it('consumes once on start, including interrupted, recreated and reduced-motion instances', async () => {
    vi.resetModules();
    const { StartupTimeline } = await import('../src/startup');
    const first = new StartupTimeline();
    first.advance(1, false); expect(first.elapsed).toBe(0);
    first.begin(false); first.advance(.2, false);
    expect(first.active).toBe(true);
    expect(new StartupTimeline().active).toBe(false);
    first.finish(); first.begin(false); expect(first.active).toBe(false);
    vi.resetModules();
    const { StartupTimeline: Reloaded } = await import('../src/startup');
    const reload = new Reloaded(); expect(reload.active).toBe(true);
    reload.begin(true); expect(reload.active).toBe(false);
    expect(new Reloaded().active).toBe(false);
  });
  it('projects DOM anchors back through the same curved screen without changing logical coordinates', () => {
    for (const curvature of [0, .075, .25]) for (const [x, y] of [[0, .5], [.5, 0], [.025, .044], [.98, .9], [.5, .5]]) {
      const [u, v] = monitorPoint(x!, y!, curvature, 1, true);
      const px = (u * 2 - 1) / MONITOR_FIT, py = (v * 2 - 1) / MONITOR_FIT;
      const stretch = 1 + curvature * (px * px + py * py) * .5;
      expect(.5 + px * .5 * stretch).toBeCloseTo(x!, 5);
      expect(.5 + py * .5 * stretch).toBeCloseTo(y!, 5);
    }
  });
});
