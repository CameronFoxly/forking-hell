import { expect, test } from './browser-fixture';

test('accepted action voices have exact semitone shifts, directional bends and complete cleanup', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const path = '/src/audio.ts';
    const { AudioEngine }: typeof import('../src/audio') = await import(path);
    const records: { cue: string; tone: OscillatorNode; frequencies: [number, number][]; start: number; stop: number }[] = [];
    const active = new Set<OscillatorNode>(), errors: string[] = [];
    let cue = '';
    const create = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      const tone = create.call(this), record = { cue, tone, frequencies: [] as [number, number][], start: 0, stop: 0 };
      records.push(record);
      const set = tone.frequency.setValueAtTime.bind(tone.frequency), ramp = tone.frequency.exponentialRampToValueAtTime.bind(tone.frequency);
      tone.frequency.setValueAtTime = (value, at) => { record.frequencies.push([value, at]); return set(value, at); };
      tone.frequency.exponentialRampToValueAtTime = (value, at) => { record.frequencies.push([value, at]); return ramp(value, at); };
      const start = tone.start.bind(tone), stop = tone.stop.bind(tone), disconnect = tone.disconnect.bind(tone);
      tone.start = at => { record.start = at ?? 0; active.add(tone); start(at); };
      tone.stop = at => { if (at !== undefined) record.stop = at; stop(at); };
      tone.disconnect = () => { active.delete(tone); disconnect(); };
      return tone;
    };
    const audio = new AudioEngine(message => errors.push(message));
    try {
      await audio.unlock(); audio.setPaused(false);
      for (const kind of ['jump', 'air-jump', 'branch', 'stage', 'merge-start', 'merge', 'destroy'] as const) {
        cue = kind; audio.play(kind, 0);
      }
      const mergeBendStopped = records.filter(record => record.cue === 'merge-start').every(record => !active.has(record.tone));
      const schedules = records.map(record => ({
        cue: record.cue, type: record.tone.type, duration: record.stop - record.start,
        frequencies: record.frequencies.map(([value, at]) => [value, at - record.start]),
      }));
      audio.sound = false;
      const muted = active.size === 0, before = records.length;
      audio.play('jump'); audio.play('stage'); audio.play('destroy');
      const muteBlocked = records.length === before;
      audio.sound = true; audio.play('stage'); audio.setPaused(true);
      const paused = active.size === 0;
      audio.setPaused(false); audio.play('stage'); audio.reset();
      const reset = active.size === 0;
      audio.play('branch'); audio.destroy();
      return { schedules, mergeBendStopped, muted, muteBlocked, paused, reset, destroyed: active.size === 0, errors };
    } finally { audio.destroy(); AudioContext.prototype.createOscillator = create; }
  });
  const first = result.schedules.filter(voice => voice.cue === 'jump');
  const second = result.schedules.filter(voice => voice.cue === 'air-jump');
  expect(first).toHaveLength(2); expect(second).toHaveLength(2);
  for (let i = 0; i < first.length; i++) {
    expect(second[i]!.type).toBe(first[i]!.type);
    expect(second[i]!.duration).toBeCloseTo(first[i]!.duration, 8);
    for (let n = 0; n < first[i]!.frequencies.length; n++) {
      expect(second[i]!.frequencies[n]![0]! / first[i]!.frequencies[n]![0]!).toBeCloseTo(2 ** (1 / 12), 10);
      expect(second[i]!.frequencies[n]![1]).toBeCloseTo(first[i]!.frequencies[n]![1]!, 8);
    }
  }
  for (const voice of result.schedules.filter(voice => voice.cue === 'branch' || voice.cue === 'stage')) {
    expect(voice.frequencies.at(-1)![0]).toBeGreaterThan(voice.frequencies[0]![0]!);
    expect(['sine', 'triangle']).toContain(voice.type);
  }
  const bend = result.schedules.find(voice => voice.cue === 'merge-start')!;
  expect(bend.frequencies.at(-1)![0]).toBeLessThan(bend.frequencies[0]![0]!);
  expect(result.mergeBendStopped).toBe(true);
  expect(result.schedules.filter(voice => voice.cue === 'merge').every(voice => voice.frequencies[0]![0]! <= 140)).toBe(true);
  const destruction = result.schedules.filter(voice => voice.cue === 'destroy');
  expect(destruction).toHaveLength(3);
  expect(destruction.every(voice => voice.duration <= .126 && ['sine', 'triangle'].includes(voice.type))).toBe(true);
  expect(destruction[0]!.frequencies.at(-1)![0]).toBeLessThan(destruction[0]!.frequencies[0]![0]!);
  expect(destruction[2]!.frequencies.at(-1)![0]).toBeGreaterThan(destruction[2]!.frequencies[0]![0]!);
  expect(result).toMatchObject({ muted: true, muteBlocked: true, paused: true, reset: true, destroyed: true, errors: [] });
});

