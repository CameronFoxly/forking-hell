import { ReplayRecorder, inspectReplayChunk } from './replay';
import { RANKED_RULES } from './ranked-rules';
import type { Input } from './simulation';
import { boardData, capabilityPattern, chunkData, finishedData, normalizeNickname, preparedData, publishedData,
  responseData, runData, uuidPattern, capacityMessage, localCapacityMessage, isLeaderboardCapacity } from './leaderboard-protocol';
import type { Board } from './leaderboard-protocol';

export const LEADERBOARD_URL = 'https://detgnlgsdehntggaakxn.supabase.co/functions/v1/leaderboard/v1';
export type RankedState = { phase: 'preparing' | 'prepared' | 'connecting' | 'online' | 'finishing' | 'qualified' |
  'publishing' | 'published' | 'cutoff-changed' | 'unqualified' | 'local' | 'skipped';
  message: string; capacityLimited?: boolean; capacityReason?: 'monthly' | 'busy' | 'capacity'; aiCredits?: number; nickname?: string };
type Authority = ReturnType<typeof runData>;
type Reply = { data: unknown; serverTime: number; receivedAt: number; elapsed: number; etag: string | null; unchanged: boolean };
type Run = { id: string; token: string; abort: AbortController; authority: Authority; deadline: number; renewAt: number;
  active: boolean; ended: boolean; finished: boolean; busy: boolean; retryAt: number; failures: number; busyRetries: number;
  recorder: ReplayRecorder; dirty: boolean; tick: number; queue: string[]; lastFlush: number; publishName?: string };
class ApiFailure extends Error {
  constructor(readonly code: string, readonly retryable = false, readonly delay = 1000) { super(code); }
}
export function leaderboardFailureMessage(error: unknown): string {
  return error instanceof ApiFailure && isLeaderboardCapacity(error.code) ?
    capacityMessage(error.code) : 'High scores are unavailable. Try again later.';
}
type BoardReply = { data: Board; stale: boolean; message?: string };
const now = () => performance.now();
const hash = async (value: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))]
  .map(byte => byte.toString(16).padStart(2, '0')).join('');

export class LeaderboardClient {
  state: RankedState = { phase: 'local', message: 'Online scores unavailable. Your local best is kept.' };
  private run?: Run;
  private preparation?: AbortController;
  private generation = 0;
  private timer?: ReturnType<typeof setInterval>;
  private cachedBoard?: { data: Board; etag: string | null; fetchedAt: number };
  private boardRequest?: Promise<BoardReply>;
  private boardVersion = 0;
  private releasing: Promise<void> = Promise.resolve();

  constructor(private readonly endpoint: string, private readonly changed: (state: RankedState) => void = () => {}) {}

  private setState(state: RankedState): void { this.state = state; this.changed(state); }
  private local(code: string): void {
    this.leave();
    const capacityLimited = isLeaderboardCapacity(code);
    const message = capacityLimited ? localCapacityMessage :
      code === 'RUN_EXPIRED' ? 'Online run expired. Your local best is kept.' :
      code === 'INVALID_CAPABILITY' || code === 'RUN_REVOKED' ? 'Online run authorization was lost. This score stays local.' :
      code === 'INVALID_REPLAY' ? 'This run could not be verified. Your local best is kept.' :
      code === 'NETWORK' ? 'Could not connect to high scores. Your local best is kept.' :
      code === 'BACKLOG' ? 'Connection fell behind. This score stays local.' :
      code === 'CUSTOM_RULES' ? 'Custom runs stay local.' : 'Online scores unavailable. Your local best is kept.';
    this.setState({ phase: 'local', message, capacityLimited, ...(capacityLimited ? {
      capacityReason: code === 'SERVICE_BUDGET_EXHAUSTED' ? 'monthly' as const :
        code === 'VERIFIER_CAPACITY' ? 'capacity' as const : 'busy' as const,
    } : {}) });
  }
  leave(pageExit = false): Promise<void> {
    const run = this.run;
    this.generation++;
    this.preparation?.abort(); this.preparation = undefined;
    run?.abort.abort(); this.run = undefined;
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    if (run && now() < run.deadline && ['prepared', 'active'].includes(run.authority.head.status)) {
      this.releasing = this.releaseRun(run.id, run.token, pageExit);
    }
    return this.releasing;
  }
  private async releaseRun(id: string, token: string, pageExit = false): Promise<void> {
    try {
      const reply = await this.request(`/runs/${id}/abandon`, { body: '{}', token, timeout: 2000, keepalive: pageExit });
      if (!reply.data || typeof reply.data !== 'object' || !('released' in reply.data) || reply.data.released !== true) {
        throw new ApiFailure('BAD_RESPONSE');
      }
    } catch (error) {
      // The capability still expires if exit delivery fails, including on old servers.
      console.warn('fh_run_release_unconfirmed', error instanceof ApiFailure ? error.code : 'BAD_RESPONSE');
    }
  }
  disqualify(): void { this.local('CUSTOM_RULES'); }

