export const MUSIC_BPM = 112;
export const MUSIC_BARS = 32;
export const MUSIC_SECONDS = MUSIC_BARS * 4 * 60 / MUSIC_BPM;
export const POWER_MUSIC_BPM = MUSIC_BPM * 2;

type Voice = 'lead' | 'arp' | 'bass' | 'kick' | 'hat' | 'fanfare';
const harmony = [
  [43, 4, 7, 9], [40, 3, 7, 10], [48, 4, 7, 11], [45, 3, 7, 9],
  [43, 4, 7, 9], [47, 3, 7, 10], [48, 4, 7, 9], [50, 2, 7, 9],
] as const;
const phrases = [
  { rhythm: [0, .75, 1.5, 2.5, 3.25], contour: [1, 2, 3, 2, 0] },
  { rhythm: [.5, 1, 1.75, 2.5, 3.25], contour: [0, 1, 2, 3, 1] },
  { rhythm: [0, 1.25, 2, 2.75, 3.5], contour: [2, 1, 0, 1, 3] },
  { rhythm: [.25, 1, 1.75, 2.5, 3.25], contour: [3, 2, 1, 2, 0] },
] as const;

/** Original "Curious branches": question, answer, quieter bridge, and return. */
export async function createMusicBuffer(context: Pick<BaseAudioContext, 'sampleRate' | 'createBuffer'>, heroic = false): Promise<AudioBuffer> {
  const rate = context.sampleRate, bpm = heroic ? POWER_MUSIC_BPM : MUSIC_BPM;
  const frames = Math.round(MUSIC_BARS * 4 * 60 / bpm * rate);
  const buffer = context.createBuffer(2, frames, rate);
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
  const beat = frames / rate / (MUSIC_BARS * 4);
  const note = (voice: Voice, at: number, length: number, midi: number, gain: number, pan = 0): void => {
    const frequency = 440 * 2 ** ((midi - 69) / 12), start = Math.round(at * beat * rate);
    const hold = length * beat, release = voice === 'lead' ? .18 : .08;
    const duration = voice === 'kick' ? .16 : voice === 'hat' ? .075 : hold + release;
    const attack = voice === 'bass' ? .008 : .012;
    const l = Math.cos((pan + 1) * Math.PI / 4) * gain, r = Math.sin((pan + 1) * Math.PI / 4) * gain;
    let noise = (start + midi * 7919) | 1, previousNoise = 0;
    for (let i = 0; i < Math.ceil(duration * rate); i++) {
      const time = i / rate, phase = 2 * Math.PI * frequency * time;
      let sample: number;
      if (voice === 'kick') {
        sample = Math.sin(2 * Math.PI * (42 * time + 60 * (1 - Math.exp(-28 * time)) / 28))
          * Math.min(1, time / .003) * Math.exp(-28 * time);
      } else if (voice === 'hat') {
        noise ^= noise << 13; noise ^= noise >>> 17; noise ^= noise << 5;
        const next = (noise >>> 0) / 0x80000000 - 1;
        sample = (next - previousNoise) * .5 * Math.min(1, time / .002) * Math.exp(-70 * time);
        previousNoise = next;
      } else {
        sample = Math.sin(phase);
        if (voice === 'bass') sample += .14 * Math.sin(phase * 2);
        else {
          if (frequency * 3 < rate * .45) sample += (voice === 'lead' ? .28 : -1 / 9) * Math.sin(phase * 3);
          if (frequency * 5 < rate * .45) sample += (voice === 'lead' ? .12 : 1 / 25) * Math.sin(phase * 5);
          if (voice === 'fanfare' && frequency * 2 < rate * .45) sample += .4 * Math.sin(phase * 2);
        }
        const body = .8 + .2 * Math.exp(-Math.max(0, Math.min(time, hold) - attack) * 16);
        sample *= time < attack ? time / attack : body * (time <= hold ? 1 : Math.max(0, 1 - (time - hold) / release) ** 2);
      }
      // Deposit release tails into the next cycle, rather than chopping at the seam.
      const index = (start + i) % frames;
      left[index] = left[index]! + sample * l;
      right[index] = right[index]! + sample * r;
    }
  };
  for (let bar = 0; bar < MUSIC_BARS; bar++) {
    const section = Math.floor(bar / 8), chord = harmony[bar % harmony.length]!;
    const root = chord[0], tones = [0, ...chord.slice(1)];
    const phrase = phrases[section]!, base = bar * 4;
    for (let n = 0; n < phrase.rhythm.length; n++) {
      if (section === 2 && n === 1 || bar % 4 === 2 && n === 3) continue;
      const degree = phrase.contour[(n + (bar % 2)) % phrase.contour.length]!;
      note('lead', base + phrase.rhythm[n]!, n === 4 ? .7 : .36, root + 24 + tones[degree]!, .025, -.12);
    }
    for (let n = 0; n < 8; n++) {
      const degree = [0, 2, 1, 3, 2, 1, 3, 2][(n + (section === 1 ? 2 : 0)) % 8]!;
      note('arp', base + n / 2, .22, root + 12 + tones[degree]!, section === 2 ? .007 : .010, .28);
    }
    note('bass', base, 1.35, root, .033, 0);
    note('bass', base + 2, 1.1, root + (bar % 2 ? 7 : 12), .027, 0);
    if (heroic) {
      for (const [n, degree] of [0, 2, 3, 2].entries()) {
        note('fanfare', base + n, .65, root + 12 + tones[degree]!, .018, -.3);
        note('bass', base + n + .5, .28, root + (n % 2 ? 12 : 7), .022);
      }
      for (const tick of [.5, 1.5, 2.5, 3.5]) note('hat', base + tick, .1, bar + 32, .014, -.18);
      note('kick', base + 3, .1, 0, .027);
    }
    note('kick', base, .1, 0, section === 2 ? .018 : .027);
    if (section !== 2) note('kick', base + 2, .1, 0, .021);
    for (const tick of [1, 3, ...(bar % 4 === 3 ? [3.5] : [])]) note('hat', base + tick, .1, bar, .012, .18);
    // Rendering is opt-in and yields between bars, including on slower touch devices.
    await new Promise<void>(resolve => setTimeout(resolve, 0));
  }
  let peak = 0;
  for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(left[i]!), Math.abs(right[i]!));
  if (peak > .12) for (let i = 0; i < frames; i++) { left[i] = left[i]! * .12 / peak; right[i] = right[i]! * .12 / peak; }
  return buffer;
}
