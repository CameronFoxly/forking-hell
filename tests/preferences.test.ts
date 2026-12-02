import { describe, expect, it } from 'vitest';
import { loadPreferences, savePreferences } from '../src/preferences';

describe('local preferences', () => {
  it('remembers only a valid nickname without importing historical scores', () => {
    const read = (nickname: unknown) => loadPreferences({ getItem: () => JSON.stringify({ nickname, best: 99999 }) }, false);
    expect(read('Cat W.A-1')).toMatchObject({ nickname: 'Cat W.A-1', bestCoins: 0 });
    expect(read('<script>')).not.toHaveProperty('nickname');
    let value = '';
    savePreferences({ setItem: (_key, next) => { value = next; } }, read('Cat W.A-1'));
    expect(JSON.parse(value)).toMatchObject({ nickname: 'Cat W.A-1', bestCoins: 0 });
    expect(value).not.toContain('99999');
  });
  it('roundtrips independent audio, reduced motion and personal best settings', () => {
    let value: string | null = null;
    const storage = { getItem: () => value, setItem: (_key: string, next: string) => { value = next; } };
    const settings = { sound: false, soundtrackEnabled: true, reducedMotion: true, bestCoins: 420 };
    savePreferences(storage, settings);
    expect(loadPreferences(storage, false)).toEqual(settings);
  });
  it('uses reduced motion on first visit and surfaces malformed or unavailable storage to the UI', () => {
    expect(loadPreferences({ getItem: () => null }, true)).toEqual({ sound: true, soundtrackEnabled: true, reducedMotion: true, bestCoins: 0 });
    expect(() => loadPreferences({ getItem: () => '{broken' }, false)).toThrow();
    expect(() => savePreferences({ setItem: () => { throw new Error('Quota exceeded'); } }, { sound: true, soundtrackEnabled: false, reducedMotion: false, bestCoins: 0 })).toThrow('Quota exceeded');
  });
  it('does not reinterpret the old mixed score as a coin record or discard unrelated preferences', () => {
    const old = { best: 98765, sound: false, music: true, reducedMotion: true };
    expect(loadPreferences({ getItem: () => JSON.stringify(old) }, false)).toEqual({
      bestCoins: 0, sound: false, soundtrackEnabled: true, reducedMotion: true,
    });
    expect(loadPreferences({ getItem: () => JSON.stringify({ ...old, bestCoins: 12 }) }, false).bestCoins).toBe(12);
    let saved = '';
    savePreferences({ setItem: (_key, value) => { saved = value; } },
      loadPreferences({ getItem: () => JSON.stringify({ ...old, bestCoins: 12, ambient: true }) }, false));
    expect(JSON.parse(saved)).toEqual({ bestCoins: 12, sound: false, soundtrackEnabled: true, reducedMotion: true });
  });
  it('preserves explicit music-off independently of sound effects and defaults unspecified music on', () => {
    for (const soundtrackEnabled of [undefined, true, false]) for (const sound of [true, false]) {
      const saved = { soundtrackEnabled, sound, bestCoins: 9 };
      expect(loadPreferences({ getItem: () => JSON.stringify(saved) }, false))
        .toMatchObject({ soundtrackEnabled: soundtrackEnabled ?? true, sound, bestCoins: 9 });
    }
  });
});