  private async request(path: string, options: { body?: string; token?: string; headers?: Record<string, string>;
    signal?: AbortSignal; timeout?: number; keepalive?: boolean } = {}): Promise<Reply> {
    const url = new URL(`${this.endpoint}${path}`, typeof location === 'undefined' ? 'http://localhost' : location.href);
    url.searchParams.set('forceFunctionRegion', 'us-east-1');
    const abort = new AbortController(), started = now();
    const cancel = () => abort.abort();
    options.signal?.addEventListener('abort', cancel, { once: true });
    if (options.signal?.aborted) cancel();
    const timeout = setTimeout(cancel, options.timeout ?? 12000);
    try {
      const response = await fetch(url, { method: options.body === undefined ? 'GET' : 'POST',
        credentials: 'omit', cache: 'no-store', redirect: 'error', signal: abort.signal, keepalive: options.keepalive ?? false,
        headers: { 'x-region': 'us-east-1', ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(options.token ? { 'x-run-capability': options.token } : {}), ...options.headers }, body: options.body });
      if (response.status === 304) return { data: undefined, serverTime: 0, receivedAt: now(),
        elapsed: now() - started, etag: response.headers.get('etag'), unchanged: true };
      if (!response.body) throw new ApiFailure('SERVICE_UNAVAILABLE', true);
      const reader = response.body.getReader(), chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const next = await reader.read();
          if (next.done) break;
          size += next.value.length;
          if (size > 32768) { await reader.cancel(); throw new ApiFailure('BAD_RESPONSE'); }
          chunks.push(next.value);
        }
      } finally { reader.releaseLock(); }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const part of chunks) { bytes.set(part, offset); offset += part.length; }
      let envelope: ReturnType<typeof responseData>;
      try { envelope = responseData(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))); }
      catch { throw new ApiFailure('BAD_RESPONSE', response.status >= 500); }
      if (!response.ok || !envelope.ok) {
        throw new ApiFailure(envelope.error?.code ?? 'SERVICE_UNAVAILABLE',
          envelope.error?.retryable ?? response.status >= 500, envelope.error?.retryAfterMs ?? 1000);
      }
      return { data: envelope.data, serverTime: Date.parse(envelope.meta.serverTime), receivedAt: now(),
        elapsed: now() - started, etag: response.headers.get('etag'), unchanged: false };
    } catch (error) {
      if (error instanceof ApiFailure) throw error;
      throw new ApiFailure('NETWORK', true);
    } finally { clearTimeout(timeout); options.signal?.removeEventListener('abort', cancel); }
  }

  async prepare(): Promise<number | null> {
    const released = this.leave();
    const generation = this.generation, abort = new AbortController(), deadline = now() + 4000;
    this.preparation = abort;
    this.setState({ phase: 'preparing', message: 'Connecting to high scores...' });
    await released;
    if (generation !== this.generation) return null;
    let failureCode = 'UNAVAILABLE';
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const reply = await this.request('/runs/prepare', { body: JSON.stringify({ protocol: 1, ruleset: RANKED_RULES.id }),
          headers: { 'idempotency-key': crypto.randomUUID() }, signal: abort.signal, timeout: Math.min(2000, deadline - now()) });
        const data = preparedData(reply.data);
        if (generation !== this.generation) {
          if (uuidPattern.test(data.runId) && capabilityPattern.test(data.token)) {
            await this.releaseRun(data.runId, data.token);
          }
          return null;
        }
        if (now() >= deadline || !uuidPattern.test(data.runId) || !capabilityPattern.test(data.token) ||
          data.ruleset !== RANKED_RULES.id || data.head.ruleset !== RANKED_RULES.id || data.head.status !== 'prepared' ||
          data.head.tick !== 0 || data.head.nextSequence !== 0 || data.head.lastChunkHash !== null ||
          data.limits.chunkTicks !== RANKED_RULES.chunkTicks || data.limits.chunkCommands !== RANKED_RULES.chunkCommands ||
          data.limits.chunkBytes !== RANKED_RULES.chunkBytes || data.limits.queuedChunks !== RANKED_RULES.queuedChunks ||
          data.limits.checkpointBytes !== RANKED_RULES.checkpointBytes) throw new ApiFailure('BAD_RESPONSE');
        const run: Run = { id: data.runId, token: data.token, abort, authority: data, deadline: 0, renewAt: Infinity,
          active: false, ended: false, finished: false, busy: false, retryAt: 0, failures: 0, busyRetries: 0,
          recorder: new ReplayRecorder(), dirty: false, tick: 0, queue: [], lastFlush: now() };
        this.acceptAuthority(run, data, reply);
        this.run = run; this.preparation = undefined;
        this.setState({ phase: 'prepared', message: 'Online high scores ready.' });
        this.timer = setInterval(() => this.heartbeat(), 1000);
        return data.seed;
      } catch (error) {
        if (generation !== this.generation) return null;
        failureCode = error instanceof ApiFailure ? error.code : 'BAD_RESPONSE';
        if (!(error instanceof ApiFailure) || isLeaderboardCapacity(error.code) || !error.retryable ||
          attempt === 1 || now() + error.delay + 250 >= deadline) break;
        await new Promise(resolve => setTimeout(resolve, Math.min(error.delay, 1000)));
        if (generation !== this.generation) return null;
      }
    }
    this.local(failureCode);
    return null;
  }

  start(eligible: boolean, reduced: boolean): void {
    if (!eligible) { this.disqualify(); return; }
    const run = this.run;
    if (!run || this.state.phase !== 'prepared') return;
    if (now() >= run.deadline) { this.local('RUN_EXPIRED'); return; }
    this.setState({ phase: 'connecting', message: 'Checking online score...' });
    this.effects(reduced);
    void this.pump(run);
  }
  private record(action: (recorder: ReplayRecorder) => void): void {
    const run = this.run;
    if (!run || run.ended || this.state.phase === 'prepared') return;
    try { action(run.recorder); run.dirty = true; }
    catch { this.local('BACKLOG'); }
  }
  step(input: Input): void {
    const run = this.run;
    this.record(recorder => recorder.step(input));
    if (!run || run !== this.run || run.ended || this.state.phase === 'prepared') return;
    run.tick++;
    if (run.tick % RANKED_RULES.chunkTicks === 0) this.flush(run);
  }
  pause(paused: boolean): void { this.record(recorder => recorder.pause(paused)); }
  resetInput(): void { this.record(recorder => recorder.resetInput()); }
  effects(reduced: boolean): void { this.record(recorder => recorder.effects(reduced)); }
  end(): void {
    const run = this.run;
    if (!run || run.ended || this.state.phase === 'prepared') return;
    run.ended = true;
    this.setState({ phase: 'finishing', message: 'Verifying final score...' });
    this.flush(run);
    void this.pump(run);
  }
  publish(raw: string): void {
    if (this.state.phase !== 'qualified' || !this.run) return;
    this.run.publishName = normalizeNickname(raw);
    this.setState({ ...this.state, phase: 'publishing', message: 'Submitting score...' });
    void this.pump(this.run);
  }
  skip(): void {
    if (this.state.phase !== 'qualified') return;
    this.leave(); this.setState({ phase: 'skipped', message: 'Score not submitted.' });
  }
  private flush(run: Run): void {
    if (!run.dirty) return;
    try {
      const chunks = run.recorder.drain();
      if (run.queue.length + chunks.length > RANKED_RULES.queuedChunks) throw new Error('Queue full');
      run.queue.push(...chunks); run.dirty = false; run.lastFlush = now();
      void this.pump(run);
    } catch { this.local('BACKLOG'); }
  }
  private heartbeat(): void {
    const run = this.run;
    if (!run) return;
    if (now() >= run.deadline) { this.local('RUN_EXPIRED'); return; }
    if (this.state.phase === 'prepared') return;
    if (run.dirty && now() - run.lastFlush >= 10000) this.flush(run);
    void this.pump(run);
  }
  private acceptAuthority(run: Run, authority: Authority, reply: Reply): void {
    if (authority.head.ruleset !== RANKED_RULES.id || authority.capability.revision < run.authority.capability.revision) {
      throw new ApiFailure('BAD_RESPONSE');
    }
    run.authority = authority;
    // Use server time and a conservative RTT margin, not the browser's wall clock.
    run.deadline = reply.receivedAt + Date.parse(authority.capability.expiresAt) - reply.serverTime - reply.elapsed;
    run.renewAt = authority.capability.renewAfter === null ? Infinity :
      reply.receivedAt + Date.parse(authority.capability.renewAfter) - reply.serverTime;
  }

  private async pump(run: Run): Promise<void> {
    if (run !== this.run || run.busy || this.state.phase === 'prepared' || now() < run.retryAt) return;
    if (now() >= run.deadline) { this.local('RUN_EXPIRED'); return; }
    const operation = !run.active ? 'activate' : run.queue.length ? 'chunks' : run.publishName ? 'publish' :
      run.ended && !run.finished ? 'finish' : !run.ended && now() >= run.renewAt ? 'renew' : null;
    if (!operation) return;
    run.busy = true;
    try {
      const source = run.queue[0], previous = run.authority.head.lastChunkHash ?? 'none';
      const body = operation === 'chunks' ? source! : JSON.stringify(operation === 'renew' ?
        { expectedRevision: run.authority.capability.revision } : operation === 'finish' ?
          { nextSequence: run.authority.head.nextSequence, tick: run.authority.head.tick, lastChunkHash: run.authority.head.lastChunkHash } :
          operation === 'publish' ? { nickname: run.publishName } : {});
      const expectedHash = operation === 'chunks' ? await hash(`FH/chunk/v1\n${run.id}\n${previous}\n${body}`) : null;
      if (run !== this.run) return;
      const reply = await this.request(`/runs/${run.id}/${operation}`, { body, token: run.token, signal: run.abort.signal,
        ...(operation === 'chunks' ? { headers: { 'x-previous-chunk-hash': previous } } : {}) });
      if (run !== this.run) return;
      if (operation === 'activate' || operation === 'renew') {
        const data = runData(reply.data);
        if (data.head.status !== 'active' || operation === 'activate' && (data.head.tick !== 0 || data.head.nextSequence !== 0)) throw new ApiFailure('BAD_RESPONSE');
        this.acceptAuthority(run, data, reply); run.active = true;
        if (!run.ended) this.setState({ phase: 'online', message: 'Online score checking active.' });
      } else if (operation === 'chunks') {
        const data = chunkData(reply.data), chunk = inspectReplayChunk(body);
        if (data.receipt.hash !== expectedHash || data.receipt.sequence !== chunk.batch.sequence ||
          data.receipt.startTick !== chunk.batch.startTick || data.receipt.endTick !== chunk.endTick ||
          data.head.nextSequence !== chunk.batch.sequence + 1 || data.head.tick !== chunk.endTick ||
          data.head.lastChunkHash !== expectedHash || data.receipt.gameOver && (!run.ended || chunk.endTick !== run.tick)) throw new ApiFailure('BAD_RESPONSE');
        this.acceptAuthority(run, data, reply); run.queue.shift();
        if (!run.ended) this.setState({ phase: 'online', message: 'Online score checking active.' });
      } else if (operation === 'finish') {
        const data = finishedData(reply.data);
        if (data.head.tick !== run.tick || data.head.status !== 'verified' || data.result.publishUntil !== data.capability.expiresAt) throw new ApiFailure('BAD_RESPONSE');
        this.acceptAuthority(run, data, reply); run.finished = true;
        if (!data.result.qualifies) this.leave();
        this.setState({ phase: data.result.qualifies ? 'qualified' : 'unqualified', aiCredits: data.result.aiCredits,
          message: data.result.qualifies ? 'Top ten! Add a name to submit.' : 'Verified score. Outside the current top ten.' });
      } else {
        const data = publishedData(reply.data);
        if (data.publication.nickname !== run.publishName) throw new ApiFailure('BAD_RESPONSE');
        const aiCredits = this.state.aiCredits;
        this.boardVersion++;
        if (this.cachedBoard) this.cachedBoard.fetchedAt = -Infinity;
        this.leave();
        this.setState({ phase: data.publication.outcome === 'published' ? 'published' : 'cutoff-changed',
          aiCredits, nickname: data.publication.nickname,
          message: data.publication.outcome === 'published' ? 'Score submitted.' : 'The cutoff changed. Your local best is kept.' });
      }
      run.failures = 0; run.busyRetries = 0; run.retryAt = 0;
    } catch (error) {
      if (run !== this.run) return;
      if (error instanceof ApiFailure && error.code === 'VERIFICATION_BUSY') {
        if (run.busyRetries >= 4) { this.local(error.code); return; }
        run.retryAt = now() + Math.min(8000, Math.max(error.delay, 1000 * 2 ** run.busyRetries++));
        this.setState({ ...this.state, message: 'Score server busy. Retrying...' });
      } else if (error instanceof ApiFailure && error.retryable && !isLeaderboardCapacity(error.code)) {
        run.failures++;
        run.retryAt = now() + Math.max(error.delay, Math.min(8000, 1000 * 2 ** Math.min(run.failures - 1, 3)));
        if (run.ended) this.setState({ ...this.state, message: 'Waiting for the score service...' });
      } else this.local(error instanceof ApiFailure ? error.code : 'BAD_RESPONSE');
    } finally {
      run.busy = false;
      if (run === this.run && now() >= run.retryAt) void this.pump(run);
    }
  }

  async board(force = false): Promise<BoardReply> {
    if (!force && this.cachedBoard && now() - this.cachedBoard.fetchedAt < 30000) return { data: this.cachedBoard.data, stale: false };
    if (this.boardRequest) return this.boardRequest;
    const version = this.boardVersion;
    this.boardRequest = (async () => {
      try {
        const reply = await this.request('/board', { headers: this.cachedBoard?.etag ? { 'if-none-match': this.cachedBoard.etag } : {} });
        if (reply.unchanged) {
          if (!this.cachedBoard) throw new ApiFailure('BAD_RESPONSE');
          this.cachedBoard.fetchedAt = version === this.boardVersion ? now() : -Infinity;
        } else {
          const data = boardData(reply.data);
          if (data.ruleset !== RANKED_RULES.id) throw new ApiFailure('RULESET_MISMATCH');
          this.cachedBoard = { data, etag: reply.etag, fetchedAt: version === this.boardVersion ? now() : -Infinity };
        }
        return { data: this.cachedBoard!.data, stale: version !== this.boardVersion };
      } catch (error) {
        if (this.cachedBoard) return { data: this.cachedBoard.data, stale: true, message: leaderboardFailureMessage(error) };
        throw error;
      } finally { this.boardRequest = undefined; }
    })();
    return this.boardRequest;
  }
}
