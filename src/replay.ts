import { Simulation, STEP } from './simulation';
import type { Input } from './simulation';
import { simulationState } from './simulation-state';
import { boolean, choice, encodeNumbers, fail, integer, list, object, parseBounded, text } from './replay-format';
import { freezeRules, RANKED_RULES as RULES } from './ranked-rules';

const tick = integer();
const stepCommand = object({ op: choice('step'), tick, count: integer(1, RULES.chunkTicks), keys: integer(0, 63) });
const pauseCommand = object({ op: choice('pause'), tick, paused: boolean });
const effectsCommand = object({ op: choice('effects'), tick, reduced: boolean });
const resetCommand = object({ op: choice('reset'), tick });
type Command = ReturnType<typeof stepCommand | typeof pauseCommand | typeof effectsCommand | typeof resetCommand>;
const command = (value: unknown): Command => {
  if (!value || typeof value !== 'object' || !('op' in value)) return fail();
  switch (value.op) {
    case 'step': return stepCommand(value);
    case 'pause': return pauseCommand(value);
    case 'effects': return effectsCommand(value);
    case 'reset': return resetCommand(value);
    default: return fail();
  }
};
const chunk = object({ protocol: choice(1), ruleset: text, sequence: tick, startTick: tick, commands: list(command, RULES.chunkCommands) });
const checkpoint = object({ protocol: choice(1), ruleset: text, sequence: tick, tick, reduced: boolean, simulation: simulationState });

export function inputKeys(input: Input): number {
  if (![0, -1, 1].includes(input.move) || input.forkTargets !== undefined ||
    typeof input.jump !== 'boolean' || typeof input.branch !== 'boolean' || typeof input.merge !== 'boolean' ||
    input.jumpPressed !== undefined && typeof input.jumpPressed !== 'boolean' ||
    input.jumpPressed && !input.jump) throw new Error('Invalid ranked input');
  return (input.move < 0 ? 1 : input.move > 0 ? 2 : 0) | (input.jump ? 4 : 0) | (input.jumpPressed ? 8 : 0) |
    (input.branch ? 16 : 0) | (input.merge ? 32 : 0);
}

function keysInput(keys: number): Input {
  if ((keys & 3) === 3 || (keys & 8) && !(keys & 4)) throw new Error('Invalid ranked input bits');
  return { move: (keys & 3) === 1 ? -1 : (keys & 3) === 2 ? 1 : 0,
    jump: !!(keys & 4), jumpPressed: !!(keys & 8), branch: !!(keys & 16), merge: !!(keys & 32) };
}

export function inspectReplayChunk(source: string) {
  const batch = chunk(parseBounded(source, RULES.chunkBytes));
  if (batch.ruleset !== RULES.id) throw new Error('Replay sequence or ruleset mismatch');
  if (!batch.commands.length) throw new Error('Empty replay chunk');
  let endTick = batch.startTick;
  for (const cmd of batch.commands) {
    if (cmd.tick !== endTick) throw new Error('Replay tick gap');
    if (cmd.op === 'step') { keysInput(cmd.keys); endTick += cmd.count; }
    if (!Number.isSafeInteger(endTick) || endTick - batch.startTick > RULES.chunkTicks) throw new Error('Replay tick budget exceeded');
  }
  return { batch, endTick };
}

export class ReplayRecorder {
  private tick = 0;
  private startTick = 0;
  private sequence = 0;
  private commands: Command[] = [];
  private queue: string[] = [];
  private paused = false;
  private failed = false;

  private assertAvailable(): void {
    if (this.failed) throw new Error('Replay recording is unavailable after queue overflow');
  }

  private flush(): void {
    if (!this.commands.length) return;
    const source = JSON.stringify({ protocol: RULES.protocol, ruleset: RULES.id, sequence: this.sequence,
      startTick: this.startTick, commands: this.commands });
    if (this.queue.length >= RULES.queuedChunks || new TextEncoder().encode(source).length > RULES.chunkBytes) {
      this.failed = true;
      throw new Error('Replay recording capacity exceeded; this run must remain local-only');
    }
    this.queue.push(source); this.commands = []; this.startTick = this.tick; this.sequence++;
  }

