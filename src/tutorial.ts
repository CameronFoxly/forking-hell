import { Simulation, STEP } from './simulation';
import type { EncounterSource, Input } from './simulation';
import type { CharacterAnimation } from './character';
import { DEFAULTS } from './tuning';

const idle = (): Input => ({ move: 0, jump: false, branch: false, merge: false });
type Beat = { frames: number; input?: Partial<Input> };
const beat = (frames: number, input?: Partial<Input>): Beat => ({ frames, input });
const lesson = (title: string, description: string, ...beats: Beat[]) => ({ title, description, beats });
export const LESSONS = [
  lesson('MOVE THROUGH TIME', 'D / \u2192 MOVES YOU AND WORLD TIME FORWARD.', beat(30), beat(39, { move: 1 })),
  lesson('REWIND THE WORLD', 'A / \u2190 MOVES BACK AND REWINDS THE WORLD.', beat(18, { move: -1 }), beat(42)),
  lesson('JUMP OVER DANGER', 'SPACE + RIGHT JUMPS OVER THE SHOT.', beat(24, { move: 1 }), beat(42, { move: 1, jump: true })),
  lesson('BRANCH A NEW PATH', 'Use W / \u2191 to create a branch of the world', beat(42), beat(12, { branch: true }), beat(66)),
  lesson('STAGE THE COMMIT', 'Hit the switch to stage a bug fix commit', beat(22, { move: 1 }), beat(50), beat(24, { move: -1 }), beat(36)),
  lesson('MERGE THE BRANCH', 'S / \u2193 to merge the branch and squash the bug', beat(12, { merge: true }), beat(48)),
  lesson('CLAIM YOUR REWARD', 'Squashed bugs turn into AI credits (AIC)', beat(60)),
  lesson('COLLECT YOUR REWARD', 'Walk through AIC to collect them', beat(35, { move: 1 }), beat(70)),
  lesson('READY TO PLAY', 'Your AIC total is your score.', beat(60)),
];

type Boundary = { game: Simulation; animation?: ReturnType<CharacterAnimation['snapshot']> };
export class TutorialDemo {
  game: Simulation;
  input: Input = idle();
  lesson = 0;
  frame = 0;
  presentIncoming = true;
  readonly prepared = true;
  readonly target = '0:1';
  private readonly incoming: Boundary[] = [];

  constructor(private readonly animation?: CharacterAnimation) {
    const source: EncounterSource = (_seed, chunk) => chunk === 0 ? [
      { id: '0:0', kind: 'shooter', x: 326, phase: .2, period: 3.2 },
      { id: this.target, kind: 'patrol', x: 249, phase: 0, period: 3.6 },
    ] : [];
    this.game = new Simulation(0xf04c, structuredClone(DEFAULTS), source, () => [], () => []);
    this.saveIncoming();
  }

  get script(): typeof LESSONS[number] { return LESSONS[this.lesson]!; }
  get currentBeat(): Beat {
    let remaining = this.frame;
    for (const step of this.script.beats) {
      if (remaining < step.frames) return step;
      remaining -= step.frames;
    }
    return this.script.beats[this.script.beats.length - 1]!;
  }
  get caption(): string { return this.script.description; }
  get duration(): number { return this.script.beats.reduce((sum, step) => sum + step.frames, 0); }
  get elapsed(): number { return this.frame * STEP; }
  get finished(): boolean { return this.frame === this.duration; }

  advance(): boolean {
    if (!this.finished || this.lesson === LESSONS.length - 1) return false;
    this.lesson++; this.frame = 0; this.presentIncoming = true;
    this.saveIncoming();
    return true;
  }

  replay(): void {
    if (this.elapsed < 1) this.lesson = Math.max(0, this.lesson - 1);
    const boundary = this.incoming[this.lesson]!;
    this.game = boundary.game.clone();
    if (boundary.animation) this.animation?.restore(boundary.animation);
    this.frame = 0; this.input = idle(); this.presentIncoming = true;
  }

  private saveIncoming(): void {
    this.incoming[this.lesson] = { game: this.game.clone(), animation: this.animation?.snapshot() };
  }

  setPaused(paused: boolean): void {
    this.game.paused = paused;
    this.game.direction = 0;
  }

  step(visible: readonly string[], reduced = false): void {
    if (this.game.paused || this.finished) return;
    this.animation?.afterDraw();
    this.input = { ...idle(), ...this.currentBeat.input };
    if (this.input.branch) this.input.forkTargets = visible;
    const firstEvent = this.game.events.length;
    this.game.step(this.input, STEP, reduced);
    if (this.game.gameOver || this.game.player.health !== 3) throw new Error('The tutorial demonstration unexpectedly took damage.');
    for (const event of this.game.events.slice(firstEvent)) {
      if (event === 'jump' || event === 'air-jump') this.animation?.jumped();
      if (event === 'land') this.animation?.landed();
    }
    this.animation?.update(STEP, this.game.player.grounded, this.game.player.vy, this.game.axis);
    this.frame++;
    if (this.finished) { this.input = idle(); this.game.axis = 0; this.game.direction = 0; }
  }
}
