import { DEFAULTS } from './tuning';
import type { Tuning } from './tuning';
import { CameraRig, openingMapStart } from './camera';
import { forkTargets } from './visibility';
import type { SimulationState } from './simulation-state';
import { sin, cos, hypot, exp, pow } from './deterministic-math';
import { COIN_FLIGHT_TIME, COIN_LAUNCH_INTERVAL, MAX_COIN_FLIGHTS } from './coin-flight';
import type { CoinFlight } from './coin-flight';
import { aimDelta, recordAim, sampleAim, trackAim, TURRET, turretAim, turretMuzzle } from './turret';
import type { TurretTrack, Vector } from './turret';
import { COPILOT_ART, copilotPose } from './copilot-pickup';
import { COIN_ART, COIN_REST_HEIGHT } from './coin-appearance';

export const STEP = 1 / 60;
export const UNIT = 24;
export const LANE = 58;
export const MAX_BRANCHES = 8;
export const BRANCH_LIMIT_MESSAGE = '8 branch limit';
const BRANCH_LIMIT_NOTICE_TIME = 1.2;
export const SPEED = DEFAULTS.character.speed;
export const GRAVITY = DEFAULTS.physics.gravity;
export const JUMP_HEIGHT = DEFAULTS.physics.jumpHeight;
export const PLAYER_WIDTH = 26;
export const PLAYER_HEIGHT = 27;
export const PLAYER_HURT_WIDTH = 20;
export const PLAYER_HURT_HEIGHT = 21;
export const MAX_HEALTH = 3;
export const COPILOT_DURATION = 5;
export const COPILOT_DAMAGE_GRACE = .25;
const JUMPER_JIGGLE = 4;
const HIT_PUSH_SPEED = 288;
const HIT_PUSH_DECAY = 2400;
export const CHUNK = 480;
export const SHOT_LIFE = 2.8;
export const SHOT_SPEED = DEFAULTS.enemies.shotSpeed;
export const ATTACK_RANGE = SHOT_LIFE * SHOT_SPEED + 30;

export type HazardKind = 'patrol' | 'jumper' | 'spinner' | 'shooter' | 'gate';
export type Input = { move: number; jump: boolean; jumpPressed?: boolean; branch: boolean; merge: boolean; forkTargets?: readonly string[] };
export type Encounter = { id: string; kind: HazardKind; x: number; phase: number; period: number; motionSeed?: number };
export type EncounterSource = typeof encounters;
export type PathCoinSource = typeof pathCoins;
export type PathCoin = { id: string; x: number; y: number; phase: number };
export type Branch = {
  id: number;
  forkX: number;
  forkBase: number;
  readonly covered: ReadonlySet<string>;
  staged: Set<string>;
  converted: Set<string>;
};
export type Shot = { id: string; branchId: number; sourceId: string; birth: number; x: number; y: number; vx: number; vy: number; retired?: boolean; aimRevision?: number };
export type Coin = {
  id: string; readonly originId: string; branchId: number; kind: 'drop' | 'path'; phase: number;
  x: number; y: number; vx: number; vy: number; bornAt: number; collected: boolean;
  magnetAt?: number;
  attraction?: { y: number; speed: number };
  pickupAt?: { worldTime: number; actionTime: number };
};
export type Collectible = { id: string; kind: 'copilot' | 'heart'; x: number; y: number };
export type CollectibleSource = typeof collectibles;
export type Burst = { x: number; branchId: number; age: number; worldY?: number; kind: 'stage' | 'merge' | 'coin' | 'hit' | 'fork' | 'heal' };
export type JumpParticleKind = 'first' | 'second' | 'trail';
export type JumpParticle = { id: number; kind: JumpParticleKind; x: number; y: number; vx: number; vy: number; bornAt: number; life: number; size: number };
export const MAX_JUMP_PARTICLES = 128;
export type Transition = { kind: 'branch' | 'merge'; age: number; from: number };
export type GameEvent = 'jump' | 'air-jump' | 'land' | 'branch' | 'branch-limit' | 'stage' | 'merge-start' | 'merge' | 'destroy' | 'combo' | 'pickup' | 'coin' | 'heal' | 'copilot' | 'hit' | 'over';
export type Player = { x: number; y: number; vy: number; grounded: boolean; health: number; invulnerable: number; facing: -1 | 1 };

const EMPTY_INPUT: Input = { move: 0, jump: false, branch: false, merge: false };

function hash(seed: number, index: number): number {
  let n = (seed ^ Math.imul(index + 1, 0x45d9f3b)) >>> 0;
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return (n ^ (n >>> 16)) >>> 0;
}

const SHOT_JITTER = .12;
export function firingPeriod(hazard: Encounter): number {
  return Math.max(hazard.period, TURRET.chargeTime / (1 - 2 * SHOT_JITTER));
}

export function firingTime(hazard: Encounter, seed: number, branchId: number, cycle: number): number {
  let source = hash(seed, branchId);
  for (const character of hazard.id) source = hash(source, character.charCodeAt(0));
  const period = firingPeriod(hazard);
  const spread = cycle === 0 ? Math.min(period * SHOT_JITTER, Math.abs(hazard.phase) * .25) : period * SHOT_JITTER;
  return hazard.phase + cycle * period + (hash(source, cycle) / 0xffffffff * 2 - 1) * spread;
}

export function firingWindow(hazard: Encounter, seed: number, branchId: number, time: number): { cycle: number; birth: number; charge: number } {
  let cycle = Math.floor((time - hazard.phase) / firingPeriod(hazard));
  while (firingTime(hazard, seed, branchId, cycle) > time) cycle--;
  while (firingTime(hazard, seed, branchId, cycle + 1) <= time) cycle++;
  const previous = firingTime(hazard, seed, branchId, cycle);
  const birth = firingTime(hazard, seed, branchId, cycle + 1);
  const start = Math.max(previous, birth - TURRET.chargeTime);
  return { cycle: cycle + 1, birth, charge: Math.max(0, Math.min(1, (time - start) / TURRET.chargeTime)) };
}

export function encounters(seed: number, chunk: number, settings = DEFAULTS.enemies, jumpers = DEFAULTS.jumpers): Encounter[] {
  if (chunk < 0) return [];
  if (chunk === 0) return [
    { id: '0:0', kind: 'patrol', x: 232, phase: 0, period: 3.6 },
    { id: '0:1', kind: 'shooter', x: 298 + settings.patrolRange, phase: .6 / settings.firingRate, period: 3.2 / settings.firingRate },
  ];
  const random = (offset: number): number => hash(seed, chunk * 101 + offset) / 0x100000000;
  const progress = 1 - exp(-chunk / 14);
  const expectedCount = 2.6 + 2.3 * progress;
  const count = Math.floor(expectedCount) + Number(random(70) < expectedCount % 1);
  const shooterShare = .05 + .28 * progress;
  const make = (i: number, kind: HazardKind): Encounter => {
    const n = hash(seed, chunk * 11 + i);
    return {
      id: `${chunk}:${i}`,
      kind,
      x: 0,
      motionSeed: n,
      phase: kind === 'shooter' ? (.45 + ((n >>> 12) % 40) / 100) / settings.firingRate : ((n >>> 12) % 628) / 100,
      period: (Math.max(1.35, 3.4 - chunk * 0.035) + ((n >>> 20) % 4) * 0.12) * (kind === 'jumper' ? 1.8 : 1) / (kind === 'shooter' ? settings.firingRate : 1),
    };
  };
  const result = Array.from({ length: count }, (_, i) => make(i,
    i % 3 === 2 || i === count - 1 || random(10 + i) < shooterShare ? 'shooter' : random(30 + i) < .3 ? 'jumper' : 'patrol'));
  const radius = (hazard: Encounter): number => hazardRadius(hazard, settings, jumpers);
  const margin = (hazard: Encounter): number => Math.ceil(radius(hazard) + 20);
  const gaps = (): number[] => result.slice(1).map((hazard, i) => Math.ceil(radius(result[i]!) + radius(hazard) + 40));
  // Every third slot and every chunk's last slot is ranged. Truncation keeps
  // that terminal shooter, so seams cannot introduce three non-shooters.
  while (result.length > 1 && margin(result[0]!) + margin(result.at(-1)!) + gaps().reduce((a, b) => a + b, 0) > CHUNK) {
    result.pop();
    result[result.length - 1] = make(result.length - 1, 'shooter');
  }
  const left = margin(result[0]!);
  if (result.length === 1) {
    result[0]!.x = chunk * CHUNK + 160 + Math.floor(random(71) * 161);
    return result;
  }
  const spacing = gaps();
  const right = margin(result.at(-1)!);
  const spare = CHUNK - left - right - spacing.reduce((a, b) => a + b, 0);
  // Distribute space to both chunk edges as well as internal gaps. Edge caps
  // keep consecutive chunks within 640 pixels without consulting neighbors.
  const weights = Array.from({ length: result.length + 1 }, (_, i) => .2 + random(80 + i) ** 2 * 3);
  const caps = weights.map((_, i) => i === 0 ? 320 - left : i === weights.length - 1 ? 320 - right : Infinity);
  const extras = weights.map(() => 0);
  let active = weights.map((_, i) => i), remaining = spare;
  while (active.length) {
    const total = active.reduce((sum, i) => sum + weights[i]!, 0);
    const capped = active.filter(i => remaining * weights[i]! / total > caps[i]!);
    if (!capped.length) {
      for (const i of active) extras[i] = Math.floor(remaining * weights[i]! / total);
      break;
    }
    for (const i of capped) { extras[i] = caps[i]!; remaining -= caps[i]!; }
    active = active.filter(i => !capped.includes(i));
  }
  extras[1]! += spare - extras.reduce((a, b) => a + b, 0);
  result[0]!.x = chunk * CHUNK + left + extras[0]!;
  for (let i = 1; i < result.length; i++) {
    result[i]!.x = result[i - 1]!.x + spacing[i - 1]! + extras[i]!;
  }
  return result;
}

export function hazardRadius(hazard: Encounter, settings = DEFAULTS.enemies, jumpers = DEFAULTS.jumpers): number {
  return 13 + (hazard.kind === 'patrol' ? settings.patrolRange : hazard.kind === 'jumper' ? jumpers.distance + JUMPER_JIGGLE : 0);
}

export function pathCoins(seed: number, chunk: number, settings = DEFAULTS.enemies, jumpers = DEFAULTS.jumpers, source: EncounterSource = encounters): PathCoin[] {
  if (chunk < 0) return [];
  const end = (chunk + 1) * CHUNK - 24;
  let left = chunk === 0 ? 96 : chunk * CHUNK + 24;
  const gaps: { left: number; right: number }[] = [];
  for (const hazard of source(seed, chunk, settings, jumpers)) {
    const radius = hazardRadius(hazard, settings, jumpers) + 18;
    if (hazard.x - radius >= left) gaps.push({ left, right: hazard.x - radius });
    left = Math.max(left, hazard.x + radius);
  }
  if (end >= left) gaps.push({ left, right: end });
  const result: PathCoin[] = [];
  for (const [index, gap] of gaps.entries()) {
    const n = hash(seed ^ 0xc01, chunk * 131 + index);
    if (index > 0 && n % 5 === 0) continue;
    const count = gap.right - gap.left > 90 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const phase = ((n >>> (i * 4)) % 628) / 100;
      const offset = (.2 + ((n >>> 8) % 61) / 100) / count + i / count;
      result.push({
        id: `path:${chunk}:${index}:${i}`,
        x: Math.round(chunk === 0 && index === 0 && i === 0 ? Math.min(gap.right, 116 + n % 17) : gap.left + (gap.right - gap.left) * offset),
        y: 13,
        phase,
      });
    }
  }
  return result;
}

