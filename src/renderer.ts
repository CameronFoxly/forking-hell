import Phaser from 'phaser';
import { applyPixelComposition, COLORS as C, text, textWidth, wrapText, WIDTH, HEIGHT } from './pixel';
import { COIN_HUD, coinCountScale, coinFlightPosition } from './coin-flight';
import type { Simulation } from './simulation';
import { BRANCH_LIMIT_MESSAGE, COPILOT_DURATION } from './simulation';
import type { CharacterFrame, Clip, HitFlash } from './character';
import { groundDistance, validateCharacterLighting } from './character-lighting';
import type { CharacterLighting } from './character-lighting';
import { CameraRig } from './camera';
import { MotionFringes } from './motion-fringes';
import { connectorFringe, platformFringe } from './motion-geometry';
import { starsInView } from './starfield';
import { TurretRenderer } from './turret-shader';
import { TURRET } from './turret';
import { walkerFrame } from './walker';
import { COIN_ART, COIN_REST_HEIGHT, coinBottomProfiles, coinDropTop, coinFrame } from './coin-appearance';
import type { SplashFrame } from './splash';

export type ViewState = {
  started: boolean; reducedMotion: boolean; best: number; touch: boolean; delta: number; effectDelta?: number;
  hitFlash?: HitFlash;
  entry?: SplashFrame;
  recordEligible?: boolean;
  lesson?: { number: number; total: number; title: string; caption: string; finished: boolean };
};
const floorY = 184;
const WORLD_WIDTH = 1008, WORLD_HEIGHT = 572;
type TextLine = { text: string; x: number; y: number; size: number; width: number };

export class WorldRenderer {
  private coinBottoms: number[][];
  private g: Phaser.GameObjects.Graphics;
  private projectileGraphics: Phaser.GameObjects.Graphics;
  private coinSprites: Phaser.GameObjects.Image[] = [];
  private flightSprites: Phaser.GameObjects.Image[] = [];
  private hudCoin: Phaser.GameObjects.Image;
  private hud: Phaser.GameObjects.Graphics;
  private hudBand: Phaser.GameObjects.Graphics;
  private title: Phaser.GameObjects.Graphics;
  private coinNumber: Phaser.GameObjects.Graphics;
  private pickupGraphics: Phaser.GameObjects.Graphics;
  private pickupLayer: Phaser.GameObjects.RenderTexture;
  private pickupAuthored: Phaser.GameObjects.RenderTexture;
  private pickupPalette: ReturnType<typeof applyPixelComposition>;
  readonly coinFlightScreens: { id: string; x: number; y: number; alpha: number; frame: number; flash: boolean }[] = [];
  readonly coinDraws: { id: string; x: number; y: number; frame: number; flash: boolean }[] = [];
  private readonly flashedCoins = new Set<string>();
  private readonly flashingCoins = new Set<string>();
  private cat: Phaser.GameObjects.Sprite;
  private enemies: Phaser.GameObjects.Image[] = [];
  private usedEnemies = 0;
  private readonly turrets: TurretRenderer;
  private readonly enemyDraws: Phaser.GameObjects.Image[] = [];
  readonly authored: Phaser.GameObjects.RenderTexture;
  private pickupSprites: Phaser.GameObjects.Image[] = [];
  private ghosts: Phaser.GameObjects.Image[] = [];
  private ghostPoses: { x: number; y: number; frame: string; facing: number; at: number }[] = [];
  readonly composition: Phaser.GameObjects.RenderTexture;
  readonly presentation: Phaser.GameObjects.RenderTexture;
  sourceLeft = 0;
  sourceTop = 0;
  private outputScale = 1;
  private density = 1;
  readonly motion: MotionFringes;
  private burstIds = new WeakMap<object, number>();
  private nextBurstId = 0;
  cameraX = 0;
  shakePixels = 0;
  renderedHazards = 0;
  renderedShots = 0;
  highlightedCopies = 0;
  readonly camera = new CameraRig();
  private previousGame: Simulation | null = null;
  private tutorialCamera = false;
  tutorialTypography: { title: TextLine; description: TextLine[] } | null = null;
  private keyOrigin = { x: 0, y: 0, zoom: 1 };
  get keycapPlacement(): { x: number; y: number; scale: number } {
    if (this.tutorialCamera) return { x: WIDTH * .06, y: 44, scale: 1 };
    return { x: this.camera.x(this.keyOrigin.x), y: this.camera.y(this.keyOrigin.y), scale: this.camera.zoom / this.keyOrigin.zoom };
  }
  private visibleEncounters = new Set<string>();
  private readonly enemyPixels = new Map<string, ImageData>();
  private readonly frameBounds = new Map<string, Phaser.Geom.Rectangle>();
  animation: { clip: Clip; index: number; facing: number; hitFlash: HitFlash } = { clip: 'Idle', index: 0, facing: 1, hitFlash: null };
  characterLighting: CharacterLighting | null = null;
  get pixelScales(): number[] {
    return [this.cat.scaleX, ...this.enemyDraws.map(enemy => enemy.scaleX),
      ...[...this.pickupSprites, ...this.coinSprites, ...this.ghosts].filter(image => image.visible).map(image => image.scaleX)];
  }
  get powerGhosts(): number { return this.ghostPoses.length; }
  get coinCountScale(): number { return this.coinNumber.scaleX / this.outputScale; }

