import Phaser from 'phaser';
import { createGameCharacter, preloadGameArt } from '../src/game-art';
import type { CharacterAnimation } from '../src/character';
import { applyPixelComposition, fitCanvas, WIDTH, HEIGHT } from '../src/pixel';
import { WorldRenderer } from '../src/renderer';
import { Simulation, STEP } from '../src/simulation';
import { RANKED_RULES } from '../src/ranked-rules';
import { MAX_EXPORT_BYTES, parseReplayExport, ReplayPlayback } from './replay-data';
import type { ReplayExport } from './replay-data';
import './style.css';

const element = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing viewer control: ${id}`);
  return found;
};
const file = element('file') as HTMLInputElement, speed = element('speed') as HTMLSelectElement;
const play = element('play') as HTMLButtonElement, step = element('step') as HTMLButtonElement;
const restart = element('restart') as HTMLButtonElement, progress = element('progress') as HTMLProgressElement;
let playback: ReplayPlayback | null = null, loaded: ReplayExport | null = null, playing = false, generation = 0;
let scene: ReplayScene | null = null;
function pause(): void {
  if (playing && playback && !playback.done) element('status').textContent = `Paused at tick ${playback.replay.tick}.`;
  playing = false; play.textContent = 'Play'; scene?.clearTime();
}
function report(error: unknown): void {
  pause(); playback = null; loaded = null;
  for (const button of [play, step, restart, speed]) button.disabled = true;
  element('match').textContent = 'Could not verify';
  element('status').textContent = 'Open an intact export to try again.';
  element('error').textContent = error instanceof Error ? error.message : 'Replay could not be opened.';
  element('error').hidden = false;
  element('empty').hidden = false;
}
function refresh(): void {
  if (!playback) return;
  const tick = playback.replay.tick, total = playback.data.result.tick;
  element('tick').textContent = `Tick ${tick} / ${total}`;
  element('playback-credits').textContent = String(playback.replay.simulation.coinCount);
  progress.max = total; progress.value = tick;
  play.disabled = step.disabled = playback.done;
}
function reset(): void {
  if (!loaded || !scene) return;
  generation++; pause(); playback = new ReplayPlayback(loaded);
  element('empty').hidden = true; element('error').hidden = true;
  element('match').textContent = 'Not yet reproduced';
  element('status').textContent = 'Input chain and receipts checked. Ready to play.';
  restart.disabled = speed.disabled = false;
  scene.resetPresentation(); refresh();
}
async function finish(current: ReplayPlayback, token: number): Promise<void> {
  pause(); refresh(); element('match').textContent = 'Comparing terminal state...';
  try {
    await current.verify();
    if (token !== generation) return;
    element('match').textContent = 'Exact terminal match';
    element('status').textContent = `Reproduced ${current.data.result.aiCredits} AI Credits. Full terminal state matches the export.`;
  } catch (error) { if (token === generation) report(error); }
}
function advance(): void {
  if (!playback || playback.done || !scene) return;
  try {
    playback.step();
    scene.drawTick(STEP);
    refresh();
    if (playback.done) void finish(playback, generation);
    else if (!playing) element('status').textContent = `Paused at tick ${playback.replay.tick}.`;
  } catch (error) { report(error); }
}
file.addEventListener('change', async () => {
  const selected = file.files?.[0]; if (!selected) return;
  const token = ++generation; pause(); playback = null; loaded = null;
  for (const control of [play, step, restart, speed]) control.disabled = true;
  element('error').hidden = true; element('empty').hidden = false;
  element('status').textContent = 'Checking the complete input chain and receipts...';
  element('match').textContent = 'Checking evidence...';
  for (const id of ['nickname', 'credits', 'playback-credits', 'run-id', 'ruleset']) element(id).textContent = '-';
  try {
    if (selected.size > MAX_EXPORT_BYTES) throw new Error('Replay exceeds 64 MiB. Use a smaller retained run; the file was not read.');
    const data = await parseReplayExport(await selected.text());
    if (generation !== token) return;
    loaded = data;
    element('nickname').textContent = data.nickname ?? 'Unpublished run';
    element('credits').textContent = String(data.result.aiCredits);
    element('run-id').textContent = data.runId; element('ruleset').textContent = data.ruleset;
    reset();
  } catch (error) { if (generation === token) report(error); }
  finally { file.value = ''; }
});
play.addEventListener('click', () => {
  if (!playback || playback.done) return;
  if (playing) pause();
  else { playing = true; play.textContent = 'Pause'; element('status').textContent = 'Playing recorded simulation ticks.'; }
});
step.addEventListener('click', () => { pause(); advance(); });
restart.addEventListener('click', reset);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('keydown', event => {
  if (event.repeat || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
  if (event.code === 'Space') { event.preventDefault(); play.click(); }
  if (event.code === 'Period') { event.preventDefault(); step.click(); }
});

class ReplayScene extends Phaser.Scene {
  private world!: WorldRenderer;
  private character!: CharacterAnimation;
  private presentation: Simulation | null = null;
  private accumulator = 0;
  private palette!: ReturnType<typeof applyPixelComposition>;
  preload(): void { preloadGameArt(this); this.load.on('loaderror', () => report(new Error('Artwork could not load. Reload the local viewer.'))); }
  create(): void {
    try {
      this.character = createGameCharacter(this, RANKED_RULES.configuration.character);
      this.world = new WorldRenderer(this);
      this.palette = applyPixelComposition(this, this.world.composition, 'ReplayPalette', () => this.world.characterLighting, this.world.authored);
      const resize = () => {
        const fit = fitCanvas(this.game, element('viewport'));
        this.world.resize(fit.scale, fit.dpr);
        if (playback) this.drawTick(0);
      };
      const observer = new ResizeObserver(resize); observer.observe(element('viewport'));
      this.events.once('shutdown', () => observer.disconnect());
      this.game.canvas.setAttribute('aria-label', 'Recorded Forking Hell gameplay');
      this.game.canvas.addEventListener('webglcontextlost', event => {
        event.preventDefault(); report(new Error('Graphics connection lost. Reload the local viewer.'));
      });
      scene = this; file.disabled = false;
      element('status').textContent = 'Ready. Open a private replay export.';
      resize();
    } catch (error) { report(error); }
  }
  clearTime(): void { this.accumulator = 0; }
  resetPresentation(): void {
    this.character.reset();
    this.presentation = playback ? new Simulation(playback.data.seed, structuredClone(RANKED_RULES.configuration)) : null;
    this.drawTick(0);
  }
  drawTick(delta: number): void {
    if (!playback || !this.presentation) return;
    // Keep presentation identity stable across the verifier's transactional clones.
    // Rendering caches never become playback authority.
    Object.assign(this.presentation, playback.replay.simulation);
    const game = this.presentation;
    if (delta) {
      for (const event of game.events) {
        if (event === 'jump' || event === 'air-jump') this.character.jumped();
        if (event === 'land') this.character.landed();
        if (event === 'hit') this.character.hit();
      }
      this.character.update(delta, game.player.grounded, game.player.vy, game.axis);
    }
    this.palette.strength = game.config.effects.paletteStrength;
    this.world.draw(game, { started: true, reducedMotion: playback.replay.reduced, best: 0, recordEligible: false,
      touch: false, delta, effectDelta: delta, hitFlash: this.character.hitFlash },
    this.character.frame, this.character.clip, this.character.index);
    if (delta) this.character.afterDraw();
  }
  update(_time: number, delta: number): void {
    if (!playing || document.hidden || !playback) return;
    this.accumulator += Math.min(delta / 1000, .1) * Number(speed.value);
    const end = performance.now() + 12;
    while (this.accumulator >= STEP && playing && performance.now() < end) {
      this.accumulator -= STEP; advance();
    }
    this.accumulator = Math.min(this.accumulator, .5);
  }
}
try {
  new Phaser.Game({ type: Phaser.WEBGL, width: WIDTH, height: HEIGHT, parent: 'viewport', backgroundColor: '#08060f',
    pixelArt: true, antialias: false, roundPixels: false, banner: false, scene: ReplayScene,
    scale: { mode: Phaser.Scale.NONE }, input: { keyboard: false, mouse: false, touch: false },
    render: { preserveDrawingBuffer: true } });
} catch (error) { report(error); }
