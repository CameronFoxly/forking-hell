import Phaser from 'phaser';
import { parseCharacterAtlas, type Clip, type HitFlash } from '../src/character';
import { lightingStrength } from '../src/character-lighting';
import { applyPixelComposition } from '../src/pixel';
import { WorldRenderer } from '../src/renderer';
import { encounters, firingTime, Simulation, STEP } from '../src/simulation';
import { firstShooter, SHOOTER_SEED } from './encounter-fixtures';
import { attachCrt } from '../src/crt';
import { attachColorCorrection } from '../src/color-correction';
import { NEUTRAL_COLOR, type ColorCorrection } from '../src/color';
import type { Tuning } from '../src/tuning';
import { COIN_HUD } from '../src/coin-flight';
import { COIN_ART, coinFrame } from '../src/coin-appearance';
import { starsInView } from '../src/starfield';
import { turretMuzzle } from '../src/turret';
import { startupFrame } from '../src/startup';
import { replayFixture } from './replay-fixture';
import { RankedReplay } from '../src/replay';
import { encodeNumbers } from '../src/replay-format';

type ProbeResult = { native: string; filtered: string; screen: string; left: number; top: number; x: number; y: number; pitch: number; filter: number[] };
type JunctionResult = { image: string; left: number; top: number; forks: { x: number; y: number; end: number }[]; supports: number[]; depth: number; danger: boolean; converted: boolean };
type CrawlerFrame = { phase: string; image: string; left: number; top: number; time: number; x: number; y: number; anchor: { x: number; y: number } | null; covered: string[] };
type BackgroundView = { zoom: number; x: number; y: number; scale: number; depth: number; mobile: boolean; crt: boolean };
type BackgroundResult = {
  native: string; screen: string; left: number; top: number; width: number; height: number;
  x: number; y: number; pitch: number; stars: ReturnType<typeof starsInView>;
};
type FeedbackSample = { frame: number; flash: boolean; age: number; time: number; count: number; opaque: number; white: number; wrongColor: number; alpha: number };
type HudView = {
  health: number; at: number; invulnerable?: number; hitFlash?: HitFlash; reduced?: boolean;
  best?: number; coins?: number; lesson?: boolean; gameOver?: boolean; scale?: number; crt?: boolean;
  paused?: boolean; steps?: number; worldTime?: number;
  powered?: boolean; heal?: boolean; impactAt?: number; recordEligible?: boolean; started?: boolean;
  hues?: ColorCorrection; content?: boolean; glow?: boolean;
};
type LightingView = {
  clip?: Clip; index?: number; facing?: -1 | 1; distance?: number; depth?: number;
  settings?: Partial<Tuning['characterLighting']>; zoom?: number; scale?: number; pan?: number;
  reduced?: boolean; hitFlash?: HitFlash; health?: number; invulnerable?: number; powered?: boolean; at?: number;
};
type WalkerView = {
  time: number; period?: number; speed?: number; zoom?: number; scale?: number;
  depth?: number; activated?: boolean; opacity?: number; merges?: number; kind?: 'patrol' | 'jumper';
};
declare global { interface Window {
  replayRenderProbe: (mode: 'travel' | 'forks', cadence: number) => { final: string; verified: string; restored: string };
  coinFeedbackProbe: (reduced: boolean, steps: number) => Promise<{ samples: FeedbackSample[]; images: { name: string; image: string }[]; count: number; hudWrong: number }>;
  placementProbe: (depth: number, time: number) => Promise<{ image: string; pickup: { x: number; y: number }; coins: WorldRenderer['coinDraws']; zoom: number }>;
  monitorProbe: (view: { x?: number; y?: number; color?: number; seconds?: number; enabled?: boolean; scale?: number; hues?: ColorCorrection }) =>
    Promise<{ image: string; lightSize: number[] }>;
  coinArtProbe: (view: { time: number; phase?: number; kind?: 'path' | 'drop'; zoom?: number; scale?: number; reenter?: boolean;
    reduced?: boolean; shimmer?: number; actionTime?: number; visible?: boolean; flightAge?: number; hues?: ColorCorrection;
    depth?: number; offset?: number; height?: number }) => Promise<{
    authored: string; filtered: string; screen: string; rect: number[]; screenRect: number[]; pitch: number; unchanged: boolean;
    frame: number; flightFrame: number | null; hudRect: number[]; flightRect: number[] | null; pixelScales: number[]; groundScan: number[];
  }>;
  pickupProbe: (time: number, zoom?: number, scale?: number, reenter?: boolean, visible?: boolean) => Promise<{
    authored: string; filtered: string; screen: string; rect: number[]; screenRect: number[]; pitch: number;
    pose: { x: number; y: number; frame: number }; unchanged: boolean;
  }>;
  graphProbe: (view: { depth?: number; staged?: boolean; merges?: number; collapse?: number; zoom?: number; scale?: number; pan?: number; reenter?: boolean }) => Promise<{
    native: string; filtered: string; screen: string; left: number; top: number; x: number; y: number; pitch: number;
    nodes: { x: number; y: number }[]; lines: { y: number; active: boolean }[];
    marks: { x: number; y: number; branchId: number }[]; unchanged: boolean;
  }>;
  walkerProbe: (view: WalkerView) => Promise<{
    authored: string; filtered: string; screen: string; rects: number[][]; screenRects: number[][];
    pitch: number; time: number; switches: number; converted: boolean; authoredVisible: boolean; facing: number;
  }>;
  turretProbe: (view: { angle: number; charge?: number; zoom?: number; scale?: number; pan?: number; activated?: boolean; opacity?: number }) =>
    Promise<{ authored: string; filtered: string; screen: string; rect: number[]; screenRect: number[]; pitch: number; aim: { x: number; y: number } }>;
  lightingProbe: (view: LightingView) => Promise<{
    native: string; filtered: string; screen: string; rect: number[];
    distance: number; strength: number; enabled: boolean; passes: number;
  }>;
  hudProbe: (view: HudView) => Promise<{ image: string; actionTime: number; worldTime: number; health: number; numberScale: number; unchanged: boolean }>;
  backgroundProbe: (view: BackgroundView) => Promise<BackgroundResult>;
  backgroundSweep: (frames: number, direction?: number) => Promise<{ drawMs: number[]; frameMs: number[] }>;
  renderProbe: (zoom: number, pan: number, scale: number) => Promise<ProbeResult>;
  junctionProbe: (staged: boolean, merges: number, pan: number) => Promise<JunctionResult>;
  tweenProbe: (kind: 'branch' | 'merge', progress: number, nested: boolean | 'backtracked', zoom: number) => Promise<{ image: string; left: number; top: number; points: number[][]; end: number[]; foot: number[]; worldY: number }>;
  effectProbe: (enabled: boolean, config?: Partial<Tuning['crt']>, started?: boolean, mobile?: boolean) => Promise<string>;
  muzzleProbe: (kind: 'branch' | 'merge') => Promise<{ image: string; left: number; top: number; points: { x: number; y: number }[] }>;
  shakeProbe: () => Promise<{ before: number; midair: number; landed: number; pulse: number; paused: number; reduced: number; expired: number; restarted: number; motion: number; time: number }>;
  forkViewProbe: (zoom: number, scale: number, side: string, offset: number, kind: 'shooter' | 'patrol' | 'jumper' | 'switch', time?: number) => Promise<{ baseline: string; image: string; visible: boolean; covered: boolean; afterPan: boolean; rendered: number }>;
  crawlerProbe: (depth: number, staged: boolean) => Promise<CrawlerFrame[]>;
  coinFlightProbe: (zoom: number, pan: number, scale: number) => Promise<{
    endpoint: { id: string; x: number; y: number; alpha: number }; changedGold: number[]; hudGold: number; reducedTravel: number;
    earlyPixels: { x: number; y: number; count: number }[];
  }>;
  switchPaletteProbe: (scale: number, mobile: boolean, enabled: boolean) => Promise<{ image: string; colors: number[] }>;
} }
class Probe extends Phaser.Scene {
  preload(): void {
    this.load.image('octocat', '/assets/octocat.png');
    this.load.image('octocat-lighting', '/assets/octocat-lighting.png');
    this.load.json('octocat-atlas', '/assets/octocat.json');
    this.load.atlas('hazards', '/assets/hazards.png', '/assets/hazards.json');
    this.load.atlas('shooter', '/assets/shooter.png', '/assets/shooter.json');
    this.load.spritesheet('walker', '/assets/walker.png', { frameWidth: 26, frameHeight: 26 });
    this.load.atlas('jumper', '/assets/jumper.png', '/assets/jumper.json');
    this.load.atlas('copilot', '/assets/copilot.png', '/assets/copilot.json');
    this.load.spritesheet('coin', '/assets/coin.png', { frameWidth: COIN_ART.width, frameHeight: COIN_ART.height });
    this.load.image('coin-static', '/assets/coin-static.png');
  }
  create(): void {
    const atlas = parseCharacterAtlas(this.cache.json.get('octocat-atlas'), 130, 135);
    for (const frames of Object.values(atlas)) for (const f of frames) this.textures.get('octocat').add(f.key, 0, f.x, f.y, f.w, f.h);
    let simulation = new Simulation();
    simulation.player.x = 160;
    simulation.paused = true;
    const world = new WorldRenderer(this);
    const palette = applyPixelComposition(this, world.composition, 'ForkPalette', () => world.characterLighting, world.authored);
    const crt = attachCrt(this);
    const colorCorrection = attachColorCorrection(this);
    const frame = atlas.Idle[0]!;
    const draw = (): void => world.draw(simulation, { started: true, reducedMotion: true, best: 0, touch: false, delta: 0 }, frame, 'Idle', 0);
    draw();
    window.replayRenderProbe = (mode, cadence) => {
      const fixture = replayFixture(11, 1800, mode, (game, tick) => {
        if (tick % cadence) return;
        world.draw(game, { started: true, reducedMotion: true, best: 0, touch: false, delta: cadence / 144 }, frame, 'Idle', 0);
      });
      const verified = new RankedReplay(11);
      let restored = new RankedReplay(11);
      for (const chunk of fixture.chunks) {
        verified.apply(chunk);
        restored = RankedReplay.restore(restored.apply(chunk));
      }
      return { final: fixture.final, verified: encodeNumbers(verified.simulation.checkpoint()), restored: encodeNumbers(restored.simulation.checkpoint()) };
    };
    window.placementProbe = async (depth, time) => {
      simulation = new Simulation(0);
      const pickup = simulation.collectiblesNear(480, 2100).find(pickup => pickup.kind === 'copilot')!;
      simulation.player.x = pickup.x - 100; simulation.step();
      for (let n = 0; n < depth; n++) {
        simulation.branch([]);
        while (simulation.transition) simulation.step();
      }
      simulation.time = time; simulation.paused = true;
      this.scale.resize(1440, 810); world.resize(3); draw();
      simulation.camera.centerX = pickup.x; simulation.camera.centerY = 49; simulation.camera.zoom = 1;
      world.draw(simulation, { started: true, reducedMotion: false, best: 0, touch: false, delta: 0 }, frame, 'Idle', 0);
      crt.suspend(); colorCorrection.update(NEUTRAL_COLOR);
      await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
      const pose = simulation.collectiblePose(pickup);
      return { image: this.game.canvas.toDataURL(), zoom: world.camera.zoom,
        pickup: { x: world.camera.x(pose.x), y: world.camera.y(pose.y) }, coins: world.coinDraws.map(coin => ({ ...coin })) };
    };
    window.coinFeedbackProbe = async (reduced, steps) => {
      simulation = new Simulation(42, undefined, () => [],
        (_seed, chunk) => chunk ? [] : [{ id: 'feedback', x: 64, y: 13, phase: .4 }], () => []);
      simulation.time = .1;
      this.scale.resize(480, 270); world.resize(1); colorCorrection.update(NEUTRAL_COLOR); crt.suspend();
      const readSource = (key: string) => {
        const image = this.textures.get(key).getSourceImage() as HTMLImageElement;
        const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
        const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height);
      };
      const source = readSource('coin'), icon = readSource('coin-static'), samples: FeedbackSample[] = [];
      const images: { name: string; image: string }[] = [];
      const gl = (this.game.renderer as Phaser.Renderer.WebGL.WebGLRenderer).gl;
      let rendered = 0, hold = 0;
      return new Promise(resolve => {
        const advance = () => {
          simulation.setPaused(hold > 0);
          for (let i = 0; i < steps; i++) simulation.step(undefined, STEP, reduced);
          if (hold) hold--;
          world.draw(simulation, { started: true, reducedMotion: reduced, best: 0, touch: false, delta: 0 }, frame, 'Idle', 0);
          crt.suspend();
        };
        const capture = () => {
          const flight = world.coinFlightScreens[0], data = simulation.coinFlights[0];
          if (flight && data) {
            const pixels = new Uint8Array(10 * 12 * 4);
            gl.readPixels(flight.x - 5, 270 - flight.y - 6, 10, 12, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
            let opaque = 0, white = 0, wrongColor = 0;
            for (let y = 0; y < 12; y++) for (let x = 0; x < 10; x++) {
              const from = (y * 50 + flight.frame * 10 + x) * 4, to = ((11 - y) * 10 + x) * 4;
              if (!source.data[from + 3]) continue;
              opaque++;
              if ([0, 1, 2].every(c => pixels[to + c] === 255)) white++;
              if ([0, 1, 2].some(c => pixels[to + c] !== source.data[from + c])) wrongColor++;
            }
            samples.push({ frame: flight.frame, flash: flight.flash, alpha: flight.alpha, age: data.age,
              time: simulation.time, count: simulation.coinCount, opaque, white, wrongColor });
            if (flight.flash) { hold = 3; images.push({ name: 'flash.png', image: this.game.canvas.toDataURL() }); }
            else if (!images.some(image => image.name === 'rotating.png') && data.age > .2) images.push({ name: 'rotating.png', image: this.game.canvas.toDataURL() });
          }
          if (++rendered < 70) return;
          this.events.off(Phaser.Scenes.Events.UPDATE, advance); this.game.events.off(Phaser.Core.Events.POST_RENDER, capture);
          const pixels = new Uint8Array(10 * 12 * 4);
          gl.readPixels(COIN_HUD.x - 5, 270 - COIN_HUD.y - 6, 10, 12, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          let hudWrong = 0;
          for (let y = 0; y < 12; y++) for (let x = 0; x < 10; x++) {
            const from = (y * 10 + x) * 4, to = ((11 - y) * 10 + x) * 4;
            if (icon.data[from + 3] && [0, 1, 2, 3].some(c => icon.data[from + c] !== pixels[to + c])) hudWrong++;
          }
          images.push({ name: 'arrived.png', image: this.game.canvas.toDataURL() });
          resolve({ samples, images, count: simulation.coinCount, hudWrong });
        };
        this.events.on(Phaser.Scenes.Events.UPDATE, advance);
        this.game.events.on(Phaser.Core.Events.POST_RENDER, capture);
      });
    };
    window.monitorProbe = async view => {
      type VisibleObject = Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Visible;
      const visible = this.children.list.filter((child): child is VisibleObject =>
        'setVisible' in child && typeof child.setVisible === 'function' && 'visible' in child && child.visible === true);
      for (const child of visible) child.setVisible(false);
      const scale = view.scale ?? 2;
      this.scale.resize(480 * scale, 270 * scale);
      const canvas = this.game.canvas, g = this.add.graphics();
      try {
        g.fillStyle(0).fillRect(0, 0, canvas.width, canvas.height);
        if (view.color) g.fillStyle(view.color).fillRect(
          ((view.x ?? .5) - .035) * canvas.width, ((view.y ?? .5) - .035) * canvas.height,
          .07 * canvas.width, .07 * canvas.height);
        crt.update({ ...simulation.config.crt, enabled: Number(view.enabled ?? true) }, {
          width: canvas.width, height: canvas.height, cssWidth: 480 * scale, cssHeight: 270 * scale,
          worldPixelPitch: scale, mobile: false, reducedMotion: false, started: true,
        }, view.seconds === undefined ? undefined : startupFrame(view.seconds));
        colorCorrection.update(view.hues ?? NEUTRAL_COLOR);
        await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
        return { image: canvas.toDataURL(), lightSize: [...crt.lightSize] };
      } finally { g.destroy(); for (const child of visible) child.setVisible(true); }
    };
    window.coinArtProbe = async view => {
      simulation = new Simulation(42, undefined, () => [],
        (_seed, chunk) => chunk ? [] : [{ id: 'art', x: 200, y: 40, phase: view.phase ?? 0 }], () => []);
      simulation.step();
      for (let depth = 0; depth < (view.depth ?? 0); depth++) {
        simulation.player.x = 80 + depth * 48;
        simulation.branch([]);
        while (simulation.transition) simulation.step();
      }
      const coin = [...simulation.coins.values()].find(coin => coin.branchId === simulation.top.id)!;
      for (const other of simulation.coins.values()) other.collected = other !== coin;
      coin.kind = view.kind ?? 'path';
      if (view.offset !== undefined) coin.x = (simulation.depth ? simulation.top.forkX : 200) + view.offset;
      coin.y = view.height ?? coin.y;
      coin.collected = view.visible === false;
      if (view.depth || view.height !== undefined) simulation.player.x = Math.max(coin.x + 60, simulation.top.forkX + simulation.unit + 60);
      simulation.bursts.length = 0;
      simulation.time = view.time; simulation.realTime = view.actionTime ?? 0;
      if (view.flightAge !== undefined) simulation.coinFlights.push({
        id: 'static-flight', originId: 'static-flight', x: 290, y: 60, startedAt: simulation.realTime - view.flightAge,
        age: view.flightAge, duration: .7, reduced: false, rotationTime: view.time, phase: 0,
      });
      simulation.config.coins.shimmer = view.shimmer ?? 0; simulation.paused = true;
      const before = JSON.stringify({ coin, time: simulation.time, action: simulation.realTime });
      const scale = view.scale ?? 1, zoom = view.zoom ?? 1;
      this.scale.resize(480 * scale, 270 * scale); world.resize(scale); draw();
      const render = () => world.draw(simulation, { started: true, reducedMotion: view.reduced ?? false,
        best: 0, touch: false, delta: 0 }, frame, 'Idle', 0);
      const support = simulation.surfaceAt(simulation.depth, coin.x).height;
      simulation.camera.zoom = zoom; simulation.camera.centerY = support + 49;
      if (view.reenter) { simulation.camera.centerX = 5000; render(); }
      simulation.camera.centerX = coin.x + 40.7; render(); crt.suspend();
      colorCorrection.update(view.hues ?? NEUTRAL_COLOR);
      await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
      render(); crt.suspend();
      await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
      const capture = (texture: Phaser.GameObjects.RenderTexture): Promise<string> => new Promise((resolve, reject) => {
        texture.snapshot(value => value instanceof HTMLImageElement ? resolve(value.src) : reject(new Error('Coin snapshot failed')));
      });
      const x = Math.round(coin.x) - COIN_ART.width / 2 - world.sourceLeft;
      const y = world.sourceTop - Math.round(simulation.coinWorldY(coin)) - COIN_ART.height / 2
        - (coin.kind === 'drop' ? COIN_ART.height / 2 - 5 : 0);
      const flight = world.coinFlightScreens[0];
      return {
        authored: await capture(world.authored),
        filtered: await capture(world.presentation), screen: this.game.canvas.toDataURL(), rect: [x, y, COIN_ART.width, COIN_ART.height],
        screenRect: [world.presentation.x + x * world.presentation.scaleX, world.presentation.y + y * world.presentation.scaleY],
        pitch: world.presentation.scaleX, unchanged: before === JSON.stringify({ coin, time: simulation.time, action: simulation.realTime }),
        frame: view.reduced ? 0 : coinFrame(simulation.time, coin.phase), flightFrame: flight?.frame ?? null,
        hudRect: [(COIN_HUD.x - COIN_ART.width / 2) * scale, (COIN_HUD.y - COIN_ART.height / 2) * scale, COIN_ART.width * scale, COIN_ART.height * scale],
        flightRect: flight ? [(flight.x - COIN_ART.width / 2) * scale, (flight.y - COIN_ART.height / 2) * scale,
          COIN_ART.width * scale, COIN_ART.height * scale] : null,
        pixelScales: world.pixelScales,
        groundScan: [x, world.sourceTop - Math.round(support) - 48, COIN_ART.width, 96],
      };
    };
    window.pickupProbe = async (time, zoom = 1, scale = 1, reenter = false, visible = true) => {
      const pickup = { id: 'copilot:0', kind: 'copilot' as const, x: 200, y: 14 };
      simulation = new Simulation(42, undefined, () => [], () => [], (_seed, cell) => cell || !visible ? [] : [pickup]);
      simulation.time = time; simulation.paused = true;
      this.scale.resize(480 * scale, 270 * scale); world.resize(scale); draw();
      simulation.camera.zoom = zoom; simulation.camera.centerY = 49;
      const before = simulation.collectiblePose(pickup);
      if (reenter) { simulation.camera.centerX = 5000; draw(); }
      simulation.camera.centerX = 240.7; draw(); crt.suspend();
      await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
      const capture = (texture: Phaser.GameObjects.RenderTexture): Promise<string> => new Promise((resolve, reject) => {
        texture.snapshot(value => value instanceof HTMLImageElement ? resolve(value.src) : reject(new Error('Pickup snapshot failed')));
      });
      const pose = simulation.collectiblePose(pickup);
      const x = Math.round(pose.x) - 9 - world.sourceLeft, y = world.sourceTop - Math.round(pose.y) - 6;
      return {
        authored: await capture(world.authored), filtered: await capture(world.presentation), screen: this.game.canvas.toDataURL(),
        rect: [x, y, 18, 12], screenRect: [world.presentation.x + x * world.presentation.scaleX, world.presentation.y + y * world.presentation.scaleY],
        pitch: world.presentation.scaleX, pose, unchanged: JSON.stringify(before) === JSON.stringify(pose),
      };
    };
    window.graphProbe = async view => {
      const target = { id: '0:0', kind: 'patrol' as const, x: 240, phase: 0, period: 3.6 };
      simulation = new Simulation(42, undefined, (_seed, chunk) => chunk ? [] : [target], () => [], () => []);
      simulation.time = .73;
      for (let i = 0; i < (view.depth ?? 0); i++) {
        simulation.player.x = 120 + i * 64;
        simulation.branch([target.id]); while (simulation.transition) simulation.step();
      }
      if (view.staged) simulation.stage(target.id);
      for (let i = 0; i < (view.merges ?? 0); i++) { simulation.merge(); while (simulation.transition) simulation.step(); }
      if (view.collapse !== undefined) {
        simulation.merge();
        const steps = Math.floor(view.collapse * simulation.transitionDuration / STEP);
        for (let i = 0; i < steps; i++) simulation.step();
      }
      simulation.config.effects.highlightStrength = 0;
      simulation.config.effects.particles = 0;
      simulation.paused = true;
      const scale = view.scale ?? 1;
      this.scale.resize(480 * scale, 270 * scale); world.resize(scale); draw();
      simulation.camera.zoom = view.zoom ?? 1;
      simulation.camera.centerY = 49;
      const before = JSON.stringify([...simulation.mergeCommits].map(([id, marks]) => [id, [...marks]]));
      if (view.reenter) { simulation.camera.centerX = 3000; draw(); }
      simulation.camera.centerX = 240 + (view.pan ?? 0); draw(); crt.suspend();
      await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
      const capture = (texture: Phaser.GameObjects.RenderTexture): Promise<string> => new Promise((resolve, reject) => {
        texture.snapshot(value => value instanceof HTMLImageElement ? resolve(value.src) : reject(new Error('Graph snapshot failed')));
      });
      return {
        native: await capture(world.composition), filtered: await capture(world.presentation), screen: this.game.canvas.toDataURL(),
        left: world.sourceLeft, top: world.sourceTop, x: world.presentation.x, y: world.presentation.y, pitch: world.presentation.scaleX,
        nodes: simulation.branches.slice(1).map((branch, i) => ({
          x: Math.round(branch.forkX), y: -Math.round(simulation.surfaceAt(i + 1, branch.forkX).height) + 1,
        })),
        lines: simulation.branches.map((_branch, i) => ({ y: -Math.round(simulation.surfaceAt(i, 320).height), active: simulation.depth === i })),
        marks: simulation.branches.flatMap((branch, depth) => [...(simulation.mergeCommits.get(branch.id) ?? [])].map(([, x]) => ({
          x: Math.round(x), y: -Math.round(simulation.surfaceAt(depth, x).height), branchId: branch.id,
        }))),
        unchanged: before === JSON.stringify([...simulation.mergeCommits].map(([id, marks]) => [id, [...marks]])),
      };
    };
    window.walkerProbe = async view => {
      const source = { id: '0:0', kind: view.kind ?? 'patrol', x: 160, phase: 0, period: view.period ?? 3.6 };
      simulation = new Simulation(42, undefined, (_seed, chunk) => chunk ? [] : [source], () => [], () => []);
      simulation.time = view.time;
      simulation.config.enemies.patrolSpeed = view.speed ?? simulation.config.enemies.patrolSpeed;
      simulation.config.effects.inactiveOpacity = view.opacity ?? 1;
      for (let depth = 0; depth < (view.depth ?? 0); depth++) {
        simulation.branch([source.id]); while (simulation.transition) simulation.step();
      }
      if (view.activated) simulation.stage(source.id);
      for (let i = 0; i < (view.merges ?? 0); i++) {
        simulation.merge(); while (simulation.transition) simulation.step();
      }
      simulation.paused = true;
      const scale = view.scale ?? 1;
      this.scale.resize(480 * scale, 270 * scale); world.resize(scale); draw();
      simulation.camera.zoom = view.zoom ?? 1; simulation.camera.centerX = 240; simulation.camera.centerY = 49;
      draw(); crt.suspend();
      await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
      const capture = (texture: Phaser.GameObjects.RenderTexture): Promise<string> => new Promise((resolve, reject) => {
        texture.snapshot(image => image instanceof HTMLImageElement ? resolve(image.src) : reject(new Error('Walker snapshot failed')));
      });
      const pose = simulation.pose(source);
      const height = source.kind === 'jumper' ? 36 : 26, origin = source.kind === 'jumper' ? 36 : 25;
      const rects = simulation.branches.flatMap((_branch, depth) => simulation.isOrdinaryActive(depth, source) ?
        [[Math.round(pose.x) - 13 - world.sourceLeft, world.sourceTop - Math.round(simulation.surfaceAt(depth, pose.x).height + pose.y) - origin, 26, height]] : []);
      return {
        authored: await capture(world.authored), filtered: await capture(world.presentation), screen: this.game.canvas.toDataURL(), rects,
        screenRects: rects.map(rect => [world.presentation.x + rect[0]! * world.presentation.scaleX, world.presentation.y + rect[1]! * world.presentation.scaleY]),
        pitch: world.presentation.scaleX, time: simulation.time, converted: simulation.isConverted(0, source.id),
        switches: simulation.branches.filter((_branch, depth) => simulation.isSwitch(depth, source.id)).length,
        authoredVisible: world.authored.visible, facing: pose.facing ?? 1,
      };
    };
    window.turretProbe = async view => {
      const source = { ...firstShooter(), x: 160 };
      simulation = new Simulation(42, undefined, (_seed, chunk) => chunk ? [] : [source], () => [], () => []);
      if (view.activated || view.opacity !== undefined) {
        simulation.branch([source.id]); while (simulation.transition) simulation.step();
        if (view.activated) simulation.stage(source.id);
      }
      simulation.config.effects.inactiveOpacity = view.opacity ?? 1;
      simulation.paused = true;
      const original = simulation.turretPose.bind(simulation);
      const aim = { x: Math.cos(view.angle), y: Math.sin(view.angle) };
      simulation.turretPose = (...args) => {
        const pose = original(...args);
        return { ...pose, aim, charge: view.charge ?? 0, muzzle: turretMuzzle(pose.pivot, aim) };
      };
      const scale = view.scale ?? 1;
      this.scale.resize(480 * scale, 270 * scale); world.resize(scale); draw();
      simulation.camera.zoom = view.zoom ?? 1; simulation.camera.centerX = 240 + (view.pan ?? 0); simulation.camera.centerY = 49;
      draw(); crt.suspend();
      await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
      const capture = (texture: Phaser.GameObjects.RenderTexture): Promise<string> => new Promise((resolve, reject) => {
        texture.snapshot(image => image instanceof HTMLImageElement ? resolve(image.src) : reject(new Error('Turret snapshot failed')));
      });
      const rect = [160 - 16 - world.sourceLeft, world.sourceTop - 13 - 16, 32, 32];
      return {
        authored: await capture(world.authored), filtered: await capture(world.presentation), screen: this.game.canvas.toDataURL(), rect,
        screenRect: [world.presentation.x + rect[0]! * world.presentation.scaleX, world.presentation.y + rect[1]! * world.presentation.scaleY, 32, 32],
        pitch: world.presentation.scaleX, aim,
      };
    };
    window.lightingProbe = async view => {
      simulation = new Simulation(42, undefined, () => [], () => [],
        (_seed, cell) => cell || !view.powered ? [] : [{ id: 'probe:copilot', kind: 'copilot', x: 160, y: 30 }]);
      simulation.player.x = 160;
      if (view.powered) simulation.step();
      for (let depth = 0; depth < (view.depth ?? 0); depth++) {
        simulation.branch([]);
        while (simulation.transition) simulation.step();
      }
      simulation.player.y = view.distance ?? 0; simulation.player.grounded = simulation.player.y === 0;
      simulation.player.facing = view.facing ?? 1; simulation.player.health = view.health ?? 3;
      simulation.player.invulnerable = view.invulnerable ?? 0;
      simulation.config.characterLighting = { ...simulation.config.characterLighting, ...view.settings };
      simulation.realTime = view.at ?? .25; simulation.paused = true;
      const scale = view.scale ?? 1;
      this.scale.resize(480 * scale, 270 * scale); world.resize(scale); draw();
      simulation.camera.zoom = view.zoom ?? 1; simulation.camera.centerX = 240 + (view.pan ?? 0);
      simulation.camera.centerY = simulation.playerWorldY - simulation.player.y + 49;
      const clip = view.clip ?? 'Idle', index = view.index ?? 0;
      world.draw(simulation, { started: true, reducedMotion: view.reduced ?? false, best: 0, touch: scale === 3,
        delta: 0, hitFlash: view.hitFlash }, atlas[clip][index]!, clip, index);
      crt.suspend();
      await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
      const capture = (texture: Phaser.GameObjects.RenderTexture): Promise<string> => new Promise((resolve, reject) => {
        texture.snapshot(image => image instanceof HTMLImageElement ? resolve(image.src) : reject(new Error('Lighting snapshot failed')));
      });
      const state = world.characterLighting!;
      return {
        native: await capture(world.composition), filtered: await capture(world.presentation), screen: this.game.canvas.toDataURL(),
        rect: [state.x, state.y, state.frame.w, state.frame.h], distance: state.distance,
        strength: lightingStrength(state.distance, state.settings), enabled: state.enabled, passes: palette.runs,
      };
    };
    window.hudProbe = async view => {
      simulation = new Simulation(42, undefined, view.content ? undefined : () => [], view.content ? undefined : () => [],
        (_seed, cell) => cell || !(view.powered || view.heal) ? [] :
          [{ id: 'probe:0', kind: view.powered ? 'copilot' : 'heart', x: 160, y: 30 }]);
      simulation.player.x = 160; simulation.player.health = view.health;
      simulation.player.invulnerable = view.invulnerable ?? 0;
      simulation.realTime = view.at; simulation.time = view.worldTime ?? 0;
      simulation.coinCount = view.coins ?? 0; simulation.gameOver = view.gameOver ?? false;
      if (view.impactAt !== undefined) simulation.coinImpacts.push({ id: 'credited', at: view.impactAt });
      simulation.paused = view.paused ?? true;
      if (view.powered || view.heal) {
        simulation.realTime = 0; simulation.paused = false;
        simulation.step(); simulation.realTime = view.at + STEP;
        simulation.paused = view.paused ?? true;
      }
      for (let i = 0; i < (view.steps ?? 0); i++) simulation.step();
      const before = JSON.stringify([simulation.realTime, simulation.coinCount, simulation.coinImpacts]);
      const scale = view.scale ?? 1;
      this.scale.resize(480 * scale, 270 * scale); world.resize(scale); draw();
      simulation.camera.zoom = 1; simulation.camera.centerX = 240; simulation.camera.centerY = 49;
      world.draw(simulation, {
        started: view.started ?? true, reducedMotion: view.reduced ?? false, best: view.best ?? 0, recordEligible: view.recordEligible, touch: false, delta: 0,
        hitFlash: view.hitFlash,
        lesson: view.lesson ? { number: 5, total: 5, title: 'COLLECT YOUR REWARD', caption: 'TOUCH AI CREDITS TO COLLECT THEM.', finished: false } : undefined,
      }, frame, 'Idle', 0);
      const canvas = this.game.canvas, box = canvas.getBoundingClientRect();
      crt.update({ ...simulation.config.crt, enabled: Number(view.crt ?? false),
        ...(view.glow ? { glowEnabled: 1, glowThreshold: .4, glowStrength: 1.5 } : {}) }, {
        width: canvas.width, height: canvas.height, cssWidth: box.width, cssHeight: box.height,
        worldPixelPitch: world.presentation.scaleX, mobile: scale === 3, reducedMotion: view.reduced ?? false, started: true,
      });
      colorCorrection.update(view.hues ?? NEUTRAL_COLOR);
      await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
      return { image: canvas.toDataURL(), actionTime: simulation.realTime, worldTime: simulation.time, health: simulation.player.health,
        numberScale: world.coinCountScale, unchanged: before === JSON.stringify([simulation.realTime, simulation.coinCount, simulation.coinImpacts]) };
    };
    window.backgroundProbe = async view => {
      simulation = new Simulation(42);
      for (let depth = 0; depth < view.depth; depth++) {
        simulation.player.x = 120 + depth * 52;
        simulation.branch(['0:0', '0:1']);
        while (simulation.transition) simulation.step();
      }
      if (view.depth) simulation.stage('0:0');
      simulation.player.x = 330; simulation.paused = true;
      this.scale.resize(480 * view.scale, 270 * view.scale);
      world.resize(view.scale, view.mobile ? 3 : 1); draw();
      simulation.camera.zoom = view.zoom; simulation.camera.centerX = view.x; simulation.camera.centerY = view.y;
      draw();
      const canvas = this.game.canvas;
      canvas.style.width = `${canvas.width / (view.mobile ? 3 : 1)}px`;
      canvas.style.height = `${canvas.height / (view.mobile ? 3 : 1)}px`;
      const box = canvas.getBoundingClientRect();
      crt.update({ ...simulation.config.crt, enabled: Number(view.crt) }, {
        width: canvas.width, height: canvas.height, cssWidth: box.width, cssHeight: box.height,
        worldPixelPitch: world.presentation.scaleX, mobile: view.mobile, reducedMotion: false, started: true,
      });
      await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
      const native = await new Promise<string>((resolve, reject) => {
        world.composition.snapshot(image => image instanceof HTMLImageElement ? resolve(image.src) : reject(new Error('Background snapshot failed')));
      });
      return {
        native, screen: canvas.toDataURL(), left: world.sourceLeft, top: world.sourceTop,
        width: world.composition.width, height: world.composition.height,
        x: world.presentation.x, y: world.presentation.y, pitch: world.presentation.scaleX,
        stars: starsInView({
          left: world.sourceLeft, right: world.sourceLeft + world.composition.width,
          bottom: world.sourceTop - world.composition.height, top: world.sourceTop,
          centerX: world.camera.centerX, centerY: world.camera.centerY,
        }),
      };
    };
    window.backgroundSweep = async (frames, direction = 1) => {
      const drawMs: number[] = [], frameMs: number[] = [];
      const x = world.camera.centerX, y = world.camera.centerY;
      let previous = performance.now();
      for (let index = 0; index < frames; index++) {
        simulation.camera.centerX = x + index * 2 * direction;
        simulation.camera.centerY = y + index * .5 * direction;
        const start = performance.now(); draw(); drawMs.push(performance.now() - start);
        await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
        const now = performance.now(); frameMs.push(now - previous); previous = now;
      }
      return { drawMs, frameMs };
    };
    window.switchPaletteProbe = async (scale, mobile, enabled) => {
      const hazards = [180, 300].map((x, index) => ({ id: `0:${index}`, kind: 'patrol' as const, x, phase: 0, period: 3.6 }));
      simulation = new Simulation(42, undefined, (_seed, chunk) => chunk ? [] : hazards,
        (_seed, chunk) => chunk ? [] : [{ id: 'path:0:0:0', x: 240, y: 13, phase: 0 }]);
      simulation.branch(hazards.map(hazard => hazard.id));
      while (simulation.transition) simulation.step();
      simulation.stage('0:1'); simulation.paused = true;
      this.scale.resize(480 * scale, 270 * scale); world.resize(scale); draw();
      simulation.camera.zoom = .88; simulation.camera.centerX = 240; simulation.camera.centerY = 73;
      draw();
      const canvas = this.game.canvas, box = canvas.getBoundingClientRect();
      crt.update({ ...simulation.config.crt, enabled: Number(enabled) }, {
        width: canvas.width, height: canvas.height, cssWidth: box.width, cssHeight: box.height,
        worldPixelPitch: world.presentation.scaleX, mobile, reducedMotion: false, started: true,
      });
      await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
      const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')!;
      const colors = [180, 240, 300].map((x, index) => {
        const pixels = new Uint8Array(20 * 20 * scale * scale * 4);
        gl.readPixels(Math.round(world.camera.x(x) - 10) * scale, canvas.height - Math.round(world.camera.y(73) + 10) * scale,
          20 * scale, 20 * scale, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        let count = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          const r = pixels[i]!, g = pixels[i + 1]!, b = pixels[i + 2]!;
          if (index === 0 ? r > 80 && b > r * 1.1 && b > g * 1.15 :
            index === 1 ? r > 140 && r > g * 1.05 && g > b * 1.15 : g > 140 && g > r * 1.18 && b > r * 1.25) count++;
        }
        return count;
      });
      return { image: canvas.toDataURL(), colors };
    };
    window.coinFlightProbe = async (zoom, pan, scale) => {
      simulation = new Simulation(42);
      simulation.paused = true;
      this.scale.resize(480 * scale, 270 * scale); world.resize(scale); draw();
      simulation.camera.zoom = zoom; simulation.camera.centerX = pan; simulation.camera.centerY = 80;
      const capture = async (reducedMotion = false): Promise<Uint8Array> => {
        world.draw(simulation, { started: true, reducedMotion, best: 0, touch: false, delta: 0 }, frame, 'Idle', 0);
        await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
        const canvas = this.game.canvas, gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')!;
        const data = new Uint8Array(canvas.width * canvas.height * 4);
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
        return data;
      };
      const gold = (pixels: Uint8Array, i: number): boolean => pixels[i] === 255 && pixels[i + 1] === 211 && pixels[i + 2] === 148;
      const baseline = await capture();
      const flight = { id: 'render-coin', originId: 'render-coin', x: 232, y: 5, startedAt: 0, age: .35, duration: .7, reduced: false, rotationTime: 0, phase: 0 };
      simulation.coinFlights.push(flight);
      await capture();
      const earlyPixels = [];
      for (const age of [0, STEP, 3 * STEP]) {
        flight.age = age;
        const pixels = await capture(), position = world.coinFlightScreens[0]!;
        let x = 0, y = 0, count = 0;
        for (let py = Math.max(0, position.y - 6) * scale; py < Math.min(270, position.y + 6) * scale; py++) {
          for (let px = Math.max(0, position.x - 6) * scale; px < Math.min(480, position.x + 6) * scale; px++) {
            const index = ((270 * scale - 1 - py) * 480 * scale + px) * 4;
            if (gold(pixels, index) && !gold(baseline, index)) { x += (px + .5) / scale; y += (py + .5) / scale; count++; }
          }
        }
        earlyPixels.push({ x: x / count, y: y / count, count });
      }
      const changedGold = [];
      for (const age of [.07, .28, .49, .66]) {
        flight.age = age;
        const travelling = await capture();
        let visible = 0;
        for (let i = 0; i < travelling.length; i += 4) if (gold(travelling, i) && !gold(baseline, i)) visible++;
        changedGold.push(visible);
      }
      flight.age = .7;
      const landed = await capture(), endpoint = { ...world.coinFlightScreens[0]! };
      let hudGold = 0;
      for (let y = (COIN_HUD.y - 5) * scale; y < (COIN_HUD.y + 5) * scale; y++) {
        for (let x = (COIN_HUD.x - 5) * scale; x < (COIN_HUD.x + 5) * scale; x++) {
          if (gold(landed, ((270 * scale - 1 - y) * 480 * scale + x) * 4)) hudGold++;
        }
      }
      flight.age = .05; await capture(true);
      const first = { ...world.coinFlightScreens[0]! };
      flight.age = .2; await capture(true);
      const second = world.coinFlightScreens[0]!;
      return { endpoint, changedGold, hudGold, earlyPixels, reducedTravel: Math.hypot(first.x - second.x, first.y - second.y) };
    };
    window.crawlerProbe = async (depth, staged) => {
      simulation = new Simulation(123);
      const crawler = encounters(123, 0)[0]!;
      for (let n = 0; n < depth; n++) {
        simulation.branch([crawler.id]);
        for (let step = 0; step < 120 && simulation.transition; step++) simulation.step();
      }
      if (staged) simulation.stage(crawler.id);
      world.resize(3); draw();
      simulation.camera.zoom = .65; simulation.camera.centerX = crawler.x - 60; simulation.camera.centerY = 58;
      const sample = world.motion.tracker.sample.bind(world.motion.tracker);
      let anchor: CrawlerFrame['anchor'] = null;
      world.motion.tracker.sample = (id, x, y) => {
        if (id === `switch:${simulation.top.id}:${crawler.id}`) anchor = { x, y };
        return sample(id, x, y);
      };
      const frames: CrawlerFrame[] = [];
      try {
        for (const [phase, move, steps] of [['initial', 0, 0], ['forward', 1, 30], ['frozen', 0, 30], ['reversed', -1, 30]] as const) {
          for (let n = 0; n < steps; n++) simulation.step({ move, jump: false, branch: false, merge: false });
          draw(); await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
          const image = await new Promise<string>((resolve, reject) => {
            world.composition.snapshot(value => value instanceof HTMLImageElement ? resolve(value.src) : reject(new Error('Crawler snapshot failed')));
          });
          const x = simulation.pose(crawler).x, y = simulation.surfaceAt(depth, x).height + 15;
          frames.push({ phase, image, left: world.sourceLeft, top: world.sourceTop, time: simulation.time, x, y, anchor, covered: [...simulation.top.covered] });
        }
      } finally {
        world.motion.tracker.sample = sample;
      }
      return frames;
    };
    window.forkViewProbe = async (zoom, scale, side, offset, kind, time = 0) => {
      simulation = new Simulation(SHOOTER_SEED);
      simulation.time = time;
      const shooter = { ...firstShooter(), kind: kind === 'patrol' || kind === 'jumper' ? kind : 'shooter' as const, phase: Math.PI / 2 };
      const chunk = Math.floor(shooter.x / 480);
      simulation.player.x = shooter.x - 100;
      if (kind === 'switch') {
        simulation.branch([shooter.id]); while (simulation.transition) simulation.step();
      }
      simulation.paused = true;
      simulation.config.effects.inactiveOpacity = kind === 'switch' ? 0 : 1;
      this.scale.resize(480 * scale, 270 * scale); world.resize(scale); draw();
      simulation.camera.zoom = zoom;
      const x = side === 'right' ? 480 + offset * zoom : side === 'left' ? offset * zoom : 440;
      const y = side === 'top' ? 34 + offset * zoom : side === 'bottom' ? 270 + offset * zoom : 160;
      const pose = simulation.pose(shooter);
      const worldX = kind === 'switch' ? shooter.x : pose.x;
      const worldY = simulation.surfaceAt(simulation.depth, worldX).height + (kind === 'switch' ? 15 : pose.y);
      simulation.camera.centerX = worldX - (x - 240) / zoom;
      simulation.camera.centerY = worldY + (y - 135) / zoom;
      const capture = async (): Promise<string> => {
        draw(); await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
        return this.game.canvas.toDataURL();
      };
      simulation.chunks.set(chunk, []);
      const baseline = await capture();
      simulation.chunks.set(chunk, [shooter]);
      const image = await capture(), targets = world.forkTargets(simulation), visible = targets.includes(shooter.id), rendered = world.renderedHazards;
      simulation.paused = false;
      simulation.branch(targets);
      const covered = simulation.top.covered.has(shooter.id);
      simulation.paused = true;
      simulation.camera.centerX = shooter.x;
      simulation.camera.centerY = simulation.lane + 49 / zoom;
      await capture();
      return { baseline, image, visible, covered, afterPan: simulation.top.covered.has(shooter.id), rendered };
    };
    window.shakeProbe = async () => {
      simulation = new Simulation();
      simulation.branch(); while (simulation.transition) simulation.step();
      world.resize(3);
      const offset = (reducedMotion = false): number => {
        world.draw(simulation, { started: true, reducedMotion, best: 0, touch: false, delta: 0, effectDelta: STEP }, frame, 'Idle', 0);
        const base = Math.round(world.camera.originX * 3) + world.sourceLeft * world.presentation.scaleX;
        return (world.presentation.x - base) / world.presentation.scaleX;
      };
      const before = offset();
      simulation.merge();
      const steps = Math.ceil(simulation.transitionDuration / STEP);
      for (let n = 0; n < steps - 1; n++) simulation.step();
      const midair = offset();
      simulation.step(); const landed = offset();
      simulation.step(); const pulse = offset(), motion = world.motion.draws;
      simulation.setPaused(true); simulation.step(); const paused = offset(), reduced = offset(true);
      simulation.setPaused(false);
      for (let n = 0; n < 31; n++) simulation.step();
      const expired = offset(), time = simulation.time;
      simulation = new Simulation(); const restarted = offset();
      await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
      return { before, midair, landed, pulse, paused, reduced, expired, restarted, motion, time };
    };
    window.muzzleProbe = async kind => {
      simulation = new Simulation(SHOOTER_SEED);
      simulation.config.branches.liftDuration = .8; simulation.config.branches.collapseDuration = .2;
      const shooter = firstShooter();
      simulation.player.x = shooter.x - 100;
      for (let n = 0; n < 2; n++) { simulation.branch([shooter.id]); while (simulation.transition) simulation.step(); }
      if (kind === 'branch') simulation.branch([shooter.id]); else simulation.merge();
      for (let n = 0; n < 5; n++) simulation.step();
      const births = simulation.branches.slice(0, -1).map(branch => firingTime(shooter, simulation.seed, branch.id, 0));
      simulation.time = Math.min(...births) - STEP / 2;
      while (simulation.time <= Math.max(...births)) simulation.step({ move: 1, jump: false, branch: false, merge: false });
      simulation.time += .25;
      simulation.paused = true;
      draw();
      world.resize(3); simulation.camera.zoom = .65; simulation.camera.centerX = shooter.x - 60; simulation.camera.centerY = 58;
      draw();
      await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
      const image = await new Promise<string>((resolve, reject) => {
        world.composition.snapshot(value => value instanceof HTMLImageElement ? resolve(value.src) : reject(new Error('Muzzle snapshot failed')));
      });
      return {
        image, left: world.sourceLeft, top: world.sourceTop,
        points: [...simulation.shots.values()].filter(shot => shot.sourceId === shooter.id).map(shot => {
          return { x: shot.x + shot.vx * (simulation.time - shot.birth), y: shot.y + shot.vy * (simulation.time - shot.birth) };
        }),
      };
    };
    window.effectProbe = async (enabled, config = {}, started = true, mobile = false) => {
      world.resize(this.game.canvas.width / 480);
      world.draw(simulation, { started, reducedMotion: true, best: 0, touch: mobile, delta: 0 }, frame, 'Idle', 0);
      const canvas = this.game.canvas, box = canvas.getBoundingClientRect();
      crt.update({ ...simulation.config.crt, ...config, enabled: Number(enabled) }, {
        width: canvas.width, height: canvas.height, cssWidth: box.width, cssHeight: box.height,
        worldPixelPitch: world.presentation.scaleX, mobile, reducedMotion: false, started,
      });
      await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
      return canvas.toDataURL();
    };
    window.renderProbe = async (zoom, pan, scale) => {
      this.scale.resize(480 * scale, 270 * scale);
      world.resize(scale);
      simulation.camera.zoom = zoom;
      simulation.camera.centerX = 200 + pan;
      simulation.camera.centerY = 0;
      draw();
      await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
      const native = await new Promise<string>((resolve, reject) => {
        world.composition.snapshot(image => image instanceof HTMLImageElement ? resolve(image.src) : reject(new Error('Native snapshot failed')));
      });
      const filtered = await new Promise<string>((resolve, reject) => {
        world.presentation.snapshot(image => image instanceof HTMLImageElement ? resolve(image.src) : reject(new Error('Filtered snapshot failed')));
      });
      return {
        native, filtered, screen: this.game.canvas.toDataURL(), left: world.sourceLeft, top: world.sourceTop,
        x: world.presentation.x, y: world.presentation.y, pitch: world.presentation.scaleX, filter: palette.resolution,
      };
    };
    window.junctionProbe = async (staged, merges, pan) => {
      simulation = new Simulation(123);
      simulation.config.effects.inactiveOpacity = 1;
      simulation.config.effects.highlightStrength = 0;
      for (let i = 0; i < 2; i++) {
        simulation.player.x = 104 + i * 56;
        simulation.branch(['0:0', '0:1']);
        for (let step = 0; step < 24; step++) simulation.step();
      }
      if (staged) simulation.stage('0:0');
      for (let i = 0; i < merges; i++) {
        simulation.merge();
        for (let step = 0; step < 24; step++) simulation.step();
      }
      simulation.player.x = 320;
      simulation.paused = true;
      draw();
      simulation.camera.zoom = .65;
      simulation.camera.centerX = 200 + pan;
      simulation.camera.centerY = 0;
      draw();
      await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
      const image = await new Promise<string>((resolve, reject) => {
        world.composition.snapshot(value => value instanceof HTMLImageElement ? resolve(value.src) : reject(new Error('Junction snapshot failed')));
      });
      return {
        image, left: world.sourceLeft, top: world.sourceTop,
        forks: [{ x: 80, y: 0, end: 104 }, { x: 136, y: -58, end: 160 }].slice(0, simulation.depth),
        supports: [simulation.surfaceAt(0, 96).height, simulation.surfaceAt(Math.min(1, simulation.depth), 152).height],
        depth: simulation.depth, danger: simulation.isOrdinaryActive(0, simulation.nearby(220, 250)[0]!),
        converted: simulation.isConverted(0, '0:0'),
      };
    };
    window.tweenProbe = async (kind, progress, nested, zoom) => {
      simulation = new Simulation(123);
      simulation.player.x = 104;
      if (nested) {
        simulation.branch();
        for (let n = 0; n < 24; n++) simulation.step();
        simulation.player.x = nested === 'backtracked' ? 64 : 160;
      }
      simulation.branch();
      if (kind === 'merge') {
        for (let n = 0; n < 24; n++) simulation.step();
        simulation.merge();
      }
      const branch = simulation.top;
      const steps = Math.floor(progress * simulation.transitionDuration / STEP);
      for (let n = 0; n < steps; n++) simulation.step();
      simulation.paused = true;
      draw();
      simulation.camera.zoom = zoom;
      simulation.camera.centerX = 200;
      draw();
      await new Promise<void>(resolve => this.game.events.once('postrender', resolve));
      const image = await new Promise<string>((resolve, reject) => {
        world.composition.snapshot(value => value instanceof HTMLImageElement ? resolve(value.src) : reject(new Error('Tween snapshot failed')));
      });
      const point = (x: number): number[] => [x, -Math.round(simulation.surfaceAt(simulation.depth, x).height)];
      return {
        image, left: world.sourceLeft, top: world.sourceTop,
        points: [branch.forkX + 12, nested === 'backtracked' ? 92 : branch.forkX + 35].map(point),
        end: point(branch.forkX + 24), foot: point(branch.forkX),
        worldY: simulation.playerWorldY,
      };
    };
  }
}
new Phaser.Game({
  type: Phaser.WEBGL, width: 1440, height: 810, scene: Probe, banner: false,
  pixelArt: true, antialias: false, roundPixels: false, render: { preserveDrawingBuffer: true },
});