export function collectibles(seed: number, cell: number, screenWidth: number, config: Tuning, source: EncounterSource = encounters): Collectible[] {
  if (cell < 0) return [];
  // Gap-wide jitter windows every two gaps keep even adjacent edges separated.
  const gap = screenWidth * 2, left = CHUNK + cell * gap * 2, right = left + gap;
  const clearance = (COPILOT_ART.width + COIN_ART.width) / 2 + 2;
  const padding = Math.max(config.enemies.patrolRange, config.jumpers.distance + JUMPER_JIGGLE) + 31 + clearance;
  const coins: PathCoin[] = [], hazards: Encounter[] = [];
  for (let chunk = Math.max(0, Math.floor((left - padding) / CHUNK)); chunk <= Math.floor((right + padding) / CHUNK); chunk++) {
    coins.push(...pathCoins(seed, chunk, config.enemies, config.jumpers, source));
    hazards.push(...source(seed, chunk, config.enemies, config.jumpers));
  }
  const candidates = coins.filter(coin => coin.x >= left && coin.x <= right).map(coin => coin.x);
  const spaces = [...new Set(candidates.flatMap(x => [x - clearance, x + clearance]))].filter(x =>
    x >= left && x <= right && coins.every(coin => Math.abs(x - coin.x) >= clearance) &&
    hazards.every(hazard => Math.abs(x - hazard.x) >= hazardRadius(hazard, config.enemies, config.jumpers) + 18));
  if (!spaces.length) return [];
  const x = spaces[hash(seed ^ 0xc091107, cell) % spaces.length]!;
  const result: Collectible[] = [{ id: `copilot:${cell}`, kind: 'copilot', x, y: Math.round(PLAYER_HEIGHT / 2) }];
  const hearts = candidates.filter(position => Math.abs(position - x) >= 32);
  if (hearts.length) result.push({ id: `heart:${cell}`, kind: 'heart',
    x: hearts[hash(seed ^ 0x4ea17, cell) % hearts.length]!, y: 30 });
  return result;
}

export function jumperTiming(hazard: Encounter, settings = DEFAULTS.jumpers): { flight: number; total: number } {
  const flight = Math.max(.45, hazard.period / 5);
  return { flight, total: settings.jiggleDuration + flight + .16 };
}

export function hazardPose(hazard: Encounter, time: number, settings = DEFAULTS.enemies, jumpers = DEFAULTS.jumpers): {
  x: number; y: number; angle: number; active: boolean; frame?: 'idle' | 'ready' | 'air'; spriteFrame?: number; facing?: -1 | 1;
} {
  const speed = hazard.kind === 'patrol' ? settings.patrolSpeed : hazard.kind === 'spinner' ? settings.spinSpeed : hazard.kind === 'gate' ? settings.gateSpeed : 1;
  const phase = time * speed * (Math.PI * 2 / hazard.period) + hazard.phase;
  if (hazard.kind === 'jumper') {
    const timing = jumperTiming(hazard, jumpers);
    const clock = time / timing.total + hazard.phase / (2 * Math.PI);
    const hop = Math.floor(clock + 1e-10), age = Math.max(0, (clock - hop) * timing.total);
    const flightAge = age - jumpers.jiggleDuration, descentAge = flightAge - timing.flight / 2;
    const dwell = .033;
    const spriteFrame = age + 1e-9 < jumpers.jiggleDuration ? 1 :
      descentAge < -1e-9 ? Math.min(4, 2 + Math.floor((flightAge + 1e-9) / dwell)) :
      descentAge + 1e-9 < 3 * dwell ? 5 + Math.floor((descentAge + 1e-9) / dwell) :
      descentAge + 1e-9 < 3 * dwell + .2 ? 6 : 0;
    // Choose a seeded side at the center; edge hops reflect back into the
    // clearance envelope. Each pair ends at center, so arbitrary-time lookup
    // is bounded and reversing never needs history or a random-number stream.
    const side = hash(hazard.motionSeed ?? Math.round(hazard.phase * 1e6), Math.floor(hop / 2)) & 1 ? 1 : -1;
    const returning = ((hop % 2) + 2) % 2 === 1;
    const start = returning ? side * jumpers.distance : 0, end = returning ? 0 : side * jumpers.distance;
    const facing = returning ? (side === 1 ? -1 : 1) : side;
    if (age < jumpers.jiggleDuration) {
      const t = age / jumpers.jiggleDuration;
      return { x: hazard.x + start + JUMPER_JIGGLE * sin(t * Math.PI * 6) * sin(t * Math.PI), y: 0, angle: phase, active: true, frame: 'ready', spriteFrame, facing };
    }
    if (age < jumpers.jiggleDuration + timing.flight) {
      const t = (age - jumpers.jiggleDuration) / timing.flight;
      return { x: hazard.x + start + (end - start) * t, y: 4 * jumpers.height * t * (1 - t), angle: phase, active: true, frame: 'air', spriteFrame, facing };
    }
    return { x: hazard.x + end, y: 0, angle: phase, active: true, frame: 'idle', spriteFrame, facing };
  }
  return {
    x: hazard.x + (hazard.kind === 'patrol' ? sin(phase) * settings.patrolRange : 0),
    y: hazard.kind === 'spinner' ? settings.spinnerHeight + sin(phase * 0.5) * settings.spinnerBob : 0,
    angle: phase,
    active: hazard.kind !== 'gate' || sin(phase) > -0.35,
  };
}

export function shotPosition(shot: Shot, time: number, life = DEFAULTS.enemies.shotLife): { x: number; y: number } | null {
  const age = time - shot.birth;
  return time >= shot.birth && time < shot.birth + life ? { x: shot.x + shot.vx * age, y: shot.y + shot.vy * age } : null;
}

export function sweptHit(ax: number, ay: number, bx: number, by: number, halfWidth: number, halfHeight: number): boolean {
  return sweptContact(ax, ay, bx, by, halfWidth, halfHeight) !== null;
}

function sweptContact(ax: number, ay: number, bx: number, by: number, halfWidth: number, halfHeight: number): number | null {
  let near = 0;
  let far = 1;
  for (const [a, b, radius] of [[ax, bx, halfWidth], [ay, by, halfHeight]]) {
    if (a === undefined || b === undefined || radius === undefined) continue;
    const delta = b - a;
    if (Math.abs(delta) < 1e-10) {
      if (Math.abs(a) > radius) return null;
    } else {
      const t1 = (-radius - a) / delta;
      const t2 = (radius - a) / delta;
      near = Math.max(near, Math.min(t1, t2));
      far = Math.min(far, Math.max(t1, t2));
      if (near > far) return null;
    }
  }
  return near;
}

export class Simulation {
  readonly seed: number;
  readonly camera = new CameraRig();
  readonly mapStart: number;
  player: Player = { x: 64, y: 0, vy: 0, grounded: true, health: MAX_HEALTH, invulnerable: 0, facing: 1 };
  branches: Branch[] = [{ id: 0, forkX: 0, forkBase: 0, covered: new Set(), staged: new Set(), converted: new Set() }];
  readonly coins = new Map<string, Coin>();
  readonly coinFlights: CoinFlight[] = [];
  readonly coinImpacts: { id: string; at: number }[] = [];
  readonly shots = new Map<string, Shot>();
  readonly awarded = new Set<string>();
  readonly mergeCommits = new Map<number, Map<string, number>>();
  readonly bursts: Burst[] = [];
  readonly jumpParticles: JumpParticle[] = [];
  readonly events: GameEvent[] = [];
  readonly chunks = new Map<number, Encounter[]>();
  time = 0;
  realTime = 0;
  maxX = 64;
  direction = 0;
  axis = 0;
  coinCount = 0;
  transition: Transition | null = null;
  paused = false;
  gameOver = false;
  tutorial = { moved: false, jumped: false, branched: false, staged: false, merged: false, collected: false };
  private nextBranch = 1;
  private held = { jump: false, branch: false, merge: false };
  private readonly firstConvertedDepth = new Map<string, number>();
  private readonly shotBuckets = new Map<string, Set<Shot>>();
  private readonly branchShots = new Map<number, Set<Shot>>();
  private readonly sourceShots = new Map<string, Set<Shot>>();
  private readonly orphanedShots = new Set<Shot>();
  private readonly detachedShots = new Set<Shot>();
  private readonly turretAims = new Map<string, TurretTrack>();
  private nextAimRevision = 1;
  private readonly coinBuckets = new Map<number, Set<Coin>>();
  private readonly coinCells = new Map<string, Set<Coin>>();
  coinPhysicsCount = 0;
  coinPairChecks = 0;
  private readonly branchCoins = new Map<number, Set<Coin>>();
  private readonly coinOrigins = new Map<string, Map<number, Coin>>();
  private readonly claimedCoinOrigins = new Set<string>();
  private readonly departingSwitchBodies = new Map<string, { branchId: number; hazard: Encounter }>();
  private readonly pendingCoinPickups = new Set<Coin>();
  private readonly pathCoinChunks = new Map<number, Set<number>>([[0, new Set()]]);
  private nextCoinCopy = 0;
  private nextCoinLaunch = 0;
  mergeCombo = 0;
  private mergeWait = 0;
  private comboFlourished = false;
  private mergeBlocked = false;
  private jumpFlight: { height: number; liftVelocity: number; age: number; rise: number; holdWindow: number; released: boolean } | null = null;
  private shakeAt = -Infinity;
  private branchLimitAt = -Infinity;
  private pushVelocity = 0;
  private airJumpReady = true;
  private nextJumpParticle = 0;
  private trailCarry = 0;
  readonly openingScreenWidth: number;
  private readonly collectibleConfig: Tuning;
  private readonly collectibleCells = new Map<number, Collectible[]>();
  private readonly worldCollectibles = new Map<string, Collectible>();
  private readonly claimedCollectibles = new Set<string>();
  private readonly spawnedHearts = new Set<string>();
  private copilotUntil = -Infinity;
  private copilotStarted = -Infinity;
  private readonly damageImmunity: [number, number][] = [];
  private magnetActive = false;

  constructor(
    seed = 0xf04c, public config: Tuning = structuredClone(DEFAULTS),
    private readonly encounterSource: EncounterSource = encounters, private readonly pathCoinSource: PathCoinSource = pathCoins,
    private readonly collectibleSource: CollectibleSource = collectibles,
  ) {
    this.seed = seed;
    this.camera.reset(config.camera);
    this.mapStart = openingMapStart(config.camera);
    this.openingScreenWidth = 480 / config.camera.startZoom;
    this.collectibleConfig = structuredClone(config);
    this.branches[0]!.forkX = this.mapStart;
    this.ensurePathCoins(0, 0);
  }

  clone(): Simulation {
    const { encounterSource, pathCoinSource, collectibleSource, camera, ...state } = this;
    // Clone the whole graph together so spatial indexes retain object identity.
    const clone = Object.assign(new Simulation(this.seed, this.config, encounterSource, pathCoinSource, collectibleSource), structuredClone(state));
    Object.assign(clone.camera, camera);
    return clone;
  }

