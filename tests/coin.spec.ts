import { expect, test } from './browser-fixture';
import type { Page } from '@playwright/test';
import { COIN_HUD } from '../src/coin-flight';

declare global { interface Window {
  pickupAudioProbe: {
    cues: { kind: 'pickup' | 'coin'; at: number; count: number }[];
    sinks: Map<AudioContext, MediaStreamAudioDestinationNode>;
    recording?: { mixer: AudioContext; recorder: MediaRecorder; chunks: Blob[] };
  };
} }

async function rewardLesson(page: Page): Promise<void> {
  await page.goto('/'); await page.locator('#tutorial-start').click();
  for (let n = 0; n < 6; n++) {
    await page.waitForFunction(() => window.forkingHell.tutorial()?.finished);
    await page.keyboard.press('ArrowRight');
  }
}

test('real contact pickups fly to the HUD and count only on impact on desktop and touch', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await rewardLesson(page);
  const evidence = await page.evaluate(() => new Promise<{
    launched: { id: string; height: number; gap: number; travelSinceLaunch: number }[];
    arrivals: { age: number; duration: number; count: number; impacts: number; scale: number }[];
    goldFlightFrames: number; counts: number[]; health: number;
  }>(resolve => {
    const seen = new Map<string, ReturnType<typeof window.forkingHell.coinCollection>['flights'][number]>();
    const arrived = new Set<string>();
    const result = { launched: [] as { id: string; height: number; gap: number; travelSinceLaunch: number }[], arrivals: [] as { age: number; duration: number; count: number; impacts: number; scale: number }[], goldFlightFrames: 0, counts: [] as number[], health: 0 };
    let count = 0;
    const sample = (): void => {
      const state = window.forkingHell.coinCollection();
      for (const flight of state.flights) {
        if (!seen.has(flight.id)) {
          result.launched.push({ id: flight.id, height: flight.y, gap: Math.abs(flight.x - window.forkingHell.snapshot().x),
            travelSinceLaunch: flight.age * window.forkingHell.diagnostics().tuning.values.character.speed });
        }
        seen.set(flight.id, flight);
      }
      const rendered = state.screen.find(coin => coin.alpha > 0 && coin.y > 38);
      if (rendered) {
        const canvas = document.querySelector('canvas')!, gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')!;
        const scale = window.forkingHell.diagnostics().physicalPixelScale;
        const pixels = new Uint8Array(12 * 12 * scale * scale * 4);
        gl.readPixels(Math.round(rendered.x - 6) * scale, canvas.height - Math.round(rendered.y + 6) * scale, 12 * scale, 12 * scale, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        if (pixels.some((r, i) => i % 4 === 0 && r > 140 && pixels[i + 1]! > r * .65 && pixels[i + 2]! < r * .82)) result.goldFlightFrames++;
      }
      if (state.count > count) {
        for (const impact of state.impacts.filter(impact => !arrived.has(impact.id))) {
          const flight = seen.get(impact.id);
          if (flight) {
            arrived.add(impact.id);
            result.arrivals.push({ age: impact.at - flight.startedAt, duration: flight.duration, count: state.count, impacts: state.impacts.length,
              scale: window.forkingHell.diagnostics().coinCountScale });
          }
        }
      }
      count = state.count; result.counts.push(count);
      if (count === 3) { result.health = window.forkingHell.snapshot().health; resolve(result); }
      else requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }));
  expect(evidence.launched).toHaveLength(3);
  expect(evidence.launched.every(coin => coin.gap < 24 + coin.travelSinceLaunch)).toBe(true);
  expect(evidence.arrivals).toHaveLength(3);
  for (const arrival of evidence.arrivals) {
    expect(Math.abs(arrival.age - arrival.duration)).toBeLessThan(.017);
    expect(arrival.scale).toBeGreaterThan(1); expect(arrival.scale).toBeLessThanOrEqual(1.2);
  }
  expect(evidence.counts).toEqual([...evidence.counts].sort((a, b) => a - b));
  expect(evidence.goldFlightFrames).toBeGreaterThan(3);
  expect(evidence.health).toBe(3);
  expect(errors).toEqual([]);
  expect(await page.evaluate(() => window.forkingHell.snapshot().coinCount)).toBe(3);
});

test('pause freezes a live pickup, and tutorial exit/restart cancel pending arrivals', async ({ page }) => {
  await rewardLesson(page);
  await page.evaluate(() => new Promise<void>(resolve => {
    const sample = (): void => {
      if (window.forkingHell.coinCollection().flights.length > 0) {
        document.querySelector<HTMLButtonElement>('#tutorial-pause')!.click();
        resolve();
      } else requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }));
  // The acquisition flash ends after presentation even when the action clock is paused.
  await page.waitForFunction(() => window.forkingHell.coinCollection().screen.every(coin => !coin.flash));
  const before = await page.evaluate(() => window.forkingHell.coinCollection());
  expect(before.flights.length).toBeGreaterThan(0);
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.forkingHell.coinCollection())).toEqual(before);
  await page.locator('#resume').click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => window.forkingHell.coinCollection())).toMatchObject({ count: 0, pending: 0, flights: [], impacts: [] });
  await page.locator('#start').click();
  expect(await page.evaluate(() => window.forkingHell.snapshot().coinCount)).toBe(0);
});