  private append(command: Command): void {
    this.assertAvailable();
    if (this.commands.length === RULES.chunkCommands) this.flush();
    this.commands.push(command);
  }

  step(input: Input): void {
    this.assertAvailable();
    if (this.paused) throw new Error('Cannot record a paused simulation step');
    const keys = inputKeys(input), previous = this.commands.at(-1);
    if (previous?.op === 'step' && previous.keys === keys) previous.count++;
    else this.append({ op: 'step', tick: this.tick, count: 1, keys });
    this.tick++;
    if (this.tick - this.startTick === RULES.chunkTicks) this.flush();
  }

  pause(paused: boolean): void { this.append({ op: 'pause', tick: this.tick, paused }); this.paused = paused; }
  resetInput(): void { this.append({ op: 'reset', tick: this.tick }); }
  effects(reduced: boolean): void { this.append({ op: 'effects', tick: this.tick, reduced }); }

  drain(): string[] {
    this.assertAvailable(); this.flush();
    const chunks = this.queue; this.queue = [];
    return chunks;
  }
}

export class RankedReplay {
  simulation: Simulation;
  tick = 0;
  sequence = 0;
  reduced = false;

  constructor(seed: number) {
    integer(0, 0xffffffff)(seed);
    this.simulation = new Simulation(seed, structuredClone(RULES.configuration));
    freezeRules(this.simulation.config);
  }

  encodeCheckpoint(): string {
    const source = encodeNumbers({ protocol: RULES.protocol, ruleset: RULES.id, sequence: this.sequence,
      tick: this.tick, reduced: this.reduced, simulation: this.simulation.checkpoint() });
    if (new TextEncoder().encode(source).length > RULES.checkpointBytes) throw new Error('Authoritative checkpoint capacity exceeded');
    return source;
  }

  // Only for a server-owned, previously verified checkpoint, never a request snapshot.
  static restore(source: string): RankedReplay {
    const state = checkpoint(parseBounded(source, RULES.checkpointBytes, true));
    if (state.ruleset !== RULES.id) throw new Error('Unsupported ranked ruleset');
    const replay = new RankedReplay(state.simulation.seed);
    replay.simulation = Simulation.restoreCheckpoint(state.simulation);
    freezeRules(replay.simulation.config);
    replay.tick = state.tick; replay.sequence = state.sequence; replay.reduced = state.reduced;
    return replay;
  }

  apply(source: string): string {
    const { batch } = inspectReplayChunk(source);
    if (batch.ruleset !== RULES.id || batch.startTick !== this.tick || batch.sequence !== this.sequence) throw new Error('Replay sequence or ruleset mismatch');
    const trial = new RankedReplay(this.simulation.seed);
    trial.simulation = this.simulation.clone();
    freezeRules(trial.simulation.config);
    trial.tick = this.tick; trial.reduced = this.reduced;
    for (const cmd of batch.commands) {
      if (trial.simulation.gameOver) throw new Error('Replay continues after game over');
      if (cmd.op === 'pause') trial.simulation.setPaused(cmd.paused);
      else if (cmd.op === 'reset') trial.simulation.resetInput();
      else if (cmd.op === 'effects') trial.reduced = cmd.reduced;
      else for (let n = 0; n < cmd.count; n++) {
        if (trial.simulation.paused || trial.simulation.gameOver) throw new Error('Replay advances an inactive simulation');
        trial.simulation.events.length = 0;
        trial.simulation.step(keysInput(cmd.keys), STEP, trial.reduced);
        trial.tick++;
      }
    }
    trial.sequence = this.sequence + 1;
    const saved = trial.encodeCheckpoint();
    this.simulation = trial.simulation; this.tick = trial.tick; this.reduced = trial.reduced; this.sequence = trial.sequence;
    return saved;
  }
}
