import { defineConfig } from 'vite';

export default defineConfig(({ command, mode }) => {
  const itch = command === 'build' && mode === 'itch';
  return {
    base: './',
    plugins: [{
      name: 'distribution-ui',
      transformIndexHtml(html) {
        if (command === 'build') html = html.replace(/<!-- dev-only:start -->[\s\S]*?<!-- dev-only:end -->/g, '');
        html = html.replace(itch ? /<!-- site-only:start -->[\s\S]*?<!-- site-only:end -->/g :
          /<!-- itch-only:start -->[\s\S]*?<!-- itch-only:end -->/g, '');
        return html.replace('<body>', `<body data-distribution="${itch ? 'itch' : 'pages'}">`);
      },
    }],
    build: { target: 'es2022', outDir: itch ? 'dist-itch' : 'dist' },
  };
});