test('rendered pickup follows camera changes yet lands on the fixed coin icon', async ({ page }) => {
  await page.goto('/tests/render-fixture.html');
  await page.waitForFunction(() => !!window.coinFlightProbe);
  for (const [zoom, pan, scale] of [[.5, -900, 1], [.88, 140, 2], [1, 1200, 3]]) {
    const frame = await page.evaluate(async ({ zoom, pan, scale }) => window.coinFlightProbe(zoom!, pan!, scale!), { zoom, pan, scale });
    expect(frame.endpoint).toMatchObject({ id: 'render-coin', ...COIN_HUD, alpha: 1 });
    expect(frame.changedGold).toHaveLength(4);
    for (const pixels of frame.changedGold) expect(pixels).toBeGreaterThan(5);
    for (const pixels of frame.earlyPixels) expect(pixels.count).toBeGreaterThan(5);
    const remaining = frame.earlyPixels.map(pixels => Math.abs(pixels.x - COIN_HUD.x));
    expect(remaining[0]! - remaining[1]!).toBeGreaterThanOrEqual(.5);
    expect(remaining[0]! - remaining[2]!).toBeGreaterThanOrEqual(2);
    expect(frame.hudGold).toBeGreaterThan(20);
    expect(frame.reducedTravel).toBe(0);
  }
});

test('violet and filled cyan commit switches remain distinct from gold coins through palette and CRT', async ({ page, isMobile }) => {
  await page.goto('/tests/render-fixture.html');
  await page.waitForFunction(() => !!window.switchPaletteProbe);
  for (const enabled of [false, true]) for (const scale of [1, 3]) {
    const result = await page.evaluate(({ scale, isMobile, enabled }) => window.switchPaletteProbe(scale, isMobile, enabled), { scale, isMobile, enabled });
    for (const count of result.colors) expect(count).toBeGreaterThan(8);
  }
});

test('floating coin copies reunite on merge and share one contact-to-HUD reward', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(crypto, 'getRandomValues', { value: (array: Uint32Array) => { array[0] = 42; return array; } });
  });
  await page.goto('/'); await page.locator('#start').click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  const source = await page.evaluate(() => window.forkingHell.coinCollection().world);
  expect(source.length).toBeGreaterThan(3);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.forkingHell.snapshot().coinCount)).toBe(0);
  for (const depth of [1, 2]) {
    await page.keyboard.press('KeyW');
    await page.waitForFunction(depth => window.forkingHell.snapshot().depth === depth && !window.forkingHell.snapshot().transition, depth);
    expect(await page.evaluate(() => window.forkingHell.coinCollection().world.length)).toBe(source.length * (depth + 1));
  }
  const copied = await page.evaluate(() => window.forkingHell.coinCollection().world);
  expect(new Set(copied.map(coin => coin.id)).size).toBe(copied.length);
  expect(new Set(copied.map(coin => coin.branchId)).size).toBe(3);
  await page.keyboard.press('KeyS');
  await page.waitForFunction(() => window.forkingHell.snapshot().depth === 1 && !window.forkingHell.snapshot().transition);
  expect(await page.evaluate(() => window.forkingHell.coinCollection().world.length)).toBe(source.length * 2);
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(() => window.forkingHell.coinCollection().flights.length > 0);
  await page.keyboard.up('ArrowRight');
  const origin = await page.evaluate(() => window.forkingHell.coinCollection().flights[0]!.originId);
  await page.keyboard.press('KeyS');
  await page.waitForFunction(() => window.forkingHell.snapshot().depth === 0 && !window.forkingHell.snapshot().transition);
  await page.waitForFunction(() => window.forkingHell.snapshot().coinCount === 1);
  expect(await page.evaluate(origin => window.forkingHell.coinCollection().world.some(coin => coin.originId === origin), origin)).toBe(false);
  expect(await page.evaluate(() => window.forkingHell.coinCollection().world.length)).toBe(source.length - 1);
  expect(await page.evaluate(() => window.forkingHell.snapshot().gameOver)).toBe(false);
});

