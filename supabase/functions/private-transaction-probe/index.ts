import config from './probe-config.json' with { type: 'json' };

const encode = new TextEncoder();
const hash = async (value: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', encode.encode(value)))]
  .map(byte => byte.toString(16).padStart(2, '0')).join('');
let loaded: Promise<{ handlePrivateRequest: (request: Request, env: unknown) => Promise<Response> }> | undefined;

Deno.serve(async (request: Request) => {
  const start = performance.now();
  const fail = (status: number) => Response.json({ error: 'PRIVATE_EXPERIMENT_UNAVAILABLE' }, { status });
  try {
    if (Date.now() >= config.expiresAt) return fail(410);
    // This additional private harness gate is not an alternate run credential.
    const gate = request.headers.get('x-private-experiment');
    if (!gate || await hash(gate) !== config.operatorHash) return fail(401);
    if (request.method !== 'POST' || !request.body) return fail(400);
    const reader = request.body.getReader(), chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const next = await reader.read();
        if (next.done) break;
        length += next.value.length;
        if (length > 1200000) { await reader.cancel(); return fail(413); }
        chunks.push(next.value);
      }
    } finally { reader.releaseLock(); }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    const input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (typeof input.module !== 'string' || typeof input.payload !== 'string' ||
      await hash(input.module) !== config.moduleHash) return fail(400);
    const artifact = input.artifact ?? '';
    if (new URL(request.url).pathname.endsWith('/fixture') &&
      (typeof artifact !== 'string' || await hash(artifact) !== config.artifactHash)) return fail(400);
    if (!loaded) loaded = import(`data:text/javascript,${encodeURIComponent(input.module)}`);
    const { handlePrivateRequest } = await loaded;
    const url = Deno.env.get('SUPABASE_URL'), serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (url !== 'https://detgnlgsdehntggaakxn.supabase.co' || !serviceKey) return fail(503);
    const packagingMs = performance.now() - start;
    const response = await handlePrivateRequest(new Request(request.url, {
      method: 'POST', headers: request.headers, body: input.payload,
    }), { url, serviceKey, artifact, operatorHash: config.operatorHash, expiresAt: config.expiresAt });
    const headers = new Headers(response.headers);
    headers.set('x-fh-packaging-ms', String(packagingMs));
    headers.set('x-fh-worker-ms', String(performance.now() - start));
    headers.set('x-fh-memory', JSON.stringify(Deno.memoryUsage()));
    return new Response(response.body, { status: response.status, headers });
  } catch {
    console.error('fh_private_wrapper_failure');
    return fail(503);
  }
});
