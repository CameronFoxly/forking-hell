import { describe, expect, it } from 'vitest';
import { fitResultsPanel } from '../src/results-layout';

describe('results panel viewport', () => {
  it('uses portrait height instead of the short 16:9 canvas', () => {
    const viewport = { left: 0, top: 0, width: 402, height: 874 };
    expect(fitResultsPanel(viewport, viewport, true)).toEqual({ left: 12, top: 137, width: 378, height: 600 });
  });
  it('fits a panned keyboard viewport inside a scrolled game region', () => {
    const game = { left: 0, top: -80, width: 402, height: 794 };
    const visible = { left: 0, top: 64, width: 402, height: 330 };
    expect(fitResultsPanel(game, visible, true)).toEqual({ left: 12, top: 156, width: 378, height: 306 });
  });
  it('preserves normal landscape placement but handles its keyboard and dismissal', () => {
    const game = { left: 0, top: 0, width: 874, height: 402 };
    expect(fitResultsPanel(game, game, true)).toBeNull();
    expect(fitResultsPanel(game, { ...game, top: 20, height: 190 }, true))
      .toEqual({ left: 157, top: 32, width: 560, height: 166 });
    expect(fitResultsPanel(game, game, true)).toBeNull();
    expect(fitResultsPanel(game, { ...game, height: 190 }, false)).toBeNull();
  });
});
