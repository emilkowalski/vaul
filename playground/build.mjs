import { cp, rm } from 'node:fs/promises';
import { writeShell } from '@vaul/conformance/server';
import { build } from 'esbuild';
import { frameworks } from './frameworks.ts';

await rm('dist', { recursive: true, force: true });
await writeShell(
  'dist',
  frameworks.map((item) => ({ ...item, module: `./${item.id}/index.js` })),
);
await Promise.all(
  frameworks
    .filter(({ id }) => id !== 'react')
    .map(({ id }) => cp(`../packages/${id}/dist/demo`, `dist/${id}`, { recursive: true })),
);
await build({
  entryPoints: { 'react/index': 'src/react.tsx' },
  outdir: 'dist',
  format: 'esm',
  bundle: true,
  minify: true,
  target: 'es2022',
  splitting: true,
  define: { 'process.env.NODE_ENV': '"production"' },
});
