// Measures what `import { Drawer } from 'vaul'` costs an app, the way a bundler would ship it:
// minified with esbuild, React external. Run `pnpm build` first; the totals measure `dist`.
//
//   node scripts/size.js          table
//   node scripts/size.js --json   the same numbers as JSON, for comparing runs
import { build, transform } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const root = resolve(import.meta.dirname, '..');
const work = mkdtempSync(join(tmpdir(), 'vaul-size-'));
const entry = join(work, 'entry.js');
writeFileSync(entry, "export { Drawer } from 'vaul';\n");

const REACT = ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client'];
const shared = {
  bundle: true,
  minify: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  write: false,
  metafile: true,
  logLevel: 'silent',
  nodePaths: [join(root, 'node_modules')],
  alias: { vaul: join(root, 'dist/index.js') },
  define: { 'process.env.NODE_ENV': '"production"' },
};

const measure = (bytes) => ({ min: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length });
const sum = (files) => measure(Buffer.concat(files.map((file) => Buffer.from(file.contents))));

async function oneFile() {
  const result = await build({ ...shared, entryPoints: [entry], external: REACT, outdir: join(work, 'one') });
  return sum(result.outputFiles.filter((file) => file.path.endsWith('.js')));
}

/**
 * Report the static import graph and everything esbuild writes, for comparison
 * with earlier runs. A barrel import can leave unrelated dynamic entries on disk.
 * Follow actual imports from the entry and gzip each chunk separately to estimate
 * the transfer cost when every reachable feature has loaded.
 */
function splitSizes(result) {
  const outputs = Object.entries(result.metafile.outputs).map(([path, meta]) => [basename(path), meta]);
  const meta = new Map(outputs);
  const contents = new Map(result.outputFiles.map((file) => [basename(file.path), file]));
  const graph = (includeLazy) => {
    const seen = new Set();
    function visit(name) {
      if (seen.has(name) || !meta.has(name)) return;
      seen.add(name);
      for (const { path, kind, external } of meta.get(name).imports) {
        if (!external && (includeLazy || kind === 'import-statement')) visit(basename(path));
      }
    }
    visit(outputs.find(([, { entryPoint }]) => entryPoint?.endsWith('entry.js'))[0]);
    return files(seen);
  };
  const files = (names) => [...names].filter((name) => name.endsWith('.js')).map((name) => contents.get(name));
  const transfer = (chunks) => {
    const sizes = chunks.map((chunk) => measure(chunk.contents));
    return {
      min: sizes.reduce((n, size) => n + size.min, 0),
      gzip: sizes.reduce((n, size) => n + size.gzip, 0),
    };
  };
  const eager = graph(false);
  return {
    eager: sum(eager),
    total: sum(files(meta.keys())),
    transfer: { eager: transfer(eager), all: transfer(graph(true)) },
  };
}

async function split() {
  const outdir = join(work, 'split');
  return splitSizes(await build({ ...shared, entryPoints: [entry], external: REACT, splitting: true, outdir }));
}

/** Vaul's own code and CSS, with UI SDK external. */
async function own() {
  const external = [...REACT, '@ui-sdk/*'];
  const outdir = join(work, 'own');
  return splitSizes(await build({ ...shared, entryPoints: [entry], external, splitting: true, outdir }));
}

/** Minified bytes per source file, from `src` rather than `dist`. CSS counts as the text it ships as. */
async function bySource() {
  const result = await build({
    ...shared,
    absWorkingDir: root,
    alias: {},
    entryPoints: [join(root, 'src/index.ts')],
    external: [...REACT, '@ui-sdk/*'],
    loader: { '.css': 'text' },
    outdir: join(work, 'src'),
    splitting: true,
  });
  const files = {};
  for (const output of Object.values(result.metafile.outputs)) {
    for (const [input, { bytesInOutput }] of Object.entries(output.inputs)) {
      if (!input.startsWith('src/')) continue;
      files[input] = (files[input] ?? 0) + bytesInOutput;
    }
  }
  const css = await transform(readFileSync(join(root, 'src/style.css'), 'utf8'), { loader: 'css', minify: true });
  files['src/style.css'] = css.code.length;
  return Object.fromEntries(Object.entries(files).sort((a, b) => b[1] - a[1]));
}

try {
  const results = {
    oneFile: await oneFile(),
    split: await split(),
    own: await own(),
    bySource: await bySource(),
  };
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    const kb = (bytes) => `${(bytes / 1000).toFixed(1)} KB`.padStart(9);
    const row = (label, { min, gzip }) => console.log(`${label.padEnd(44)}${kb(min)}${kb(gzip)}`);
    console.log(`${''.padEnd(44)}${'min'.padStart(9)}${'gzip'.padStart(9)}`);
    row('With UI SDK, one file', results.oneFile);
    row('With UI SDK, code split, all chunks', results.split.total);
    row('With UI SDK, code split, without lazy chunks', results.split.eager);
    row("Vaul's own code and CSS", results.own.total);
    row("Vaul's own, without lazy chunks", results.own.eager);
    console.log('\nGzip per file, reachable imports only:');
    row('With UI SDK, initial load', results.split.transfer.eager);
    row('With UI SDK, all features', results.split.transfer.all);
    row("Vaul's own, initial load", results.own.transfer.eager);
    row("Vaul's own, all features", results.own.transfer.all);
    console.log('\nBy source file, minified:');
    for (const [file, bytes] of Object.entries(results.bySource)) console.log(`  ${file.padEnd(42)}${kb(bytes)}`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
