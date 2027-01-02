import { execFileSync } from 'node:child_process';
import { readFile, writeFile, rm } from 'node:fs/promises';
import { build, transform } from 'esbuild';
import { rollup } from 'rollup';
import { dts } from 'rollup-plugin-dts';

await rm('dist', { recursive: true, force: true });
execFileSync('tsc', ['-p', 'tsconfig.json'], { stdio: 'inherit' });
const types = await rollup({
  input: 'dist/types/packages/core/src/index.d.ts',
  external: (id) => id.startsWith('@ui-sdk/'),
  plugins: [dts()],
});
await types.write({ file: 'dist/index.d.ts', format: 'es' });
await types.close();
await rm('dist/types', { recursive: true, force: true });
await build({
  entryPoints: ['src/index.ts'],
  outdir: 'dist',
  format: 'esm',
  platform: 'browser',
  target: 'es2020',
  external: ['@ui-sdk/*'],
  bundle: true,
  splitting: true,
  minify: true,
});
const sheet = await readFile('../../src/style.css', 'utf8');
const { code } = await transform(sheet, { loader: 'css', minify: true, target: 'es2020' });
await writeFile('dist/style.css', code);
// Lets TypeScript check a bare import of the stylesheet.
await writeFile('dist/style.css.d.ts', 'export {};\n');
