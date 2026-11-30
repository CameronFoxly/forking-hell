import { Simulation, STEP } from './simulation';
import type { EncounterSource, Input } from './simulation';
import { DEFAULTS } from './tuning';

const idle = (): Input => ({ move: 0, jump: false, branch: false, merge: false });
type Beat = { frames: number; caption: string; input?: Partial<Input> };
const beat = (frames: number, caption: string, input?: Partial<Input>): Beat => ({ frames, caption, input });
export const LESSONS = [
  {
    title: 'MOVE THROUGH TIME',
    description: 'A / D or Left / Right moves. Right advances world time; stopping freezes it; left reverses it. Space jumps, even when world time is held.',
    beats: [
      beat(30, 'A / D OR LEFT / RIGHT MOVE. SPACE JUMPS.'),
      beat(39, 'D / RIGHT: MOVE AND ADVANCE WORLD TIME.', { move: 1 }),
      beat(54, 'RELEASE: THE SAME SHOT FREEZES IN PLACE.'),
      beat(18, 'A / LEFT: MOVE BACK. THE SHOT REWINDS.', { move: -1 }),
      beat(36, 'STOP AGAIN. JUMP GRAVITY NEVER REWINDS.'),
      beat(24, 'RIGHT: BRING THE SHOT CLOSER.', { move: 1 }),
      beat(42, 'SPACE + RIGHT: JUMP OVER THE SHOT.', { move: 1, jump: true }),
      beat(60, 'SAFE LANDING. YOUR MOVEMENT CONTROLS TIME.'),
    ],
  },
  {
    title: 'FORK A NEW PATH',
    description: 'W or Up creates a fork above you. Enemies visible when you fork become commit switches on the new top path. New enemies need a new fork.',
    beats: [
      beat(42, 'W / UP CREATES A FORK, NOT A JUMP.'),
      beat(12, 'W / UP: FORK ABOVE VISIBLE ENEMIES.', { branch: true }),
      beat(126, 'THE VISIBLE CRAWLER NOW HAS A COMMIT SWITCH.'),
    ],
  },
  {
    title: 'STAGE THE COMMIT',
    description: 'Walk onto the violet commit switch to stage it. The cyan switch and link mark its matching enemy below. Staging alone does not destroy that enemy.',
    beats: [
      beat(36, 'THE VIOLET SWITCH MOVES WITH ITS CRAWLER.'),
      beat(78, 'D / RIGHT: WALK ONTO THE COMMIT SWITCH.', { move: 1 }),
      beat(108, 'STAGED! CYAN LINKS IDENTIFY THE ENEMY BELOW.'),
    ],
  },
  {
    title: 'MERGE THE BRANCH',
    description: 'S or Down merges one fork into its parent. The staged enemy turns into coins when the branch lands. Unstaged enemies stay dangerous.',
    beats: [
      beat(42, 'S / DOWN MERGES ONE FORK INTO ITS PARENT.'),
      beat(12, 'S / DOWN: MERGE THE STAGED COMMIT.', { merge: true }),
      beat(132, 'ON LANDING, THE STAGED ENEMY BECOMES COINS.'),
    ],
  },
  {
    title: 'COLLECT YOUR REWARD',
    description: 'Coins are your goal. Walk through path coins or enemy drops to send them to the counter. Forks show copies of the same coin: collecting any copy claims it once, and merging reunites uncollected copies. Moving left never undoes a pickup.',
    beats: [
      beat(36, 'WALK THROUGH COINS TO PICK THEM UP.'),
      beat(78, 'D / RIGHT: SEND COINS TO THE COUNTER.', { move: 1 }),
      beat(30, 'A / LEFT: REWIND, BUT KEEP YOUR COINS.', { move: -1 }),
      beat(96, 'REWARDS STAY COLLECTED. YOU ARE READY TO PLAY.'),
    ],
  },
] as const;

export class TutorialDemo {
  game!: Simulation;
  input: Input = idle();
  lesson = 0;
  frame = 0;
  prepared = false;
  readonly target = '0:0';

  constructor() { this.reset(); }

  get script(): typeof LESSONS[number] { return LESSONS[this.lesson]!; }
  get currentBeat(): Beat {
    let remaining = this.frame;
    for (const step of this.script.beats) {
      if (remaining < step.frames) return step;
      remaining -= step.frames;
    }
    return this.script.beats[this.script.beats.length - 1]!;
  }
  get caption(): string { return this.currentBeat.caption; }
  get duration(): number { return this.script.beats.reduce((sum, step) => sum + step.frames, 0); }
  get elapsed(): number { return this.frame * STEP; }
  get finished(): boolean { return this.frame === this.duration; }

  advance(): boolean {
    if (this.lesson === LESSONS.length - 1) return false;
    this.lesson++; this.reset();
    return true;
  }

  replay(): void {
    if (this.elapsed < 1) this.lesson = Math.max(0, this.lesson - 1);
    this.reset();
  }

  setPaused(paused: boolean): void {
    // Freeze the recorded hold too; clearing it would synthesize another
    // jump/fork press when a paused beat resumes.
    this.game.paused = paused;
    this.game.direction = 0;
  }

  private reset(): void {
    const movement = this.lesson === 0;
    const source: EncounterSource = (_seed, chunk) => chunk === 0 ? [{
      id: this.target, kind: movement ? 'shooter' : 'patrol',
      x: movement ? 326 : 232, phase: movement ? .2 : 0,
      period: movement ? 3.2 : 3.6,
    }] : [];
    this.game = new Simulation(0xf04c, structuredClone(DEFAULTS), source, () => []);
    if (this.lesson > 0) this.game.player.x = this.game.maxX = 128;
    this.frame = 0; this.input = idle(); this.prepared = this.lesson < 2;
  }

  private prepare(visible: readonly string[], reduced: boolean): void {
    // Preconditions use real input/contact/merge steps, with coverage from the
    // displayed frame. No staged flags, rewards or projectile records are faked.
    const step = (input: Partial<Input> = {}): void => this.game.step({ ...idle(), ...input }, STEP, reduced);
    const until = (done: () => boolean, input: Partial<Input> = {}): void => {
      for (let n = 0; n < 180 && !done(); n++) step(input);
      if (!done()) throw new Error('Tutorial setup could not reach its next lesson.');
    };
    step({ branch: true, forkTargets: visible });
    until(() => !this.game.transition);
    if (this.lesson >= 3) {
      until(() => this.game.top.staged.has(this.target), { move: 1 });
      until(() => this.game.player.x <= 160, { move: -1 });
    }
    if (this.lesson === 4) {
      step({ merge: true }); until(() => !this.game.transition);
    }
    this.game.events.length = 0;
    this.prepared = true;
  }

  step(visible: readonly string[], reduced = false): void {
    if (this.game.paused || this.finished) return;
    if (!this.prepared) {
      if (visible.includes(this.target)) this.prepare(visible, reduced);
      return;
    }
    this.input = { ...idle(), ...this.currentBeat.input };
    if (this.input.branch) this.input.forkTargets = visible;
    this.game.step(this.input, STEP, reduced);
    if (this.game.gameOver) throw new Error('The tutorial demonstration unexpectedly ended.');
    this.frame++;
    if (this.finished) { this.input = idle(); this.game.axis = 0; this.game.direction = 0; }
  }
}