  checkpoint(): SimulationState {
    const refs = <K, T extends { id: string }>(map: Map<K, Set<T>>): [K, string[]][] =>
      [...map].map(([key, values]) => [key, [...values].map(value => value.id)]);
    return structuredClone({
      version: 1, seed: this.seed, camera: { ...this.camera }, player: this.player,
      branches: this.branches.map(branch => ({ ...branch, covered: [...branch.covered], staged: [...branch.staged], converted: [...branch.converted] })),
      coins: [...this.coins.values()], shots: [...this.shots.values()], coinFlights: this.coinFlights, coinImpacts: this.coinImpacts,
      awarded: [...this.awarded], mergeCommits: [...this.mergeCommits].map(([id, commits]) => [id, [...commits]]),
      bursts: this.bursts, jumpParticles: this.jumpParticles,
      time: this.time, realTime: this.realTime, maxX: this.maxX, direction: this.direction, axis: this.axis, coinCount: this.coinCount,
      transition: this.transition, paused: this.paused, gameOver: this.gameOver, tutorial: this.tutorial,
      nextBranch: this.nextBranch, held: this.held, firstConvertedDepth: [...this.firstConvertedDepth],
      shotBuckets: refs(this.shotBuckets), branchShots: refs(this.branchShots), sourceShots: refs(this.sourceShots),
      orphanedShots: [...this.orphanedShots].map(shot => shot.id), detachedShots: [...this.detachedShots].map(shot => shot.id),
      turretAims: [...this.turretAims], nextAimRevision: this.nextAimRevision,
      coinBuckets: refs(this.coinBuckets), coinCells: refs(this.coinCells), coinPhysicsCount: this.coinPhysicsCount, coinPairChecks: this.coinPairChecks,
      branchCoins: refs(this.branchCoins), coinOrigins: [...this.coinOrigins].map(([origin, copies]) => [origin, [...copies].map(([branch, coin]) => [branch, coin.id])]),
      claimedCoinOrigins: [...this.claimedCoinOrigins], departingSwitchBodies: [...this.departingSwitchBodies],
      pendingCoinPickups: [...this.pendingCoinPickups].map(coin => coin.id), pathCoinChunks: [...this.pathCoinChunks].map(([id, chunks]) => [id, [...chunks]]),
      nextCoinCopy: this.nextCoinCopy, nextCoinLaunch: this.nextCoinLaunch, mergeCombo: this.mergeCombo, mergeWait: this.mergeWait,
      comboFlourished: this.comboFlourished, mergeBlocked: this.mergeBlocked, jumpFlight: this.jumpFlight,
      shakeAt: this.shakeAt, branchLimitAt: this.branchLimitAt, pushVelocity: this.pushVelocity, airJumpReady: this.airJumpReady,
      nextJumpParticle: this.nextJumpParticle, trailCarry: this.trailCarry,
      worldCollectibles: [...this.worldCollectibles.values()], claimedCollectibles: [...this.claimedCollectibles], spawnedHearts: [...this.spawnedHearts],
      copilotUntil: this.copilotUntil, copilotStarted: this.copilotStarted, damageImmunity: this.damageImmunity, magnetActive: this.magnetActive,
    });
  }

  static restoreCheckpoint(checkpoint: SimulationState): Simulation {
    const s = structuredClone(checkpoint), game = new Simulation(s.seed);
    const map = <K, V>(target: Map<K, V>, entries: Iterable<readonly [K, V]>): void => {
      target.clear();
      for (const [key, value] of entries) {
        if (target.has(key)) throw new Error('Duplicate checkpoint index');
        target.set(key, value);
      }
    };
    const set = <T>(target: Set<T>, values: Iterable<T>): void => {
      target.clear();
      for (const value of values) {
        if (target.has(value)) throw new Error('Duplicate checkpoint reference');
        target.add(value);
      }
    };
    const lookup = <T>(store: Map<string, T>, id: string): T => {
      const item = store.get(id);
      if (!item) throw new Error(`Unknown checkpoint reference: ${id}`);
      return item;
    };
    const refs = <K, T>(target: Map<K, Set<T>>, entries: [K, string[]][], store: Map<string, T>): void =>
      map(target, entries.map(([key, ids]) => {
        const values = new Set<T>();
        set(values, ids.map(id => lookup(store, id)));
        return [key, values];
      }));
    Object.assign(game.camera, s.camera);
    Object.assign(game, {
      player: s.player, time: s.time, realTime: s.realTime, maxX: s.maxX, direction: s.direction, axis: s.axis, coinCount: s.coinCount,
      transition: s.transition, paused: s.paused, gameOver: s.gameOver, tutorial: s.tutorial, nextBranch: s.nextBranch, held: s.held,
      nextAimRevision: s.nextAimRevision, coinPhysicsCount: s.coinPhysicsCount, coinPairChecks: s.coinPairChecks,
      nextCoinCopy: s.nextCoinCopy, nextCoinLaunch: s.nextCoinLaunch, mergeCombo: s.mergeCombo, mergeWait: s.mergeWait,
      comboFlourished: s.comboFlourished, mergeBlocked: s.mergeBlocked, jumpFlight: s.jumpFlight,
      shakeAt: s.shakeAt, branchLimitAt: s.branchLimitAt, pushVelocity: s.pushVelocity, airJumpReady: s.airJumpReady,
      nextJumpParticle: s.nextJumpParticle, trailCarry: s.trailCarry, copilotUntil: s.copilotUntil, copilotStarted: s.copilotStarted, magnetActive: s.magnetActive,
    });
    if (!s.branches.length || s.branches[0]!.id !== 0 || new Set(s.branches.map(b => b.id)).size !== s.branches.length) throw new Error('Invalid checkpoint branches');
    game.branches = s.branches.map(b => ({ ...b, covered: new Set(b.covered), staged: new Set(b.staged), converted: new Set(b.converted) }));
    map(game.coins, s.coins.map(coin => [coin.id, coin]));
    map(game.shots, s.shots.map(shot => [shot.id, shot]));
    game.coinFlights.push(...s.coinFlights); game.coinImpacts.push(...s.coinImpacts);
    game.bursts.push(...s.bursts); game.jumpParticles.push(...s.jumpParticles);
    set(game.awarded, s.awarded);
    map(game.mergeCommits, s.mergeCommits.map(([id, commits]) => [id, new Map(commits)]));
    map(game.firstConvertedDepth, s.firstConvertedDepth);
    refs(game.shotBuckets, s.shotBuckets, game.shots); refs(game.branchShots, s.branchShots, game.shots); refs(game.sourceShots, s.sourceShots, game.shots);
    set(game.orphanedShots, s.orphanedShots.map(id => lookup(game.shots, id)));
    set(game.detachedShots, s.detachedShots.map(id => lookup(game.shots, id)));
    map(game.turretAims, s.turretAims);
    refs(game.coinBuckets, s.coinBuckets, game.coins); refs(game.coinCells, s.coinCells, game.coins); refs(game.branchCoins, s.branchCoins, game.coins);
    map(game.coinOrigins, s.coinOrigins.map(([origin, copies]) => [origin, new Map(copies.map(([branch, id]) => [branch, lookup(game.coins, id)]))]));
    set(game.claimedCoinOrigins, s.claimedCoinOrigins); map(game.departingSwitchBodies, s.departingSwitchBodies);
    set(game.pendingCoinPickups, s.pendingCoinPickups.map(id => lookup(game.coins, id)));
    map(game.pathCoinChunks, s.pathCoinChunks.map(([id, chunks]) => [id, new Set(chunks)]));
    map(game.worldCollectibles, s.worldCollectibles.map(item => [item.id, item]));
    set(game.claimedCollectibles, s.claimedCollectibles); set(game.spawnedHearts, s.spawnedHearts);
    game.damageImmunity.push(...s.damageImmunity);
    return game;
  }

  get copilotRemaining(): number {
    const remaining = this.copilotUntil - this.realTime;
    return !this.gameOver && remaining > 1e-9 ? remaining : 0;
  }
  get copilotActive(): boolean { return this.copilotRemaining > 0; }
  get copilotAge(): number { return this.copilotActive ? this.realTime - this.copilotStarted : 0; }
  get pickups(): readonly Collectible[] { return [...this.worldCollectibles.values()]; }

  collectiblesNear(minX: number, maxX: number): Collectible[] {
    if (this.gameOver) return [];
    const span = this.openingScreenWidth * 4;
    for (let cell = Math.max(0, Math.floor((minX - CHUNK) / span)); cell <= Math.floor((maxX - CHUNK) / span); cell++) {
      let candidates = this.collectibleCells.get(cell);
      if (!candidates) {
        candidates = this.collectibleSource(this.seed, cell, this.openingScreenWidth, this.collectibleConfig, this.encounterSource);
        this.collectibleCells.set(cell, candidates);
        if (this.collectibleCells.size > 24) this.collectibleCells.delete(this.collectibleCells.keys().next().value!);
      }
      for (const pickup of candidates) {
        if (pickup.x < minX || pickup.x > maxX || this.claimedCollectibles.has(pickup.id)) continue;
        if (pickup.kind === 'heart') {
          if (!this.spawnedHearts.has(pickup.id) && this.player.health >= MAX_HEALTH) continue;
          this.spawnedHearts.add(pickup.id);
        }
        this.worldCollectibles.set(pickup.id, pickup);
      }
    }
    for (const [id, pickup] of this.worldCollectibles) {
      if (pickup.x < minX - span || pickup.x > maxX + span) this.worldCollectibles.delete(id);
    }
    return [...this.worldCollectibles.values()].filter(pickup => pickup.x >= minX && pickup.x <= maxX);
  }

  collectiblePose(pickup: Collectible, time = this.time): { x: number; y: number; frame: number } {
    const pose = pickup.kind === 'copilot' ? copilotPose(time) : { frame: 0, hover: 0 };
    return { x: pickup.x, y: pickup.y + pose.hover, frame: pose.frame };
  }

  private collectPowerups(oldX: number, oldY: number, oldTime: number): number | null {
    let acquired: number | null = null;
    for (const pickup of this.collectiblesNear(this.player.x - CHUNK, this.player.x + CHUNK * 2)) {
      if (pickup.kind === 'heart' && this.player.health >= MAX_HEALTH) continue;
      const radius = pickup.kind === 'heart' ? 4 : 10;
      const before = this.collectiblePose(pickup, oldTime), after = this.collectiblePose(pickup);
      const contact = sweptContact(oldX - before.x, oldY + PLAYER_HEIGHT / 2 - before.y,
        this.player.x - after.x, this.playerWorldY + PLAYER_HEIGHT / 2 - after.y,
        PLAYER_WIDTH / 2 + radius, PLAYER_HEIGHT / 2 + radius);
      if (contact === null) continue;
      this.claimedCollectibles.add(pickup.id); this.worldCollectibles.delete(pickup.id);
      if (pickup.kind === 'copilot') {
        acquired = Math.min(acquired ?? 1, contact);
        this.copilotStarted = this.realTime; this.copilotUntil = this.realTime + COPILOT_DURATION;
        this.pushVelocity = 0;
        this.events.push('copilot');
      } else {
        this.player.health = Math.min(MAX_HEALTH, this.player.health + 1);
        this.bursts.push({ x: pickup.x, branchId: 0, age: 0, kind: 'heal' });
        this.events.push('heal');
      }
    }
    return acquired;
  }

