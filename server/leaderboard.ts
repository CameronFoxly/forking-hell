import { RankedReplay, inspectReplayChunk } from '../src/replay';
import { RANKED_RULES } from '../src/ranked-rules';
import { choice, integer, nullable, object, text } from '../src/replay-format';
import { boundedBytes, digest, packCheckpoint, strictJson, unpackCheckpoint } from './transport';
import type { StoredCheckpoint } from './transport';
import { capabilityPattern, isLeaderboardCapacity, uuidPattern } from '../src/leaderboard-protocol';
export { capabilityPattern, uuidPattern } from '../src/leaderboard-protocol';

type Head = { status: string; nextSequence: number; tick: number; lastChunkHash: string | null };
export type RpcReply = {
  error?: string; head?: Head; checkpoint?: StoredCheckpoint; fence?: Record<string, unknown>;
  receipt?: Record<string, unknown>; capability?: { revision: number; expiresAt: string; renewAfter: string | null };
  seed?: number;
};
export type DatabaseEnvironment = { url: string; serviceKey: string; board?: string };
export type PrivateEnvironment = DatabaseEnvironment & { operatorHash: string; artifact: string; expiresAt: number;
  report?: (metrics: { rpc: RpcMetric[]; computeMs: number; compressionMs: number; decompressionMs: number }) => void };
export type RpcMetric = { op: string; ms: number; requestBytes: number; jsonBytes: number; wireBodyBytes: number | null; contentEncoding: string | null; status: number };
export { RankedReplay, RANKED_RULES };
export const statuses: Record<string, number> = {
  BAD_REQUEST: 400, INVALID_CAPABILITY: 401, RUN_EXPIRED: 410, INVALID_NICKNAME: 422, INVALID_REPLAY: 422,
  TOO_EARLY: 425, RUN_STATE: 409, HEAD_MISMATCH: 409, SEQUENCE_CONFLICT: 409, PUBLICATION_DECIDED: 409,
  FENCE_LOST: 409, VERIFICATION_BUSY: 503, RECEIPT_UNAVAILABLE: 503, VERIFIER_CAPACITY: 503, SERVICE_UNAVAILABLE: 503,
  RATE_LIMITED: 429, ADMISSION_BUSY: 503, PREPARE_ALREADY_ISSUED: 409, RULESET_MISMATCH: 409, RUN_REVOKED: 410,
  SERVICE_BUDGET_EXHAUSTED: 503,
  NOT_FOUND: 404, METHOD_NOT_ALLOWED: 405, UNSUPPORTED_MEDIA_TYPE: 415, ORIGIN_NOT_ALLOWED: 403,
};
export class ServiceFailure extends Error {
  constructor(readonly code: string) { super(code); }
}
export function decodeRequest<T>(decode: () => T): T {
  try { return decode(); } catch { throw new ServiceFailure('BAD_REQUEST'); }
}

export async function capabilityDigest(runId: string, token: string): Promise<string> {
  return digest(`FH/capability/v1\n${runId}\n${token}`);
}

export function serviceError(code: string) {
  const status = statuses[code] ?? 503;
  const retryable = code === 'VERIFICATION_BUSY' ||
    !isLeaderboardCapacity(code) && (status >= 500 || status === 429 || status === 425 || code === 'FENCE_LOST');
  return { code, message: code, retryable, ...(retryable ? { retryAfterMs: status === 429 ? 15000 : 1000 } : {}) };
}

