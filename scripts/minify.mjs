// Keep bunchee's entry points, CSS injection and declarations. Compress only the
// published JS and stylesheet so watch builds stay readable.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { transform } from 'esbuild';

async function minify(input, output = input) {
  const { code } = await transform(await readFile(input, 'utf8'), {
    loader: input.endsWith('.css') ? 'css' : 'js',
    target: 'es2020',
    minify: true,
  });
  await writeFile(output, code);
}

await Promise.all([
  minify('src/style.css', 'style.css'),
  ...(await readdir('dist')).filter((name) => name.endsWith('.js')).map((name) => minify('dist/' + name)),
]);
