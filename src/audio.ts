import type { GameEvent } from './simulation';
import { DEFAULTS } from './tuning';
import { createMusicBuffer } from './music';

type Cue = Exclude<GameEvent, 'branch-limit'>;
type Tone = {
  frequency: [number, number][];
  duration: number;
  level: number;
  type?: OscillatorType;
  delay?: number;
  attack?: number;
};
type Voice = { kind: Cue; end: number; nodes: { tone: OscillatorNode; gain: GainNode }[] };
const group = (kind: Cue): string => kind === 'pickup' || kind === 'coin' ? kind : 'action';

export class AudioEngine {
  private context: AudioContext | null = null;
  private output: GainNode | null = null;
  private voices = new Set<Voice>();
  private lastPickupAt = -Infinity;
  private lastCoinAt = -Infinity;
  private coinNote = 0;
  private soundEnabled = true;
  private musicEnabled = false;
  private musicBuffer: AudioBuffer | null = null;
  private musicPreparing = false;
  private musicFailed = false;
  private musicVoice: { source: AudioBufferSourceNode; gain: GainNode; started: number } | null = null;
  private musicOffset = 0;
  private suspended = true;
  private failed = false;
  private closed = false;

  constructor(private readonly report: (message: string) => void) {}

  get sound(): boolean { return this.soundEnabled; }
  set sound(enabled: boolean) {
    this.soundEnabled = enabled;
    if (!enabled) this.clearEffects();
  }
  get music(): boolean { return this.musicEnabled; }
  set music(enabled: boolean) {
    this.musicEnabled = enabled;
    if (!enabled) this.stopMusic(false);
    else this.updateMusic();
  }

  async unlock(): Promise<void> {
    if (this.failed || this.closed) return;
    try {
      if (!this.context) this.context = new AudioContext();
      if (this.context.state === 'suspended') await this.context.resume();
      this.updateMusic();
    } catch (error) {
      this.failed = true;
      this.report(`Audio is unavailable; gameplay is unaffected. ${error instanceof Error ? error.message : ''}`);
    }
  }

  setPaused(paused: boolean): void {
    this.suspended = paused;
    if (paused) { this.clearEffects(); this.stopMusic(true); }
    else this.updateMusic();
  }

  reset(): void {
    this.clearEffects(); this.stopMusic(false); this.updateMusic();
  }

  finish(): void {
    this.clearEffects(); this.stopMusic(false);
    this.play('over'); this.suspended = true;
  }

  private release(voice: Voice): void {
    for (const { tone, gain } of voice.nodes) {
      tone.onended = null; tone.stop(); tone.disconnect(); gain.disconnect();
    }
    this.voices.delete(voice);
  }

  private clearEffects(): void {
    for (const voice of this.voices) this.release(voice);
    this.lastPickupAt = -Infinity; this.lastCoinAt = -Infinity; this.coinNote = 0;
  }

  private emit(kind: Cue, notes: Tone[]): void {
    const context = this.context!, now = context.currentTime;
    for (const voice of this.voices) if (voice.end <= now) this.release(voice);
    const peers = [...this.voices].filter(voice => group(voice.kind) === group(kind));
    if (peers.length >= 4) {
      if (kind === 'coin' || kind === 'pickup') return;
      this.release(peers[0]!);
    }
    if (!this.output) {
      this.output = context.createGain(); this.output.gain.value = .75;
      this.output.connect(context.destination);
    }
    const voice: Voice = { kind, end: now, nodes: [] };
    let last: OscillatorNode | null = null;
    for (const note of notes) {
      const tone = context.createOscillator(), gain = context.createGain();
      const start = now + (note.delay ?? 0), end = start + note.duration + .005;
      tone.type = note.type ?? 'sine';
      for (const [index, [time, frequency]] of note.frequency.entries()) {
        if (index === 0) tone.frequency.setValueAtTime(frequency, start + time);
        else tone.frequency.exponentialRampToValueAtTime(frequency, start + time);
      }
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(note.level, start + (note.attack ?? .004));
      gain.gain.linearRampToValueAtTime(note.level * .72, start + note.duration * .45);
      gain.gain.exponentialRampToValueAtTime(.0001, end - .005);
      gain.gain.linearRampToValueAtTime(0, end);
      tone.connect(gain); gain.connect(this.output);
      tone.start(start); tone.stop(end);
      voice.nodes.push({ tone, gain });
      if (end > voice.end) { voice.end = end; last = tone; }
    }
    this.voices.add(voice);
    if (last) last.onended = () => this.release(voice);
  }

  private playCoin(kind: 'pickup' | 'coin'): void {
    const now = this.context!.currentTime, pickup = kind === 'pickup';
    const previous = pickup ? this.lastPickupAt : this.lastCoinAt;
    if (now - previous < .035) return;
    if (pickup) {
      this.lastPickupAt = now;
      this.emit(kind, [
        { frequency: [[0, 1568]], duration: .065, level: .046 },
        { frequency: [[0, 4217]], duration: .08, level: .012 },
        { frequency: [[0, 2352]], delay: .032, duration: .13, level: .045 },
        { frequency: [[0, 4093]], delay: .032, duration: .11, level: .014 },
      ]);
    } else {
      this.coinNote = now - this.lastCoinAt > .4 ? 0 : Math.min(4, this.coinNote + 1);
      this.lastCoinAt = now;
      const pitch = [1, 1.125, 1.25, 1.5, 1.667][this.coinNote]!;
      this.emit(kind, [
        { frequency: [[0, 659.25 * pitch], [.045, 440 * pitch]], duration: .06, level: .025, type: 'triangle' },
        { frequency: [[0, 1046.5 * pitch]], delay: .045, duration: .30, level: .060 },
        { frequency: [[0, 1568 * pitch]], delay: .045, duration: .27, level: .027 },
        { frequency: [[0, 2093 * pitch]], delay: .045, duration: .23, level: .015 },
      ]);
    }
  }

