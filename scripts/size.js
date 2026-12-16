// Measures what `import { Drawer } from 'vaul'` costs an app, the way a bundler would ship it:
// minified with esbuild, React external. Run `pnpm build` first; the totals measure `dist`.
//
//   node scripts/size.js          table
//   node scripts/size.js --json   the same numbers as JSON, for comparing runs
import { build, transform } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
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

/** With code splitting, what loads before a drawer opens: the entry and what it imports statically. */
async function split() {
  const outdir = join(work, 'split');
  const result = await build({ ...shared, entryPoints: [entry], external: REACT, splitting: true, outdir });
  const outputs = result.metafile.outputs;
  const byPath = new Map(result.outputFiles.map((file) => [relative(root, file.path), file]));
  const key = (path) => relative(root, resolve(root, path));
  const start = Object.keys(outputs).find((path) => outputs[path].entryPoint);
  const eager = new Set();
  const visit = (path) => {
    if (eager.has(path)) return;
    eager.add(path);
    for (const { path: next, kind } of outputs[path].imports) {
      if (kind === 'import-statement' && outputs[next]) visit(next);
    }
  };
  visit(start);
  const files = (paths) => [...paths].map((path) => byPath.get(key(path))).filter(Boolean);
  return {
    eager: sum(files(eager)),
    total: sum(files(Object.keys(outputs).filter((path) => path.endsWith('.js')))),
  };
}

/** Vaul's own code and CSS, with UI SDK external. */
async function own() {
  const result = await build({
    ...shared,
    entryPoints: [entry],
    external: [...REACT, '@ui-sdk/*'],
    splitting: true,
    outdir: join(work, 'own'),
  });
  const js = result.outputFiles.filter((file) => file.path.endsWith('.js'));
  const outputs = result.metafile.outputs;
  const eager = js.filter((file) => {
    const meta = outputs[relative(root, file.path)];
    return (
      meta?.entryPoint ||
      !Object.values(outputs).some((o) =>
        o.imports.some((i) => i.kind === 'dynamic-import' && resolve(root, i.path) === file.path),
      )
    );
  });
  return { total: sum(js), eager: sum(eager) };
}

/** Minified bytes per source file, from `src` rather than `dist`. CSS counts as the text it ships as. */
async function bySource() {
  const result = await build({
    ...shared,
    alias: {},
    entryPoints: [join(root, 'src/index.tsx')],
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
    row('With UI SDK, code split, loaded before open', results.split.eager);
    row("Vaul's own code and CSS", results.own.total);
    row("Vaul's own, loaded before open", results.own.eager);
    console.log('\nBy source file, minified:');
    for (const [file, bytes] of Object.entries(results.bySource)) console.log(`  ${file.padEnd(42)}${kb(bytes)}`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
