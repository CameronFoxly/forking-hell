import { Simulation, STEP } from '../src/simulation';
import type { Input } from '../src/simulation';
import { ReplayRecorder } from '../src/replay';
import { encodeNumbers } from '../src/replay-format';

export function replayFixture(seed: number, requestedTicks: number, mode: 'travel' | 'forks' | 'endurance' | 'journey' | 'frontier' = 'travel',
  observe?: (game: Simulation, tick: number) => void, checkpointEvery = 200) {
  const game = new Simulation(seed), recorder = new ReplayRecorder(), chunks: string[] = [];
  let reduced = false, ticks = 0, maxDepth = 0, maxCovered = 0, maxShots = 0, maxFlights = 0, merges = 0, rewound = false, powered = false;
  let planned: Input = { move: 1, jump: false, branch: false, merge: false };
  for (; ticks < requestedTicks && !game.gameOver; ticks++) {
    if (ticks % 137 === 11) {
      recorder.pause(true); game.setPaused(true);
      recorder.resetInput(); game.resetInput();
      recorder.pause(false); game.setPaused(false);
    }
    if (ticks % 211 === 17) { reduced = !reduced; recorder.effects(reduced); }
    const opening = mode !== 'travel' && ticks < 320, stride = mode === 'endurance' ? 55 : 120;
    const phase = Math.max(0, ticks - 320) % 960;
    let input: Input = {
      move: opening ? 0 : mode === 'travel' ? 1 : phase < stride ? 1 : phase < stride * 2 ? -1 : 0,
      jump: !opening && ticks % 91 < 31, jumpPressed: !opening && ticks % 91 === 0,
      branch: opening ? !game.transition && ticks % 2 === 0 : mode !== 'travel' && phase >= 600 && ticks % 2 === 0,
      merge: !opening && mode !== 'travel' && phase >= stride * 2 && phase < 600,
    };
    if (mode === 'journey' || mode === 'frontier') {
      if (ticks % 30 === 0) planned = journeyInput(game, ticks, reduced, mode === 'frontier');
      input = pulse(planned, ticks, game);
    }
    recorder.step(input); game.step(input, STEP, reduced);
    observe?.(game, ticks);
    maxDepth = Math.max(maxDepth, game.depth);
    maxCovered = Math.max(maxCovered, ...game.branches.map(branch => branch.covered.size));
    maxShots = Math.max(maxShots, game.shots.size); maxFlights = Math.max(maxFlights, game.coinFlights.length);
    merges += game.events.filter(event => event === 'merge').length;
    powered ||= game.copilotActive; rewound ||= game.direction < 0;
    game.events.length = 0;
    if ((ticks + 1) % checkpointEvery === 0) chunks.push(...recorder.drain());
  }

  function pulse(input: Input, tick: number, game: Simulation): Input {
    return { ...input, jumpPressed: input.jump && tick % 45 === 0, branch: input.branch && tick % 2 === 0 && game.depth < 8 };
  }

  // Test-only lookahead chooses legal controls; it never edits the recorded world.
  function journeyInput(game: Simulation, tick: number, reduced: boolean, forwardOnly: boolean): Input {
    const choices: Input[] = [
      { move: 1, jump: false, branch: false, merge: false },
      { move: 1, jump: true, branch: false, merge: false },
      { move: 1, jump: false, branch: true, merge: false },
      { move: 1, jump: true, branch: true, merge: false },
      { move: 1, jump: true, branch: false, merge: true },
      ...(forwardOnly ? [{ move: 1, jump: false, branch: false, merge: true }] : [
        { move: -1, jump: true, branch: false, merge: false },
        { move: 0, jump: true, branch: false, merge: false },
      ]),
    ];
    let best = choices[0]!, bestScore = -Infinity;
    for (const input of choices) {
      const projection = game.clone();
      for (let future = 0; future < 90 && !projection.gameOver; future++) {
        projection.step(pulse(input, tick + future, projection), STEP, reduced);
        projection.events.length = 0;
      }
      const score = (projection.gameOver ? -1e9 : projection.player.health * 100000) +
        (projection.copilotActive ? 5000 : 0) + projection.maxX + projection.player.x * .2 - projection.depth;
      if (score > bestScore) { best = input; bestScore = score; }
    }
    return best;
  }
  chunks.push(...recorder.drain());
  return { seed, chunks, final: encodeNumbers(game.checkpoint()),
    stats: { ticks, maxDepth, maxCovered, maxShots, maxFlights, merges, rewound, powered, health: game.player.health,
      score: game.coinCount, gameOver: game.gameOver, distance: game.maxX - 64 } };
}