declare global {
  interface Window {
    musicProbe: { sources: { node: AudioBufferSourceNode; active: boolean; offset: number }[]; effects: number };
  }
}

test('heart and Copilot successes ascend gently, stay bounded, and respect acquisition audio gates', async ({ page }) => {
  test.skip(Boolean(process.env.PREVIEW_URL), 'Audio module instrumentation is development-only.');
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const path = '/src/audio.ts', { AudioEngine }: typeof import('../src/audio') = await import(path);
    const original = AudioContext.prototype.createOscillator, active = new Set<OscillatorNode>();
    const notes: { start: number; end: number; frequency: number }[] = [], errors: string[] = [];
    AudioContext.prototype.createOscillator = function () {
      const tone = original.call(this), record = { start: 0, end: 0, frequency: 0 };
      notes.push(record);
      const start = tone.start.bind(tone), stop = tone.stop.bind(tone), disconnect = tone.disconnect.bind(tone);
      const frequency = tone.frequency.setValueAtTime.bind(tone.frequency);
      tone.frequency.setValueAtTime = (value, at) => { record.frequency = value; return frequency(value, at); };
      tone.start = at => { record.start = at ?? 0; active.add(tone); start(at); };
      tone.stop = at => { if (at !== undefined) record.end = at; stop(at); };
      tone.disconnect = () => { active.delete(tone); disconnect(); };
      return tone;
    };
    const audio = new AudioEngine(message => errors.push(message));
    try {
      audio.setPaused(false); audio.play('heal'); audio.play('copilot');
      const locked = notes.length === 0;
      await audio.unlock(); audio.play('heal');
      const heart = notes.splice(0); audio.reset();
      audio.play('copilot'); const copilot = notes.splice(0);
      for (let i = 0; i < 20; i++) audio.play('copilot');
      const bounded = active.size;
      audio.sound = false; const muted = active.size === 0;
      const before = notes.length; audio.play('heal'); audio.play('copilot');
      const muteBlocked = notes.length === before;
      audio.sound = true; audio.play('heal'); audio.setPaused(true);
      const paused = active.size === 0;
      audio.play('copilot'); const pauseBlocked = active.size === 0;
      audio.setPaused(false); audio.setGameplay(false); audio.play('heal');
      const independent = active.size > 0;
      audio.destroy();
      return { heart, copilot, locked, bounded, muted, muteBlocked, paused, pauseBlocked, independent, cleaned: active.size === 0, errors };
    } finally { audio.destroy(); AudioContext.prototype.createOscillator = original; }
  });
  expect(result).toMatchObject({ locked: true, muted: true, muteBlocked: true, paused: true, pauseBlocked: true, independent: true, cleaned: true, errors: [] });
  expect(result.bounded).toBeLessThanOrEqual(32);
  expect(result.copilot.length).toBeGreaterThan(result.heart.length);
  for (const cue of [result.heart, result.copilot]) {
    expect(cue.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < 3; i++) {
      expect(cue[i]!.frequency).toBeGreaterThan(cue[i - 1]!.frequency);
      expect(cue[i]!.start).toBeGreaterThan(cue[i - 1]!.start);
    }
  }
  const duration = (cue: typeof result.heart) => Math.max(...cue.map(note => note.end)) - cue[0]!.start;
  expect(duration(result.copilot)).toBeGreaterThan(duration(result.heart));
});

