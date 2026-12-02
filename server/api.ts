import { choice, object, text } from '../src/replay-format';
import { boundedBytes, digest, packCheckpoint, strictJson } from './transport';
import { capabilityDigest, capabilityPattern, databaseClient, decodeRequest, handlePrivateRequest, RankedReplay,
  RANKED_RULES, ServiceFailure, serviceError, statuses, uuidPattern } from './leaderboard';
import type { DatabaseEnvironment, RpcMetric } from './leaderboard';

export type ApiEnvironment = Omit<DatabaseEnvironment, 'board'> & {
  acceptance?: { hash: string; until: number; origins: readonly string[] };
  observe?: (event: { requestId: string; operation: string; status: number; ms: number; rpc: RpcMetric[];
    computeMs: number; compressionMs: number; decompressionMs: number }) => void;
};
const origins = ['https://cameronfoxly.github.io', 'https://html-classic.itch.zone'];
const allowedHeaders = ['content-type', 'x-run-capability', 'idempotency-key', 'x-previous-chunk-hash', 'if-none-match', 'x-region'];

async function jsonBody(request: Request): Promise<unknown> {
  if (request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json' ||
    ![null, 'identity'].includes(request.headers.get('content-encoding'))) throw new ServiceFailure('UNSUPPORTED_MEDIA_TYPE');
  if (!request.body) throw new ServiceFailure('BAD_REQUEST');
  try { return strictJson(new TextDecoder('utf-8', { fatal: true }).decode(await boundedBytes(request.body, 1024))); }
  catch { throw new ServiceFailure('BAD_REQUEST'); }
}