test('shared coin motif has octave-separated pitch, identical envelopes and independent bounded cleanup', async ({ page }) => {
  await page.goto('/'); await page.locator('#start').click();
  const result = await page.evaluate(async () => {
    const source = '/src/audio.ts';
    const { AudioEngine }: typeof import('../src/audio') = await import(source);
    let created = 0, peak = 0;
    const durations: number[] = [], tones: OscillatorNode[] = [];
    const frequencies: number[][] = [], gainEvents: { kind: string; value: number; at: number }[][] = [];
    const active = new Set<OscillatorNode>();
    const create = AudioContext.prototype.createOscillator;
    const createGain = AudioContext.prototype.createGain;
    AudioContext.prototype.createGain = function () {
      const gain = createGain.call(this), events: typeof gainEvents[number] = [];
      gainEvents.push(events);
      for (const kind of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime'] as const) {
        const method = gain.gain[kind].bind(gain.gain);
        gain.gain[kind] = (value, at) => { events.push({ kind, value, at }); return method(value, at); };
      }
      return gain;
    };
    AudioContext.prototype.createOscillator = function () {
      const tone = create.call(this), start = tone.start.bind(tone), stop = tone.stop.bind(tone), disconnect = tone.disconnect.bind(tone);
      const values: number[] = []; frequencies.push(values);
      for (const kind of ['setValueAtTime', 'exponentialRampToValueAtTime'] as const) {
        const method = tone.frequency[kind].bind(tone.frequency);
        tone.frequency[kind] = (value, at) => { values.push(value); return method(value, at); };
      }
      const context = this;
      created++;
      tones.push(tone);
      tone.start = (when?: number) => { active.add(tone); peak = Math.max(peak, active.size); start(when); };
      tone.stop = (when?: number) => { if (when !== undefined) durations.push(when - context.currentTime); stop(when); };
      tone.addEventListener('ended', () => active.delete(tone), { once: true });
      // WebKit need not dispatch ended for a speaker-disconnected graph.
      tone.disconnect = () => { active.delete(tone); disconnect(); };
      return tone;
    };
    const errors: string[] = [];
    const audio = new AudioEngine((message: string) => errors.push(message));
    try {
      await audio.unlock(); audio.setPaused(false);
      const startup = created;
      for (let n = 0; n < 30; n++) { audio.play('pickup'); audio.play('coin'); }
      const first = created;
      const types = tones.map(tone => tone.type);
      const envelopes = [...durations];
      const pitches = frequencies.map(values => [...values]);
      const gains = gainEvents.filter(events => events.length).map(events =>
        events.map(event => ({ ...event, at: event.at - events[0]!.at })));
      for (let n = 0; n < 8; n++) {
        await new Promise(resolve => setTimeout(resolve, 50));
        audio.play('pickup'); audio.play('coin');
      }
      audio.sound = false; const mutedAt = created;
      audio.play('pickup'); audio.play('coin'); const muted = created === mutedAt && active.size === 0;
      audio.sound = true; audio.setPaused(true);
      const pausedAt = created; audio.play('pickup'); audio.play('coin');
      const paused = created === pausedAt;
      audio.reset();
      await new Promise(resolve => setTimeout(resolve, 200));
      return { startup, first, types, envelopes, pitches, gains, peak, remaining: active.size, muted, paused, errors };
    } finally {
      audio.destroy(); AudioContext.prototype.createOscillator = create; AudioContext.prototype.createGain = createGain;
    }
  });
  expect(result.first).toBe(8);
  expect(result.startup).toBe(0);
  expect(result.types.slice(0, 4)).toEqual(result.types.slice(4));
  expect(result.types.every(type => type === 'sine')).toBe(true);
  expect(result.pitches.slice(4)).toEqual([[1568], [4217], [2352], [4093]]);
  for (let i = 0; i < 4; i++) {
    expect(result.envelopes[i]).toBeCloseTo(result.envelopes[i + 4]!, 2);
    expect(result.pitches[i]!.map(value => value * 2)).toEqual(result.pitches[i + 4]);
    for (let n = 0; n < result.gains[i]!.length; n++) {
      const contact = result.gains[i]![n]!, arrival = result.gains[i + 4]![n]!;
      expect(contact.kind).toBe(arrival.kind); expect(contact.value).toBe(arrival.value);
      expect(contact.at).toBeCloseTo(arrival.at, 8);
    }
  }
  expect(result.peak).toBeLessThanOrEqual(32);
  expect(result.remaining).toBe(0);
  expect(result.muted).toBe(true); expect(result.paused).toBe(true);
  expect(result.errors).toEqual([]);
});