  get top(): Branch { return this.branches[this.branches.length - 1]!; }
  get depth(): number { return this.branches.length - 1; }
  get attackRange(): number { return this.config.enemies.shotLife * this.config.enemies.shotSpeed + 30; }
  get lane(): number { return this.config.branches.height; }
  get unit(): number { return this.config.branches.length; }
  get shakeAge(): number { return this.realTime - this.shakeAt; }
  get branchLimitAge(): number { return this.realTime - this.branchLimitAt; }
  get branchLimitActive(): boolean { return !this.paused && !this.gameOver && this.branchLimitAge < BRANCH_LIMIT_NOTICE_TIME; }
  get airJumpAvailable(): boolean { return this.airJumpReady; }
  get transitionDuration(): number { return this.transition?.kind === 'merge' ? this.config.branches.collapseDuration : this.config.branches.liftDuration; }
  pose(hazard: Encounter, time = this.time): ReturnType<typeof hazardPose> { return hazardPose(hazard, time, this.config.enemies, this.config.jumpers); }
  shotPose(shot: Shot): ReturnType<typeof shotPosition> { return shot.retired ? null : shotPosition(shot, this.time, this.config.enemies.shotLife); }
  shooterPivot(depth: number, hazard: Encounter, time = this.time, age = this.transition?.age ?? 0): Vector {
    const pose = this.pose(hazard, time);
    return { x: pose.x, y: this.surfaceAt(depth, pose.x, age).height + pose.y + TURRET.pivot };
  }
  turretPose(depth: number, hazard: Encounter, time = this.time, age = this.transition?.age ?? 0) {
    const branch = this.branches[depth]!, source = `${branch.id}/${hazard.id}`;
    const pivot = this.shooterPivot(depth, hazard, time, age);
    const window = firingWindow(hazard, this.seed, branch.id, time);
    const track = this.turretAims.get(source);
    const previous = this.shots.get(`${source}/${window.cycle - 1}`);
    const atBirth = previous && Math.abs(previous.birth - time) < 1e-9 ? previous : null;
    const aim = track && Math.abs(track.time - time) < 1e-9 ? track.aim :
      atBirth ? { x: atBirth.vx / hypot(atBirth.vx, atBirth.vy), y: atBirth.vy / hypot(atBirth.vx, atBirth.vy) } :
        sampleAim(track?.samples ?? [], time) ??
        turretAim(pivot, { x: this.player.x, y: this.playerWorldY + PLAYER_HEIGHT / 2 }, { x: 0, y: 0 },
          this.config.enemies.shotSpeed, this.config.enemies.shotLife);
    return { pivot, aim, muzzle: atBirth ? { x: atBirth.x, y: atBirth.y } : turretMuzzle(pivot, aim), charge: window.charge, nextShot: window.birth };
  }
  shooterMuzzle(depth: number, hazard: Encounter, time = this.time, age = this.transition?.age ?? 0): Vector {
    return this.turretPose(depth, hazard, time, age).muzzle;
  }
  switchPose(depth: number, hazard: Encounter, time = this.time, transitionAge = this.transition?.age ?? 0): { x: number; y: number } {
    const x = this.pose(hazard, time).x;
    return { x, y: this.surfaceAt(depth, x, transitionAge).height + 15 };
  }
  get pendingCoinCount(): number { return this.pendingCoinPickups.size; }
  get currentDepth(): number { return this.surfaceAt(this.depth, this.player.x).depth; }
  get playerWorldY(): number {
    return this.surfaceAt(this.depth, this.player.x).height + this.player.y;
  }

  private branchLift(age: number): number {
    return 1 - pow(1 - Math.min(1, age / this.config.branches.liftDuration), this.config.branches.liftEase);
  }

  private surfaceHeight(depth: number, x: number, parent: number, age: number): number {
    const branch = this.branches[depth]!;
    if (x < branch.forkX) return parent;
    const full = branch.forkBase + (depth * this.lane - branch.forkBase) * Math.min(1, (x - branch.forkX) / this.unit);
    if (!this.transition || depth !== this.depth) return full;
    const t = Math.min(1, age / this.transitionDuration);
    const lift = this.transition.kind === 'branch' ? this.branchLift(age) : 1 - pow(t, this.config.branches.collapseEase);
    return parent + (full - parent) * lift;
  }

  surfaceAt(depth: number, x: number, age = this.transition?.age ?? 0): { height: number; depth: number } {
    for (let i = depth; i > 0; i--) {
      const branch = this.branches[i]!;
      if (x < branch.forkX) continue;
      const parent = this.transition && i === this.depth ? this.surfaceAt(i - 1, x, age).height : 0;
      return { height: this.surfaceHeight(i, x, parent, age), depth: i };
    }
    return { height: 0, depth: 0 };
  }

  nearby(minX: number, maxX: number): Encounter[] {
    const result: Encounter[] = [];
    const reach = Math.max(this.config.enemies.patrolRange, this.config.jumpers.distance + JUMPER_JIGGLE);
    for (let c = Math.max(0, Math.floor((minX - reach) / CHUNK)); c <= Math.floor((maxX + reach) / CHUNK); c++) {
      let chunk = this.chunks.get(c);
      if (!chunk) {
        chunk = this.encounterSource(this.seed, c, this.config.enemies, this.config.jumpers);
        this.chunks.set(c, chunk);
        if (this.chunks.size > 24) this.chunks.delete(this.chunks.keys().next().value!);
      }
      result.push(...chunk.filter(h => h.x >= minX - reach && h.x <= maxX + reach));
    }
    return result;
  }

  isConverted(depth: number, id: string): boolean {
    const first = this.firstConvertedDepth.get(id);
    return first !== undefined && first <= depth;
  }

  isOrdinaryActive(depth: number, hazard: Encounter): boolean {
    return !this.isConverted(depth, hazard.id) && !this.isSwitch(depth, hazard.id);
  }

  isSwitch(depth: number, id: string): boolean {
    return depth > 0 && depth === this.depth && this.top.covered.has(id) && !this.isConverted(depth, id);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.branchLimitAt = -Infinity;
    this.resetInput();
  }

  resetInput(): void {
    this.direction = 0;
    this.held = { jump: false, branch: false, merge: false };
    this.endMergeHold();
  }

  endMergeHold(): void { this.mergeCombo = 0; this.mergeWait = 0; this.comboFlourished = false; }

  stagedLineages(): Map<string, number> {
    const lineages = new Map<string, number>();
    for (let depth = 1; depth <= this.depth; depth++) for (const id of this.branches[depth]!.staged) lineages.set(id, depth);
    return lineages;
  }

  branch(visibleEncounters: readonly string[] = []): boolean {
    if (this.transition || this.gameOver || this.paused) return false;
    if (this.depth >= MAX_BRANCHES) {
      if (!this.branchLimitActive) {
        this.branchLimitAt = this.realTime;
        this.events.push('branch-limit');
      }
      return false;
    }
    this.branchLimitAt = -Infinity;
    this.endMergeHold();
    const source = this.top;
    for (const hazard of this.nearby(this.player.x - 18, this.player.x + 18)) {
      if (hazard.x < source.forkX || !this.isSwitch(this.depth, hazard.id)) continue;
      const target = this.switchPose(this.depth, hazard);
      if (Math.abs(this.player.x - target.x) < 18 && Math.abs(this.playerWorldY + PLAYER_HEIGHT / 2 - target.y) < 18) {
        this.departingSwitchBodies.set(`${source.id}/${hazard.id}`, { branchId: source.id, hazard });
      }
    }
    const forkBase = this.surfaceAt(this.depth, this.player.x - this.unit).height;
    this.branches.push({
      id: this.nextBranch++,
      forkX: this.player.x - this.unit,
      forkBase,
      covered: new Set(visibleEncounters),
      staged: new Set(),
      converted: new Set(),
    });
    this.transition = { kind: 'branch', age: 0, from: this.depth - 1 };
    this.pathCoinChunks.set(this.top.id, new Set(this.pathCoinChunks.get(source.id)));
    for (const coin of [...this.branchCoins.get(source.id) ?? []]) {
      if (!coin.collected && !coin.attraction && !this.claimedCoinOrigins.has(coin.originId)) this.addCoin({
        ...coin, id: `copy:${this.top.id}:${this.nextCoinCopy++}`, branchId: this.top.id,
      });
    }
    this.tutorial.branched = true;
    this.events.push('branch');
    this.bursts.push({ x: this.top.forkX, branchId: this.top.id, age: 0, kind: 'fork' });
    return true;
  }

  stage(id: string): boolean {
    if (!this.isSwitch(this.depth, id) || this.top.staged.has(id)) return false;
    this.top.staged.add(id);
    this.tutorial.staged = true;
    this.events.push('stage');
    return true;
  }

  merge(): boolean {
    if (this.depth === 0 || this.transition || this.gameOver || this.paused) return false;
    this.branchLimitAt = -Infinity;
    this.departingSwitchBodies.clear();
    this.transition = { kind: 'merge', age: 0, from: this.depth };
    this.events.push('merge-start');
    return true;
  }

  private convertTarget(depth: number, target: Encounter, x: number, contact?: { worldY: number; time: number }): boolean {
    if (this.isConverted(depth, target.id)) return false;
    const branch = this.branches[depth]!, id = target.id, chunkIndex = Number(id.split(':')[0]);
    branch.converted.add(id);
    this.firstConvertedDepth.set(id, Math.min(this.firstConvertedDepth.get(id) ?? Infinity, depth));
    if (target.kind === 'shooter') for (const copy of this.branches.slice(depth)) {
      this.retainAirborneShots(this.sourceShots.get(`${copy.id}/${id}`) ?? [], contact?.time);
    }
    const rewardId = `${branch.id}/${id}`;
    if (!this.awarded.has(rewardId)) {
      this.awarded.add(rewardId);
      for (let i = 0; i < 3; i++) {
        const coinId = `${rewardId}/${i}`, coinX = x + (i - 1) * 5;
        const launch = hash(this.seed, branch.id * 65537 + chunkIndex * 97 + Number(id.split(':')[1]) * 17 + i);
        this.addCoin({
          id: coinId, originId: `drop:${coinId}`, branchId: branch.id, kind: 'drop', phase: 0, x: coinX,
          y: 17 + i * 2 + (contact ? contact.worldY - this.surfaceAt(depth, coinX).height : 0),
          vx: (i - 1) * this.config.coins.spread + ((launch >>> 10) % 17) - 8,
          vy: this.config.coins.popSpeed * (0.8 + (launch % 31) / 100), bornAt: this.realTime, collected: false,
          ...(contact ? { magnetAt: this.realTime + .12 } : {}),
        });
      }
      this.bursts.push({ x, branchId: branch.id, age: 0, kind: 'merge', ...(contact ? { worldY: contact.worldY + 12 } : {}) });
      this.events.push('destroy');
    }
    return true;
  }

  private convertMergeTargets(): void {
    const child = this.top;
    const parent = this.branches[this.depth - 1]!;
    for (const id of child.staged) {
      const chunkIndex = Number(id.split(':')[0]);
      const target = this.encounterSource(this.seed, chunkIndex, this.config.enemies, this.config.jumpers).find(h => h.id === id);
      if (!target) throw new Error(`Unknown staged encounter: ${id}`);
      const pose = this.pose(target);
      const height = target.kind === 'gate' ? (pose.active ? 29 : 4) : target.kind === 'spinner' ? 11 : 17;
      const impact = this.surfaceAt(this.depth - 1, pose.x).height + pose.y + height;
      if (this.surfaceAt(this.depth, pose.x).height > impact) continue;
      if (this.convertTarget(this.depth - 1, target, pose.x)) {
        const commits = this.mergeCommits.get(parent.id) ?? new Map<string, number>();
        commits.set(id, pose.x);
        this.mergeCommits.set(parent.id, commits);
      }
      if (this.depth > 1) parent.staged.add(id);
    }
  }

  private completeMerge(): void {
    const child = this.top;
    const parent = this.branches[this.depth - 1]!;
    for (const coin of this.branchCoins.get(child.id) ?? []) {
      this.placeCoin(coin, coin.x, coin.y, parent.id);
    }
    this.branchCoins.delete(child.id);
    const parentChunks = this.pathCoinChunks.get(parent.id)!;
    for (const chunk of this.pathCoinChunks.get(child.id) ?? []) parentChunks.add(chunk);
    this.pathCoinChunks.delete(child.id);
    const childShots = this.branchShots.get(child.id) ?? [];
    this.retainAirborneShots(childShots);
    for (const shot of childShots) {
      if (shot.retired) this.shots.delete(shot.id);
      else this.detachedShots.add(shot);
      this.sourceShots.delete(`${child.id}/${shot.sourceId}`);
    }
    this.branchShots.delete(child.id);
    this.branches.pop();
    // A retired copy cannot hide future forks of its still-living parent.
    for (const [id, depth] of this.firstConvertedDepth) {
      if (depth > this.depth) this.firstConvertedDepth.delete(id);
    }
    if (this.depth > 0) {
      const hidden = [...(this.branchShots.get(parent.id) ?? [])].filter(shot =>
        this.isSwitch(this.depth, shot.sourceId) || this.isConverted(this.depth, shot.sourceId));
      this.retainAirborneShots(hidden);
    }
    this.tutorial.merged = true;
    this.shakeAt = this.realTime;
    this.events.push('merge');
  }

