import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [{
    name: 'development-only-ui',
    apply: 'build',
    transformIndexHtml: html => html.replace(/<!-- dev-only:start -->[\s\S]*?<!-- dev-only:end -->/g, ''),
  }],
  build: { target: 'es2022' },
});
