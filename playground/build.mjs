import { cp, mkdir, rm } from 'node:fs/promises';
import { build } from 'esbuild';

await rm('dist', { recursive: true, force: true });
await mkdir('dist');
await Promise.all([
  cp('index.html', 'dist/index.html'),
  cp('src/playground.css', 'dist/playground.css'),
  cp('../packages/core/dist/style.css', 'dist/vaul.css'),
  ...['vue', 'svelte', 'solid', 'angular', 'web'].map((name) =>
    cp(`../packages/${name}/dist/demo`, `dist/${name}`, { recursive: true }),
  ),
]);
await build({
  entryPoints: { 'react/index': 'src/react.tsx', main: 'src/main.ts' },
  outdir: 'dist',
  format: 'esm',
  bundle: true,
  minify: true,
  target: 'es2022',
  splitting: true,
  define: { 'process.env.NODE_ENV': '"production"' },
});