test('music defaults on only during gameplay and stays independent through menu and run lifecycles', async ({ page }) => {
  test.setTimeout(90000);
  await page.addInitScript(() => {
    window.musicProbe = { sources: [], effects: 0 };
    const create = AudioContext.prototype.createBufferSource, oscillator = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createBufferSource = function () {
      const node = create.call(this), record = { node, active: false, offset: 0 };
      window.musicProbe.sources.push(record);
      const start = node.start.bind(node), stop = node.stop.bind(node), disconnect = node.disconnect.bind(node);
      node.start = (when, offset, duration) => { record.active = true; record.offset = offset ?? 0; start(when, offset, duration); };
      node.stop = when => { record.active = false; stop(when); };
      node.disconnect = () => { record.active = false; disconnect(); };
      return node;
    };
    AudioContext.prototype.createOscillator = function () { window.musicProbe.effects++; return oscillator.call(this); };
  });
  const active = () => page.evaluate(() => window.musicProbe.sources.filter(source => source.active).length);
  await page.goto('/');
  expect(await active()).toBe(0);
  await page.locator('#start').click();
  await expect.poll(active, { timeout: 15000 }).toBe(1);
  await page.locator('#pause').click();
  expect(await active()).toBe(0);
  await expect(page.locator('#music')).toBeChecked();
  const clipped = await page.evaluate(() => {
    const box = document.getElementById('canvas-ui')!.getBoundingClientRect();
    return [...document.querySelectorAll('#pause-panel input, #pause-panel button')].some(element => {
      const rect = element.getBoundingClientRect();
      return rect.left < box.left || rect.top < box.top || rect.right > box.right || rect.bottom > box.bottom;
    });
  });
  expect(clipped).toBe(false);
  await page.locator('#sound').uncheck(); await page.locator('#music').check();
  await page.waitForTimeout(200);
  expect(await active()).toBe(0);
  await page.locator('#resume').click();
  await expect.poll(active, { timeout: 15000 }).toBe(1);
  const score = await page.evaluate(() => {
    const { node } = window.musicProbe.sources.at(-1)!;
    const buffer = node.buffer!, data = buffer.getChannelData(0), last = data.length - 1;
    let peak = 0, adjacent = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]!));
    for (let i = 1; i < buffer.sampleRate * .02; i++) adjacent = Math.max(adjacent,
      Math.abs(data[i]! - data[i - 1]!), Math.abs(data[last - i + 1]! - data[last - i]!));
    return { loop: node.loop, loopEnd: node.loopEnd, duration: buffer.duration, frames: buffer.length, rate: buffer.sampleRate,
      peak, seam: Math.abs(data[0]! - data[last]!), adjacent, count: window.musicProbe.sources.length };
  });
  expect(score.loop).toBe(true); expect(score.loopEnd).toBe(score.duration);
  expect(score.frames).toBe(Math.round(32 * 4 * 60 / 112 * score.rate));
  expect(score.peak).toBeGreaterThan(.03); expect(score.peak).toBeLessThanOrEqual(.120001);
  expect(score.seam).toBeLessThan(score.adjacent * 1.1);
  await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(200); await page.keyboard.up('ArrowLeft');
  expect(await page.evaluate(() => window.forkingHell.snapshot().time)).toBeLessThan(0);
  expect(await page.evaluate(() => window.musicProbe.sources.length)).toBe(score.count);
  await page.locator('#pause').click(); expect(await active()).toBe(0);
  await page.locator('#resume').click(); await expect.poll(active).toBe(1);
  expect(await page.evaluate(() => window.musicProbe.sources.at(-1)!.offset)).toBeGreaterThan(.1);
  await page.locator('#pause').click(); await page.locator('#restart').click();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await active()).toBe(1);
  expect(await page.evaluate(() => window.musicProbe.sources.at(-1)!.offset)).toBe(0);
  await page.reload(); await page.locator('#start').click(); await expect.poll(active, { timeout: 15000 }).toBe(1);
  await page.locator('#pause').click();
  await expect(page.locator('#music')).toBeChecked(); await expect(page.locator('#sound')).not.toBeChecked();
  await page.locator('#music').uncheck(); await page.locator('#sound').check(); await page.locator('#resume').click();
  await page.keyboard.press('Space'); await page.waitForTimeout(100);
  expect(await active()).toBe(0);
  expect(await page.evaluate(() => window.musicProbe.effects)).toBeGreaterThan(0);
  await page.locator('#pause').click(); await page.locator('#sound').uncheck(); await page.locator('#music').check();
  await page.reload();
  for (let visit = 0; visit < 2; visit++) {
    await page.locator('#tutorial-start').click();
    await expect(page.locator('body')).toHaveAttribute('data-state', 'tutorial');
    expect(await active()).toBe(0);
    await page.locator('#tutorial-replay').click();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await active()).toBe(0);
    await page.locator('#tutorial-pause').click(); expect(await active()).toBe(0);
    await page.locator('#resume').click(); expect(await active()).toBe(0);
    await page.locator('#tutorial-exit').click(); expect(await active()).toBe(0);
  }
  expect(await page.evaluate(() => window.musicProbe.effects)).toBe(0);
});

