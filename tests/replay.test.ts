import { describe, expect, it } from 'vitest';
import { RankedReplay, ReplayRecorder } from '../src/replay';
import { encodeNumbers } from '../src/replay-format';
import { RANKED_RULES } from '../src/ranked-rules';
import { forkTargets } from '../src/visibility';
import { replayFixture } from './replay-fixture';
import { Simulation, STEP } from '../src/simulation';

const idle = { move: 0, jump: false, branch: false, merge: false };

describe('authoritative local replay core', () => {
  it('records a forward-frontier workload using only legal default inputs rather than editing its state', () => {
    const fixture = replayFixture(23, 1200, 'frontier', undefined, 600);
    const replay = new RankedReplay(23);
    for (const chunk of fixture.chunks) {
      for (const command of JSON.parse(chunk).commands) {
        if (command.op === 'step') expect(command.keys & 3).toBe(2);
      }
      replay.apply(chunk);
    }
    expect(replay.tick).toBe(1200);
    expect(fixture.stats.distance).toBeGreaterThan(2400);
    expect(encodeNumbers(replay.simulation.checkpoint())).toBe(fixture.final);
  });

  it.each(['travel', 'forks'] as const)('replays %s with identical state through restored chunks, reduced effects and pause resets', mode => {
    const fixture = replayFixture(11, 3600, mode);
    let restored = new RankedReplay(11);
    const uninterrupted = new RankedReplay(11);
    for (const chunk of fixture.chunks) {
      expect(restored.apply(chunk)).toBe(uninterrupted.apply(chunk));
      restored = RankedReplay.restore(restored.encodeCheckpoint());
      expect(restored.encodeCheckpoint()).toBe(uninterrupted.encodeCheckpoint());
    }
    expect(encodeNumbers(restored.simulation.checkpoint())).toBe(fixture.final);
    if (mode === 'forks') {
      expect(fixture.stats.maxDepth).toBe(8);
      expect(fixture.stats.maxCovered).toBeGreaterThan(0);
      expect(fixture.stats.maxShots).toBeGreaterThan(0);
    }
  });

  it('retains nonfinite sentinels, signed zero, independent objects and shared index references', () => {
    const replay = new RankedReplay(11);
    replay.simulation.player.vy = -0;
    const encoded = replay.encodeCheckpoint(), restored = RankedReplay.restore(encoded);
    expect(restored.encodeCheckpoint()).toBe(encoded);
    expect(Object.is(restored.simulation.player.vy, -0)).toBe(true);
    expect(restored.simulation.shakeAge).toBe(Infinity);
    expect(restored.simulation.coins.values().next().value).not.toBe(replay.simulation.coins.values().next().value);
    const coin = restored.simulation.coins.values().next().value!;
    expect(restored.simulation.coinsNear(coin.x - 1, coin.x + 1)[0]).toBe(coin);
    const corrupt = JSON.parse(encoded);
    corrupt.simulation.coinBuckets[0][1].push('not-a-coin');
    expect(() => RankedReplay.restore(JSON.stringify(corrupt))).toThrow('Unknown checkpoint reference');
  });

  it('freezes rules and rejects client authority, gaps, bombs and invalid continuation without partial mutation', () => {
    const replay = new RankedReplay(1), before = replay.encodeCheckpoint();
    expect(() => { replay.simulation.config.character.speed = 999; }).toThrow();
    const base = { protocol: 1, ruleset: RANKED_RULES.id, sequence: 0, startTick: 0,
      commands: [{ op: 'step', tick: 0, count: 1, keys: 0 }] };
    const invalid = [
      { ...base, score: 100 }, { ...base, seed: 2 }, { ...base, ruleset: 'old' }, { ...base, sequence: 1 },
      { ...base, commands: [{ ...base.commands[0], tick: 1 }] },
      { ...base, commands: [{ ...base.commands[0], count: 1000000000 }] },
      { ...base, commands: [{ ...base.commands[0], keys: 3 }] },
      { ...base, commands: [{ ...base.commands[0], keys: 8 }] },
      { ...base, commands: [{ ...base.commands[0], forkTargets: ['0:0'] }] },
      { ...base, commands: [{ op: 'pause', tick: 0, paused: true }, ...base.commands] },
    ];
    for (const value of invalid) {
      expect(() => replay.apply(JSON.stringify(value))).toThrow();
      expect(replay.encodeCheckpoint()).toBe(before);
    }
    expect(() => replay.apply(' '.repeat(RANKED_RULES.chunkBytes + 1))).toThrow('byte limit');
    replay.apply(JSON.stringify(base));
    expect(() => replay.apply(JSON.stringify(base))).toThrow('sequence');
  });

  it('bounds recording without imposing a total run duration and preserves edges within RLE', () => {
    const recorder = new ReplayRecorder(), replay = new RankedReplay(2);
    for (let n = 0; n < 1200; n++) recorder.step(idle);
    const chunks = recorder.drain();
    expect(chunks).toHaveLength(2);
    expect(JSON.parse(chunks[0]!).commands).toEqual([{ op: 'step', tick: 0, count: 600, keys: 0 }]);
    chunks.forEach(chunk => replay.apply(chunk));
    recorder.step({ ...idle, jump: true, jumpPressed: true });
    recorder.step({ ...idle, jump: true, jumpPressed: false });
    const edges = recorder.drain();
    expect(JSON.parse(edges[0]!).commands).toHaveLength(2);
    replay.apply(edges[0]!);
    expect(replay.tick).toBe(1202);
    for (let n = 0; n < RANKED_RULES.queuedChunks * RANKED_RULES.chunkTicks; n++) recorder.step(idle);
    expect(() => { for (let n = 0; n < RANKED_RULES.chunkTicks; n++) recorder.step(idle); }).toThrow('capacity exceeded');
    expect(() => recorder.step(idle)).toThrow('unavailable');
  });

  it('derives fork targets without rendering and ignores render-cache query order', () => {
    const a = new RankedReplay(19), b = new RankedReplay(19), recorder = new ReplayRecorder();
    for (let n = 0; n < 70; n++) recorder.step({ ...idle, branch: n === 0 });
    const visible = forkTargets(a.simulation);
    expect(visible).toContain('0:0');
    for (const x of [10000, 0, 5000, -200, 400]) b.simulation.nearby(x, x + 1000);
    b.simulation.coinsNear(-10000, 10000); b.simulation.shotsNear(-100, 1000, -100, 800);
    for (const chunk of recorder.drain()) expect(a.apply(chunk)).toBe(b.apply(chunk));
    expect([...a.simulation.top.covered]).toEqual(visible);
  });

  it('preserves ordered zero-tick controls across chunk boundaries without turning blur into pause', () => {
    const recorder = new ReplayRecorder(), replay = new RankedReplay(11);
    recorder.step({ ...idle, jump: true, jumpPressed: true, branch: true });
    recorder.drain().forEach(chunk => replay.apply(chunk));
    const airborne = replay.simulation.player.y;
    recorder.effects(true); recorder.resetInput();
    recorder.drain().forEach(chunk => replay.apply(chunk));
    expect(replay.tick).toBe(1);
    expect(replay.reduced).toBe(true);
    expect(replay.simulation.paused).toBe(false);
    recorder.step(idle);
    recorder.drain().forEach(chunk => replay.apply(chunk));
    expect(replay.simulation.player.y).toBeGreaterThan(airborne);
    const time = replay.simulation.realTime;
    recorder.pause(true); recorder.effects(false);
    recorder.drain().forEach(chunk => replay.apply(chunk));
    const restored = RankedReplay.restore(replay.encodeCheckpoint());
    recorder.resetInput(); recorder.effects(true); recorder.pause(false);
    recorder.step(idle);
    for (const chunk of recorder.drain()) expect(replay.apply(chunk)).toBe(restored.apply(chunk));
    expect(replay.reduced).toBe(true);
    expect(replay.simulation.realTime).toBe(time + STEP);
  });

  it('accepts the first terminal tick and rejects a terminal suffix atomically', () => {
    const fixture = replayFixture(11, 3600, 'travel');
    const replay = new RankedReplay(11);
    for (const chunk of fixture.chunks.slice(0, -1)) replay.apply(chunk);
    const before = replay.encodeCheckpoint(), terminal = fixture.chunks.at(-1)!;
    const withSuffix = JSON.parse(terminal);
    withSuffix.commands.push({ op: 'effects', tick: fixture.stats.ticks, reduced: true });
    expect(() => replay.apply(JSON.stringify(withSuffix))).toThrow('after game over');
    expect(replay.encodeCheckpoint()).toBe(before);
    replay.apply(terminal);
    expect(replay.tick).toBe(fixture.stats.ticks);
    expect(replay.simulation.gameOver).toBe(true);
    expect(replay.simulation.coinCount).toBe(fixture.stats.score);
    expect(replay.simulation.coinFlights).toHaveLength(0);
  });

  it('continues exact physics from active power, grace, flight, merge and rewind boundaries', () => {
    const boundaries = new Map<string, Simulation>();
    for (const mode of ['travel', 'forks'] as const) replayFixture(11, 3600, mode, game => {
      const state = game.checkpoint();
      const flags = {
        power: game.copilotActive,
        grace: !game.copilotActive && game.realTime < state.copilotUntil + .25,
        flight: game.coinFlights.length > 0,
        merge: game.transition?.kind === 'merge',
        rewind: game.direction < 0 && game.shots.size > 0,
        death: game.gameOver,
      };
      for (const [name, active] of Object.entries(flags)) if (active && !boundaries.has(name)) boundaries.set(name, game.clone());
    });
    expect([...boundaries.keys()].sort()).toEqual(['death', 'flight', 'grace', 'merge', 'power', 'rewind']);
    for (const [name, original] of boundaries) {
      const restored = Simulation.restoreCheckpoint(original.checkpoint());
      for (let tick = 0; tick < 90; tick++) {
        const input = { ...idle, move: tick < 40 ? -1 : 1, merge: tick < 25, jump: tick % 20 < 10, jumpPressed: tick % 20 === 0 };
        original.step(input, STEP, tick > 40); restored.step(input, STEP, tick > 40);
        expect(encodeNumbers(restored.checkpoint()), name).toBe(encodeNumbers(original.checkpoint()));
        original.events.length = 0; restored.events.length = 0;
      }
    }
  }, 15000);
});