  constructor(private readonly scene: Phaser.Scene) {
    this.motion = new MotionFringes(scene);
    this.g = new Phaser.GameObjects.Graphics(scene);
    this.projectileGraphics = new Phaser.GameObjects.Graphics(scene);
    this.cat = new Phaser.GameObjects.Sprite(scene, 64, floorY, 'octocat').setOrigin(0.5, 1);
    scene.cameras.main.setRoundPixels(false);
    this.composition = new Phaser.GameObjects.RenderTexture(scene, 0, 0, WORLD_WIDTH, WORLD_HEIGHT).setOrigin(0).setVertexRoundMode('off');
    this.composition.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
    this.authored = new Phaser.GameObjects.RenderTexture(scene, 0, 0, WORLD_WIDTH, WORLD_HEIGHT).setOrigin(0);
    this.authored.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
    this.presentation = scene.add.renderTexture(0, 0, WORLD_WIDTH, WORLD_HEIGHT).setOrigin(0).setVertexRoundMode('off');
    this.presentation.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
    this.hud = scene.add.graphics().setDepth(3);
    this.hudBand = scene.add.graphics().setDepth(3);
    this.title = scene.add.graphics().setDepth(3);
    this.coinNumber = scene.add.graphics().setDepth(3);
    this.hudCoin = scene.add.image(0, 0, 'coin-static').setDepth(3).setOrigin(.5);
    this.pickupGraphics = new Phaser.GameObjects.Graphics(scene);
    this.pickupLayer = scene.add.renderTexture(0, 0, WIDTH, HEIGHT).setOrigin(0).setDepth(4).setVertexRoundMode('off');
    this.pickupLayer.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
    this.pickupAuthored = new Phaser.GameObjects.RenderTexture(scene, 0, 0, WIDTH, HEIGHT).setOrigin(0);
    this.pickupAuthored.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
    this.pickupPalette = applyPixelComposition(scene, this.pickupLayer, 'CoinPalette', undefined, this.pickupAuthored);
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Character lighting and hazard visibility need a 2D image reader.');
    const pixels = (key: string): ImageData => {
      if (!scene.textures.exists(key)) throw new Error(`Missing ${key} artwork. Reload the page to try again.`);
      const texture = scene.textures.get(key), image = texture.getSourceImage();
      if (!(image instanceof HTMLImageElement)) throw new Error(`${key} artwork must be a loaded image.`);
      texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
      canvas.width = image.width; canvas.height = image.height;
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, canvas.width, canvas.height);
    };
    this.enemyPixels.set('hazards', pixels('hazards'));
    this.turrets = new TurretRenderer(scene, pixels('shooter'));
    validateCharacterLighting(pixels('octocat'), pixels('octocat-lighting'));
    for (const [key, width] of [['coin', COIN_ART.width * COIN_ART.frames], ['coin-static', COIN_ART.width]] as const) {
      const source = pixels(key);
      if (source.width !== width || source.height !== COIN_ART.height) throw new Error(`${key} artwork must be a ${width} x ${COIN_ART.height} image.`);
    }
    for (let i = 0; i < COIN_ART.frames; i++) {
      const frame = scene.textures.get('coin').get(i);
      if (Number(frame.name) !== i || frame.cutX !== i * COIN_ART.width || frame.cutY !== 0 ||
        frame.width !== COIN_ART.width || frame.height !== COIN_ART.height) throw new Error(`coin frame ${i} must be an untrimmed ${COIN_ART.width} x ${COIN_ART.height} rectangle.`);
    }
    this.coinBottoms = coinBottomProfiles(pixels('coin'));
    const copilot = pixels('copilot');
    if (copilot.width !== 144 || copilot.height !== 12) throw new Error('copilot artwork must be a 144 x 12 sheet.');
    for (let i = 0; i < 8; i++) {
      const name = `copilot ${i}.aseprite`, frame = scene.textures.get('copilot').get(name);
      if (frame.name !== name || frame.cutX !== i * 18 || frame.cutY !== 0 || frame.width !== 18 || frame.height !== 12)
        throw new Error(`copilot atlas frame ${name} must be an untrimmed 18 x 12 rectangle.`);
    }
    const colors: Record<number, number> = { 0xa88ae1: C.cyan, 0xdbc3fb: C.white };
    for (const { key, height, names } of [
      { key: 'walker', height: 26, names: [0, 1, 2, 3] },
      { key: 'jumper', height: 36, names: Array.from({ length: 8 }, (_, i) => `jumper_01 ${i}.aseprite`) },
    ]) {
      const source = pixels(key), width = names.length * 26;
      if (source.width !== width || source.height !== height) throw new Error(`${key} artwork must be a ${width} x ${height} sheet.`);
      names.forEach((name, i) => {
        const frame = scene.textures.get(key).get(name);
        if (String(frame.name) !== String(name) || frame.cutX !== i * 26 || frame.cutY !== 0 || frame.width !== 26 || frame.height !== height)
          throw new Error(`${key} atlas frame ${name} must be an untrimmed 26 x ${height} rectangle.`);
      });
      this.enemyPixels.set(key, source);
      const activated = new ImageData(new Uint8ClampedArray(source.data), width, height);
      for (let i = 0; i < activated.data.length; i += 4) {
        const color = colors[(activated.data[i]! << 16) | (activated.data[i + 1]! << 8) | activated.data[i + 2]!];
        if (color === undefined) continue;
        activated.data[i] = color >> 16 & 255; activated.data[i + 1] = color >> 8 & 255; activated.data[i + 2] = color & 255;
      }
      this.enemyPixels.set(`${key}-active`, activated);
      if (!scene.textures.exists(`${key}-active`)) {
        const staged = document.createElement('canvas');
        staged.width = width; staged.height = height;
        const writer = staged.getContext('2d');
        if (!writer) throw new Error(`The staged ${key} palette needs a 2D image writer.`);
        writer.putImageData(activated, 0, 0);
        const texture = scene.textures.addCanvas(`${key}-active`, staged);
        if (!texture) throw new Error(`The staged ${key} palette could not initialize.`);
        texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
        names.forEach((name, i) => texture.add(name, 0, i * 26, 0, 26, height));
      }
    }
    scene.events.once('shutdown', () => {
      this.g.destroy(); this.cat.destroy(); this.composition.destroy();
      this.projectileGraphics.destroy();
      this.turrets.destroy(); this.authored.destroy();
      this.pickupGraphics.destroy();
      this.pickupAuthored.destroy();
      this.motion.destroy();
      for (const enemy of this.enemies) enemy.destroy();
      for (const image of [...this.pickupSprites, ...this.coinSprites, ...this.flightSprites, ...this.ghosts]) image.destroy();
    });
  }

  resize(scale: number, density = 1): void {
    if (scale !== this.outputScale || density !== this.density) this.motion.reset();
    this.outputScale = scale; this.density = density; this.hud.setScale(scale);
    this.hudBand.setScale(scale); this.title.setScale(scale);
    this.pickupLayer.setScale(scale);
  }

  forkTargets(game: Simulation): readonly string[] {
    return game === this.previousGame ? [...this.visibleEncounters] : [];
  }

  private opaqueBounds(frame: Phaser.Textures.Frame, pixels: ImageData): Phaser.Geom.Rectangle {
    const key = `${frame.texture.key}/${frame.name}`, cached = this.frameBounds.get(key);
    if (cached) return cached;
    let left = frame.width, top = frame.height, right = 0, bottom = 0;
    for (let y = 0; y < frame.height; y++) for (let x = 0; x < frame.width; x++) {
      if (pixels.data[((frame.cutY + y) * pixels.width + frame.cutX + x) * 4 + 3]) {
        left = Math.min(left, x); top = Math.min(top, y);
        right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1);
      }
    }
    if (right <= left || bottom <= top) throw new Error(`Hazard frame ${key} has no visible pixels.`);
    const bounds = new Phaser.Geom.Rectangle(left, top, right - left, bottom - top);
    this.frameBounds.set(key, bounds);
    return bounds;
  }

  private recordVisible(id: string, x: number, y: number, width: number, height: number, opaque?: (x: number, y: number) => boolean): void {
    if (this.visibleEncounters.has(id)) return;
    const scale = this.presentation.scaleX;
    const left = this.presentation.x + (x - this.sourceLeft) * scale;
    const top = this.presentation.y + (y + this.sourceTop) * scale;
    const right = left + width * scale, bottom = top + height * scale;
    // Match the final nearest-neighbor physical samples, excluding opaque HUD.
    const x0 = Math.max(0, Math.ceil(left - .5)), x1 = Math.min(this.scene.game.canvas.width, Math.ceil(right - .5));
    const y0 = Math.max(34 * this.outputScale, Math.ceil(top - .5)), y1 = Math.min(this.scene.game.canvas.height, Math.ceil(bottom - .5));
    for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) {
      if (!opaque || opaque(Math.floor((px + .5 - left) / scale), Math.floor((py + .5 - top) / scale))) {
        this.visibleEncounters.add(id);
        return;
      }
    }
  }
  private ring(x: number, y: number, color: number, radius = 4): void {
    const g = this.g;
    g.lineStyle(2, color).strokeRect(Math.round(x - radius), Math.round(y - radius), radius * 2, radius * 2);
    g.fillStyle(color).fillRect(Math.round(x - radius - 4), Math.round(y - 1), 4, 2).fillRect(Math.round(x + radius), Math.round(y - 1), 4, 2);
  }

  private coreSegment(x: number, y: number, endX: number, endY: number): void {
    const dx = Math.abs(endX - x), dy = -Math.abs(endY - y);
    const sx = x < endX ? 1 : -1, sy = y < endY ? 1 : -1;
    let error = dx + dy;
    while (true) {
      this.g.fillRect(x, y, 1, 1);
      if (x === endX && y === endY) break;
      const twice = 2 * error;
      if (twice >= dy) { error += dy; x += sx; }
      if (twice <= dx) { error += dx; y += sy; }
    }
  }

  private flashCoin(sprite: Phaser.GameObjects.Image, id: string, acquired: boolean, game: Simulation): boolean {
    sprite.clearTint();
    const flash = acquired && !this.flashedCoins.has(id);
    if (flash) {
      sprite.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
      if (!this.flashingCoins.has(id)) {
        this.flashingCoins.add(id);
        // A simulation tick is not a displayed frame. Acknowledge only presentation.
        this.scene.game.events.once(Phaser.Core.Events.POST_RENDER, () => {
          if (this.previousGame !== game) return;
          this.flashingCoins.delete(id); this.flashedCoins.add(id);
        });
      }
    }
    return flash;
  }

  private drawCoinFlights(game: Simulation, view: ViewState): void {
    const g = this.pickupGraphics.clear();
    this.coinFlightScreens.length = 0;
    const visible = view.started && !game.gameOver && (game.coinFlights.length > 0 || game.coinImpacts.length > 0);
    if (!visible) {
      this.pickupAuthored.setVisible(false);
      for (const sprite of this.flightSprites) sprite.setVisible(false);
      if (this.pickupLayer.visible) this.pickupLayer.clear().render();
      this.pickupLayer.setVisible(false);
      return;
    }
    this.pickupLayer.setVisible(true).clear();
    this.pickupPalette.strength = game.config.effects.paletteStrength;
    const sprites: Phaser.GameObjects.Image[] = [];
    for (const flight of game.coinFlights) {
      const origin = {
        x: this.presentation.x / this.outputScale + (Math.round(flight.x) - this.sourceLeft) * this.camera.zoom,
        y: this.presentation.y / this.outputScale + (-Math.round(flight.y) + this.sourceTop) * this.camera.zoom,
      };
      const position = coinFlightPosition(flight, origin, view.reducedMotion);
      if (!view.reducedMotion && !flight.reduced && flight.age > .08) {
        for (const age of [.04, .08]) {
          const tail = coinFlightPosition({ ...flight, age: flight.age - age }, origin);
          g.fillStyle(C.gold, age === .04 ? .35 : .15).fillRect(tail.x - 1, tail.y - 1, 2, 2);
        }
      }
      const sprite = this.flightSprites[sprites.length] ??= new Phaser.GameObjects.Image(this.scene, 0, 0, 'coin').setOrigin(.5);
      const frame = view.reducedMotion || flight.reduced ? 0 : coinFrame(flight.rotationTime + flight.age, flight.phase);
      sprite.setPosition(position.x, position.y).setFrame(frame).setAlpha(position.alpha).setVisible(true);
      const flash = this.flashCoin(sprite, flight.id, true, game);
      if (flash) sprite.setAlpha(1);
      this.coinFlightScreens.push({ id: flight.id, frame, ...position, flash, alpha: flash ? 1 : position.alpha });
      sprites.push(sprite);
    }
    for (const impact of game.coinImpacts) {
      const t = (game.realTime - impact.at) / .28;
      if (view.reducedMotion) continue;
      for (let n = 0; n < Math.min(6, game.config.effects.particles); n++) {
        const angle = (n + 1) * Math.PI / 4, radius = 3 + 7 * Math.sqrt(t);
        g.fillStyle(n % 2 ? C.gold : C.white, 1 - t).fillRect(
          Math.round(COIN_HUD.x + Math.cos(angle) * radius),
          Math.round(COIN_HUD.y + Math.sin(angle) * radius), 1, 1,
        );
      }
    }
    for (let i = sprites.length; i < this.flightSprites.length; i++) this.flightSprites[i]!.setVisible(false);
    this.pickupAuthored.setVisible(sprites.length > 0);
    if (sprites.length) this.pickupAuthored.clear().draw(sprites).render();
    this.pickupLayer.draw([g, ...sprites]).render();
  }

  draw(game: Simulation, view: ViewState, frame: CharacterFrame, clip: Clip, index: number): void {
    let g = this.g.clear();
    const projectiles = this.projectileGraphics.clear();
    this.usedEnemies = 0;
    this.enemyDraws.length = 0;
    const authoredImages: (Phaser.GameObjects.Image | Phaser.GameObjects.Graphics)[] = [];
    let usedTurrets = 0;
    this.visibleEncounters.clear();
    if (game !== this.previousGame) {
      if (!view.lesson || !this.tutorialCamera) this.camera.reset(game.config.camera);
      this.motion.reset(); this.ghostPoses = []; this.previousGame = game;
      this.flashedCoins.clear(); this.flashingCoins.clear();
      this.keyOrigin = { x: this.camera.left + WIDTH * .06 / this.camera.zoom, y: this.camera.top - HEIGHT * .23 / this.camera.zoom, zoom: this.camera.zoom };
    }
    this.tutorialCamera = !!view.lesson;
    for (const id of this.flashedCoins) {
      if (!game.coins.has(id) && !game.coinFlights.some(flight => flight.id === id)) this.flashedCoins.delete(id);
    }
    if (view.lesson) {
      this.camera.reset(game.config.camera);
      this.camera.centerX += 64 * (1 - (1 - (view.entry?.progress ?? 1)) ** 3);
    } else this.camera.update(game.paused || game.gameOver ? 0 : view.delta, {
      x: game.player.x, ground: game.playerWorldY - game.player.y,
      axis: game.axis, depth: game.depth, physicalDepth: game.currentDepth, mapStart: game.mapStart,
    }, game.config.camera);
    const effects = game.config.effects;
    const LANE = game.lane, UNIT = game.unit;
    const minimumZoom = Math.min(this.camera.zoom, game.config.camera.minZoom);
    const width = Math.ceil((480 / minimumZoom + 8) / 2) * 2;
    const height = Math.ceil((270 / minimumZoom + 8) / 2) * 2;
    if (width > this.composition.width || height > this.composition.height) {
      this.composition.resize(width, height);
      this.authored.resize(width, height);
      this.presentation.resize(width, height);
    }
    const worldWidth = this.composition.width, worldHeight = this.composition.height;
    const impact = game.shakeAge < effects.shakeDuration;
    const shakeAge = impact ? game.shakeAge : game.branchLimitAge;
    const shakeDuration = impact ? effects.shakeDuration : Math.min(.16, effects.shakeDuration);
    const shakeAmount = impact ? effects.shakeAmount : Math.min(2, effects.shakeAmount);
    const shake = this.shakePixels = !view.reducedMotion && shakeAge < shakeDuration
      ? Math.round(Math.sin(shakeAge * effects.shakeFrequency) * shakeAmount) : 0;
    this.cameraX = Math.floor(this.camera.left);
    this.sourceLeft = this.cameraX - 4;
    this.sourceTop = Math.ceil(this.camera.top) + 4;
    this.motion.begin({
      seconds: view.effectDelta ?? view.delta, zoom: this.camera.zoom, cssWorldPixel: this.camera.zoom * this.outputScale / this.density,
      mobile: view.touch || this.scene.game.canvas.width / this.density < 700,
      active: view.started && !game.paused && !game.gameOver && !view.reducedMotion && !view.lesson?.finished,
      viewport: `${this.scene.game.canvas.width}:${this.scene.game.canvas.height}:${this.density}`, poseTime: game.realTime,
    }, game.config.motion, this.sourceLeft, this.sourceTop);
    this.composition.camera.setScroll(this.sourceLeft, -this.sourceTop);
    this.authored.camera.setScroll(this.sourceLeft, -this.sourceTop);
    this.presentation.setScale(this.camera.zoom * this.outputScale).setPosition(
      Math.round(this.camera.originX * this.outputScale) + (this.sourceLeft + shake) * this.camera.zoom * this.outputScale,
      Math.round(this.camera.originY * this.outputScale) - this.sourceTop * this.camera.zoom * this.outputScale,
    );
    const right = Math.ceil(this.camera.right);
    const screenY = (worldY: number): number => -Math.round(worldY);
    const screenX = (x: number): number => Math.round(x);
    const lowest = Math.max(0, Math.floor((this.camera.bottom - Math.max(35, game.config.jumpers.height + 36)) / LANE));
    const highest = Math.min(game.depth, Math.ceil((this.camera.top + 45) / LANE));
    const depths = new Set<number>([game.currentDepth]);
    for (let depth = lowest; depth <= highest; depth++) depths.add(depth);
    g.fillStyle(C.ink).fillRect(this.sourceLeft, -this.sourceTop, worldWidth, worldHeight);
    for (const star of starsInView({
      left: this.sourceLeft, right: this.sourceLeft + worldWidth,
      bottom: this.sourceTop - worldHeight, top: this.sourceTop,
      centerX: this.camera.centerX, centerY: this.camera.centerY,
    })) {
      g.fillStyle(star.layer === 2 ? C.shadow : C.deep).fillRect(star.x, -star.y, 1, 1);
    }

    const hazards = game.nearby(this.cameraX - 45, right + 45);
    const staged = game.stagedLineages();
    const forkNodes: { x: number; y: number }[] = [];
    const commits: { x: number; depth: number }[] = [];
    const ramp = (depth: number, a: number, b: number, color: number): void => {
      const thickness = color === C.cyan ? 3 : 2;
      for (let x = a; x < b; x++) {
        const y = screenY(game.surfaceAt(depth, x).height), next = screenY(game.surfaceAt(depth, x + 1).height);
        g.fillStyle(C.shadow).fillRect(x, Math.min(y, next), 1, Math.abs(next - y) + 7);
        g.fillStyle(color).fillRect(x, Math.min(y, next), 1, Math.abs(next - y) + thickness);
      }
      if (color === C.cyan) {
        g.fillStyle(C.white);
        for (let x = a; x < b; x++) this.coreSegment(x, screenY(game.surfaceAt(depth, x).height) + 1,
          x + 1, screenY(game.surfaceAt(depth, x + 1).height) + 1);
      }
    };
    this.renderedHazards = 0;
    this.highlightedCopies = 0;
    for (const depth of [...depths].sort((a, b) => a - b)) {
      const branch = game.branches[depth]!;
      const active = depth === game.currentDepth;
      const start = Math.max(this.cameraX - 10, screenX(branch.forkX + (depth > 0 ? UNIT : 0)));
      if (depth > 0) {
        const x = screenX(branch.forkX);
        const baseY = screenY(game.surfaceAt(depth, branch.forkX).height);
        const color = game.surfaceAt(game.depth, branch.forkX + UNIT / 2).depth === depth ? C.cyan : C.muted;
        ramp(depth, Math.max(x, this.cameraX - 1), Math.min(screenX(branch.forkX + UNIT), right + 1), color);
        forkNodes.push({ x, y: baseY + 1 });
        connectorFringe(this.motion, branch.id, {
          ax: branch.forkX, ay: game.surfaceAt(depth, branch.forkX).height,
          bx: branch.forkX + UNIT, by: game.surfaceAt(depth, branch.forkX + UNIT).height, color, thickness: color === C.cyan ? 3 : 2,
        });
      }
      const origin = Math.max(game.mapStart, branch.forkX + (depth ? UNIT : 0));
      const cuts = new Set([origin, Infinity]);
      const nextFork = game.branches[depth + 1];
      if (nextFork && nextFork.forkX > origin) cuts.add(nextFork.forkX);
      if (game.transition && depth === game.depth) for (const parent of game.branches.slice(1, depth)) {
        if (parent.forkX > origin) cuts.add(parent.forkX);
        if (parent.forkX + UNIT > origin) cuts.add(parent.forkX + UNIT);
      }
      const boundaries = [...cuts].sort((a, b) => a - b);
      for (let i = 0; i < boundaries.length - 1; i++) {
        const anchor = boundaries[i]!, end = boundaries[i + 1]!;
        const a = Math.max(start, anchor), b = Math.min(right + 10, end);
        if (b <= a) continue;
        const pathColor = game.surfaceAt(game.depth, (a + b) / 2).depth === depth ? C.cyan : C.muted;
        const ay = game.surfaceAt(depth, a).height, by = game.surfaceAt(depth, b).height;
        if (Math.abs(ay - by) < 1e-9) {
          const y = screenY(ay);
          g.fillStyle(C.shadow).fillRect(Math.round(a), y + 2, Math.round(b) - Math.round(a), 5);
          g.fillStyle(pathColor).fillRect(Math.round(a), y, Math.round(b) - Math.round(a), pathColor === C.cyan ? 3 : 2);
          if (pathColor === C.cyan) g.fillStyle(C.white).fillRect(Math.round(a), y + 1, Math.round(b) - Math.round(a), 1);
          platformFringe(this.motion, `${branch.id}:${anchor}`, {
            left: Math.round(a), right: Math.round(b), anchorX: anchor, supportY: ay, color: pathColor, thickness: pathColor === C.cyan ? 3 : 2,
          });
        } else {
          ramp(depth, Math.round(a), Math.round(b), pathColor);
          connectorFringe(this.motion, `platform:${branch.id}:${anchor}`, {
            ax: anchor, ay: game.surfaceAt(depth, anchor).height,
            bx: end, by: game.surfaceAt(depth, end).height, color: pathColor, thickness: pathColor === C.cyan ? 3 : 2,
          });
        }
      }
      for (const hazard of hazards) {
        const commit = game.mergeCommits.get(branch.id)?.get(hazard.id);
        if (commit !== undefined && commit >= this.cameraX - 5 && commit <= right + 5) commits.push({ x: commit, depth });
        if (hazard.x < branch.forkX || game.isConverted(depth, hazard.id)) continue;
        const pose = game.pose(hazard);
        const stagedDepth = staged.get(hazard.id);
        const activated = stagedDepth !== undefined && depth <= stagedDepth;
        this.renderedHazards++;
        if (game.isOrdinaryActive(depth, hazard) && hazard.kind === 'shooter') {
          const turret = game.turretPose(depth, hazard);
          const image = this.turrets.draw(usedTurrets++, turret.aim, turret.charge, activated)
            .setPosition(screenX(turret.pivot.x), screenY(turret.pivot.y)).setAlpha(active ? 1 : effects.inactiveOpacity);
          authoredImages.push(image); this.enemyDraws.push(image);
          if (image.alpha > 0) this.recordVisible(hazard.id, image.x - 16, image.y - 16, TURRET.texture, TURRET.texture,
            (x, y) => this.turrets.opaque(x, y, turret.aim));
          this.motion.sprite(`enemy:${branch.id}:${hazard.id}`, image, turret.pivot.x, turret.pivot.y);
        } else if (game.isOrdinaryActive(depth, hazard)) {
          const walking = hazard.kind === 'patrol', jumping = hazard.kind === 'jumper', authored = walking || jumping;
          const normalFrame = hazard.kind === 'spinner' ? `spinner-${((Math.floor(pose.angle / (Math.PI / 8)) % 16) + 16) % 16}` :
            hazard.kind === 'gate' ? (pose.active ? 'gate-up' : 'gate-down') : 'shooter';
          const key = walking ? 'walker' : 'jumper';
          const texture = authored ? `${key}${activated ? '-active' : ''}` : 'hazards';
          const frame = walking ? walkerFrame(game.time) : jumping ? `jumper_01 ${pose.spriteFrame}.aseprite` : `${activated ? 'activated-' : ''}${normalFrame}`;
          let enemy = this.enemies[this.usedEnemies];
          if (!enemy) {
            enemy = new Phaser.GameObjects.Image(this.scene, 0, 0, texture, frame);
            this.enemies.push(enemy);
          }
          this.usedEnemies++;
          this.enemyDraws.push(enemy);
          if (authored) authoredImages.push(enemy);
          const worldY = game.surfaceAt(depth, pose.x).height + pose.y - (hazard.kind === 'spinner' ? 8 : 0);
          enemy.setTexture(texture, frame).setOrigin(.5, walking ? 25 / 26 : 1)
            .setPosition(screenX(pose.x), screenY(worldY)).setFlipX(pose.facing === -1).setVisible(true).setAlpha(active ? 1 : effects.inactiveOpacity);
          if (enemy.alpha > 0) {
            const pixels = this.enemyPixels.get(texture)!;
            const bounds = this.opaqueBounds(enemy.frame, pixels);
            const left = enemy.flipX ? enemy.width - bounds.x - bounds.width : bounds.x;
            this.recordVisible(hazard.id, enemy.x - enemy.displayOriginX + left, enemy.y - enemy.displayOriginY + bounds.y, bounds.width, bounds.height,
              (x, y) => pixels.data[((enemy.frame.cutY + bounds.y + y) * pixels.width + enemy.frame.cutX + bounds.x + (enemy.flipX ? bounds.width - 1 - x : x)) * 4 + 3]! > 0);
          }
          this.motion.sprite(`enemy:${branch.id}:${hazard.id}`, enemy, pose.x, worldY);
        }
        if (activated) {
          this.highlightedCopies++;
          const sx = screenX(pose.x);
          const y = screenY(game.surfaceAt(depth, pose.x).height + (hazard.kind === 'jumper' && game.isOrdinaryActive(depth, hazard) ? pose.y : 0)), sy = y - 15;
          const pulse = view.reducedMotion ? 1 : .75 + .25 * Math.sin(game.realTime * 5);
          const alpha = effects.highlightStrength * pulse;
          g.fillStyle(C.cyan, alpha * .2).fillRect(sx - 16, y - 30, 32, 32);
          g.fillStyle(C.cyan, alpha).fillRect(sx - 17, y - 31, 5, 2).fillRect(sx + 12, y - 31, 5, 2)
            .fillRect(sx - 17, y + 1, 5, 2).fillRect(sx + 12, y + 1, 5, 2);
          if (depth > 0) {
            const lower = screenY(game.surfaceAt(depth - 1, pose.x).height + (hazard.kind === 'jumper' ? pose.y : 0)) - 15;
            for (let py = sy; py < lower; py++) {
              g.fillStyle(C.cyan, alpha * .2).fillRect(sx - 2, py, 5, 1);
              if ((py - sy) % 6 < 3) g.fillStyle(C.cyan, alpha).fillRect(sx, py, 1, 1);
            }
          }
        }
        if (game.isSwitch(depth, hazard.id)) {
          const target = game.switchPose(depth, hazard);
          const sx = screenX(target.x);
          const sy = screenY(target.y);
          const staged = branch.staged.has(hazard.id);
          if (staged) {
            const length = Math.max(0, screenY(game.surfaceAt(depth - 1, target.x).height + (hazard.kind === 'jumper' ? pose.y : 0)) - 15 - sy - 7);
            for (let lineY = sy + 7; lineY < sy + 7 + length; lineY += 7) g.fillStyle(C.muted).fillRect(sx, lineY, 1, 3);
            if (length > 0) {
              const pulse = ((game.time * 22) % length + length) % length;
              g.fillStyle(C.cyan).fillRect(sx - 1, sy + 7 + Math.round(pulse), 3, 3);
            }
          }
          this.ring(sx, sy, staged ? C.cyan : C.violet, 5);
          for (const [x, y, w, h] of [[-6, -6, 2, 12], [4, -6, 2, 12], [-4, -6, 8, 2], [-4, 4, 8, 2], [-9, -1, 4, 2], [5, -1, 4, 2]]) {
            this.recordVisible(hazard.id, sx + x!, sy + y!, w!, h!);
          }
          this.motion.rect(`switch:${branch.id}:${hazard.id}`, target.x, target.y, 10, 10, staged ? C.cyan : C.violet);
          if (staged) g.fillStyle(C.cyan).fillRect(sx - 2, sy - 2, 4, 4);
          else g.fillStyle(C.ink).fillRect(sx - 2, sy - 2, 4, 4);
        }
      }
    }
    for (const { x, depth } of commits) {
      const support = game.surfaceAt(depth, x), y = screenY(support.height);
      const color = game.surfaceAt(game.depth, x).depth === support.depth ? C.cyan : C.muted;
      const height = color === C.cyan ? 3 : 2;
      g.fillStyle(C.ink).fillRect(screenX(x) - 2, y - 1, 5, height + 2);
      g.fillStyle(color).fillRect(screenX(x) - 1, y, 3, height);
    }
    for (const { x, y } of forkNodes) {
      this.ring(x, y, C.cyan, 3);
      g.fillStyle(C.muted).fillRect(x - 2, y - 2, 4, 4);
    }

    const visibleBranches = new Map([...depths].map(depth => [game.branches[depth]!.id, depth]));
    let usedPickups = 0;
    for (const pickup of game.collectiblesNear(this.cameraX - 24, right + 24)) {
      const pose = game.collectiblePose(pickup), x = screenX(pose.x), y = screenY(pose.y);
      if (pickup.kind === 'heart') {
        g.fillStyle(C.danger).fillRect(x - 3, y - 4, 3, 5).fillRect(x + 1, y - 4, 3, 5)
          .fillRect(x - 2, y - 2, 5, 5).fillRect(x - 1, y + 3, 3, 1).fillRect(x, y + 4, 1, 1);
        g.fillStyle(C.pale).fillRect(x - 2, y - 3, 1, 2);
      } else {
        const sprite = this.pickupSprites[usedPickups] ??= new Phaser.GameObjects.Image(this.scene, x, y, 'copilot').setOrigin(.5);
        sprite.setFrame(`copilot ${pose.frame}.aseprite`).setPosition(x, y).clearTint().setVisible(true);
        authoredImages.push(sprite);
        usedPickups++;
      }
    }
    for (let i = usedPickups; i < this.pickupSprites.length; i++) this.pickupSprites[i]!.setVisible(false);
    let usedCoins = 0;
    this.coinDraws.length = 0;
    for (const coin of game.coinsNear(this.cameraX - 20, right + 20)) {
      if (coin.collected) continue;
      const depth = visibleBranches.get(coin.branchId);
      if (depth === undefined && !coin.attraction) continue;
      const x = screenX(coin.x);
      const time = coin.pickupAt ? coin.pickupAt.worldTime + game.realTime - coin.pickupAt.actionTime : game.time;
      const frame = view.reducedMotion ? 0 : coinFrame(time, coin.phase);
      const y = coin.kind === 'drop'
        ? coinDropTop(x - COIN_ART.width / 2, game.coinWorldY(coin) - COIN_REST_HEIGHT, this.coinBottoms[frame]!,
          coin.attraction || depth === undefined ? undefined : x => game.surfaceAt(depth, x).height) + COIN_ART.height / 2
        : screenY(game.coinWorldY(coin));
      const sprite = this.coinSprites[usedCoins++] ??= new Phaser.GameObjects.Image(this.scene, x, y, 'coin').setOrigin(.5);
      sprite.setPosition(x, y).setFrame(frame).setVisible(true);
      const flash = this.flashCoin(sprite, coin.id, !!coin.pickupAt, game);
      this.coinDraws.push({ id: coin.id, frame, flash,
        x: this.presentation.x / this.outputScale + (x - this.sourceLeft) * this.camera.zoom,
        y: this.presentation.y / this.outputScale + (y + this.sourceTop) * this.camera.zoom });
      authoredImages.push(sprite);
      this.motion.sprite(`coin:${coin.id}`, sprite, coin.x, -y);
    }
    for (let i = usedCoins; i < this.coinSprites.length; i++) this.coinSprites[i]!.setVisible(false);
    this.renderedShots = 0;
    for (const shot of game.shotsNear(this.cameraX - 10, right + 10, this.camera.bottom - 10, this.camera.top + 10)) {
      const pos = game.shotPose(shot);
      if (!pos) continue;
      const x = screenX(pos.x), y = screenY(pos.y);
      if (x < this.cameraX - 6 || x > right + 6 || pos.y < this.camera.bottom - 6 || pos.y > this.camera.top + 6) continue;
      this.renderedShots++;
      projectiles.fillStyle(C.danger).fillRect(x - 2, y - 2, 5, 5);
      projectiles.fillStyle(C.gold).fillRect(x, y, 1, 1);
      projectiles.fillStyle(C.muted).fillRect(Math.round(x - shot.vx * 0.04), Math.round(y + shot.vy * 0.04), 2, 2);
      this.motion.rect(`shot:${shot.id}`, pos.x, pos.y, 5, 5, C.danger);
    }
    for (const burst of game.bursts) {
      const depth = visibleBranches.get(burst.branchId);
      if (depth === undefined) continue;
      const worldY = burst.worldY ?? game.surfaceAt(depth, burst.x).height + 12;
      const x = screenX(burst.x), y = screenY(worldY);
      const color = burst.kind === 'hit' || burst.kind === 'heal' ? C.danger : burst.kind === 'coin' ? C.gold : C.cyan;
      if (burst.age > effects.particleLife) continue;
      if (!this.burstIds.has(burst)) this.burstIds.set(burst, this.nextBurstId++);
      for (let i = 0; i < effects.particles; i++) {
        const angle = i * 2.399;
        const radius = burst.age * (25 + i * 4) * effects.particleSpread * (view.reducedMotion ? .35 : 1);
        g.fillStyle(color).fillRect(Math.round(x + Math.cos(angle) * radius), Math.round(y + Math.sin(angle) * radius + burst.age * burst.age * 50), 2, 2);
        this.motion.rect(`burst:${this.burstIds.get(burst)}:${i}`, burst.x + Math.cos(angle) * radius + 1,
          worldY - 1 - Math.sin(angle) * radius - burst.age * burst.age * 50, 2, 2, color);
      }
    }
    if (!view.reducedMotion) for (const particle of game.jumpParticles) {
      if (!game.jumpEffectEnabled(particle.kind)) continue;
      const pose = game.jumpParticlePose(particle);
      if (pose.x < this.cameraX - 8 || pose.x > right + 8 || pose.y < this.camera.bottom - 8 || pose.y > this.camera.top + 8) continue;
      const color = particle.kind === 'second' ? C.cyan : particle.kind === 'first' ? C.pale : C.violet;
      g.fillStyle(color, pose.alpha * (particle.kind === 'trail' ? .65 : .85))
        .fillRect(screenX(pose.x) - Math.floor(pose.size / 2), screenY(pose.y) - Math.floor(pose.size / 2), pose.size, pose.size);
      this.motion.rect(`jump-particle:${particle.id}`, pose.x, pose.y, pose.size, pose.size, color);
    }
    for (let i = this.usedEnemies; i < this.enemies.length; i++) this.enemies[i]!.setVisible(false);
    g = this.hud.clear();
    this.hudBand.clear().setY(Math.round((view.entry?.hudY ?? 0) * this.outputScale));
    this.title.clear().setX(Math.round((view.entry?.active ? view.entry.titleX : 0) * this.outputScale));
    this.coinNumber.clear().setVisible(view.started)
      .setPosition((COIN_HUD.x + 12) * this.outputScale, 19 * this.outputScale + this.hudBand.y)
      .setScale(this.outputScale * coinCountScale(game.realTime, game.coinImpacts, view.reducedMotion));
    this.hudCoin.setVisible(view.started).setScale(this.outputScale)
      .setPosition(COIN_HUD.x * this.outputScale, COIN_HUD.y * this.outputScale + this.hudBand.y);
    const hitFlash = view.reducedMotion ? null : view.hitFlash ?? null;
    const lowHealth = view.started && !game.gameOver && game.player.health === 1;
    const warning = lowHealth && (view.reducedMotion || Math.floor(game.realTime * 2) % 2 === 0);
    const powered = view.started && game.copilotActive;
    const powerColor = view.reducedMotion ? C.cyan : [C.violet, C.cyan, C.white][Math.floor(game.copilotAge * 12) % 3]!;
    if (!powered || view.reducedMotion) this.ghostPoses = [];
    else {
      this.ghostPoses = this.ghostPoses.filter(pose => game.realTime - pose.at < .36);
      const last = this.ghostPoses.at(-1);
      if (!game.paused && (!last || game.realTime - last.at >= .05 && Math.hypot(game.player.x - last.x, game.playerWorldY - last.y) >= 1)) {
        this.ghostPoses.push({ x: game.player.x, y: game.playerWorldY, frame: frame.key, facing: game.player.facing, at: game.realTime });
        if (this.ghostPoses.length > 7) this.ghostPoses.shift();
      }
    }
    for (const [i, pose] of this.ghostPoses.entries()) {
      const ghost = this.ghosts[i] ??= new Phaser.GameObjects.Image(this.scene, 0, 0, 'octocat').setOrigin(.5, 1);
      ghost.setFrame(pose.frame).setPosition(screenX(pose.x), screenY(pose.y)).setFlipX(pose.facing < 0)
        .setTint(C.cyan).setTintMode(Phaser.TintModes.FILL).setAlpha(.32 * (1 - (game.realTime - pose.at) / .36)).setVisible(true);
    }
    for (let i = this.ghostPoses.length; i < this.ghosts.length; i++) this.ghosts[i]!.setVisible(false);
    this.animation = { clip, index, facing: game.player.facing, hitFlash };
    this.cat.setFrame(frame.key).setPosition(screenX(game.player.x), screenY(game.playerWorldY)).setFlipX(game.player.facing < 0);
    if (hitFlash) this.cat.setTint(hitFlash === 'white' ? C.white : C.danger).setTintMode(Phaser.TintModes.FILL);
    else if (powered) this.cat.setTint(powerColor).setTintMode(powerColor === C.white ? Phaser.TintModes.FILL : Phaser.TintModes.MULTIPLY);
    else if (warning) this.cat.setTint(C.danger).setTintMode(Phaser.TintModes.MULTIPLY);
    else this.cat.clearTint();
    this.cat.setVisible(powered || !!hitFlash || view.reducedMotion || game.player.invulnerable <= 0 || Math.floor(game.realTime * 8) % 2 === 0);
    this.characterLighting = {
      enabled: this.cat.visible, feedback: !!hitFlash || powered || warning,
      x: this.cat.x - frame.w / 2 - this.sourceLeft, y: this.cat.y - frame.h + this.sourceTop,
      flipped: this.cat.flipX, frame, distance: groundDistance(game), settings: game.config.characterLighting,
    };
    if (hitFlash) this.motion.tracker.sample('player', game.player.x, game.playerWorldY);
    else this.motion.sprite('player', this.cat, game.player.x, game.playerWorldY);
    this.authored.setVisible(authoredImages.length > 0);
    if (authoredImages.length) this.authored.clear().draw(authoredImages).render();
    this.composition.clear().draw([this.g, ...this.coinSprites.slice(0, usedCoins), ...this.enemyDraws, projectiles, ...this.pickupSprites.slice(0, usedPickups),
      ...this.ghosts.slice(0, this.ghostPoses.length), ...(this.cat.visible ? [this.cat] : [])]);
    this.composition.render();
    this.presentation.clear().draw(this.composition);
    this.motion.draw(this.presentation);
    this.presentation.render();
    this.tutorialTypography = null;
    if (view.started) {
      for (const depth of depths) {
        const y = Math.round(this.camera.y(depth * LANE)) + 10;
        if (y > 76 && y < 230) text(g, depth ? `BRANCH ${depth}` : 'MAIN', 12, y, depth === game.currentDepth ? C.cyan : C.muted);
      }
      g = this.hudBand;
      g.fillStyle(C.ink).fillRect(0, 0, WIDTH, 34);
      text(g, 'LIFE', 12, 12, C.muted);
      for (let i = 0; i < 3; i++) {
        if (i === 0 && lowHealth && !warning) continue;
        const x = 40 + i * 13;
        const color = i < game.player.health ? C.danger : C.shadow;
        g.fillStyle(color).fillRect(x, 12, 3, 5).fillRect(x + 4, 12, 3, 5).fillRect(x + 1, 14, 5, 5).fillRect(x + 2, 19, 3, 1).fillRect(x + 3, 20, 1, 1);
      }
      text(g, 'AI CREDITS', 100, 12, C.muted);
      text(this.coinNumber, String(game.coinCount), 0, -7, game.coinImpacts.some(impact => game.realTime - impact.at < .08) ? C.white : C.gold);
      const highScore = `HIGH SCORE ${Math.max(view.best, view.lesson || view.recordEligible === false ? 0 : game.coinCount)}`;
      text(g, highScore, WIDTH - 12 - textWidth(highScore) + 1, 12, C.pale);
      g.fillStyle(C.shadow).fillRect(12, 29, WIDTH - 24, 1);
      if (powered) {
        g.fillStyle(C.ink).fillRect(10, 36, 104, 22);
        text(g, `COPILOT ${game.copilotRemaining.toFixed(1)}s`, 14, 39, C.cyan);
        g.fillStyle(C.shadow).fillRect(14, 51, 96, 3);
        g.fillStyle(C.cyan).fillRect(14, 51, Math.ceil(96 * game.copilotRemaining / COPILOT_DURATION), 3);
      }
      if (game.branchLimitActive) {
        const width = textWidth(BRANCH_LIMIT_MESSAGE), left = Math.round((WIDTH - width) / 2);
        g.fillStyle(C.shadow).fillRect(left - 6, 40, width + 12, 19);
        g.fillStyle(C.ink).fillRect(left - 5, 41, width + 10, 17);
        text(g, BRANCH_LIMIT_MESSAGE, left, 46, C.pale);
      }
      g = this.hud;
      if (!game.gameOver && view.lesson && !view.entry?.active) {
        const line = (value: string, y: number, size: number): TextLine => ({ text: value, x: 128, y, size, width: textWidth(value, size) });
        const title = line(`${view.lesson.number}/${view.lesson.total} ${view.lesson.title}`, 37, .75);
        const description = view.lesson.caption.split('\n').flatMap(value => wrapText(value, WIDTH - 148, 1.5))
          .map((value, index) => line(value, 48 + index * 14, 1.5));
        this.tutorialTypography = { title, description };
        for (const item of [title, ...description]) {
          g.fillStyle(C.ink).fillRect(item.x - 4, item.y - 3, item.width + 8, 7 * item.size + 6);
          text(g, item.text, item.x, item.y, item === title ? C.muted : C.white, item.size);
        }
      }
    }
    if (!view.started || view.entry?.active) {
      g = this.title;
      const compact = HEIGHT * this.outputScale / this.density < 220;
      const titleY = compact ? 22 : 36;
      text(g, 'FORKING', 28, titleY, C.white, compact ? 2 : 4);
      text(g, 'HELL', compact ? 28 + textWidth('FORKING', 2) + 12 : 28, compact ? titleY : 76, C.cyan, compact ? 2 : 4);
      for (const [index, value] of ['Branch the path.', 'Stage your commits.', 'Merge to win!'].entries()) {
        text(g, value, 28, (compact ? 48 : 122) + index * (compact ? 13 : 15), C.pale);
      }
      if (view.best) {
        for (const [index, label] of ['High score:', String(view.best), 'ai credits'].entries()) {
          const size = index === 1 ? 2 : 1;
          text(g, label, WIDTH - 28 - textWidth(label, size), titleY + [0, 13, 33][index]!, index === 1 ? C.gold : C.violet, size);
        }
      }
    }
    this.drawCoinFlights(game, view);
  }
}