test('real player contact and HUD arrival play the shared motif at their separate credit times', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('forking-hell:v1', JSON.stringify({ soundtrackEnabled: false }));
    Object.defineProperty(crypto, 'getRandomValues', { value: (array: Uint32Array) => { array[0] = 42; return array; } });
    window.pickupAudioProbe = { cues: [], sinks: new Map() };
    const NativeContext = AudioContext;
    window.AudioContext = class extends NativeContext {
      constructor(options?: AudioContextOptions) {
        super(options);
        window.pickupAudioProbe.sinks.set(this, this.createMediaStreamDestination());
      }
    };
    const connect = AudioNode.prototype.connect;
    function isolatedConnect(this: AudioNode, destination: AudioNode, output?: number, input?: number): AudioNode;
    function isolatedConnect(this: AudioNode, destination: AudioParam, output?: number): void;
    function isolatedConnect(this: AudioNode, destination: AudioNode | AudioParam, output?: number, input?: number): AudioNode | void {
      if (destination instanceof AudioDestinationNode && this.context instanceof AudioContext) {
        destination = window.pickupAudioProbe.sinks.get(this.context)!;
      }
      return Reflect.apply(connect, this, destination instanceof AudioParam ? [destination, output] : [destination, output, input]);
    }
    AudioNode.prototype.connect = isolatedConnect;
  });
  await page.goto('/');
  await page.evaluate(async () => {
    const path = performance.getEntriesByType('resource').find(entry => new URL(entry.name).pathname === '/src/audio.ts')!.name;
    const { AudioEngine }: typeof import('../src/audio') = await import(path);
    const play = AudioEngine.prototype.play;
    AudioEngine.prototype.play = function (...args) {
      const [kind] = args;
      if (kind === 'pickup' || kind === 'coin') window.pickupAudioProbe.cues.push({
        kind, at: performance.now() / 1000, count: window.forkingHell.coinCollection().count,
      });
      play.apply(this, args);
    };
  });
  await page.locator('#start').click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing');
  await page.evaluate(async () => {
    const probe = window.pickupAudioProbe, mixer = new AudioContext(), destination = mixer.createMediaStreamDestination();
    for (const [context, sink] of probe.sinks) {
      if (context !== mixer) mixer.createMediaStreamSource(sink.stream).connect(destination);
    }
    await mixer.resume();
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/mp4';
    const recorder = new MediaRecorder(destination.stream, { mimeType }), chunks: Blob[] = [];
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    probe.recording = { mixer, recorder, chunks };
    recorder.start();
  });
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(() => window.forkingHell.coinCollection().flights.length > 0);
  await page.keyboard.up('ArrowRight');
  await page.waitForFunction(() => window.forkingHell.snapshot().coinCount === 1);
  await page.waitForTimeout(300);
  const probe = await page.evaluate(async () => {
    const probe = window.pickupAudioProbe, { mixer, recorder, chunks } = probe.recording!;
    await new Promise<void>(resolve => { recorder.onstop = () => resolve(); recorder.stop(); });
    const audio = await mixer.decodeAudioData(await new Blob(chunks, { type: recorder.mimeType }).arrayBuffer());
    const samples = audio.getChannelData(0), block = Math.round(audio.sampleRate * .01);
    const groups: { start: number; end: number; peakRms: number; power: number }[] = [];
    let peak = 0;
    for (let offset = 0; offset < samples.length; offset += block) {
      let power = 0;
      const end = Math.min(offset + block, samples.length);
      for (let index = offset; index < end; index++) {
        power += samples[index]! ** 2; peak = Math.max(peak, Math.abs(samples[index]!));
      }
      const rms = Math.sqrt(power / (end - offset));
      if (rms < .0004) continue;
      const at = offset / audio.sampleRate;
      let group = groups.at(-1);
      if (!group || at - group.end > .08) {
        group = { start: at, end: at, peakRms: 0, power: 0 }; groups.push(group);
      }
      group.end = end / audio.sampleRate;
      group.peakRms = Math.max(group.peakRms, rms);
      group.power += power / audio.sampleRate;
    }
    await mixer.close();
    return { cues: probe.cues, groups, peak };
  });
  expect(probe.cues.map(cue => [cue.kind, cue.count])).toEqual([['pickup', 0], ['coin', 1]]);
  const [contact, arrival] = probe.cues;
  expect(arrival!.at - contact!.at).toBeGreaterThan(.6);
  expect(probe.groups).toHaveLength(2);
  expect(probe.groups[0]!.peakRms).toBeGreaterThan(.012);
  expect(probe.groups[1]!.power / probe.groups[0]!.power).toBeGreaterThan(.7);
  expect(probe.groups[1]!.power / probe.groups[0]!.power).toBeLessThan(1.4);
  expect(probe.peak).toBeLessThan(.1);
});