test('disabling or destroying music during preparation cannot start late playback', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const path = '/src/audio.ts';
    const { AudioEngine }: typeof import('../src/audio') = await import(path);
    const timeout = window.setTimeout, create = AudioContext.prototype.createBufferSource;
    const pending: (() => void)[] = [], errors: string[] = [];
    let started = 0, stopped = 0;
    AudioContext.prototype.createBufferSource = function () {
      const source = create.call(this), start = source.start.bind(source), stop = source.stop.bind(source);
      source.start = (...args) => { started++; start(...args); };
      source.stop = (...args) => { stopped++; stop(...args); };
      return source;
    };
    Object.defineProperty(window, 'setTimeout', { configurable: true, value: (handler: TimerHandler, delay?: number, ...args: unknown[]) => {
      if (delay === 0 && typeof handler === 'function') { pending.push(() => handler(...args)); return 0; }
      return timeout(handler, delay, ...args);
    } });
    const finishPreparation = async () => {
      while (pending.length) { pending.shift()!(); await Promise.resolve(); }
      await Promise.resolve();
    };
    const audio = new AudioEngine(message => errors.push(message));
    const cancelled = new AudioEngine(message => errors.push(message));
    const departed = new AudioEngine(message => errors.push(message));
    try {
      await audio.unlock(); audio.setPaused(false); audio.setGameplay(true); audio.music = true;
      const preparing = pending.length > 0;
      audio.music = false;
      await finishPreparation();
      const disabled = started === 0;
      audio.music = true;
      const enabled = started === 1;
      audio.finish(); audio.setPaused(true);
      const finished = stopped === 1;
      await cancelled.unlock(); cancelled.setPaused(false); cancelled.setGameplay(true); cancelled.music = true;
      cancelled.destroy(); await finishPreparation();
      await departed.unlock(); departed.setPaused(false); departed.setGameplay(true); departed.music = true;
      departed.setGameplay(false); await finishPreparation();
      const modeGated = started === 1;
      return { preparing, disabled, enabled, finished, modeGated, started, stopped, errors };
    } finally {
      audio.destroy(); cancelled.destroy(); departed.destroy();
      window.setTimeout = timeout; AudioContext.prototype.createBufferSource = create;
    }
  });
  expect(result).toEqual({ preparing: true, disabled: true, enabled: true, finished: true, modeGated: true, started: 1, stopped: 1, errors: [] });
});