  coinY(coin: Coin): number {
    return coin.y + (coin.kind === 'path' && !coin.attraction ? sin(this.time * 2.6 + coin.phase) * 2 : 0);
  }

  coinWorldY(coin: Coin): number {
    if (coin.attraction) return coin.attraction.y;
    const depth = this.branches.findIndex(branch => branch.id === coin.branchId);
    if (depth < 0) throw new Error(`Coin ${coin.id} has no supporting branch.`);
    return this.surfaceAt(depth, coin.x).height + this.coinY(coin);
  }

  private stepMagnet(dt: number, oldX: number, oldY: number): void {
    if (!this.copilotActive) {
      if (!this.magnetActive) return;
      for (const coin of this.coins.values()) if (coin.attraction) {
        const worldY = coin.attraction.y;
        let depth = this.depth;
        while (depth > 0 && (coin.x < this.branches[depth]!.forkX || this.surfaceAt(depth, coin.x).height + COIN_REST_HEIGHT > worldY)) depth--;
        delete coin.attraction;
        coin.kind = 'drop';
        coin.vx = Math.max(-160, Math.min(160, coin.vx));
        coin.vy = Math.max(-200, Math.min(200, coin.vy));
        this.placeCoin(coin, coin.x, Math.max(COIN_REST_HEIGHT, worldY - this.surfaceAt(depth, coin.x).height), this.branches[depth]!.id);
      }
      this.magnetActive = false;
      return;
    }
    this.magnetActive = true;
    for (const coin of this.coins.values()) {
      if (coin.collected || this.claimedCoinOrigins.has(coin.originId)) continue;
      if (this.realTime < (coin.magnetAt ?? -Infinity)) continue;
      const startX = coin.x, startY = this.coinWorldY(coin);
      coin.attraction ??= { y: startY, speed: hypot(coin.vx, coin.vy) };
      const speed = coin.attraction.speed = Math.min(720, coin.attraction.speed + 900 * dt);
      const dx = this.player.x - startX, dy = this.playerWorldY + PLAYER_HEIGHT / 2 - startY;
      const distance = hypot(dx, dy), travel = Math.min(distance, speed * dt);
      const x = startX + (distance ? dx / distance * travel : 0);
      const y = startY + (distance ? dy / distance * travel : 0);
      coin.attraction.y = y; coin.vx = (x - startX) / dt; coin.vy = (y - startY) / dt;
      this.placeCoin(coin, x, coin.y);
      if (this.realTime - coin.bornAt > .12 && sweptContact(
        oldX - startX, oldY + PLAYER_HEIGHT / 2 - startY,
        this.player.x - x, this.playerWorldY + PLAYER_HEIGHT / 2 - y, 13, 18,
      ) !== null) this.claimCoin(coin);
    }
  }

  private ensurePathCoins(minX: number, maxX: number): void {
    for (let chunk = Math.max(0, Math.floor(minX / CHUNK)); chunk <= Math.floor(maxX / CHUNK); chunk++) {
      let placements: PathCoin[] | undefined;
      for (const branch of this.branches) {
        const visited = this.pathCoinChunks.get(branch.id)!;
        if (visited.has(chunk)) continue;
        visited.add(chunk);
        placements ??= this.pathCoinSource(this.seed, chunk, this.config.enemies, this.config.jumpers, this.encounterSource);
        for (const coin of placements) if (coin.x >= branch.forkX) this.addCoin({
          ...coin, id: `${branch.id}/${coin.id}`, originId: coin.id, branchId: branch.id, kind: 'path',
          vx: 0, vy: 0, bornAt: this.realTime, collected: false,
        });
      }
    }
  }

  private addCoin(coin: Coin): void {
    if (this.claimedCoinOrigins.has(coin.originId)) return;
    if (this.coins.has(coin.id)) throw new Error(`Duplicate world coin: ${coin.id}`);
    const copies = this.coinOrigins.get(coin.originId) ?? new Map<number, Coin>();
    if (copies.has(coin.branchId)) throw new Error(`Duplicate coin origin on branch ${coin.branchId}: ${coin.originId}`);
    copies.set(coin.branchId, coin); this.coinOrigins.set(coin.originId, copies);
    this.coins.set(coin.id, coin);
    this.placeCoin(coin, coin.x, coin.y);
    const owned = this.branchCoins.get(coin.branchId) ?? new Set<Coin>();
    owned.add(coin); this.branchCoins.set(coin.branchId, owned);
  }

  private coinCell(coin: Coin): string { return `${coin.branchId}:${Math.floor(coin.x / 10)}`; }

  private placeCoin(coin: Coin, x: number, y: number, branchId = coin.branchId): void {
    if (coin.collected) return;
    const copies = this.coinOrigins.get(coin.originId)!;
    if (branchId !== coin.branchId && copies.has(branchId)) {
      this.removeCoin(coin);
      return;
    }
    const oldChunk = Math.floor(coin.x / CHUNK), oldCell = this.coinCell(coin);
    this.coinBuckets.get(oldChunk)?.delete(coin);
    this.coinCells.get(oldCell)?.delete(coin);
    if (!this.coinBuckets.get(oldChunk)?.size) this.coinBuckets.delete(oldChunk);
    if (!this.coinCells.get(oldCell)?.size) this.coinCells.delete(oldCell);
    if (branchId !== coin.branchId) {
      this.branchCoins.get(coin.branchId)?.delete(coin);
      if (!this.branchCoins.get(coin.branchId)?.size) this.branchCoins.delete(coin.branchId);
      copies.delete(coin.branchId); copies.set(branchId, coin);
      const owned = this.branchCoins.get(branchId) ?? new Set<Coin>();
      owned.add(coin); this.branchCoins.set(branchId, owned);
    }
    coin.x = x; coin.y = y; coin.branchId = branchId;
    if (coin.attraction) {
      const depth = this.branches.findIndex(branch => branch.id === branchId);
      if (depth < 0) throw new Error(`Attracted coin ${coin.id} has no supporting branch.`);
      coin.y = coin.attraction.y - this.surfaceAt(depth, x).height;
    }
    const key = Math.floor(x / CHUNK), cell = this.coinCell(coin);
    const bucket = this.coinBuckets.get(key) ?? new Set<Coin>(); bucket.add(coin); this.coinBuckets.set(key, bucket);
    if (coin.kind === 'drop') {
      const neighbors = this.coinCells.get(cell) ?? new Set<Coin>(); neighbors.add(coin); this.coinCells.set(cell, neighbors);
    }
  }

  private claimCoin(coin: Coin): void {
    if (this.gameOver || coin.collected || this.claimedCoinOrigins.has(coin.originId)) return;
    this.claimedCoinOrigins.add(coin.originId);
    coin.pickupAt = { worldTime: this.time, actionTime: this.realTime };
    for (const copy of this.coinOrigins.get(coin.originId)!.values()) {
      if (copy !== coin) this.removeCoin(copy);
    }
    this.pendingCoinPickups.add(coin);
    this.events.push('pickup');
  }

  private removeCoin(coin: Coin): void {
    if (coin.collected) return;
    coin.collected = true;
    this.pendingCoinPickups.delete(coin);
    this.coins.delete(coin.id);
    const cell = this.coinCell(coin), chunk = Math.floor(coin.x / CHUNK);
    this.coinCells.get(cell)?.delete(coin);
    if (!this.coinCells.get(cell)?.size) this.coinCells.delete(cell);
    this.coinBuckets.get(chunk)?.delete(coin);
    if (!this.coinBuckets.get(chunk)?.size) this.coinBuckets.delete(chunk);
    this.branchCoins.get(coin.branchId)?.delete(coin);
    if (!this.branchCoins.get(coin.branchId)?.size) this.branchCoins.delete(coin.branchId);
    const copies = this.coinOrigins.get(coin.originId)!;
    copies.delete(coin.branchId);
    if (!copies.size) this.coinOrigins.delete(coin.originId);
  }

  private launchCoin(coin: Coin, reduced: boolean): void {
    if (coin.collected || this.gameOver || this.coinFlights.length >= MAX_COIN_FLIGHTS || this.realTime + 1e-9 < this.nextCoinLaunch) return;
    const depth = this.branches.findIndex(branch => branch.id === coin.branchId);
    if (depth < 0) throw new Error(`Coin ${coin.id} has no supporting branch.`);
    if (!coin.pickupAt) throw new Error(`Coin ${coin.id} must be acquired before launching.`);
    this.coinFlights.push({
      id: coin.id, originId: coin.originId, x: coin.x, y: this.coinWorldY(coin),
      startedAt: this.realTime, age: 0, duration: reduced ? .18 : COIN_FLIGHT_TIME, reduced,
      phase: coin.phase, rotationTime: coin.pickupAt.worldTime + this.realTime - coin.pickupAt.actionTime,
    });
    this.nextCoinLaunch = this.realTime + COIN_LAUNCH_INTERVAL;
    this.removeCoin(coin);
  }

  private stepCoinFlights(): void {
    if (this.gameOver) {
      this.coinFlights.length = 0; this.coinImpacts.length = 0; this.pendingCoinPickups.clear();
      return;
    }
    for (let i = this.coinImpacts.length - 1; i >= 0; i--) {
      if (this.realTime - this.coinImpacts[i]!.at >= .28) this.coinImpacts.splice(i, 1);
    }
    for (let i = this.coinFlights.length - 1; i >= 0; i--) {
      const flight = this.coinFlights[i]!;
      flight.age = this.realTime - flight.startedAt;
      if (flight.age + 1e-9 < flight.duration) continue;
      this.coinFlights.splice(i, 1);
      this.coinCount++;
      this.tutorial.collected = true;
      this.events.push('coin');
      this.coinImpacts.push({ id: flight.id, at: this.realTime });
      if (this.coinImpacts.length > 6) this.coinImpacts.shift();
    }
  }