export async function handleLeaderboardRequest(request: Request, env: ApiEnvironment): Promise<Response> {
  const requestId = crypto.randomUUID(), started = performance.now(), metrics: RpcMetric[] = [];
  let operation = 'unknown', computeMs = 0, compressionMs = 0, decompressionMs = 0;
  const headers = new Headers({ 'cache-control': 'no-store', vary: 'Origin', date: new Date().toUTCString(),
    'access-control-expose-headers': 'ETag, Date, Retry-After' });
  const reply = (data: unknown, status = 200): Response => Response.json({
    ...(status < 400 ? { ok: true, data } : { ok: false, error: data }),
    meta: { requestId, serverTime: new Date().toISOString() },
  }, { status });
  let response: Response;
  try {
    const url = new URL(request.url);
    const route = /^\/(?:functions\/v1\/)?leaderboard\/(acceptance\/)?v1(\/.*)$/.exec(url.pathname);
    if (!route) throw new ServiceFailure('NOT_FOUND');
    if ([...url.searchParams].some(([key, value]) => key !== 'forceFunctionRegion' || value !== 'us-east-1') ||
      url.searchParams.getAll('forceFunctionRegion').length > 1 ||
      request.headers.has('x-region') && request.headers.get('x-region') !== 'us-east-1') throw new ServiceFailure('BAD_REQUEST');
    const privateTest = !!route[1], path = route[2]!;
    if (privateTest && (!env.acceptance || Date.now() >= env.acceptance.until)) throw new ServiceFailure('SERVICE_UNAVAILABLE');
    const origin = request.headers.get('origin');
    if (origin && !origins.includes(origin) && !(privateTest && env.acceptance?.origins.includes(origin))) {
      throw new ServiceFailure('ORIGIN_NOT_ALLOWED');
    }
    if (origin) headers.set('access-control-allow-origin', origin);
    if (request.method === 'OPTIONS') {
      operation = 'preflight';
      if (!['GET', 'POST'].includes(request.headers.get('access-control-request-method') ?? '') ||
        (request.headers.get('access-control-request-headers') ?? '').split(',').some(h => h.trim() && !allowedHeaders.includes(h.trim().toLowerCase()))) {
        throw new ServiceFailure('BAD_REQUEST');
      }
      headers.set('access-control-allow-methods', 'GET, POST, OPTIONS');
      headers.set('access-control-allow-headers', allowedHeaders.join(', '));
      headers.set('access-control-max-age', '600');
      response = new Response(null, { status: 204 });
    } else {
      if (request.headers.has('authorization') || request.headers.has('apikey')) throw new ServiceFailure('INVALID_CAPABILITY');
      const board = privateTest ? 'acceptance-v1' : 'global-v1';
      const rpc = databaseClient({ ...env, board }, metrics);
      if (path === '/board' || path === '/runs/prepare') {
        operation = path === '/board' ? 'board' : 'prepare';
        if (request.method !== (operation === 'board' ? 'GET' : 'POST')) throw new ServiceFailure('METHOD_NOT_ALLOWED');
        const credential = request.headers.get('x-run-capability');
        if (privateTest && (!credential || !capabilityPattern.test(credential) || await digest(credential) !== env.acceptance!.hash) ||
          !privateTest && credential !== null) throw new ServiceFailure('INVALID_CAPABILITY');
        if (operation === 'board') {
          const data = await rpc('board', {});
          if (!('boardRevision' in data) || typeof data.boardRevision !== 'string' || !/^\d+$/.test(data.boardRevision) ||
            !('ruleset' in data) || data.ruleset !== RANKED_RULES.id) throw new ServiceFailure('SERVICE_UNAVAILABLE');
          const etag = `W/"${board}-${RANKED_RULES.id}-${data.boardRevision}"`;
          headers.set('etag', etag);
          response = request.headers.get('if-none-match') === etag ? new Response(null, { status: 304 }) : reply(data);
        } else {
          const key = request.headers.get('idempotency-key');
          if (!key || !uuidPattern.test(key)) throw new ServiceFailure('BAD_REQUEST');
          const parsed = await jsonBody(request);
          const body = decodeRequest(() => object({ protocol: choice(1), ruleset: text })(parsed));
          if (body.ruleset !== RANKED_RULES.id) throw new ServiceFailure('RULESET_MISMATCH');
          const id = crypto.randomUUID(), seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
          const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
            .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
          const data = await rpc('prepare', { id, seed, ruleset: RANKED_RULES.id, digest: await capabilityDigest(id, token),
            keyDigest: await digest(`FH/prepare/v1\n${key}`) });
          response = reply({ ...data, token }, 201);
        }
      } else {
        const run = /^\/runs\/([^/]+)\/(activate|chunks|renew|finish|publish|abandon)$/.exec(path);
        if (!run || !uuidPattern.test(run[1]!)) throw new ServiceFailure('NOT_FOUND');
        operation = run[2]!;
        if (request.method !== 'POST') throw new ServiceFailure('METHOD_NOT_ALLOWED');
        if (operation === 'abandon') {
          const token = request.headers.get('x-run-capability');
          if (!token || !capabilityPattern.test(token)) throw new ServiceFailure('INVALID_CAPABILITY');
          const parsed = await jsonBody(request);
          decodeRequest(() => object({})(parsed));
          response = reply(await rpc('abandon', { id: run[1]!, digest: await capabilityDigest(run[1]!, token) }));
        } else if (operation === 'activate') {
          const token = request.headers.get('x-run-capability');
          if (!token || !capabilityPattern.test(token)) throw new ServiceFailure('INVALID_CAPABILITY');
          const parsed = await jsonBody(request);
          decodeRequest(() => object({})(parsed));
          const auth = { id: run[1]!, digest: await capabilityDigest(run[1]!, token) };
          const claimed = await rpc('activate_claim', auth);
          if (!claimed.head || !claimed.capability) throw new ServiceFailure('DATABASE_FAILURE');
          if (!claimed.fence) {
            if (claimed.head.status === 'prepared') throw new ServiceFailure('DATABASE_FAILURE');
            response = reply(claimed);
          }
          else {
            let checkpoint;
            try {
              const start = performance.now();
              if (typeof claimed.seed !== 'number' || !Number.isInteger(claimed.seed) || claimed.seed < 0 || claimed.seed > 0xffffffff) throw new Error('Invalid stored seed');
              const replay = new RankedReplay(claimed.seed);
              const canonical = replay.encodeCheckpoint(), compressedAt = performance.now();
              checkpoint = await packCheckpoint(canonical, 'gzip-base64');
              compressionMs = performance.now() - compressedAt;
              computeMs = performance.now() - start;
            } catch {
              await rpc('activate_release', { ...auth, fence: claimed.fence });
              throw new ServiceFailure('SERVICE_UNAVAILABLE');
            }
            response = reply(await rpc('activate_commit', { ...auth, fence: claimed.fence, checkpoint }));
          }
        } else {
          response = await handlePrivateRequest(request, { ...env, board, operatorHash: '', artifact: '', expiresAt: Infinity,
            report: report => { metrics.push(...report.rpc); computeMs = report.computeMs;
              compressionMs = report.compressionMs; decompressionMs = report.decompressionMs; } });
        }
      }
    }
  } catch (error) {
    const code = error instanceof ServiceFailure ? error.code : 'SERVICE_UNAVAILABLE';
    const failure = serviceError(code);
    if (failure.retryAfterMs) headers.set('retry-after', String(failure.retryAfterMs / 1000));
    response = reply(failure, statuses[code] ?? 503);
  }
  for (const [key, value] of headers) response.headers.set(key, value);
  env.observe?.({ requestId, operation, status: response.status, ms: performance.now() - started,
    rpc: metrics, computeMs, compressionMs, decompressionMs });
  return response;
}
