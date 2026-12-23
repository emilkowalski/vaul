import { execFileSync } from 'node:child_process';
import { cp, rm } from 'node:fs/promises';
import { build } from 'esbuild';

await rm('dist', { recursive: true, force: true });
// Playwright doesn't compile TypeScript inside node_modules, so ship the specs as JavaScript.
execFileSync('tsc', ['-p', 'tsconfig.build.json'], { stdio: 'inherit' });
await cp('shell', 'dist/shell', { recursive: true });
await build({
  entryPoints: { main: 'src/shell.ts' },
  outdir: 'dist/shell',
  format: 'esm',
  target: 'es2022',
  bundle: true,
  minify: true,
});