  private stepCoins(dt: number): void {
    this.coinPhysicsCount = 0; this.coinPairChecks = 0;
    if (!this.coins.size) return;
    const depths = new Map(this.branches.map((branch, depth) => [branch.id, depth]));
    const active = new Set<Coin>();
    this.coinPairChecks = 0;
    for (let chunk = Math.max(0, Math.floor(this.player.x / CHUNK) - 1); chunk <= Math.floor(this.player.x / CHUNK) + 1; chunk++) {
      let scanned = 0;
      for (const coin of this.coinBuckets.get(chunk) ?? []) {
        active.add(coin);
        if (++scanned >= 32) break;
      }
    }
    this.coinPhysicsCount = active.size;
    const settings = this.config.coins;
    const ground = (coin: Coin, x = coin.x): number => this.surfaceAt(depths.get(coin.branchId)!, x).height;
    const translate = (coin: Coin, dx: number, dy: number): void => {
      const worldY = ground(coin) + coin.y;
      const surface = this.surfaceAt(depths.get(coin.branchId)!, coin.x + dx);
      this.placeCoin(coin, coin.x + dx, Math.max(COIN_REST_HEIGHT, worldY + dy - surface.height), this.branches[surface.depth]!.id);
    };
    const resting = (coin: Coin): boolean => coin.vx === 0 && coin.vy === 0 && coin.y === COIN_REST_HEIGHT;
    for (const coin of active) {
      if (coin.collected || coin.attraction) continue;
      if (coin.kind === 'path') {
        const support = this.surfaceAt(depths.get(coin.branchId)!, coin.x);
        this.placeCoin(coin, coin.x, coin.y, this.branches[support.depth]!.id);
        continue;
      }
      if (resting(coin)) {
        const bucket = this.coinBuckets.get(Math.floor(coin.x / CHUNK))!;
        bucket.delete(coin); bucket.add(coin);
        continue;
      }
      const x = coin.x + coin.vx * dt;
      let y = ground(coin) + coin.y + coin.vy * dt - settings.gravity * dt * dt / 2 - ground(coin, x);
      coin.vy -= settings.gravity * dt;
      if (y <= COIN_REST_HEIGHT) {
        y = COIN_REST_HEIGHT;
        const slope = ground(coin, x + .5) - ground(coin, x - .5);
        const length = hypot(slope, 1), nx = -slope / length, ny = 1 / length;
        const velocity = coin.vx * nx + coin.vy * ny;
        if (velocity < 0) { coin.vx -= (1 + settings.bounce) * velocity * nx; coin.vy -= (1 + settings.bounce) * velocity * ny; }
        coin.vx *= settings.friction;
        if (Math.abs(coin.vy) < 10) coin.vy = 0;
        if (Math.abs(coin.vx) < 1) coin.vx = 0;
      }
      const support = this.surfaceAt(depths.get(coin.branchId)!, x);
      this.placeCoin(coin, x, y, this.branches[support.depth]!.id);
    }
    for (let pass = 0; pass < 2; pass++) {
      for (const coin of active) {
        if (coin.collected || coin.attraction || coin.kind !== 'drop') continue;
        const seen = new Set<Coin>();
        let checked = 0;
        const cell = Math.floor(coin.x / 10);
        for (let c = cell - 1; c <= cell + 1 && checked < 16 && !coin.collected; c++) {
          for (const other of this.coinCells.get(`${coin.branchId}:${c}`) ?? []) {
            if (coin.collected) break;
            if (++checked > 16) break;
            this.coinPairChecks++;
            if (other === coin || other.attraction) continue;
            if (Math.abs(other.x - coin.x) >= 8.2) continue;
            if (active.has(other) && coin.id > other.id || seen.has(other)) continue;
            seen.add(other);
            let dx = other.x - coin.x, dy = ground(other) + other.y - ground(coin) - coin.y;
            const distance = hypot(dx, dy);
            if (distance >= 8.2) continue;
            if (distance < 1e-6) { dx = coin.id < other.id ? 1 : -1; dy = 0; }
            const length = hypot(dx, dy), nx = dx / length, ny = dy / length;
            const separation = (8.2 - distance) / 2;
            translate(coin, -nx * separation, -ny * separation);
            translate(other, nx * separation, ny * separation);
            if (coin.collected || other.collected) continue;
            const speed = (other.vx - coin.vx) * nx + (other.vy - coin.vy) * ny;
            if (speed < 0) {
              const impulse = -(1 + settings.bounce) * speed / 2;
              coin.vx -= impulse * nx; coin.vy -= impulse * ny;
              other.vx += impulse * nx; other.vy += impulse * ny;
            }
          }
        }
      }
    }
  }

  coinsNear(minX: number, maxX: number): Coin[] {
    const coins: Coin[] = [];
    for (let key = Math.floor(minX / CHUNK); key <= Math.floor(maxX / CHUNK); key++) {
      for (const coin of this.coinBuckets.get(key) ?? []) if (coin.x >= minX && coin.x <= maxX) coins.push(coin);
    }
    return coins;
  }

  private hurt(direction: number, at: number): void {
    if (this.gameOver || this.player.invulnerable > 0 ||
      this.damageImmunity.some(([start, end]) => at >= start - 1e-9 && at < end - 1e-9)) return;
    this.player.health--;
    this.player.invulnerable = this.config.physics.hitProtection;
    this.pushVelocity = (Math.sign(direction) || -this.player.facing) * HIT_PUSH_SPEED;
    this.shakeAt = this.realTime;
    this.bursts.push({ x: this.player.x, branchId: this.branches[this.currentDepth]!.id, age: 0, kind: 'hit' });
    this.events.push('hit');
    if (this.player.health <= 0) {
      this.gameOver = true;
      this.pushVelocity = 0;
      this.departingSwitchBodies.clear();
      this.direction = 0;
      this.events.push('over');
    }
  }

  private shotBucketKeys(shot: Shot): string[] {
    const endX = shot.x + shot.vx * this.config.enemies.shotLife;
    const endY = shot.y + shot.vy * this.config.enemies.shotLife;
    const keys: string[] = [];
    for (let x = Math.floor(Math.min(shot.x, endX) / 128); x <= Math.floor(Math.max(shot.x, endX) / 128); x++) {
      for (let y = Math.floor(Math.min(shot.y, endY) / 128); y <= Math.floor(Math.max(shot.y, endY) / 128); y++) keys.push(`${x}:${y}`);
    }
    return keys;
  }

  private unindexShot(shot: Shot): void {
    for (const key of this.shotBucketKeys(shot)) {
      const bucket = this.shotBuckets.get(key);
      bucket?.delete(shot);
      if (!bucket?.size) this.shotBuckets.delete(key);
    }
  }

  private retireShot(shot: Shot): void {
    if (!shot.retired) this.unindexShot(shot);
    shot.retired = true;
    this.orphanedShots.delete(shot);
    if (this.detachedShots.delete(shot)) this.shots.delete(shot.id);
  }

  private retainAirborneShots(shots: Iterable<Shot>, time = this.time): void {
    for (const shot of shots) {
      if (!shot.retired && time > shot.birth && shotPosition(shot, time, this.config.enemies.shotLife)) this.orphanedShots.add(shot);
      else this.retireShot(shot);
    }
  }

  shotsNear(minX: number, maxX: number, minY: number, maxY: number): Set<Shot> {
    const shots = new Set<Shot>();
    for (let x = Math.floor(minX / 128); x <= Math.floor(maxX / 128); x++) {
      for (let y = Math.floor(minY / 128); y <= Math.floor(maxY / 128); y++) {
        for (const shot of this.shotBuckets.get(`${x}:${y}`) ?? []) shots.add(shot);
      }
    }
    return shots;
  }

  private stepTurret(hazard: Encounter, depth: number, start: number, end: number, oldAge: number, dt: number, oldX: number, oldY: number, stop?: number): void {
    const branch = this.branches[depth]!;
    const source = `${branch.id}/${hazard.id}`, span = end - start;
    const until = start + span * (stop ?? 1);
    const direction = (shot: Shot): Vector => {
      const speed = hypot(shot.vx, shot.vy);
      return { x: shot.vx / speed, y: shot.vy / speed };
    };
    const oldPivot = this.shooterPivot(depth, hazard, start, oldAge);
    let track = this.turretAims.get(source);
    if (!track) {
      const window = firingWindow(hazard, this.seed, branch.id, start - 1e-10);
      const cached = this.shots.get(`${source}/${window.cycle}`);
      track = {
        time: start, aim: cached && window.charge > 0 ? direction(cached) : turretAim(oldPivot, { x: oldX, y: oldY + PLAYER_HEIGHT / 2 }, { x: 0, y: 0 },
          this.config.enemies.shotSpeed, this.config.enemies.shotLife),
        samples: [], firedAt: null, revision: this.nextAimRevision++, changedGeometry: false, settling: false,
      };
      this.turretAims.set(source, track);
    }
    if (Math.abs(track.time - start) > 1e-9) {
      // Explicit simulation seeks restore a pose; ordinary steps never teleport it.
      const window = firingWindow(hazard, this.seed, branch.id, start - 1e-10);
      const cached = this.shots.get(`${source}/${window.cycle}`);
      track.aim = cached && window.charge > 0 ? direction(cached) : sampleAim(track.samples, start) ?? track.aim;
      track.firedAt = null;
    }
    const supportMoved = this.transition && (
      Math.abs(this.shooterPivot(depth, hazard, start).y - oldPivot.y) > 1e-9 ||
      Math.abs(this.surfaceAt(this.depth, oldX).height - this.surfaceAt(this.depth, oldX, oldAge).height) > 1e-9);
    if (supportMoved) {
      track.revision = this.nextAimRevision++; track.changedGeometry = true; track.settling = true;
    }
    if (this.transition || track.settling) track.samples.length = 0;
    if (span < 0) {
      track.firedAt = null;
      const historical = !supportMoved && !this.transition ? sampleAim(track.samples, until) : null;
      if (historical) {
        track.aim = historical; track.time = until;
        return;
      }
    }
    recordAim(track.samples, start, track.aim);
    const initialAim = track.aim;
    const clock = Math.max(Math.abs(span), this.transition || track.settling ? dt : 0);
    let cursor = 0;
    const advance = (ratio: number, firing = false): void => {
      const time = start + span * ratio, age = Math.min(this.transitionDuration, oldAge + dt * ratio);
      const pivot = this.shooterPivot(depth, hazard, time, age);
      const targetX = oldX + (this.player.x - oldX) * ratio;
      const target = { x: targetX, y: oldY + (this.playerWorldY - oldY) * ratio + PLAYER_HEIGHT / 2 };
      const vx = span ? (this.player.x - oldX) / span : 0;
      const slope = this.surfaceAt(this.depth, targetX + .5, age).height - this.surfaceAt(this.depth, targetX - .5, age).height;
      const vy = !span ? 0 : this.player.grounded ? slope * vx :
        (this.player.vy + this.config.physics.gravity * dt * (1 - ratio)) * dt / span;
      const window = firingWindow(hazard, this.seed, branch.id, time - (firing ? 1e-10 : 0));
      const cached = this.shots.get(`${source}/${window.cycle}`);
      const diverged = cached && track.changedGeometry && cached.aimRevision !== track.revision;
      const replay = cached && (!diverged || firing || (span > 0 && !supportMoved)) ? cached : undefined;
      const direct = turretAim(pivot, target, { x: 0, y: 0 }, this.config.enemies.shotSpeed, this.config.enemies.shotLife);
      const prediction = replay ? direction(replay) :
        turretAim(pivot, target, { x: vx, y: vy }, this.config.enemies.shotSpeed, this.config.enemies.shotLife);
      if (clock > 0) track.aim = trackAim(track.aim, direct, prediction, window.charge, clock * (ratio - cursor),
        replay ? { aim: prediction, remaining: window.birth - time } : undefined);
      cursor = ratio; recordAim(track.samples, time, track.aim);
    };
    const phase = hazard.phase, period = firingPeriod(hazard);
    const first = Math.ceil((start - phase) / period - SHOT_JITTER);
    const last = Math.floor((until - phase) / period + SHOT_JITTER);
    for (let n = first; span > 0 && n <= last; n++) {
      const id = `${branch.id}/${hazard.id}/${n}`;
      const previous = this.shots.get(id), birth = firingTime(hazard, this.seed, branch.id, n);
      if (birth < start || birth > until || (stop !== undefined && birth >= until - 1e-10) || track.firedAt === birth) continue;
      const ratio = Math.max(0, Math.min(1, (birth - start) / (end - start)));
      advance(ratio, true);
      const age = Math.min(this.transitionDuration, oldAge + dt * ratio);
      const pivot = this.shooterPivot(depth, hazard, birth, age);
      const targetX = oldX + (this.player.x - oldX) * ratio;
      const target = { x: targetX, y: oldY + (this.playerWorldY - oldY) * ratio + PLAYER_HEIGHT / 2 };
      const aligned = previous && Math.abs(aimDelta(track.aim, direction(previous))) < 1e-8;
      if (previous && !aligned && !(track.changedGeometry && previous.aimRevision !== track.revision)) {
        throw new Error('Turret replay could not reach its recorded firing direction.');
      }
      const aim = aligned ? direction(previous) : track.aim;
      const { x, y } = turretMuzzle(pivot, aim);
      if (hypot(target.x - x, target.y - y) > this.attackRange) continue;
      const shot: Shot = previous ?? {
        id, branchId: branch.id, sourceId: hazard.id, birth, x, y,
        vx: aim.x * this.config.enemies.shotSpeed, vy: aim.y * this.config.enemies.shotSpeed,
      };
      // Only a genuine rebirth can change a recorded ray after divergent branch geometry.
      if (previous) {
        this.unindexShot(shot);
        const speed = hypot(shot.vx, shot.vy);
        if (!aligned) { shot.vx = aim.x * speed; shot.vy = aim.y * speed; }
        shot.x = x; shot.y = y; shot.retired = false; this.orphanedShots.delete(shot);
      }
      shot.aimRevision = track.revision;
      this.shots.set(id, shot);
      const owned = this.branchShots.get(branch.id) ?? new Set<Shot>();
      owned.add(shot);
      this.branchShots.set(branch.id, owned);
      const emitted = this.sourceShots.get(source) ?? new Set<Shot>();
      emitted.add(shot); this.sourceShots.set(source, emitted);
      track.aim = aim; track.firedAt = birth;
      recordAim(track.samples, birth, aim);
      for (const key of this.shotBucketKeys(shot)) {
        const bucket = this.shotBuckets.get(key) ?? new Set<Shot>();
        bucket.add(shot);
        this.shotBuckets.set(key, bucket);
      }
    }
    advance(stop ?? 1); track.time = until;
    const turned = Math.abs(aimDelta(initialAim, track.aim));
    if (track.settling && !supportMoved && span === 0 && turned >= 1e-9) track.revision = this.nextAimRevision++;
    if (turned < 1e-9) track.settling = false;
  }

