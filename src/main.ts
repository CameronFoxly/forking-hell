import Phaser from 'phaser';
import { AudioEngine } from './audio';
import type { CharacterAnimation } from './character';
import { createGameCharacter, preloadGameArt } from './game-art';
import { Controls, isIntroStartKey, preservesNativeKey } from './input';
import { installControlIcons } from './control-icons';
import { attachCrt } from './crt';
import { applyDomColors } from './color';
import { attachColorCorrection } from './color-correction';
import { MONITOR_FIT, monitorAperture, monitorPoint } from './crt-math';
import { STARTUP_SECONDS, startupFrame, StartupTimeline } from './startup';
import { SplashTimeline } from './splash';
import { applyPixelComposition, fitCanvas, HEIGHT, WIDTH } from './pixel';
import { WorldRenderer } from './renderer';
import { BRANCH_LIMIT_MESSAGE, Simulation, STEP } from './simulation';
import { loadPreferences, savePreferences } from './preferences';
import type { Preferences } from './preferences';
import './style.css';
import { DEFAULTS, isDefaultTuning, tuningDocument } from './tuning';
import { mountTuningPanel } from './tuning-panel';
import { LESSONS, TutorialDemo } from './tutorial';
import { LeaderboardClient, LEADERBOARD_URL, leaderboardFailureMessage } from './leaderboard-client';
import type { RankedState } from './leaderboard-client';
import { fitResultsPanel } from './results-layout';

