import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig(({ command }) => {
  if (command !== 'serve') throw new Error('The replay viewer is local-only, not a distribution build.');
  return {
    root: resolve('admin'), publicDir: resolve('public'), base: '/',
    server: { host: '127.0.0.1', port: 4175, strictPort: true,
      fs: { allow: [resolve('.')], deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/*.fh-replay.json', '**/replay-exports/**'] },
      headers: { 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws://127.0.0.1:4175; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } },
  };
});