  private jumpSettings(kind: JumpParticleKind) {
    return kind === 'first' ? this.config.jumpBurst : kind === 'second' ? this.config.doubleJumpBurst : this.config.jumpTrail;
  }

  jumpEffectEnabled(kind: JumpParticleKind): boolean {
    const settings = this.jumpSettings(kind);
    return settings.size > 0 && ('count' in settings ? settings.count : settings.rate) > 0;
  }

  jumpParticlePose(particle: JumpParticle): { x: number; y: number; alpha: number; size: number } {
    const age = this.realTime - particle.bornAt;
    return {
      x: particle.x + particle.vx * age,
      y: particle.y + particle.vy * age - (particle.kind === 'trail' ? 0 : 40 * age * age),
      alpha: Math.max(0, 1 - age / particle.life),
      size: Math.max(1, Math.ceil(particle.size * (1 - age / particle.life))),
    };
  }

  private emitJumpParticles(kind: JumpParticleKind, count: number, x: number, y: number): void {
    if (!this.jumpEffectEnabled(kind)) return;
    const settings = this.jumpSettings(kind);
    for (let i = 0; i < count; i++) {
      const id = this.nextJumpParticle++, random = hash(this.seed, id + 991) / 0xffffffff;
      const angle = i * 2.399 + random * Math.PI * 2;
      if (this.jumpParticles.length === MAX_JUMP_PARTICLES) this.jumpParticles.shift();
      this.jumpParticles.push({
        id, kind, x: x + cos(angle) * settings.spread / 2,
        y: y + 1 + sin(angle) * settings.spread / 4,
        vx: cos(angle) * settings.speed * (kind === 'trail' ? .3 : 1),
        vy: kind === 'trail' ? -settings.speed : sin(angle) * settings.speed * .6 - settings.speed * .2,
        bornAt: this.realTime, life: settings.life, size: settings.size,
      });
    }
  }