function element<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing interface element: ${id}`);
  return node as T;
}

let tuning = structuredClone(DEFAULTS);
applyDomColors(tuning.color);
let simulation = new Simulation(crypto.getRandomValues(new Uint32Array(1))[0]!, tuning);
let started = false;
let recordEligible = true;
let tutorial: TutorialDemo | null = null;
let ready = false;
let menuPreparing = false;
let discardFrame = false;
const startup = new StartupTimeline();
const splash = new SplashTimeline();
let viewportFits = true;
const touch = window.matchMedia('(pointer: coarse)').matches;
let reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let best = 0;
let lastNickname = '';
let controls: Controls;
let character: CharacterAnimation | null = null;
const viewport = element('game');
const screenUi = element('canvas-ui');
screenUi.style.opacity = startup.active ? '0' : '1';
const status = element('status');
const panel = element('pause-panel');
const pauseScreen = element('pause-screen');
const results = element('game-over');
const scoreScreen = element('score-screen');
const leaderboardPanel = element('leaderboard-panel');
const leaderboardButton = element<HTMLButtonElement>('leaderboard-open');
const nicknameForm = element<HTMLFormElement>('nickname-form');
const nicknameInput = element<HTMLInputElement>('nickname');
let leaderboardReturn: HTMLElement | null = null;
let nicknameComposing = false;
let suppressNicknameSubmit = false;
const errorPanel = element('error');
const sizeWarning = element('size-warning');
const tune = import.meta.env.DEV ? element('tuning-panel') : null;
const tuningToggle = import.meta.env.DEV ? element<HTMLButtonElement>('tuning-toggle') : null;
const notice = element('notice');
let noticeReturn: HTMLElement | null = null;
let blockedButtonActivation: KeyboardEvent | null = null;
const startButton = element<HTMLButtonElement>('start');
const tutorialButton = element<HTMLButtonElement>('tutorial-start');
const tutorialPanel = element('tutorial-panel');
const introActions = element('intro-actions');
const heldMenuKeys = new Set<string>();
const consumedMenuKeys = new Set<string>();
const pauseButton = element<HTMLButtonElement>('pause');
const mainMenuButton = element<HTMLButtonElement>('main-menu');
const reducedInput = element<HTMLInputElement>('reduced');
const soundInput = element<HTMLInputElement>('sound');
const musicInput = element<HTMLInputElement>('music');
const audio = new AudioEngine(notify);
audio.music = true;
let storageAvailable = true;
try {
  const saved = loadPreferences(window.localStorage, reducedMotion);
  reducedMotion = saved.reducedMotion; best = saved.bestCoins;
  lastNickname = saved.nickname ?? '';
  audio.sound = saved.sound;
  audio.music = saved.soundtrackEnabled;
} catch (error) {
  storageAvailable = false;
  notify(`Local saves are unavailable. This run still works, but settings and AI Credit records will not persist. ${error instanceof Error ? error.message : ''}`);
}
const ranked = new LeaderboardClient(import.meta.env.VITE_LEADERBOARD_URL ?? LEADERBOARD_URL, updateRankedUi);
function updateRankedUi(state: RankedState): void {
  const wasFocused = nicknameForm.contains(document.activeElement);
  if (state.capacityLimited) notify(state.message);
  element('ranked-status').textContent = state.message;
  element('ranked-menu-status').textContent = state.phase === 'prepared' ? 'Online scores ready' :
    state.phase === 'preparing' ? 'Connecting...' : state.phase === 'local' ?
      state.capacityReason === 'monthly' ? 'Monthly budget reached - local best only' :
        state.capacityReason === 'busy' ? 'Server busy - local best only' :
          state.capacityReason === 'capacity' ? 'Server capacity reached - local best only' : 'Local best only' : '';
  const naming = state.phase === 'qualified' || state.phase === 'publishing';
  if (naming && nicknameForm.hidden) {
    nicknameInput.value = lastNickname;
    element('nickname-error').hidden = true;
  }
  nicknameForm.hidden = !naming;
  if (!naming) scoreScreen.classList.remove('short-results');
  nicknameInput.readOnly = state.phase === 'publishing';
  element<HTMLButtonElement>('nickname-submit').disabled = state.phase === 'publishing';
  element<HTMLButtonElement>('nickname-skip').disabled = state.phase === 'publishing';
  if (state.phase === 'publishing' && wasFocused) nicknameInput.focus({ preventScroll: true });
  if (state.nickname && (state.phase === 'published' || state.phase === 'cutoff-changed')) {
    lastNickname = state.nickname; persist();
  }
  if (!naming && wasFocused && !results.hidden && leaderboardPanel.hidden) element('again').focus({ preventScroll: true });
}
async function refreshLeaderboard(force = false): Promise<void> {
  const refresh = element<HTMLButtonElement>('leaderboard-refresh');
  if (refresh.disabled) return;
  refresh.disabled = true;
  element('leaderboard-status').textContent = 'Loading high scores...';
  try {
    const board = await ranked.board(force);
    element('leaderboard-rows').replaceChildren(...board.data.rows.map(row => {
      const tr = document.createElement('tr'), name = document.createElement('td'), credits = document.createElement('td');
      name.textContent = row.nickname; credits.textContent = String(row.aiCredits);
      tr.append(name, credits); return tr;
    }));
    element('leaderboard-table').hidden = board.data.rows.length === 0;
    element('leaderboard-status').textContent = board.stale ? `Last loaded board. ${board.message ?? 'Could not refresh.'}` :
      board.data.rows.length ? '' : 'No scores yet.';
  } catch (error) {
    element('leaderboard-status').textContent = leaderboardFailureMessage(error);
  } finally { refresh.disabled = false; }
}
function openLeaderboard(): void {
  if (menuPreparing || !leaderboardPanel.hidden || (!introReady() && (!started || !simulation.gameOver))) return;
  leaderboardReturn = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  controls.clear();
  leaderboardPanel.hidden = false; introActions.inert = true; results.inert = true;
  element('leaderboard-close').focus({ preventScroll: true });
  void refreshLeaderboard();
}
function closeLeaderboard(focus = true): void {
  leaderboardPanel.hidden = true; introActions.inert = false; results.inert = false;
  if (focus) {
    if (leaderboardReturn && visibleAction(leaderboardReturn)) leaderboardReturn.focus({ preventScroll: true });
    else focusMenu();
  }
  leaderboardReturn = null;
}
function notify(message: string): void {
  element('notice').hidden = false;
  element('notice-message').textContent = message;
  console.warn(message);
}
function clearNotice(message: string): void {
  if (element('notice-message').textContent === message) dismissNotice();
}
function visibleAction(node: HTMLElement): boolean {
  const closed = node.closest('details:not([open])');
  return !node.matches(':disabled, [hidden]') && !!node.getClientRects().length &&
    getComputedStyle(node).visibility !== 'hidden' && (!closed || node.matches('summary') && node.parentElement === closed);
}
function menuContext(): { root: HTMLElement; modal: boolean } | null {
  const blocked = !errorPanel.hidden ? errorPanel : !sizeWarning.hidden ? sizeWarning : !leaderboardPanel.hidden ? leaderboardPanel :
    !panel.hidden ? panel : !results.hidden ? results : tutorial ? tutorialPanel : null;
  if (tune && !tune.hidden && errorPanel.hidden) return { root: tune, modal: !!blocked };
  return blocked ? { root: blocked, modal: true } : null;
}
function focusMenu(): void {
  const root = menuContext()?.root;
  const preferred = root === panel ? element('resume') : root === results ? element('again') :
    root === leaderboardPanel ? element('leaderboard-close') : root === errorPanel ? element('reload') : root === sizeWarning ? element('size-fullscreen') :
      root === tune ? tune?.querySelector<HTMLElement>('summary') : root === tutorialPanel ? element('tutorial-next') : started ? viewport : startButton;
  if (preferred && visibleAction(preferred)) preferred.focus();
}
function dismissNotice(): void {
  const focused = notice.contains(document.activeElement);
  notice.hidden = true;
  if (focused) {
    const root = menuContext();
    if (noticeReturn && visibleAction(noticeReturn) && (!root?.modal || root.root.contains(noticeReturn))) noticeReturn.focus();
    else focusMenu();
  }
  noticeReturn = null;
}
function persist(): void {
  if (!storageAvailable) return;
  const preferences: Preferences = { reducedMotion, bestCoins: best, sound: audio.sound, soundtrackEnabled: audio.music,
    ...(lastNickname ? { nickname: lastNickname } : {}) };
  try { savePreferences(window.localStorage, preferences); }
  catch {
    storageAvailable = false;
    notify('Local storage is full or blocked. This run still works, but AI Credit records and settings cannot be saved.');
  }
}
reducedInput.checked = reducedMotion;
soundInput.checked = audio.sound;
musicInput.checked = audio.music;
reducedInput.addEventListener('change', () => { reducedMotion = reducedInput.checked; ranked.effects(reducedMotion); persist(); });
soundInput.addEventListener('change', () => { audio.sound = soundInput.checked; persist(); });
musicInput.addEventListener('change', () => { audio.music = musicInput.checked; persist(); void audio.unlock(); });
element('dismiss-notice').addEventListener('click', dismissNotice);
for (const control of document.querySelectorAll<HTMLElement>('button, input, a[href]')) control.tabIndex = 0;

function pause(): void {
  if (menuPreparing || (!started && !tutorial) || simulation.gameOver) return;
  if (splash.active) completeEntry(false);
  if (tutorial) tutorial.setPaused(true);
  else { simulation.setPaused(true); ranked.pause(true); }
  audio.setPaused(true);
  document.body.dataset.state = 'paused';
  controls.clear();
  panel.hidden = false;
  if (!tune || tune.hidden || !tune.contains(document.activeElement)) focusMenu();
}
function resume(): void {
  if (menuPreparing || (!started && !tutorial) || simulation.gameOver || !viewportFits) return;
  clearTutorialInput();
  if (tutorial) tutorial.setPaused(false);
  else { simulation.setPaused(false); ranked.pause(false); }
  audio.setGameplay(started && !tutorial); audio.setPaused(false);
  void audio.unlock();
  document.body.dataset.state = tutorial ? 'tutorial' : 'playing';
  panel.hidden = true;
  if (tutorial) focusMenu();
  else viewport.focus({ preventScroll: true });
}
function beginEntry(): void {
  audio.setGameplay(false);
  splash.begin(performance.now(), reducedMotion);
  clearTutorialInput();
  introActions.hidden = false; introActions.inert = true;
  startButton.hidden = false; startButton.disabled = true; tutorialButton.disabled = true;
  pauseButton.disabled = true;
  if (tuningToggle) tuningToggle.disabled = true;
  document.body.dataset.state = 'entering';
  audio.setPaused(true);
  if (!tune || tune.hidden) viewport.focus({ preventScroll: true });
  if (!splash.active) completeEntry();
}
function completeEntry(focus = true): void {
  splash.finish();
  clearTutorialInput();
  introActions.hidden = true; introActions.inert = false; introActions.style.transform = '';
  startButton.hidden = true;
  tutorialPanel.hidden = !tutorial;
  pauseButton.disabled = false;
  if (tuningToggle) tuningToggle.disabled = !!tutorial;
  document.body.dataset.state = tutorial ? 'tutorial' : 'playing';
  audio.setGameplay(started && !tutorial); audio.setPaused(false);
  status.textContent = tutorial ? 'Tutorial ready.' : 'Run started.';
  if (focus && (viewport.contains(document.activeElement) || document.activeElement === document.body)) {
    if (tutorial) focusMenu();
    else viewport.focus({ preventScroll: true });
  }
}
async function restart(focusGame = true): Promise<void> {
  if (menuPreparing || !ready || startup.active || splash.active || !viewportFits || !errorPanel.hidden || tutorial) return;
  const fromIntro = !started;
  let seed = simulation.seed;
  closeLeaderboard(false);
  if (!fromIntro) {
    menuPreparing = true; screenUi.inert = true;
    controls.clear(); simulation.setPaused(true);
    seed = await ranked.prepare() ?? crypto.getRandomValues(new Uint32Array(1))[0]!;
    menuPreparing = false; screenUi.inert = startup.active;
  }
  simulation = new Simulation(seed, tuning);
  recordEligible = isDefaultTuning(tuning) && (!tune || tune.hidden);
  ranked.start(recordEligible, reducedMotion);
  character?.reset();
  started = true;
  controls.clear();
  startButton.hidden = true;
  status.textContent = 'Run started.';
  element('intro-actions').hidden = true;
  panel.hidden = true;
  element('game-over').hidden = true;
  pauseButton.disabled = false;
  document.body.dataset.state = 'playing';
  if (fromIntro) beginEntry();
  else {
    audio.setGameplay(true); audio.setPaused(false);
    if (focusGame) viewport.focus({ preventScroll: true });
  }
  void audio.unlock();
}
function clearTutorialInput(): void {
  for (const key of heldMenuKeys) consumedMenuKeys.add(key);
  controls.clear();
}
function describeLesson(): void {
  if (!tutorial) return;
  element('tutorial-title').textContent = `Tutorial ${tutorial.lesson + 1} of ${LESSONS.length}: ${tutorial.script.title}`;
  element('tutorial-description').textContent = tutorial.script.description;
  element('tutorial-next-label').textContent = tutorial.lesson === LESSONS.length - 1 ? 'Finish' : 'Next';
}
function enterTutorial(): void {
  if (!introReady()) return;
  ranked.leave();
  clearTutorialInput();
  character?.reset();
  tutorial = new TutorialDemo(character ?? undefined);
  simulation = tutorial.game;
  tutorialPanel.hidden = true;
  if (tuningToggle) tuningToggle.disabled = true;
  element('restart').hidden = true;
  pauseButton.disabled = false;
  document.body.dataset.state = 'tutorial';
  document.body.dataset.tutorial = 'true';
  describeLesson();
  beginEntry(); void audio.unlock();
}
async function returnToMenu(focusTarget: HTMLElement): Promise<void> {
  if (menuPreparing) return;
  if (started && !tutorial && recordEligible) {
    best = Math.max(best, simulation.coinCount);
    persist();
  }
  clearTutorialInput();
  closeLeaderboard(false);
  menuPreparing = true; screenUi.inert = true;
  simulation.setPaused(true);
  const seed = await ranked.prepare() ?? crypto.getRandomValues(new Uint32Array(1))[0]!;
  menuPreparing = false; screenUi.inert = startup.active;
  splash.finish();
  introActions.inert = false; introActions.style.transform = '';
  started = false;
  tutorial = null;
  simulation = new Simulation(seed, tuning);
  character?.reset();
  tutorialPanel.hidden = true; panel.hidden = true;
  element('intro-actions').hidden = false;
  startButton.hidden = false;
  startButton.disabled = tutorialButton.disabled = leaderboardButton.disabled = !ready || startup.active || !viewportFits;
  results.hidden = true;
  if (tuningToggle) tuningToggle.disabled = false;
  element('restart').hidden = false;
  pauseButton.disabled = true;
  document.body.dataset.state = 'intro';
  delete document.body.dataset.tutorial;
  audio.setGameplay(false); audio.setPaused(true); audio.reset();
  status.textContent = 'Ready to play. Use arrows to choose, then Enter or Space. You can also click or tap a menu button.';
  if (viewportFits && errorPanel.hidden) focusTarget.focus({ preventScroll: true });
  else focusMenu();
}
function exitTutorial(finished = false): void {
  returnToMenu(finished ? startButton : tutorialButton);
}
function nextLesson(): void {
  if (splash.active || !tutorial || !tutorial.finished || simulation.paused || !viewportFits || !errorPanel.hidden) return;
  clearTutorialInput();
  if (!tutorial.advance()) { exitTutorial(true); return; }
  simulation = tutorial.game; describeLesson();
}
function replayLesson(): void {
  if (splash.active || !tutorial || simulation.paused || !viewportFits || !errorPanel.hidden) return;
  clearTutorialInput();
  tutorial.replay();
  simulation = tutorial.game; describeLesson();
}
installControlIcons();
controls = new Controls(() => { void audio.unlock(); }, () => ready && !menuPreparing && !document.hidden && !startup.active && !splash.active && started && !simulation.paused && !simulation.gameOver && viewportFits && errorPanel.hidden);
function introReady(): boolean {
  return ready && !menuPreparing && leaderboardPanel.hidden && !startup.active && !splash.active && !started && !tutorial && viewportFits && (!tune || tune.hidden) && errorPanel.hidden && sizeWarning.hidden;
}
function allowsButtonActivation(event: MouseEvent): boolean {
  return !event.ctrlKey && !event.metaKey && !event.altKey && (event.detail !== 0 || !blockedButtonActivation);
}
startButton.addEventListener('click', event => {
  if (introReady() && allowsButtonActivation(event)) restart();
});
tutorialButton.addEventListener('click', event => {
  if (allowsButtonActivation(event)) enterTutorial();
});
leaderboardButton.addEventListener('click', event => { if (allowsButtonActivation(event)) openLeaderboard(); });
element('results-leaderboard').addEventListener('click', event => { if (allowsButtonActivation(event)) openLeaderboard(); });
element('leaderboard-close').addEventListener('click', () => closeLeaderboard());
element('leaderboard-refresh').addEventListener('click', () => { void refreshLeaderboard(true); });
nicknameInput.addEventListener('compositionstart', () => { nicknameComposing = true; });
nicknameInput.addEventListener('compositionend', () => { nicknameComposing = false; });
nicknameInput.addEventListener('keydown', event => {
  if (event.key === 'Enter' && (event.isComposing || nicknameComposing)) suppressNicknameSubmit = true;
});
nicknameInput.addEventListener('keyup', event => {
  if (event.key === 'Enter') setTimeout(() => { suppressNicknameSubmit = false; }, 0);
});
nicknameInput.addEventListener('focus', () => nicknameInput.scrollIntoView({ block: 'nearest' }));
nicknameForm.addEventListener('submit', event => {
  event.preventDefault();
  if (nicknameComposing || suppressNicknameSubmit) return;
  try { ranked.publish(nicknameInput.value); element('nickname-error').hidden = true; }
  catch (error) {
    element('nickname-error').textContent = error instanceof Error ? error.message : 'Check your name.';
    element('nickname-error').hidden = false; nicknameInput.focus();
  }
});
element('nickname-skip').addEventListener('click', () => { ranked.skip(); element('again').focus(); });
element('tutorial-next').addEventListener('click', event => { if (allowsButtonActivation(event)) nextLesson(); });
element('tutorial-replay').addEventListener('click', event => { if (allowsButtonActivation(event)) replayLesson(); });
element('tutorial-exit').addEventListener('click', event => { if (allowsButtonActivation(event)) exitTutorial(); });
element('tutorial-pause').addEventListener('click', event => { if (allowsButtonActivation(event)) pause(); });
element('restart').addEventListener('click', () => restart());
mainMenuButton.addEventListener('click', event => { if (allowsButtonActivation(event)) returnToMenu(startButton); });
element('again').addEventListener('click', () => restart());
const tuningPanel = import.meta.env.DEV ? mountTuningPanel(() => tuning, (next, newRun) => {
  if (newRun && (!ready || startup.active || splash.active)) throw new Error('Wait for the game presentation to finish, or reload after an error, before applying a new run.');
  if (newRun && !viewportFits) throw new Error('Enlarge the game viewport before applying a new run. Your pending values are unchanged.');
  tuning = next;
  applyDomColors(next.color);
  if (started) { recordEligible = false; ranked.disqualify(); }
  simulation.config = next;
  if (character) character.settings = next.character;
  if (newRun) restart(false);
}, () => {
  controls.clear(); simulation.endMergeHold();
  if (started && tune && !tune.hidden) { recordEligible = false; ranked.disqualify(); }
}, () => {
  if (menuContext()?.modal) focusMenu();
  else tuningToggle?.focus({ preventScroll: true });
}) : null;
pauseButton.addEventListener('click', pause);
element('resume').addEventListener('click', resume);
function clearInactiveInput(): void {
  if (startup.started) startup.finish();
  if (splash.active) completeEntry(false);
  blockedButtonActivation = null;
  heldMenuKeys.clear(); consumedMenuKeys.clear();
  controls.clear(); simulation.resetInput(); ranked.resetInput();
  discardFrame = true;
}
window.addEventListener('blur', clearInactiveInput);
window.addEventListener('focus', () => { discardFrame = true; });
document.addEventListener('visibilitychange', clearInactiveInput);
window.addEventListener('pagehide', e => {
  if (e.persisted) clearInactiveInput();
  else { void ranked.leave(true); audio.destroy(); controls.destroy(); }
});
window.addEventListener('pageshow', e => { if (e.persisted) clearInactiveInput(); });
document.addEventListener('focusin', event => {
  if (notice.contains(event.target as Node) && !notice.contains(event.relatedTarget as Node | null)) {
    noticeReturn = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : null;
  }
});
document.addEventListener('keydown', event => {
  const fresh = !event.repeat && !heldMenuKeys.has(event.code);
  heldMenuKeys.add(event.code);
  const consume = (): void => { event.preventDefault(); event.stopPropagation(); };
  const consumePress = (): void => { consumedMenuKeys.add(event.code); consume(); };
  if (consumedMenuKeys.has(event.code) && !preservesNativeKey(event)) { consume(); return; }
  // Native button clicks can omit modifiers, including after modifier release.
  if (fresh && event.target instanceof HTMLElement &&
      (event.target === startButton || event.target === tutorialButton || event.target === leaderboardButton ||
        event.target === mainMenuButton || tutorialPanel.contains(event.target)) && ['Enter', ' '].includes(event.key)) {
    blockedButtonActivation = preservesNativeKey(event) ? event : null;
  }
  if (event.defaultPrevented || preservesNativeKey(event)) return;
  if (menuPreparing) { consume(); return; }
  const target = event.target instanceof HTMLElement ? event.target : null;
  const context = menuContext();
  const introTarget = introReady() && (target === startButton || target === tutorialButton || target === leaderboardButton || target === viewport ||
    target === document.body || target === document.documentElement || target instanceof HTMLCanvasElement);
  if (event.repeat && ['Enter', ' '].includes(event.key) && target?.matches('button, summary, a[href], input[type="checkbox"]')) { consume(); return; }
  if (event.key === 'Escape') {
    if (!fresh) return;
    consumePress();
    if (target && notice.contains(target)) dismissNotice();
    else if (!leaderboardPanel.hidden) closeLeaderboard();
    else if (target && nicknameForm.contains(target) && ranked.state.phase === 'qualified') { ranked.skip(); focusMenu(); }
    else if (tutorial && errorPanel.hidden) exitTutorial();
    else if (!errorPanel.hidden || !sizeWarning.hidden && (!tune || tune.hidden)) focusMenu();
    else if (tune && !tune.hidden) {
      tuningPanel?.close();
    } else if (!panel.hidden) resume();
    else if (!results.hidden) focusMenu();
    else if (started) pause();
    else focusMenu();
    return;
  }
  if (splash.active) {
    if (event.key !== 'Tab') consumePress();
    return;
  }
  const tab = event.key === 'Tab' && context?.modal;
  const introArrow = introTarget && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key);
  const pauseArrow = context?.root === panel && ['ArrowLeft', 'ArrowRight'].includes(event.key);
  const arrows = introArrow || pauseArrow || ['ArrowUp', 'ArrowDown'].includes(event.key) &&
    (context?.modal || !started || target?.matches('button, summary, a, input[type="checkbox"]'));
  if (tab || arrows) {
    if (arrows && target?.matches('input:not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable="true"]')) return;
    const owner = target?.closest<HTMLElement>('#tuning-panel, #notice');
    const root = introArrow ? introActions : context?.modal ? context.root : owner ?? document.body;
    const roots = context?.modal && !notice.hidden && root !== notice ? [root, notice] : [root];
    const selector = 'button, input:not([type="hidden"]), select, textarea, a[href], summary';
    const actions = roots.flatMap(node => [...node.querySelectorAll<HTMLElement>(selector)]).filter(visibleAction);
    const options = tab ? actions : actions.filter(node => node.matches('button, summary, a, input[type="checkbox"], input[type="radio"]'));
    const index = options.indexOf(document.activeElement as HTMLElement);
    const backwards = tab ? event.shiftKey : ['ArrowUp', 'ArrowLeft'].includes(event.key);
    consume();
    if (options.length) {
      const next = index < 0 ? backwards ? options.length - 1 : 0 : (index + (backwards ? -1 : 1) + options.length) % options.length;
      options[next]!.focus();
    }
    return;
  }
  if (event.key === 'Enter' && target?.matches('input[type="checkbox"]')) { consume(); target.click(); return; }
  if (tutorial && context?.root === tutorialPanel && fresh && ['ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(event.key) &&
      (!target?.closest('button, input, textarea, select, summary, a, [contenteditable="true"]') || tutorialPanel.contains(target))) {
    consumePress();
    if (['Enter', ' '].includes(event.key) && target instanceof HTMLButtonElement && tutorialPanel.contains(target)) target.click();
    else if (event.key === 'ArrowRight') nextLesson();
    else if (event.key === 'ArrowLeft') replayLesson();
    return;
  }
  if (fresh && introTarget && isIntroStartKey(event)) {
    consumePress();
    if (target === leaderboardButton) openLeaderboard();
    else if (target === tutorialButton) enterTutorial();
    else restart();
  }
}, true);
document.addEventListener('keyup', event => {
  heldMenuKeys.delete(event.code);
  if (consumedMenuKeys.delete(event.code)) { event.preventDefault(); event.stopPropagation(); }
  const activation = blockedButtonActivation;
  if (activation?.code === event.code) {
    // Space activates after keyup dispatch; expire only after that default action.
    setTimeout(() => { if (blockedButtonActivation === activation) blockedButtonActivation = null; }, 0);
  }
}, true);
async function toggleFullscreen(): Promise<void> {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    notify('Fullscreen is unavailable here. You can keep playing in this window.');
  }
}
document.getElementById('fullscreen')?.addEventListener('click', toggleFullscreen);
element('size-fullscreen').addEventListener('click', toggleFullscreen);

class GameScene extends Phaser.Scene {
  private world!: WorldRenderer;
  private accumulator = 0;
  private palette!: ReturnType<typeof applyPixelComposition>;
  private crt!: ReturnType<typeof attachCrt>;
  private colorCorrection!: ReturnType<typeof attachColorCorrection>;
  private frameTimes: number[] = [];
  private presentation = { scale: 1, dpr: 1, fits: true };
  private activeSimulation: Simulation | null = null;
  private pauseClipKey = '';
  private resultsBounds: ReturnType<typeof fitResultsPanel> = null;
  private presentationAt = 0;
  private warmingStartup = false;

  preload(): void {
    preloadGameArt(this);
    this.load.on('loaderror', () => showError('The game artwork could not load. Reload the page to try again.'));
  }

  async create(): Promise<void> {
    if (!errorPanel.hidden) return;
    const seed = await initialPreparation;
    if (!errorPanel.hidden) return;
    if (seed !== null) simulation = new Simulation(seed, tuning);
    try { character = createGameCharacter(this, tuning.character); }
    catch (error) { showError(error instanceof Error ? error.message : 'The character atlas could not load.'); return; }
    try {
      this.world = new WorldRenderer(this);
      this.palette = applyPixelComposition(this, this.world.composition, 'ForkPalette', () => this.world.characterLighting, this.world.authored);
      this.crt = attachCrt(this, notify, clearNotice);
      this.colorCorrection = attachColorCorrection(this);
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Character lighting could not initialize. Reload the page to try again.');
      return;
    }
    const canvas = this.game.canvas;
    canvas.style.visibility = startup.started ? 'visible' : 'hidden';
    canvas.setAttribute('aria-label', 'Forking Hell pixel game. Keyboard controls are described below.');
    const measureResults = (): void => {
      const visible = window.visualViewport;
      this.resultsBounds = fitResultsPanel(viewport.getBoundingClientRect(), {
        left: visible?.offsetLeft ?? 0, top: visible?.offsetTop ?? 0,
        width: visible?.width ?? window.innerWidth, height: visible?.height ?? window.innerHeight,
      }, touch);
    };
    const resize = (): void => {
      const warningFocused = sizeWarning.contains(document.activeElement);
      this.presentation = fitCanvas(this.game, viewport);
      this.world.resize(this.presentation.scale, this.presentation.dpr);
      viewportFits = this.presentation.fits;
      sizeWarning.hidden = viewportFits;
      if (!viewportFits) {
        pause();
        if (!tune || tune.hidden) focusMenu();
      }
      if (!started) { startButton.disabled = tutorialButton.disabled = leaderboardButton.disabled = !ready || startup.active || splash.active || menuPreparing || !viewportFits; }
      if (viewportFits && warningFocused) focusMenu();
      const ui = element('canvas-ui');
      for (const property of ['width', 'height', 'left', 'top'] as const) ui.style[property] = canvas.style[property];
      viewport.scrollTo(0, 0);
      measureResults();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(viewport);
    window.addEventListener('resize', resize);
    window.addEventListener('scroll', measureResults, { passive: true });
    window.visualViewport?.addEventListener('resize', measureResults);
    window.visualViewport?.addEventListener('scroll', measureResults);
    this.events.once('shutdown', () => {
      observer.disconnect(); window.removeEventListener('resize', resize); window.removeEventListener('scroll', measureResults);
      window.visualViewport?.removeEventListener('resize', measureResults);
      window.visualViewport?.removeEventListener('scroll', measureResults);
    });
    ready = true;
    resize();
    status.textContent = 'Powering on the monitor...';
    startButton.disabled = startup.active || !viewportFits;
    tutorialButton.disabled = startup.active || !viewportFits;
    leaderboardButton.disabled = startup.active || !viewportFits;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.world.motion.reset(); this.crt.suspend(); pause(); showError('Graphics connection lost. Reload to restore the pixel renderer.'); });
    Object.assign(window, { forkingHell: {
      snapshot: () => ({
        seed: simulation.seed,
        x: simulation.player.x, y: simulation.player.y, time: simulation.time, depth: simulation.depth,
        health: simulation.player.health, paused: simulation.paused,
        staged: [...simulation.top.staged], converted: simulation.awarded.size,
        coinCount: simulation.coinCount, started, gameOver: simulation.gameOver,
        transition: simulation.transition?.kind ?? null, animation: this.world.animation,
        mergeCombo: simulation.mergeCombo,
        airJumpAvailable: simulation.airJumpAvailable,
        covered: [...simulation.top.covered],
        mapStart: simulation.mapStart,
        branchLimit: simulation.branchLimitActive,
        copilotRemaining: simulation.copilotRemaining,
      }),
      diagnostics: () => ({
        engine: Phaser.VERSION, shaderPasses: this.palette.runs, logical: [WIDTH, HEIGHT],
        physicalPixelScale: this.presentation.scale, dpr: this.presentation.dpr,
        cameraX: this.world.cameraX, visibleHazards: this.world.renderedHazards,
        visibleEncounters: this.world.forkTargets(simulation),
        encounterPoses: simulation.nearby(this.world.camera.left - 40, this.world.camera.right + 40).map(hazard => ({
          id: hazard.id, kind: hazard.kind, ...simulation.pose(hazard),
        })),
        zoom: this.world.camera.zoom, cameraOrigin: [this.world.camera.originX, this.world.camera.originY],
        tutorialTypography: structuredClone(this.world.tutorialTypography),
        shakePixels: this.world.shakePixels,
        worldPixelScales: this.world.pixelScales,
        highlightedCopies: this.world.highlightedCopies, tuning: tuningDocument(tuning),
        worldTarget: [this.world.composition.width, this.world.composition.height], filterResolution: this.palette.resolution,
        outputResolution: [canvas.width, canvas.height], worldPixelPitch: this.world.camera.zoom * this.presentation.scale,
        crtActive: this.crt.active, crtUniforms: this.crt.uniforms, crtBudgetBlocked: this.crt.budgetBlocked, reducedMotion,
        cabinetLightSize: this.crt.lightSize, startup: { started: startup.started, elapsed: startup.elapsed, ...startup.frame },
        splash: { elapsed: splash.elapsed, ...splash.frame },
        coinCountScale: this.world.coinCountScale,
        recordEligible: started && recordEligible,
        ranked: { ...ranked.state },
        motionDraws: this.world.motion.draws,
        jumpParticles: simulation.jumpParticles.length,
        powerGhosts: this.world.powerGhosts,
        visibleShots: this.world.renderedShots, retainedShots: simulation.shots.size,
        retainedCoins: simulation.coins.size, activeBranches: simulation.branches.length,
        averageFrameMs: this.frameTimes.reduce((sum, n) => sum + n, 0) / Math.max(1, this.frameTimes.length),
      }),
      projectiles: () => ({
        time: simulation.time,
        sources: simulation.nearby(simulation.player.x - 350, simulation.player.x + 350)
          .filter(hazard => hazard.kind === 'shooter').flatMap(hazard => simulation.branches.map((branch, depth) => ({
            id: `${branch.id}/${hazard.id}`, branchId: branch.id, sourceId: hazard.id,
            ...simulation.turretPose(depth, hazard), converted: simulation.isConverted(depth, hazard.id),
            active: simulation.isOrdinaryActive(depth, hazard),
          }))),
        shots: [...simulation.shotsNear(simulation.player.x - 350, simulation.player.x + 350, simulation.playerWorldY - 300, simulation.playerWorldY + 300)]
          .flatMap(shot => { const pose = simulation.shotPose(shot); return pose ? [{ ...shot, pose }] : []; }),
      }),
      tutorial: () => tutorial ? ({
        lesson: tutorial.lesson, finished: tutorial.finished, elapsed: tutorial.elapsed, frame: tutorial.frame, prepared: tutorial.prepared,
        caption: tutorial.caption, input: { ...tutorial.input }, actionTime: simulation.realTime, total: LESSONS.length,
      }) : null,
      coinCollection: () => ({
        actionTime: simulation.realTime, count: simulation.coinCount, pending: simulation.pendingCoinCount,
        world: [...simulation.coins.values()].map(coin => ({ ...coin })),
        rendered: this.world.coinDraws.map(coin => ({ ...coin })),
        flights: simulation.coinFlights.map(flight => ({ ...flight })),
        screen: this.world.coinFlightScreens.map(position => ({ ...position })),
        impacts: simulation.coinImpacts.map(impact => ({ ...impact })),
      }),
      collectibles: () => ({
        remaining: simulation.copilotRemaining, age: simulation.copilotAge,
        screenWidth: simulation.openingScreenWidth, pickups: simulation.pickups.map(pickup => ({ ...pickup })),
      }),
    } });
  }

  update(_time: number, delta: number): void {
    if (!this.world || !character || !errorPanel.hidden) return;
    this.frameTimes.push(delta);
    if (this.frameTimes.length > 240) this.frameTimes.shift();
    const now = performance.now();
    if (discardFrame || document.hidden) {
      delta = 0; this.accumulator = 0; this.presentationAt = now;
      discardFrame = false;
    }
    const entering = splash.active;
    splash.advance(now, reducedMotion);
    if (entering && !splash.active) completeEntry();
    startup.advance(this.presentationAt ? (now - this.presentationAt) / 1000 : 0, reducedMotion);
    this.presentationAt = now;
    if (this.activeSimulation !== simulation) {
      this.activeSimulation = simulation; this.accumulator = 0;
      audio.reset();
      if (!tutorial) character.reset();
      character.settings = simulation.config.character;
    }
    const incoming = tutorial?.presentIncoming ?? false;
    if (!menuPreparing && !startup.active && !entering && (started || tutorial) && !incoming && !simulation.paused && !simulation.gameOver && !tutorial?.finished) {
      this.accumulator += Math.min(delta / 1000, 0.1);
      while (this.accumulator >= STEP && !simulation.gameOver) {
        const firstEvent = simulation.events.length;
        if (tutorial) {
          try { tutorial.step(this.world.forkTargets(simulation), reducedMotion); }
          catch (error) { showError(error instanceof Error ? error.message : 'The tutorial could not continue.'); break; }
          if (simulation !== tutorial.game) {
            simulation = tutorial.game; this.activeSimulation = simulation;
            character.reset(); this.accumulator = 0; break;
          }
        } else {
          const input = controls.sample();
          ranked.step(input);
          simulation.step(input, STEP, reducedMotion);
        }
        for (const event of tutorial ? [] : simulation.events.slice(firstEvent)) {
          if (event === 'jump' || event === 'air-jump') character.jumped();
          if (event === 'land') character.landed();
          if (event === 'hit') character.hit();
        }
        this.accumulator -= STEP;
      }
    } else this.accumulator = 0;
    if (!startup.active && !entering && !tutorial && !simulation.paused && !simulation.gameOver) character.update(delta / 1000, simulation.player.grounded, simulation.player.vy, simulation.axis);
    if (tutorial) controls.showDemonstration(simulation.paused || entering ? null : tutorial.input);
    audio.powered = (started || tutorial !== null) && simulation.copilotActive;
    for (const event of simulation.events) {
      if (event === 'branch-limit' && simulation.branchLimitActive) status.textContent = BRANCH_LIMIT_MESSAGE;
      if (event !== 'over') audio.play(event, simulation.mergeCombo, simulation.config.audio, simulation.config.branches.collapseDuration);
    }
    if (!simulation.branchLimitActive && status.textContent === BRANCH_LIMIT_MESSAGE) status.textContent = '';
    simulation.events.length = 0;
    const showingGame = started || tutorial !== null;
    this.palette.strength = simulation.config.effects.paletteStrength;
    try { this.world.draw(simulation, {
      started: showingGame, reducedMotion, best, recordEligible, touch, hitFlash: character.hitFlash, entry: splash.frame,
      delta: startup.active || entering || tutorial?.finished || incoming ? 0 : Math.min(0.1, delta / 1000), effectDelta: startup.active || entering || incoming ? 0 : delta / 1000,
      lesson: tutorial ? { number: tutorial.lesson + 1, total: LESSONS.length, title: tutorial.script.title, caption: tutorial.caption, finished: tutorial.finished } : undefined,
    }, character.frame, character.clip, character.index); }
    catch (error) {
      showError(error instanceof Error ? error.message : 'Character/world rendering failed. Reload the page to try again.');
      return;
    }
    const canvas = this.game.canvas;
    if (!startup.started && !this.warmingStartup) {
      this.warmingStartup = true;
      this.game.events.once('postrender', () => {
        try {
          // Finish the first GPU submission while hidden: cold driver compilation can
          // continue after postrender and otherwise consume the entire reveal.
          if (this.game.renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer) {
            const gl = this.game.renderer.gl;
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
          }
          startup.begin(reducedMotion);
          this.presentationAt = performance.now();
          canvas.style.visibility = 'visible';
        } catch (error) {
          showError(error instanceof Error ? error.message : 'The monitor could not finish preparing its first frame.');
        } finally { this.warmingStartup = false; }
      });
    }
    const boot = reducedMotion ? startupFrame(STARTUP_SECONDS) : startup.frame;
    this.crt.update(simulation.config.crt, {
      width: canvas.width, height: canvas.height,
      cssWidth: canvas.width / this.presentation.dpr, cssHeight: canvas.height / this.presentation.dpr,
      worldPixelPitch: this.world.camera.zoom * this.presentation.scale,
      mobile: touch || canvas.width / this.presentation.dpr < 700, reducedMotion, started: showingGame,
    }, boot);
    this.colorCorrection.update(tuning.color);
    if (this.crt.budgetBlocked && startup.active) startup.finish();
    const wasBlocked = startButton.disabled;
    screenUi.style.opacity = String(boot.brightness);
    screenUi.style.clipPath = boot.active ? `inset(${Math.max(0, (1 - boot.reveal * 1.1) * 50)}% 0)` : '';
    screenUi.inert = startup.active || menuPreparing;
    if (!started && !tutorial) {
      startButton.disabled = tutorialButton.disabled = leaderboardButton.disabled = startup.active || menuPreparing || !viewportFits;
      if (wasBlocked && !startButton.disabled) {
        clearTutorialInput();
        status.textContent = 'Ready. Arrow keys select Start the game, Tutorial or High scores. Enter or Space activates the selected button. Tab and click or tap also work.';
        if (document.activeElement === document.body) startButton.focus({ preventScroll: true });
      }
    }
    const { scale, dpr } = this.presentation;
    const u = this.crt.uniforms;
    const fit = this.crt.active && u ? MONITOR_FIT / (1 + u.curvature * .5) : 1;
    const insetX = canvas.width * (1 - fit) / 2, insetY = canvas.height * (1 - fit) / 2;
    screenUi.style.width = `${canvas.width * fit / dpr}px`; screenUi.style.height = `${canvas.height * fit / dpr}px`;
    screenUi.style.left = `${parseFloat(canvas.style.left) + insetX / dpr}px`;
    screenUi.style.top = `${parseFloat(canvas.style.top) + insetY / dpr}px`;
    const clipKey = [canvas.width, canvas.height, dpr, this.crt.active, u?.curvature].join(':');
    if (clipKey !== this.pauseClipKey) {
      this.pauseClipKey = clipKey;
      pauseScreen.style.clipPath = this.crt.active && u ? `polygon(${monitorAperture(
        canvas.width / dpr, canvas.height / dpr, u.curvature,
      ).map(([x, y]) => `${(x - (1 - fit) / 2) / fit * 100}% ${(y - (1 - fit) / 2) / fit * 100}%`).join(',')})` : 'inset(0)';
    }
    const compactResults = (!results.hidden || !leaderboardPanel.hidden) ? this.resultsBounds : null;
    scoreScreen.classList.toggle('compact-results', !!compactResults);
    scoreScreen.classList.toggle('short-results', !!compactResults && compactResults.height < 300 && !nicknameForm.hidden);
    scoreScreen.inert = screenUi.inert;
    scoreScreen.style.clipPath = compactResults ? 'none' : pauseScreen.style.clipPath;
    for (const property of ['width', 'height', 'left', 'top'] as const)
      scoreScreen.style[property] = compactResults ? `${compactResults[property]}px` : screenUi.style[property];
    if (splash.active) introActions.style.transform = `translateX(${splash.frame.titleX * scale / dpr * fit}px)`;
    const keycaps = element('key-diagram'), placement = this.world.keycapPlacement;
    const point: [number, number] = [placement.x / WIDTH, placement.y / HEIGHT];
    const [keyX, keyY] = this.crt.active && u ? monitorPoint(...point, u.curvature, u.hud, showingGame) : point;
    keycaps.style.left = `${Math.round(keyX * canvas.width - insetX) / dpr}px`;
    keycaps.style.top = `${Math.round(keyY * canvas.height - insetY) / dpr}px`;
    keycaps.style.transform = `scale(${.68 * scale / dpr * fit * (tutorial ? 1 : placement.scale)})`;
    tuningPanel?.updateCrtStatus({
      active: this.crt.active, budgetBlocked: this.crt.budgetBlocked, reduced: reducedMotion,
      mobile: touch || canvas.width / this.presentation.dpr < 700, started,
    });
    if (!entering && !simulation.paused && !tutorial) character.afterDraw();
    if (tutorial) {
      if (!entering) tutorial.presentIncoming = false;
      element('tutorial-next').setAttribute('aria-disabled', String(!tutorial.finished));
    }
    if (started && simulation.gameOver && element('game-over').hidden) {
      ranked.end();
      if (recordEligible) best = Math.max(best, simulation.coinCount);
      persist();
      audio.finish();
      document.body.dataset.state = 'over';
      element('game-over').hidden = false;
      element('coins-total').textContent = String(simulation.coinCount);
      element('coins-best').textContent = `Best: ${best} AI Credits`;
      controls.clear();
      element<HTMLButtonElement>('again').focus({ preventScroll: true });
    }
  }
}

function showError(message: string): void {
  ranked.leave();
  ready = false;
  startup.finish();
  splash.finish();
  introActions.style.transform = ''; introActions.inert = false;
  const canvas = viewport.querySelector('canvas');
  if (canvas) canvas.style.visibility = 'visible';
  screenUi.style.opacity = '1'; screenUi.style.clipPath = ''; screenUi.inert = false;
  simulation.setPaused(true);
  controls.clear(); audio.setPaused(true);
  tuningPanel?.close(false);
  element('error').hidden = false;
  element('error-message').textContent = message;
  startButton.disabled = true;
  tutorialButton.disabled = true;
  leaderboardButton.disabled = true;
  focusMenu();
  console.error(message);
}

const initialPreparation = ranked.prepare();
try {
  const canvas = document.createElement('canvas');
  if (!canvas.getContext('webgl2') && !canvas.getContext('webgl')) throw new Error('WebGL is unavailable. Enable hardware acceleration or use a WebGL-capable browser. This game needs its shared pixel shader.');
  new Phaser.Game({
    type: Phaser.WEBGL, width: WIDTH, height: HEIGHT, parent: viewport, backgroundColor: '#08060f',
    pixelArt: true, antialias: false, roundPixels: false, banner: false, scene: GameScene,
    scale: { mode: Phaser.Scale.NONE },
    input: { keyboard: false, mouse: false, touch: false },
    render: { preserveDrawingBuffer: true },
  });
} catch (error) {
  showError(error instanceof Error ? error.message : 'The game could not start. Please reload.');
}
