import { readFile, writeFile } from 'node:fs/promises';
import { transform } from '@solidjs/compiler';
import { build } from 'esbuild';

if (process.argv.includes('--demo')) {
  await build({
    entryPoints: ['demo/index.tsx'],
    outfile: 'dist/demo/index.js',
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    loader: { '.css': 'empty' },
    plugins: [
      {
        name: 'solid',
        setup(builder) {
          builder.onLoad({ filter: /\.tsx$/ }, async ({ path }) => {
            const { code } = transform(await readFile(path, 'utf8'), { filename: path, generate: 'dom' });
            return { contents: code, loader: 'ts' };
          });
        },
      },
    ],
  });
} else {
  // Solid-aware bundlers consume the JSX. Also ship compiled DOM and SSR fallbacks.
  const filename = 'dist/index.jsx';
  const source = await readFile(filename, 'utf8');
  for (const generate of ['dom', 'ssr']) {
    const { code } = transform(source, { filename, generate, hydratable: true });
    await writeFile(generate === 'dom' ? 'dist/index.js' : 'dist/server.js', code);
  }
}