  step(input: Input = EMPTY_INPUT, dt = STEP, reducedEffects = false): void {
    if (this.paused || this.gameOver) return;
    if (!(dt > 0 && dt <= 1 / 30)) throw new Error('Simulation requires a positive fixed step of at most 1/30s');
    const poweredThrough = (this.copilotUntil - this.realTime) / dt;
    const protectedThrough = (this.copilotUntil + COPILOT_DAMAGE_GRACE - this.realTime) / dt;
    const boostedTime = Math.min(dt, Math.max(0, this.copilotUntil - this.realTime));
    this.realTime += dt;
    if (reducedEffects) this.jumpParticles.length = 0;
    for (let i = this.jumpParticles.length - 1; i >= 0; i--) {
      const particle = this.jumpParticles[i]!;
      if (this.realTime - particle.bornAt >= particle.life || !this.jumpEffectEnabled(particle.kind)) this.jumpParticles.splice(i, 1);
    }
    const oldWorldY = this.playerWorldY;
    const oldTransitionAge = this.transition?.age ?? 0;
    const wasGrounded = this.player.grounded;
    this.player.invulnerable = Math.max(0, this.player.invulnerable - dt);
    const jump = input.jump && (input.jumpPressed === true || !this.held.jump);
    const fork = input.branch && !this.held.branch;
    if (!this.transition) this.mergeWait = Math.max(0, this.mergeWait - dt);
    if (!input.merge) { this.endMergeHold(); this.mergeBlocked = false; }
    if (fork && input.merge) { this.endMergeHold(); this.mergeBlocked = true; }
    const merge = input.merge && !this.mergeBlocked && (!this.held.merge || this.mergeWait === 0);
    this.held = { jump: input.jump, branch: input.branch, merge: input.merge };
    if (fork) this.branch(input.forkTargets ?? forkTargets(this));
    else if (merge) this.merge();
    if (jump && (this.player.grounded || this.airJumpReady)) {
      const airborne = !this.player.grounded;
      if (airborne) this.airJumpReady = false;
      const speed = Math.sqrt(2 * this.config.physics.gravity * this.config.physics.jumpHeight);
      let liftVelocity = 0;
      if (this.transition?.kind === 'branch') {
        const height = this.surfaceAt(this.depth, this.player.x, this.transitionDuration).height -
          this.surfaceAt(this.depth - 1, this.player.x).height;
        // Support displacement is still applied once below. This one-shot reward
        // follows eased progress, not the lift's early-peaking instantaneous speed.
        const rise = Math.max(0, height);
        const limit = Math.sqrt(speed * speed + 2 * this.config.physics.gravity * rise) - speed;
        liftVelocity = Math.min(limit, rise / this.transitionDuration) * this.branchLift(this.transition.age + dt);
      }
      this.player.vy = speed + liftVelocity;
      this.jumpFlight = {
        height: this.config.physics.jumpHeight, liftVelocity, age: 0, rise: 0,
        holdWindow: speed / this.config.physics.gravity, released: false,
      };
      this.player.grounded = false;
      if (!reducedEffects) this.emitJumpParticles(airborne ? 'second' : 'first',
        airborne ? this.config.doubleJumpBurst.count : this.config.jumpBurst.count, this.player.x, oldWorldY);
      this.events.push(airborne ? 'air-jump' : 'jump');
      this.tutorial.jumped = true;
    }
    if (this.jumpFlight && !input.jump && !this.jumpFlight.released) {
      const flight = this.jumpFlight;
      flight.released = true;
      const held = Math.max(0, Math.min(1, (flight.age - dt) / Math.max(dt, flight.holdWindow - dt)));
      const target = flight.height * (0.5 + 0.5 * held);
      const launch = Math.sqrt(2 * this.config.physics.gravity * target) + flight.liftVelocity;
      if (this.player.vy > 0) this.player.vy = Math.min(this.player.vy, Math.sqrt(Math.max(0, launch * launch - 2 * this.config.physics.gravity * flight.rise)));
    }
    if (this.transition) {
      this.transition.age += dt;
      if (this.transition.age + 1e-9 >= this.transitionDuration) this.transition.age = this.transitionDuration;
    }

    const oldX = this.player.x;
    const oldTime = this.time;
    const supportShift = this.transition ? this.surfaceAt(this.depth, oldX).height - this.surfaceAt(this.depth, oldX, oldTransitionAge).height : 0;
    let verticalPosition = oldWorldY + supportShift;
    if (!this.player.grounded) {
      const rise = this.player.vy * dt - 0.5 * this.config.physics.gravity * dt * dt;
      verticalPosition += rise;
      if (this.jumpFlight) { this.jumpFlight.rise += rise; this.jumpFlight.age += dt; }
      this.player.vy -= this.config.physics.gravity * dt;
    }
    const move = Math.sign(input.move);
    this.axis = move;
    if (move !== 0) this.player.facing = move < 0 ? -1 : 1;
    let physicalDepth = this.currentDepth;
    const hazards = this.nearby(oldX - this.attackRange - 60, oldX + this.attackRange + 60);
    const grounds = [new Map<number, Float64Array>(), new Map<number, Float64Array>()];
    const heightAt = (depth: number, x: number, previous = false): number => {
      const cache = grounds[Number(previous)]!;
      let heights = cache.get(x);
      if (!heights) {
        heights = new Float64Array(this.branches.length);
        for (let d = 1; d <= this.depth; d++) {
          heights[d] = this.surfaceHeight(d, x, heights[d - 1]!, previous ? oldTransitionAge : this.transition?.age ?? 0);
        }
        cache.set(x, heights);
      }
      return heights[depth]!;
    };
    const movePlayer = (from: number, to: number, fromFoot: number, previous: boolean): number => {
      let x = Math.max(this.mapStart + PLAYER_WIDTH / 2, to);
      const proposedGround = this.surfaceAt(this.depth, x).height;
      const proposedFoot = this.player.grounded ? proposedGround : Math.max(proposedGround, verticalPosition);
      for (const hazard of hazards) {
        if (hazard.kind !== 'gate') continue;
        const pose = this.pose(hazard, oldTime);
        if (!pose.active) continue;
        const left = pose.x - 26, right = pose.x + 26;
        const edge = from <= left && x > left ? left : from >= right && x < right ? right : null;
        if (edge === null) continue;
        const ratio = (edge - from) / (x - from);
        if (ratio < poweredThrough - 1e-9) continue;
        const foot = fromFoot + (proposedFoot - fromFoot) * ratio;
        for (let depth = 0; depth <= this.depth; depth++) {
          if (hazard.x < this.branches[depth]!.forkX || !this.isOrdinaryActive(depth, hazard)) continue;
          if (this.departingSwitchBodies.has(`${this.branches[depth]!.id}/${hazard.id}`)) continue;
          const beforeFloor = heightAt(depth, hazard.x, previous);
          const floor = beforeFloor + (heightAt(depth, hazard.x) - beforeFloor) * ratio;
          if (foot < floor + 29 && foot + PLAYER_HEIGHT > floor) { x = edge; break; }
        }
      }
      return x;
    };
    this.player.x = movePlayer(oldX, oldX + move * this.config.character.speed * (dt + boostedTime), oldWorldY, true);
    const displacement = this.player.x - oldX;
    if (this.pushVelocity) {
      const remaining = Math.max(0, Math.abs(this.pushVelocity) - HIT_PUSH_DECAY * dt) * Math.sign(this.pushVelocity);
      const pushTime = Math.min(dt, Math.abs(this.pushVelocity) / HIT_PUSH_DECAY);
      const ground = this.surfaceAt(this.depth, this.player.x).height;
      this.player.x = movePlayer(this.player.x, this.player.x + (this.pushVelocity + remaining) * pushTime / 2,
        this.player.grounded ? ground : Math.max(ground, verticalPosition), false);
      this.pushVelocity = remaining;
    }
    const ground = this.surfaceAt(this.depth, this.player.x);
    physicalDepth = ground.depth;
    if (this.player.grounded) this.player.y = 0;
    else {
      this.player.y = verticalPosition - ground.height;
      if (this.player.y <= 0) {
        this.player.y = 0; this.player.vy = 0; this.player.grounded = true;
        this.jumpFlight = null;
        this.airJumpReady = true;
      }
    }
    if (!wasGrounded && this.player.grounded) this.events.push('land');
    // Only collision-resolved input movement drives environmental time, never recoil.
    this.time += displacement / this.config.character.speed;
    this.direction = Math.sign(displacement);
    this.maxX = Math.max(this.maxX, this.player.x);
    this.ensurePathCoins(this.player.x - CHUNK, this.player.x + CHUNK * 2);
    const acquired = this.collectPowerups(oldX, oldWorldY, oldTime);
    this.damageImmunity.length = 0;
    if (protectedThrough > 0) this.damageImmunity.push([0, protectedThrough]);
    if (acquired !== null) this.damageImmunity.push([acquired, Infinity]);
    if (Math.abs(this.player.x - 64) > UNIT) this.tutorial.moved = true;
    if (this.transition?.kind === 'merge') this.convertMergeTargets();
    this.stepCoins(dt);
    this.stepMagnet(dt, oldX, oldWorldY);
    const poweredWindows: [number, number][] = [];
    if (poweredThrough > 0) poweredWindows.push([0, poweredThrough]);
    if (acquired !== null) poweredWindows.push([acquired, Infinity]);

    for (const hazard of hazards) {
      if (hazard.x < this.branches[physicalDepth]!.forkX || this.isConverted(physicalDepth, hazard.id)) continue;
      if (this.isSwitch(physicalDepth, hazard.id)) {
        const before = this.switchPose(physicalDepth, hazard, oldTime, oldTransitionAge);
        const target = this.switchPose(physicalDepth, hazard);
        const contact = sweptContact(oldX - before.x, oldWorldY + PLAYER_HEIGHT / 2 - before.y,
          this.player.x - target.x, this.playerWorldY + PLAYER_HEIGHT / 2 - target.y, 18, 18);
        if (!this.transition && contact !== null && this.stage(hazard.id)) {
          this.bursts.push({ x: before.x + (target.x - before.x) * contact, branchId: this.top.id, age: 0, kind: 'stage' });
        }
      }
    }
    const contacts: { at: number; hazard: Encounter; depth: number; destroy: boolean; x: number; worldY: number; direction: number }[] = [];
    for (const hazard of hazards) {
      const before = this.pose(hazard, oldTime);
      const after = this.pose(hazard);
      if (Math.min(before.x, after.x) > Math.max(oldX, this.player.x) + 26 ||
        Math.max(before.x, after.x) < Math.min(oldX, this.player.x) - 26) continue;
      const beforeH = hazard.kind === 'gate' ? (before.active ? 29 : 4) : hazard.kind === 'spinner' ? 11 : 17;
      const afterH = hazard.kind === 'gate' ? (after.active ? 29 : 4) : beforeH;
      for (let depth = 0; depth <= this.depth; depth++) {
        if (hazard.x < this.branches[depth]!.forkX || !this.isOrdinaryActive(depth, hazard)) continue;
        if (this.departingSwitchBodies.has(`${this.branches[depth]!.id}/${hazard.id}`)) continue;
        const beforeY = heightAt(depth, before.x, true) + before.y, afterY = heightAt(depth, after.x) + after.y;
        const ax = oldX - before.x, bx = this.player.x - after.x;
        const ay = oldWorldY + PLAYER_HEIGHT / 2 - beforeY - beforeH / 2;
        const by = this.playerWorldY + PLAYER_HEIGHT / 2 - afterY - afterH / 2;
        const width = PLAYER_HURT_WIDTH / 2 + (hazard.kind === 'gate' ? 13 : 9);
        const height = PLAYER_HURT_HEIGHT / 2 + Math.max(beforeH, afterH) / 2;
        const hit = sweptContact(ax, ay, bx, by, width, height);
        if (hit === null) continue;
        let destroyAt: number | null = null;
        for (const [start, end] of poweredWindows) {
          const to = Math.min(1, end);
          if (start > to) continue;
          const local = sweptContact(ax + (bx - ax) * start, ay + (by - ay) * start,
            ax + (bx - ax) * to, ay + (by - ay) * to, width, height);
          if (local === null) continue;
          const at = start + (to - start) * local;
          if (at < end - 1e-9) destroyAt = Math.min(destroyAt ?? 1, at);
        }
        const add = (at: number, destroy: boolean): void => {
          contacts.push({ at, hazard, depth, destroy, x: before.x + (after.x - before.x) * at,
            worldY: beforeY + (afterY - beforeY) * at, direction: ax + (bx - ax) * at });
        };
        if ((before.active || after.active) && (destroyAt === null || hit < destroyAt - 1e-9)) add(hit, false);
        if (destroyAt !== null) add(destroyAt, true);
      }
    }
    for (const contact of contacts.sort((a, b) => a.at - b.at || Number(b.destroy) - Number(a.destroy))) {
      if (this.gameOver || !this.isOrdinaryActive(contact.depth, contact.hazard)) continue;
      if (contact.destroy) {
        if (contact.hazard.kind === 'shooter' && contact.at > 0) {
          for (let depth = contact.depth; depth <= this.depth; depth++) {
            if (contact.hazard.x >= this.branches[depth]!.forkX && this.isOrdinaryActive(depth, contact.hazard) &&
              Math.abs(heightAt(depth, contact.hazard.x) - this.playerWorldY) <= this.attackRange) {
              this.stepTurret(contact.hazard, depth, oldTime, this.time, oldTransitionAge, dt, oldX, oldWorldY, contact.at);
            }
          }
        }
        this.convertTarget(contact.depth, contact.hazard, contact.x,
          { worldY: contact.worldY, time: oldTime + (this.time - oldTime) * contact.at });
      } else this.hurt(contact.direction, contact.at);
    }

    // Keep the whole swept exit step protected; its starting bounds can still overlap.
    for (const [key, { branchId, hazard }] of this.departingSwitchBodies) {
      const depth = this.branches.findIndex(branch => branch.id === branchId);
      const pose = this.pose(hazard), height = hazard.kind === 'gate' ? 29 : hazard.kind === 'spinner' ? 11 : 17;
      if (this.gameOver || depth < 0 || !this.isOrdinaryActive(depth, hazard) ||
        Math.abs(this.player.x - pose.x) > (hazard.kind === 'gate' ? 26 : 22) ||
        this.playerWorldY > this.surfaceAt(depth, pose.x).height + pose.y + height) this.departingSwitchBodies.delete(key);
    }

    // Branch support moves on action time; rendering still never advances aim or fires.
    const liveTurrets = new Set<string>();
    for (let depth = 0; depth <= this.depth; depth++) {
      const branch = this.branches[depth]!;
      for (const hazard of hazards) {
        if (hazard.kind === 'shooter' && hazard.x >= branch.forkX && this.isOrdinaryActive(depth, hazard) &&
          Math.abs(heightAt(depth, hazard.x) - this.playerWorldY) <= this.attackRange) {
          const key = `${branch.id}/${hazard.id}`;
          liveTurrets.add(key);
          this.stepTurret(hazard, depth, oldTime, this.time, oldTransitionAge, dt, oldX, oldWorldY);
        }
      }
    }
    for (const key of this.turretAims.keys()) if (!liveTurrets.has(key)) this.turretAims.delete(key);
    const worldY = this.playerWorldY;
    for (const shot of this.shotsNear(Math.min(oldX, this.player.x) - PLAYER_WIDTH, Math.max(oldX, this.player.x) + PLAYER_WIDTH, Math.min(oldWorldY, worldY) - 12, Math.max(oldWorldY, worldY) + 30)) {
      if (shot.retired) continue;
      const lo = Math.max(Math.min(oldTime, this.time), shot.birth);
      const hi = Math.min(Math.max(oldTime, this.time), shot.birth + this.config.enemies.shotLife);
      if (lo > hi || (oldTime === this.time && !this.shotPose(shot))) continue;
      const startTime = this.direction < 0 ? hi : lo;
      const endTime = this.direction < 0 ? lo : hi;
      const span = this.time - oldTime;
      const startRatio = span === 0 ? 0 : (startTime - oldTime) / span;
      const endRatio = span === 0 ? 1 : (endTime - oldTime) / span;
      const startX = shot.x + shot.vx * (startTime - shot.birth);
      const endX = shot.x + shot.vx * (endTime - shot.birth);
      const startY = shot.y + shot.vy * (startTime - shot.birth);
      const endY = shot.y + shot.vy * (endTime - shot.birth);
      const relativeStartX = oldX + (this.player.x - oldX) * startRatio - startX;
      const relativeEndX = oldX + (this.player.x - oldX) * endRatio - endX;
      const contact = sweptContact(
        relativeStartX,
        oldWorldY + (worldY - oldWorldY) * startRatio + PLAYER_HEIGHT / 2 - startY,
        relativeEndX,
        oldWorldY + (worldY - oldWorldY) * endRatio + PLAYER_HEIGHT / 2 - endY, PLAYER_HURT_WIDTH / 2 + 2, PLAYER_HURT_HEIGHT / 2 + 2,
      );
      if (contact !== null) this.hurt(relativeStartX * (1 - contact) + relativeEndX * contact || shot.vx * this.direction,
        startRatio + (endRatio - startRatio) * contact);
    }
    for (const shot of this.orphanedShots) if (this.time <= shot.birth || !shotPosition(shot, this.time, this.config.enemies.shotLife)) this.retireShot(shot);
    for (const coin of this.coinsNear(this.player.x - 14, this.player.x + 14)) {
      if (coin.branchId === this.branches[physicalDepth]!.id && Math.abs(this.player.x - coin.x) < 13 &&
        Math.abs(this.playerWorldY + PLAYER_HEIGHT / 2 - this.surfaceAt(physicalDepth, coin.x).height - this.coinY(coin)) < 18 && this.realTime - coin.bornAt > 0.12 && !this.transition) {
        this.claimCoin(coin);
      }
    }
    if (this.realTime + 1e-9 >= this.nextCoinLaunch && this.coinFlights.length < MAX_COIN_FLIGHTS) {
      const coin = this.pendingCoinPickups.values().next().value;
      if (coin) this.launchCoin(coin, reducedEffects);
    }
    this.stepCoinFlights();
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      this.bursts[i]!.age += dt;
      if (this.bursts[i]!.age > Math.max(this.config.effects.particleLife, this.config.effects.shakeDuration)) this.bursts.splice(i, 1);
    }
    if (!this.gameOver && this.transition?.age === this.transitionDuration) {
      if (this.transition.kind === 'merge') {
        this.completeMerge();
        this.mergeWait = this.config.branches.holdDelay;
        if (input.merge && !this.mergeBlocked) {
          this.mergeCombo++;
          if (!this.comboFlourished && this.mergeCombo === this.config.audio.successThreshold) {
            this.comboFlourished = true;
            this.events.push('combo');
          }
        }
      }
      this.transition = null;
    }
    if (!reducedEffects && !this.player.grounded && this.jumpFlight && this.jumpEffectEnabled('trail')) {
      this.trailCarry += this.config.jumpTrail.rate * dt;
      const count = Math.floor(this.trailCarry);
      this.trailCarry -= count;
      this.emitJumpParticles('trail', count, this.player.x, this.playerWorldY);
    } else this.trailCarry = 0;
    this.camera.update(dt, { x: this.player.x, ground: this.playerWorldY - this.player.y,
      axis: this.axis, depth: this.depth, physicalDepth: this.currentDepth, mapStart: this.mapStart }, this.config.camera);
  }
}
