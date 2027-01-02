import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { needsLinking } from '@angular/compiler-cli/linker';
import linker from '@angular/compiler-cli/linker/babel';
import { build } from 'esbuild';

// Use the Angular compiler's matching Babel version to link partial Ivy
// declarations in Angular dependencies without shipping the JIT compiler.
const { transformAsync } = createRequire(import.meta.resolve('@angular/compiler-cli'))('@babel/core');

await build({
  entryPoints: ['dist/compiled/packages/angular/demo/index.js'],
  outfile: 'dist/demo/index.js',
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'es2022',
  define: { ngDevMode: 'false', ngJitMode: 'false' },
  loader: { '.css': 'empty' },
  plugins: [
    {
      name: 'angular-linker',
      setup(build) {
        build.onLoad({ filter: /\.m?js$/ }, async ({ path }) => {
          const source = await readFile(path, 'utf8');
          if (!needsLinking(path, source)) return;
          const result = await transformAsync(source, {
            filename: path,
            configFile: false,
            babelrc: false,
            plugins: [linker],
          });
          return { contents: result.code };
        });
      },
    },
  ],
});
