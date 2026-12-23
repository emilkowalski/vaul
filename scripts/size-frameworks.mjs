// Run after pnpm build:frameworks. Include SDK runtime and exclude framework peers.
// Gzip each reachable file independently, as on a CDN with code splitting.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const root = resolve(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'vaul-size-'));
const cwd = (name) => (name === 'react' ? root : join(root, 'packages', name));
const dependencies = (name) => createRequire(join(cwd(name), 'package.json'));
const external = ['react', 'react-dom', 'vue', 'svelte', 'solid-js', '@solidjs/web', '@angular/*', 'rxjs', 'tslib'];

function compiler(name) {
  return {
    name: 'consumer',
    setup(builder) {
      if (name === 'svelte') {
        const { compile, compileModule } = dependencies(name)('svelte/compiler');
        builder.onLoad({ filter: /\.svelte(\.js)?$/ }, async ({ path }) => {
          const transform = path.endsWith('.js') ? compileModule : compile;
          const result = transform(await readFile(path, 'utf8'), { filename: path, generate: 'client', dev: false });
          return { contents: result.js.code };
        });
      }
      if (name === 'angular') {
        const local = dependencies(name);
        const { transformAsync } = createRequire(local.resolve('@angular/compiler-cli'))('@babel/core');
        builder.onLoad({ filter: /directives\.js$/ }, async ({ path }) => {
          const { default: linker } = await import(local.resolve('@angular/compiler-cli/linker/babel'));
          const result = await transformAsync(await readFile(path, 'utf8'), {
            filename: path,
            configFile: false,
            babelrc: false,
            plugins: [linker],
          });
          return { contents: result.code };
        });
      }
    },
  };
}

async function measure(name) {
  const pkg = name === 'react' ? 'vaul' : '@vaul/' + name;
  const entry = name === 'angular' ? "import '@vaul/angular/styles.css';" : '';
  const result = await build({
    absWorkingDir: cwd(name),
    stdin: {
      contents: entry + 'export { Drawer } from ' + JSON.stringify(pkg),
      resolveDir: cwd(name),
      sourcefile: 'measure.js',
    },
    bundle: true,
    external,
    minify: true,
    metafile: true,
    splitting: true,
    write: false,
    outdir: dir,
    target: 'es2022',
    format: 'esm',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"', ngDevMode: 'false', ngJitMode: 'false' },
    plugins: [compiler(name)],
  });
  const graph = result.metafile.outputs;
  const sizes = new Map(result.outputFiles.map((f) => [f.path, gzipSync(f.contents, { level: 9 }).length]));
  const entryPoint = Object.keys(graph).find((k) => graph[k].entryPoint === 'measure.js');
  const bytes = (key) => sizes.get(resolve(cwd(name), key));
  function reachable(lazy) {
    const seen = new Set();
    function visit(key) {
      if (seen.has(key)) return;
      seen.add(key);
      for (const item of graph[key].imports)
        if (!item.external && (lazy || item.kind === 'import-statement')) visit(item.path);
    }
    visit(entryPoint);
    return [...seen].reduce((n, k) => n + bytes(k), 0);
  }
  const css = graph[entryPoint].cssBundle;
  if (!css && name !== 'react') throw Error('Missing styles for ' + pkg);
  if (name !== 'react' && Object.keys(result.metafile.inputs).some((path) => /node_modules\/react(-dom)?\//.test(path)))
    throw Error('React in ' + pkg);
  const cssGzip = css ? bytes(css) : 0;
  return { initialGzip: reachable(false) + cssGzip, allGzip: reachable(true) + cssGzip, cssGzip };
}

function pack(name) {
  const dest = mkdtempSync(join(dir, 'package-'));
  execFileSync('pnpm', ['pack', '--pack-destination', dest], { cwd: cwd(name), stdio: 'pipe' });
  const archive = join(
    dest,
    readdirSync(dest).find((f) => f.endsWith('.tgz')),
  );
  const files = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).split('\n');
  if (files.some((f) => /\/(demo|compiled|tests|node_modules)\//.test(f)))
    throw Error('Unexpected published files for ' + name);
  return statSync(archive).size;
}

try {
  const result = {};
  for (const name of ['react', 'vue', 'solid', 'svelte', 'angular', 'web']) result[name] = await measure(name);
  if (!process.argv.includes('--no-pack')) {
    for (const name of [...Object.keys(result), 'core']) result[name] = { ...result[name], tarball: pack(name) };
  }
  if (process.argv.includes('--json')) console.log(JSON.stringify(result, null, 2));
  else {
    console.log("Bytes. React's CSS is in JS. Adapter tarballs exclude their shared core dependency.");
    console.table(result);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
