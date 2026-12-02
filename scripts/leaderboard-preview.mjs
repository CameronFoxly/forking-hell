import { readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer } from 'vite';

const file = process.argv[2];
if (!file || (await stat(file)).mode & 0o077) throw new Error('Supply a mode-0600 acceptance credential file');
let credentials;
try { credentials = JSON.parse(await readFile(file, 'utf8')); }
catch { throw new Error('Cannot read acceptance credentials'); }
if (!/^[A-Za-z0-9_-]{43}$/.test(credentials.token) ||
  createHash('sha256').update(credentials.token).digest('hex') !== credentials.hash ||
  !Number.isSafeInteger(credentials.until) || credentials.until <= Date.now()) throw new Error('Invalid or expired acceptance profile');
const origin = 'http://127.0.0.1:4174';
const upstream = 'https://detgnlgsdehntggaakxn.supabase.co/functions/v1/leaderboard/acceptance/v1';
let calls = 0;
const server = await createServer({
  define: { 'import.meta.env.VITE_LEADERBOARD_URL': JSON.stringify('/__leaderboard') },
  server: { host: '127.0.0.1', port: 4174, strictPort: true },
  plugins: [{
    name: 'private-leaderboard-preview',
    configureServer(vite) {
      vite.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/__leaderboard')) return next();
        const fail = status => { res.writeHead(status, { 'cache-control': 'no-store' }); res.end('Private preview unavailable'); };
        const url = new URL(req.url, origin), path = url.pathname.slice('/__leaderboard'.length);
        const operator = path === '/board' || path === '/runs/prepare';
        if (req.headers.host !== '127.0.0.1:4174' || req.headers.origin && req.headers.origin !== origin ||
          req.headers.cookie || req.headers.authorization || req.headers.apikey ||
          operator && req.headers['x-run-capability'] ||
          !/^\/(?:board|runs\/prepare|runs\/[0-9a-f-]{36}\/(?:activate|chunks|renew|finish|publish))$/.test(path) ||
          req.method !== (path === '/board' ? 'GET' : 'POST')) return fail(403);
        if (Date.now() >= credentials.until || ++calls > 200) return fail(503);
        try {
          const parts = [];
          let bytes = 0;
          for await (const part of req) {
            bytes += part.length;
            if (bytes > 65536) return fail(413);
            parts.push(part);
          }
          const headers = new Headers({ origin, 'x-region': 'us-east-1' });
          for (const key of ['content-type', 'idempotency-key', 'x-run-capability', 'x-previous-chunk-hash', 'if-none-match']) {
            if (typeof req.headers[key] === 'string') headers.set(key, req.headers[key]);
          }
          if (operator) headers.set('x-run-capability', credentials.token);
          const response = await fetch(`${upstream}${path}?forceFunctionRegion=us-east-1`, {
            method: req.method, headers, body: req.method === 'POST' ? Buffer.concat(parts) : undefined,
            credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(12500),
          });
          const body = new Uint8Array(await response.arrayBuffer());
          if (body.length > 32768) return fail(502);
          const output = { 'cache-control': 'no-store' };
          for (const key of ['content-type', 'etag', 'date', 'retry-after']) {
            if (response.headers.has(key)) output[key] = response.headers.get(key);
          }
          res.writeHead(response.status, output); res.end(body);
        } catch {
          console.error('Private leaderboard proxy request failed');
          if (!res.headersSent) fail(502); else res.end();
        }
      });
    },
  }],
});
await server.listen();
console.log(`Private leaderboard preview: ${origin}; gate expires ${new Date(credentials.until).toISOString()}`);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => { await server.close(); process.exit(0); });