  play(event: GameEvent, mergeCount = 1, tuning = DEFAULTS.audio, collapseSeconds = DEFAULTS.branches.collapseDuration): void {
    if (event === 'branch-limit' || !this.sound || this.suspended || this.closed || !this.context || this.context.state !== 'running') return;
    if (event === 'coin' || event === 'pickup') { this.playCoin(event); return; }
    if (event === 'jump' || event === 'air-jump') {
      const pitch = event === 'air-jump' ? 2 ** (1 / 12) : 1;
      this.emit(event, [1, 2].map(harmonic => ({
        frequency: [[0, 180 * pitch * harmonic], [.045, 150 * pitch * harmonic], [.15, 420 * pitch * harmonic], [.21, 620 * pitch * harmonic]],
        duration: .23, level: harmonic === 1 ? .055 : .008, attack: .008,
        type: harmonic === 1 ? 'sine' : 'triangle',
      })));
    } else if (event === 'branch') {
      this.emit(event, [
        { frequency: [[0, 180], [.21, 720]], duration: .24, level: .038, attack: .02 },
        { frequency: [[0, 360], [.21, 1440]], duration: .24, level: .012, attack: .02, type: 'triangle' },
      ]);
    } else if (event === 'merge-start') {
      const duration = Math.max(.06, Math.min(.8, collapseSeconds)), pitch = mergePitch(mergeCount + 1, tuning.mergePitchStep);
      this.emit(event, [{ frequency: [[0, 440 * pitch], [duration * .95, 92 * pitch]], duration, level: .045, attack: .012, type: 'triangle' }]);
    } else if (event === 'merge') {
      for (const voice of this.voices) if (voice.kind === 'merge-start') this.release(voice);
      this.emit(event, [
        { frequency: [[0, 140], [.1, 46]], duration: .14, level: .065 },
        { frequency: [[0, 70], [.08, 35]], duration: .1, level: .012, type: 'triangle' },
      ]);
    } else if (event === 'stage') {
      this.emit(event, [
        { frequency: [[0, 140], [.08, 330], [.22, 660]], duration: .29, level: .034, attack: .012 },
        { frequency: [[0, 280], [.21, 1320]], duration: .32, level: .015, attack: .016, type: 'triangle' },
        { frequency: [[0, 990], [.07, 1320]], delay: .15, duration: .19, level: .016, attack: .012 },
      ]);
    } else {
      const settings = { land: [95, 65, .045], destroy: [600, 90, .08], combo: [660, 1320, .32], hit: [150, 44, .15], over: [220, 55, .45] } as const;
      const [start, end, duration] = settings[event];
      this.emit(event, [{
        frequency: event === 'combo' ? [[0, start], [.08, start * 1.25], [.16, start * 1.5], [.24, end]] : [[0, start], [duration, end]],
        duration, level: .025, type: event === 'hit' ? 'sawtooth' : 'square',
      }]);
    }
  }

  private updateMusic(): void {
    const context = this.context;
    if (!this.musicEnabled || !context || this.closed || this.musicFailed) return;
    if (!this.musicBuffer) {
      if (this.musicPreparing) return;
      this.musicPreparing = true;
      void createMusicBuffer(context).then(buffer => {
        this.musicPreparing = false;
        if (this.closed) return;
        this.musicBuffer = buffer; this.updateMusic();
      }).catch(error => {
        this.musicPreparing = false; this.musicFailed = true;
        this.report(`Music is unavailable; sound effects and gameplay still work. ${error instanceof Error ? error.message : ''}`);
      });
      return;
    }
    if (this.suspended || this.musicVoice || context.state !== 'running') return;
    const source = context.createBufferSource(), gain = context.createGain(), now = context.currentTime;
    source.buffer = this.musicBuffer; source.loop = true; source.loopEnd = this.musicBuffer.duration;
    gain.gain.setValueAtTime(0, now); gain.gain.linearRampToValueAtTime(.65, now + .02);
    source.connect(gain); gain.connect(context.destination);
    source.start(now, this.musicOffset);
    this.musicVoice = { source, gain, started: now };
  }

  private stopMusic(remember: boolean): void {
    if (this.musicVoice) {
      const { source, gain, started } = this.musicVoice;
      this.musicOffset = remember ? (this.musicOffset + this.context!.currentTime - started) % this.musicBuffer!.duration : 0;
      source.stop(); source.disconnect(); gain.disconnect(); this.musicVoice = null;
    } else if (!remember) this.musicOffset = 0;
  }

  destroy(): void {
    if (this.closed) return;
    this.closed = true; this.clearEffects(); this.stopMusic(false); this.output?.disconnect();
    void this.context?.close();
  }
}

export function mergePitch(count: number, semitones: number): number {
  return 2 ** (Math.min(24, Math.max(0, count - 1) * semitones) / 12);
}
