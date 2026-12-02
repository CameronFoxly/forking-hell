import { boolean, choice, integer, list, nullable, numeric, object, optional, pair, text } from './replay-format';

const id = integer(), ids = list(text), branchIds = list(id);
const stamp = (value: unknown): number => value === -Infinity ? value : numeric(value);
const end = (value: unknown): number => value === Infinity ? value : numeric(value);
const vector = object({ x: numeric, y: numeric });
const hazard = object({
  id: text, kind: choice('patrol', 'jumper', 'spinner', 'shooter', 'gate'), x: numeric, phase: numeric,
  period: numeric, motionSeed: optional(id),
});
const coin = object({
  id: text, originId: text, branchId: id, kind: choice('drop', 'path'), phase: numeric,
  x: numeric, y: numeric, vx: numeric, vy: numeric, bornAt: numeric, collected: boolean,
  magnetAt: optional(numeric), attraction: optional(object({ y: numeric, speed: numeric })),
  pickupAt: optional(object({ worldTime: numeric, actionTime: numeric })),
});
const collectible = object({ id: text, kind: choice('heart', 'copilot'), x: numeric, y: numeric });
const shot = object({
  id: text, branchId: id, sourceId: text, birth: numeric, x: numeric, y: numeric, vx: numeric, vy: numeric,
  retired: optional(boolean), aimRevision: optional(id),
});

// Ordered reference lists preserve collision order and the coin physics round-robin.
// Caches and consumed audio events are deliberately not authoritative.
export const simulationState = object({
  version: choice(1), seed: integer(0, 0xffffffff),
  camera: object({ zoom: numeric, centerX: numeric, centerY: numeric, lookAhead: numeric }),
  player: object({ x: numeric, y: numeric, vy: numeric, grounded: boolean, health: integer(0, 3), invulnerable: numeric, facing: choice(-1, 1) }),
  branches: list(object({ id, forkX: numeric, forkBase: numeric, covered: ids, staged: ids, converted: ids }), 9),
  coins: list(coin), shots: list(shot),
  coinFlights: list(object({ id: text, originId: text, x: numeric, y: numeric, startedAt: numeric, age: numeric, duration: numeric,
    reduced: boolean, phase: numeric, rotationTime: numeric }), 16),
  coinImpacts: list(object({ id: text, at: numeric }), 6),
  awarded: ids, mergeCommits: list(pair(id, list(pair(text, numeric)))),
  bursts: list(object({ x: numeric, branchId: id, age: numeric, worldY: optional(numeric), kind: choice('stage', 'merge', 'coin', 'hit', 'fork', 'heal') })),
  jumpParticles: list(object({ id, kind: choice('first', 'second', 'trail'), x: numeric, y: numeric, vx: numeric, vy: numeric, bornAt: numeric, life: numeric, size: numeric }), 128),
  time: numeric, realTime: numeric, maxX: numeric, direction: integer(-1, 1), axis: integer(-1, 1), coinCount: id,
  transition: nullable(object({ kind: choice('branch', 'merge'), age: numeric, from: id })),
  paused: boolean, gameOver: boolean,
  tutorial: object({ moved: boolean, jumped: boolean, branched: boolean, staged: boolean, merged: boolean, collected: boolean }),
  nextBranch: id, held: object({ jump: boolean, branch: boolean, merge: boolean }),
  firstConvertedDepth: list(pair(text, id)),
  shotBuckets: list(pair(text, ids)), branchShots: list(pair(id, ids)), sourceShots: list(pair(text, ids)),
  orphanedShots: ids, detachedShots: ids,
  turretAims: list(pair(text, object({ time: numeric, aim: vector,
    samples: list(object({ x: numeric, y: numeric, time: numeric }), 256), firedAt: nullable(numeric), revision: id,
    changedGeometry: boolean, settling: boolean }))),
  nextAimRevision: id,
  coinBuckets: list(pair(integer(-Number.MAX_SAFE_INTEGER), ids)), coinCells: list(pair(text, ids)),
  coinPhysicsCount: id, coinPairChecks: id, branchCoins: list(pair(id, ids)),
  coinOrigins: list(pair(text, list(pair(id, text)))), claimedCoinOrigins: ids,
  departingSwitchBodies: list(pair(text, object({ branchId: id, hazard }))),
  pendingCoinPickups: ids, pathCoinChunks: list(pair(id, branchIds)),
  nextCoinCopy: id, nextCoinLaunch: numeric, mergeCombo: id, mergeWait: numeric,
  comboFlourished: boolean, mergeBlocked: boolean,
  jumpFlight: nullable(object({ height: numeric, liftVelocity: numeric, age: numeric, rise: numeric, holdWindow: numeric, released: boolean })),
  shakeAt: stamp, branchLimitAt: stamp, pushVelocity: numeric, airJumpReady: boolean, nextJumpParticle: id, trailCarry: numeric,
  worldCollectibles: list(collectible), claimedCollectibles: ids, spawnedHearts: ids,
  copilotUntil: stamp, copilotStarted: stamp, damageImmunity: list(pair(numeric, end), 2), magnetActive: boolean,
});
export type SimulationState = ReturnType<typeof simulationState>;