export function databaseClient(env: DatabaseEnvironment, metrics: RpcMetric[] = []) {
  return async (op: string, args: Record<string, unknown>): Promise<RpcReply> => {
    const start = performance.now();
    const body = JSON.stringify(op === 'metrics' ? {} : { p_op: op, p: { ...args, ...(env.board ? { board: env.board } : {}) } });
    const requestBytes = new TextEncoder().encode(body).length;
    if (requestBytes > RANKED_RULES.checkpointBytes * 2 + 65536) throw new ServiceFailure('VERIFIER_CAPACITY');
    const procedure = op === 'metrics' ? 'fh_private_metrics' : env.board ? 'fh_leaderboard_rpc' : 'fh_private_rpc';
    const response = await fetch(`${env.url}/rest/v1/rpc/${procedure}`, {
      method: 'POST', headers: { authorization: `Bearer ${env.serviceKey}`, apikey: env.serviceKey,
        'content-type': 'application/json', 'accept-encoding': 'identity' },
      body, signal: AbortSignal.timeout(5000),
    });
    if (!response.body) throw new ServiceFailure('DATABASE_FAILURE');
    const bytes = await boundedBytes(response.body, response.ok ? RANKED_RULES.checkpointBytes * 2 + 65536 : 8192);
    const encoding = response.headers.get('content-encoding'), length = response.headers.get('content-length');
    metrics.push({ op, ms: performance.now() - start, requestBytes,
      jsonBytes: bytes.length, status: response.status, contentEncoding: encoding,
      wireBodyBytes: !encoding || encoding === 'identity' ? bytes.length : length && /^\d+$/.test(length) ? Number(length) : null });
    if (!response.ok) throw new ServiceFailure('DATABASE_FAILURE');
    const result = strictJson(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as RpcReply;
    if (result.error) throw new ServiceFailure(result.error);
    return result;
  };
}

// The production router reuses this verifier; fixture routes remain diagnostic-only.
export async function handlePrivateRequest(request: Request, env: PrivateEnvironment): Promise<Response> {
  const requestId = crypto.randomUUID(), metrics: RpcMetric[] = [];
  let computeMs = 0, compressionMs = 0, decompressionMs = 0, replayed = false, checkpointHash: string | null = null;
  let decodedBytes = 0, storedBytes = 0;
  const respond = (data: unknown, status = 200, retryAfterMs?: number) => {
    env.report?.({ rpc: metrics, computeMs, compressionMs, decompressionMs });
    return Response.json({
    ...(status < 400 ? { ok: true, data } : { ok: false, error: data }),
    meta: { requestId, serverTime: new Date().toISOString() },
    ...(!env.board ? { metrics: { rpc: metrics, computeMs, compressionMs, decompressionMs, replayed, checkpointHash, decodedBytes, storedBytes } } : {}),
  }, { status, headers: { 'cache-control': 'no-store', ...(retryAfterMs ? { 'retry-after': String(retryAfterMs / 1000) } : {}) } });
  };
  const rpc = databaseClient(env, metrics);

  try {
    if (Date.now() >= env.expiresAt) throw new ServiceFailure('SERVICE_UNAVAILABLE');
    if (request.method !== 'POST') return respond({ code: 'METHOD_NOT_ALLOWED' }, 405);
    if (request.headers.has('authorization') || request.headers.has('apikey')) throw new ServiceFailure('INVALID_CAPABILITY');
    const token = request.headers.get('x-run-capability');
    if (!token || !capabilityPattern.test(token)) throw new ServiceFailure('INVALID_CAPABILITY');
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
      ![null, 'identity'].includes(request.headers.get('content-encoding'))) return respond({ code: 'UNSUPPORTED_MEDIA_TYPE' }, 415);
    if (!request.body) throw new ServiceFailure('BAD_REQUEST');
    let raw: string, parsed: unknown;
    try {
      raw = new TextDecoder('utf-8', { fatal: true }).decode(await boundedBytes(request.body, RANKED_RULES.chunkBytes));
      parsed = strictJson(raw);
    } catch { throw new ServiceFailure('BAD_REQUEST'); }
    const path = new URL(request.url).pathname;
    if (path.endsWith('/fixture') || path.endsWith('/cleanup') || path.endsWith('/metrics')) {
      if (env.board) throw new ServiceFailure('NOT_FOUND');
      if (await digest(token) !== env.operatorHash) throw new ServiceFailure('INVALID_CAPABILITY');
      if (path.endsWith('/cleanup')) { decodeRequest(() => object({})(parsed)); return respond(await rpc('cleanup', {})); }
      if (path.endsWith('/metrics')) { decodeRequest(() => object({})(parsed)); return respond(await rpc('metrics', {})); }
      const { codec, profile } = decodeRequest(() => object({ codec: choice('identity', 'gzip-base64'), profile: choice('normal', 'short') })(parsed));
      const id = crypto.randomUUID(), bytes = crypto.getRandomValues(new Uint8Array(32));
      const runToken = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
      const replay = new RankedReplay(11), checkpoint = await packCheckpoint(replay.encodeCheckpoint(), codec);
      const initialized = await rpc('fixture', { id, board: 'private-feasibility-v1', ruleset: RANKED_RULES.id, seed: 11,
        digest: await capabilityDigest(id, runToken), checkpoint, artifact: env.artifact, artifactHash: await digest(env.artifact),
        activeSeconds: profile === 'short' ? 2 : 90, publicationSeconds: 120, reviewSeconds: profile === 'short' ? 0 : 10 });
      return respond({ ...initialized, runId: id, token: runToken, seed: 11, ruleset: RANKED_RULES.id }, 201);
    }

    const match = /\/runs\/([^/]+)\/(chunks|renew|finish|publish)$/.exec(path);
    if (!match || !uuidPattern.test(match[1]!)) return respond({ code: 'NOT_FOUND' }, 404);
    const id = match[1]!, op = match[2]!, auth = { id, digest: await capabilityDigest(id, token) };
    if (op === 'renew') return respond(await rpc('renew', { ...auth, ...decodeRequest(() => object({ expectedRevision: integer() })(parsed)) }));
    if (op === 'finish') return respond(await rpc('finish', { ...auth,
      ...decodeRequest(() => object({ nextSequence: integer(), tick: integer(), lastChunkHash: nullable(text) })(parsed)) }));
    if (op === 'publish') return respond(await rpc('publish', { ...auth, ...decodeRequest(() => object({ nickname: text })(parsed)) }));

    let batch: ReturnType<typeof inspectReplayChunk>;
    try { batch = inspectReplayChunk(raw); } catch { throw new ServiceFailure('BAD_REQUEST'); }
    const previous = request.headers.get('x-previous-chunk-hash');
    if (previous !== 'none' && (previous === null || !/^[0-9a-f]{64}$/.test(previous))) throw new ServiceFailure('BAD_REQUEST');
    const previousHash = previous === 'none' ? null : previous;
    const fingerprint = await digest(`FH/chunk/v1\n${id}\n${previous}\n${raw}`);
    const claimed = await rpc('claim', { ...auth, sequence: batch.batch.sequence, startTick: batch.batch.startTick,
      endTick: batch.endTick, previousHash, fingerprint, body: raw });
    if (claimed.receipt) return respond(claimed);
    if (!claimed.checkpoint || !claimed.fence) throw new ServiceFailure('DATABASE_FAILURE');
    const fence = claimed.fence;
    let replay: RankedReplay, stored: StoredCheckpoint;
    try {
      const start = performance.now();
      const canonical = await unpackCheckpoint(claimed.checkpoint);
      decompressionMs = performance.now() - start;
      replay = RankedReplay.restore(canonical);
      let output: string;
      try { output = replay.apply(raw); } catch (error) {
        if (error instanceof Error && ['Replay continues after game over', 'Replay advances an inactive simulation'].includes(error.message)) {
          await rpc('reject', { ...auth, fence });
          throw new ServiceFailure('INVALID_REPLAY');
        }
        throw error;
      }
      replayed = true;
      const compressedAt = performance.now();
      stored = await packCheckpoint(output, claimed.checkpoint.codec);
      checkpointHash = stored.sha256; decodedBytes = stored.decodedBytes; storedBytes = stored.data.length;
      compressionMs = performance.now() - compressedAt;
      computeMs = performance.now() - start;
    } catch (error) {
      if (error instanceof ServiceFailure && error.code === 'INVALID_REPLAY') throw error;
      await rpc('release', { ...auth, fence });
      throw new ServiceFailure(error instanceof Error && error.message.includes('capacity') ? 'VERIFIER_CAPACITY' : 'VERIFIER_FAILURE');
    }
    return respond(await rpc('commit', { ...auth, fence, checkpoint: stored, nextSequence: replay.sequence,
      tick: replay.tick, score: replay.simulation.coinCount, gameOver: replay.simulation.gameOver }));
  } catch (error) {
    const code = error instanceof ServiceFailure ? error.code : 'SERVICE_UNAVAILABLE';
    if (!(error instanceof ServiceFailure)) console.error('fh_private_internal_failure');
    const failure = serviceError(code);
    return respond(failure, statuses[code] ?? 503, failure.retryAfterMs);
  }
}
