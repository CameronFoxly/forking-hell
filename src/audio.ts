import type { GameEvent } from './simulation';
import { DEFAULTS } from './tuning';

export class AudioEngine {
  private context: AudioContext | null = null;
  private ambientGain: GainNode | null = null;
  private voices: OscillatorNode[] = [];
  private coinVoices = new Set<{ kind: 'pickup' | 'coin'; tones: OscillatorNode[]; gain: GainNode }>();
  private lastPickupAt = -Infinity;
  private lastCoinAt = -Infinity;
  private coinNote = 0;
  private soundEnabled = true;
  music = false;
  private suspended = true;
  private failed = false;

  constructor(private readonly report: (message: string) => void) {}

  get sound(): boolean { return this.soundEnabled; }
  set sound(enabled: boolean) {
    this.soundEnabled = enabled;
    if (!enabled) this.resetCoins();
  }

  async unlock(): Promise<void> {
    if (this.failed) return;
    try {
      if (!this.context) {
        this.context = new AudioContext();
        this.ambientGain = this.context.createGain();
        this.ambientGain.gain.value = 0;
        this.ambientGain.connect(this.context.destination);
        for (const frequency of [110, 164.81, 220.25]) {
          const voice = this.context.createOscillator();
          voice.type = 'sine'; voice.frequency.value = frequency;
          voice.connect(this.ambientGain); voice.start(); this.voices.push(voice);
        }
      }
      if (this.context.state === 'suspended') await this.context.resume();
      this.updateAmbient();
    } catch (error) {
      this.failed = true;
      this.report(`Audio is unavailable; gameplay is unaffected. ${error instanceof Error ? error.message : ''}`);
    }
  }

  setPaused(paused: boolean): void {
    this.suspended = paused;
    if (paused) this.resetCoins();
    this.updateAmbient();
  }

  resetCoins(): void {
    for (const voice of this.coinVoices) {
      for (const tone of voice.tones) { tone.onended = null; tone.stop(); tone.disconnect(); }
      voice.gain.disconnect();
    }
    this.coinVoices.clear(); this.lastPickupAt = -Infinity; this.lastCoinAt = -Infinity; this.coinNote = 0;
  }

  private playCoin(kind: 'pickup' | 'coin'): void {
    const context = this.context!;
    const now = context.currentTime, pickup = kind === 'pickup';
    const previous = pickup ? this.lastPickupAt : this.lastCoinAt;
    if (now - previous < .035 || [...this.coinVoices].filter(voice => voice.kind === kind).length >= 4) return;
    if (pickup) this.lastPickupAt = now;
    else {
      this.coinNote = now - this.lastCoinAt > .4 ? 0 : Math.min(4, this.coinNote + 1);
      this.lastCoinAt = now;
    }
    const pitch = pickup ? 1 : [1, 1.125, 1.25, 1.5, 1.667][this.coinNote]!;
    const duration = pickup ? .055 : .22;
    const gain = context.createGain(), tones = Array.from({ length: pickup ? 1 : 2 }, () => context.createOscillator());
    const voice = { kind, tones, gain }; this.coinVoices.add(voice);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(pickup ? .012 : .024, now + (pickup ? .002 : .006));
    if (!pickup) gain.gain.linearRampToValueAtTime(.02, now + .11);
    gain.gain.exponentialRampToValueAtTime(.0001, now + duration);
    gain.connect(context.destination);
    for (const [index, tone] of tones.entries()) {
      tone.type = pickup || index ? 'sine' : 'triangle';
      const overtone = pitch * (index ? 2 : 1);
      tone.frequency.setValueAtTime((pickup ? 1568 : 659.25) * overtone, now);
      if (pickup) tone.frequency.exponentialRampToValueAtTime(1174.66, now + .035);
      else {
        tone.frequency.exponentialRampToValueAtTime(783.99 * overtone, now + .055);
        tone.frequency.exponentialRampToValueAtTime(1046.5 * overtone, now + .11);
      }
      tone.connect(gain); tone.start(now); tone.stop(now + duration);
    }
    tones[0]!.onended = () => {
      for (const tone of tones) tone.disconnect();
      gain.disconnect(); this.coinVoices.delete(voice);
    };
  }

  updateAmbient(): void {
    if (!this.context || !this.ambientGain) return;
    this.ambientGain.gain.setTargetAtTime(this.music && !this.suspended ? 0.012 : 0, this.context.currentTime, 0.12);
  }

  play(event: GameEvent, mergeCount = 1, tuning = DEFAULTS.audio): void {
    if (!this.sound || this.suspended || !this.context || this.context.state !== 'running') return;
    if (event === 'coin' || event === 'pickup') { this.playCoin(event); return; }
    const settings: Record<Exclude<GameEvent, 'pickup' | 'coin'>, [number, number, number]> = {
      jump: [220, 470, 0.1], land: [95, 65, 0.045], branch: [180, 640, 0.18], stage: [660, 990, 0.15],
      merge: [440, 110, 0.26], destroy: [600, 90, 0.08], combo: [660, 1320, 0.32], hit: [150, 44, 0.15], over: [220, 55, 0.45],
    };
    const [start, end, duration] = settings[event];
    const pitch = event === 'merge' ? mergePitch(mergeCount, tuning.mergePitchStep) : 1;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    const now = this.context.currentTime;
    oscillator.type = event === 'hit' ? 'sawtooth' : 'square';
    oscillator.frequency.setValueAtTime(start * pitch, now);
    if (event === 'combo') {
      for (const [index, ratio] of [1, 1.25, 1.5, 2].entries()) oscillator.frequency.setValueAtTime(start * ratio, now + index * .08);
    } else oscillator.frequency.exponentialRampToValueAtTime(end * pitch, now + duration);
    gain.gain.setValueAtTime(0.025, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(gain); gain.connect(this.context.destination);
    oscillator.start(now); oscillator.stop(now + duration);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }

  destroy(): void {
    this.resetCoins();
    for (const voice of this.voices) { voice.stop(); voice.disconnect(); }
    this.voices = [];
    void this.context?.close();
  }
}

export function mergePitch(count: number, semitones: number): number {
  return 2 ** (Math.min(24, Math.max(0, count - 1) * semitones) / 12);
}