test('Copilot music is an opt-in doubled-tempo arrangement with phase-preserving bounded crossfades', async ({ page }) => {
  test.setTimeout(60000);
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const path = '/src/audio.ts', { AudioEngine }: typeof import('../src/audio') = await import(path);
    const create = AudioContext.prototype.createBufferSource;
    const connect = AudioNode.prototype.connect, sinks = new Map<BaseAudioContext, MediaStreamAudioDestinationNode>();
    Object.defineProperty(AudioNode.prototype, 'connect', { configurable: true, writable: true,
      value: function (this: AudioNode, destination: AudioNode | AudioParam, ...ports: number[]) {
        if (destination instanceof AudioDestinationNode) {
          if (!(this.context instanceof AudioContext)) throw new Error('Expected a real-time test context.');
          let sink = sinks.get(this.context);
          if (!sink) { sink = this.context.createMediaStreamDestination(); sinks.set(this.context, sink); }
          destination = sink;
        }
        return Reflect.apply(connect, this, [destination, ...ports]);
      },
    });
    const voices: { source: AudioBufferSourceNode; connected: boolean; offset: number; at: number }[] = [], errors: string[] = [];
    AudioContext.prototype.createBufferSource = function () {
      const source = create.call(this), record = { source, connected: true, offset: 0, at: 0 };
      voices.push(record);
      const start = source.start.bind(source), disconnect = source.disconnect.bind(source);
      source.start = (when, offset, duration) => { record.offset = offset ?? 0; record.at = when ?? 0; start(when, offset, duration); };
      source.disconnect = () => { record.connected = false; disconnect(); };
      return source;
    };
    const audio = new AudioEngine(message => errors.push(message));
    const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
    const connected = () => voices.filter(v => v.connected).length;
    try {
      await audio.unlock(); audio.setPaused(false); audio.setGameplay(true); audio.powered = true;
      await delay(50); const defaultSilent = voices.length === 0;
      audio.music = true;
      for (let n = 0; n < 300 && !voices.length; n++) await delay(50);
      if (!voices.length) throw new Error('Heroic music did not finish preparing.');
      const heroic = voices.at(-1)!;
      await delay(120);
      audio.powered = false;
      const normal = voices.at(-1)!, crossfade = connected();
      const expectedNormalPhase = (normal.at - heroic.at) * normal.source.buffer!.duration / heroic.source.buffer!.duration;
      for (let n = 0; n < 20 && connected() > 1; n++) await delay(50);
      const settled = connected();
      audio.powered = true;
      const returned = voices.at(-1)!;
      const expectedHeroPhase = (normal.offset + returned.at - normal.at) / normal.source.buffer!.duration * heroic.source.buffer!.duration;
      let peakVoices = connected();
      for (let n = 0; n < 12; n++) {
        audio.powered = n % 2 === 0;
        peakVoices = Math.max(peakVoices, connected());
      }
      audio.setPaused(true); const paused = connected();
      await delay(80); audio.setPaused(false); const resumed = voices.at(-1)!;
      audio.music = false; const muted = connected();
      audio.powered = true; audio.music = true; const enabledHeroic = voices.at(-1)!.source.buffer === heroic.source.buffer;
      const context = heroic.source.context;
      if (!(context instanceof AudioContext)) throw new Error('Expected a real-time test context.');
      const analyser = context.createAnalyser(); analyser.fftSize = 8192;
      const monitor = context.createMediaStreamSource(sinks.get(context)!.stream);
      const silentOutput = context.createMediaStreamDestination();
      monitor.connect(analyser); analyser.connect(silentOutput);
      const samples = new Float32Array(analyser.fftSize);
      let mixPeak = 0;
      for (let n = 0; n < 24; n++) {
        audio.play('pickup'); audio.play('coin');
        if (n % 4 === 0) audio.play('stage');
        if (n % 4 === 1) audio.play('heal');
        if (n % 4 === 2) audio.play('copilot');
        await delay(40);
        analyser.getFloatTimeDomainData(samples);
        for (const value of samples) mixPeak = Math.max(mixPeak, Math.abs(value));
      }
      monitor.disconnect(); analyser.disconnect();
      audio.reset(); const resetNormal = voices.at(-1)!.source.buffer === normal.source.buffer && voices.at(-1)!.offset === 0;
      audio.destroy(); const destroyed = connected();
      const inspect = (buffer: AudioBuffer) => {
        const data = buffer.getChannelData(0); let peak = 0, adjacent = 0;
        for (const sample of data) peak = Math.max(peak, Math.abs(sample));
        for (let i = 1; i < buffer.sampleRate * .02; i++) adjacent = Math.max(adjacent,
          Math.abs(data[i]! - data[i - 1]!), Math.abs(data[data.length - i]! - data[data.length - i - 1]!));
        // The recognizable opening lead keeps its B4 fundamental, not a playback-rate octave shift.
        const frequency = 440 * 2 ** ((71 - 69) / 12);
        let real = 0, imaginary = 0;
        for (let i = Math.floor(.015 * buffer.sampleRate); i < .10 * buffer.sampleRate; i++) {
          real += data[i]! * Math.cos(2 * Math.PI * frequency * i / buffer.sampleRate);
          imaginary += data[i]! * Math.sin(2 * Math.PI * frequency * i / buffer.sampleRate);
        }
        return { frames: buffer.length, rate: buffer.sampleRate, peak, seam: Math.abs(data[0]! - data.at(-1)!),
          adjacent, lead: Math.hypot(real, imaginary) / buffer.sampleRate };
      };
      return { defaultSilent, heroic: inspect(heroic.source.buffer!), normal: inspect(normal.source.buffer!),
        crossfade, settled, peakVoices, paused, muted, destroyed, enabledHeroic, resetNormal, errors,
        normalOffset: normal.offset, expectedNormalPhase, heroicOffset: returned.offset, expectedHeroPhase,
        resumedOffset: resumed.offset, mixPeak, rates: voices.map(v => v.source.playbackRate.value) };
    } finally {
      audio.destroy(); AudioContext.prototype.createBufferSource = create; AudioNode.prototype.connect = connect;
    }
  });
  expect(result).toMatchObject({ defaultSilent: true, crossfade: 2, settled: 1, paused: 0, muted: 0, destroyed: 0,
    enabledHeroic: true, resetNormal: true, errors: [] });
  expect(result.peakVoices).toBeLessThanOrEqual(2);
  expect(result.normal.frames).toBe(Math.round(32 * 4 * 60 / 112 * result.normal.rate));
  expect(result.heroic.frames).toBe(Math.round(32 * 4 * 60 / 224 * result.heroic.rate));
  expect(result.normalOffset).toBeCloseTo(result.expectedNormalPhase, 5);
  expect(result.heroicOffset).toBeCloseTo(result.expectedHeroPhase, 5);
  expect(result.resumedOffset).toBeGreaterThan(0);
  expect(result.mixPeak).toBeGreaterThan(.01); expect(result.mixPeak).toBeLessThan(.95);
  expect(result.rates.every(rate => rate === 1)).toBe(true);
  for (const score of [result.normal, result.heroic]) {
    expect(score.peak).toBeLessThanOrEqual(.120001); expect(score.peak).toBeGreaterThan(.03);
    expect(score.seam).toBeLessThanOrEqual(score.adjacent * 1.1); expect(score.lead).toBeGreaterThan(.0005);
  }
});
