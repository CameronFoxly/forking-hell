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
type MusicVoice = { source: AudioBufferSourceNode; gain: GainNode; started: number; heroic: boolean };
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
  private gameplay = false;
  private musicBuffer: AudioBuffer | null = null;
  private heroicBuffer: AudioBuffer | null = null;
  private poweredUp = false;
  private musicPreparing = false;
  private musicFailed = false;
  private musicVoice: MusicVoice | null = null;
  private retiringMusic: MusicVoice | null = null;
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
  set powered(enabled: boolean) {
    if (enabled === this.poweredUp) return;
    this.poweredUp = enabled; this.updateMusic();
  }

  setGameplay(active: boolean): void {
    if (this.gameplay === active) return;
    this.gameplay = active;
    if (!active) this.stopMusic(true);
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
    this.clearEffects(); this.stopMusic(false); this.poweredUp = false; this.updateMusic();
  }

  finish(): void {
    this.clearEffects(); this.stopMusic(false);
    this.poweredUp = false;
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
    if (pickup) this.lastPickupAt = now;
    else {
      this.coinNote = now - this.lastCoinAt > .4 ? 0 : Math.min(4, this.coinNote + 1);
      this.lastCoinAt = now;
    }
    const pitch = pickup ? .5 : [1, 1.125, 1.25, 1.5, 1.667][this.coinNote]!;
    this.emit(kind, [
      { frequency: [[0, 1568 * pitch]], duration: .065, level: .046 },
      { frequency: [[0, 4217 * pitch]], duration: .08, level: .012 },
      { frequency: [[0, 2352 * pitch]], delay: .032, duration: .13, level: .045 },
      { frequency: [[0, 4093 * pitch]], delay: .032, duration: .11, level: .014 },
    ]);
  }

  play(event: GameEvent, mergeCount = 1, tuning = DEFAULTS.audio, collapseSeconds = DEFAULTS.branches.collapseDuration): void {
    if (event === 'branch-limit' || !this.sound || this.suspended || this.closed || !this.context || this.context.state !== 'running') return;
    if (event === 'coin' || event === 'pickup') { this.playCoin(event); return; }
    if (event === 'heal') {
      this.emit(event, [
        { frequency: [[0, 523.25]], duration: .19, level: .038, attack: .01 },
        { frequency: [[0, 659.25]], delay: .07, duration: .19, level: .034, attack: .01 },
        { frequency: [[0, 783.99]], delay: .14, duration: .22, level: .032, attack: .012 },
        { frequency: [[0, 1046.5]], delay: .21, duration: .25, level: .024, attack: .012, type: 'triangle' },
      ]);
    } else if (event === 'copilot') {
      this.emit(event, [
        { frequency: [[0, 523.25]], duration: .16, level: .031, attack: .01, type: 'triangle' },
        { frequency: [[0, 659.25]], delay: .06, duration: .17, level: .03, attack: .01, type: 'triangle' },
        { frequency: [[0, 783.99]], delay: .12, duration: .18, level: .028, attack: .01, type: 'triangle' },
        { frequency: [[0, 1046.5]], delay: .18, duration: .42, level: .028, attack: .014 },
        { frequency: [[0, 1318.51]], delay: .18, duration: .38, level: .019, attack: .014 },
        { frequency: [[0, 1567.98]], delay: .18, duration: .34, level: .014, attack: .014 },
        { frequency: [[0, 261.63]], delay: .18, duration: .4, level: .023, attack: .014 },
        { frequency: [[0, 2093]], delay: .34, duration: .18, level: .009, attack: .012 },
      ]);
    } else if (event === 'jump' || event === 'air-jump') {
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
    } else if (event === 'destroy') {
      this.emit(event, [
        { frequency: [[0, 600], [.075, 90]], duration: .095, level: .045, type: 'triangle' },
        { frequency: [[0, 120], [.055, 48]], duration: .08, level: .025 },
        { frequency: [[0, 1320], [.07, 1980]], delay: .025, duration: .12, level: .018 },
      ]);
    } else {
      const settings = { land: [95, 65, .045], combo: [660, 1320, .32], hit: [150, 44, .15], over: [220, 55, .45] } as const;
      const [start, end, duration] = settings[event];
      this.emit(event, [{
        frequency: event === 'combo' ? [[0, start], [.08, start * 1.25], [.16, start * 1.5], [.24, end]] : [[0, start], [duration, end]],
        duration, level: .025, type: event === 'hit' ? 'sawtooth' : 'square',
      }]);
    }
  }

  private updateMusic(): void {
    const context = this.context;
    if (!this.musicEnabled || !this.gameplay || !context || this.closed || this.musicFailed) return;
    if (!this.musicBuffer) {
      if (this.musicPreparing) return;
      this.musicPreparing = true;
      void Promise.all([createMusicBuffer(context), createMusicBuffer(context, true)]).then(([normal, heroic]) => {
        this.musicPreparing = false;
        if (this.closed) return;
        this.musicBuffer = normal; this.heroicBuffer = heroic; this.updateMusic();
      }).catch(error => {
        this.musicPreparing = false; this.musicFailed = true;
        this.report(`Music is unavailable; sound effects and gameplay still work. ${error instanceof Error ? error.message : ''}`);
      });
      return;
    }
    if (this.suspended || context.state !== 'running' || this.musicVoice?.heroic === this.poweredUp) return;
    const source = context.createBufferSource(), gain = context.createGain(), now = context.currentTime;
    if (this.retiringMusic) this.releaseMusic(this.retiringMusic);
    if (this.musicVoice) {
      this.rememberMusic(now);
      const retiring = this.musicVoice;
      retiring.gain.gain.cancelScheduledValues(now);
      retiring.gain.gain.setValueAtTime(retiring.gain.gain.value, now);
      retiring.gain.gain.linearRampToValueAtTime(0, now + .04);
      retiring.source.stop(now + .04);
      retiring.source.onended = () => this.releaseMusic(retiring);
      this.retiringMusic = retiring;
    }
    const buffer = this.poweredUp ? this.heroicBuffer! : this.musicBuffer;
    source.buffer = buffer; source.loop = true; source.loopEnd = buffer.duration;
    gain.gain.setValueAtTime(0, now); gain.gain.linearRampToValueAtTime(.65, now + .02);
    source.connect(gain); gain.connect(context.destination);
    source.start(now, this.musicOffset / this.musicBuffer.duration * buffer.duration);
    this.musicVoice = { source, gain, started: now, heroic: this.poweredUp };
  }

  private rememberMusic(now: number): void {
    if (!this.musicVoice) return;
    const { heroic, started } = this.musicVoice;
    const rate = heroic ? this.musicBuffer!.duration / this.heroicBuffer!.duration : 1;
    this.musicOffset = (this.musicOffset + (now - started) * rate) % this.musicBuffer!.duration;
  }

  private releaseMusic(voice: MusicVoice): void {
    voice.source.onended = null;
    voice.source.stop(); voice.source.disconnect(); voice.gain.disconnect();
    if (this.retiringMusic === voice) this.retiringMusic = null;
  }

  private stopMusic(remember: boolean): void {
    if (this.musicVoice) {
      if (remember) this.rememberMusic(this.context!.currentTime);
      this.releaseMusic(this.musicVoice); this.musicVoice = null;
    }
    if (this.retiringMusic) this.releaseMusic(this.retiringMusic);
    if (!remember) this.musicOffset = 0;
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
