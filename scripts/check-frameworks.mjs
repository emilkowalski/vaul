import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { frameworks } from '../playground/frameworks.ts';

const root = resolve(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'vaul-frameworks-'));
const run = (command, args, cwd = dir) => execFileSync(command, args, { cwd, stdio: 'inherit' });
const adapters = frameworks.map(({ id }) => id).filter((id) => id !== 'react');

try {
  const peers = [];
  for (const name of ['core', 'conformance', ...adapters]) {
    const path = join(root, 'packages', name);
    run('pnpm', ['pack', '--pack-destination', dir], path);
    const pkg = JSON.parse(readFileSync(join(path, 'package.json'), 'utf8'));
    for (const peer of Object.keys(pkg.peerDependencies ?? {})) {
      // Core comes from its own tarball.
      if (peer !== '@vaul/core') peers.push(peer + '@' + pkg.devDependencies[peer]);
    }
  }

  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module' }));
  const tarballs = readdirSync(dir)
    .filter((file) => file.endsWith('.tgz'))
    .map((file) => join(dir, file));
  run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', ...tarballs, ...peers]);
  run('node', [
    '--input-type=module',
    '-e',
    `
    import {readFileSync,existsSync} from 'node:fs';
    import {createDrawer} from '@vaul/core';
    if(existsSync('node_modules/react')) throw Error('Unexpected React dependency');
    const drawer=createDrawer({defaultOpen:true});
    if(!drawer.state.open) throw Error('Default open failed');
    drawer.destroy();
    for(const entry of ['@vaul/core/style.css','@vaul/angular/styles.css']){
      if(!readFileSync(new URL(import.meta.resolve(entry)), 'utf8').length) throw Error('Missing '+entry);
    }
    for(const entry of ${JSON.stringify(adapters)}) import.meta.resolve('@vaul/'+entry);
    if(!existsSync('node_modules/@vaul/core/PORTING.md')) throw Error('Missing the porting guide');
  `,
  ]);
  run('npx', ['--no-install', 'vaul-conformance', '--help']);
  const parts = [
    'Root',
    'NestedRoot',
    'Portal',
    'Overlay',
    'Trigger',
    'Content',
    'Title',
    'Description',
    'Close',
    'Handle',
  ];
  const source = adapters
    .map(
      (name) => `
    import * as ${name} from '@vaul/${name}';
    export const ${name}Options: ${name}.DialogProps = {
      direction:'bottom', snapPoints:[0.5, 1], controller:${name}.createDrawerController(),
      onOpenChange(open, details) { if (!open) details.cancel() },
    };
    export const ${name}Parts = [${parts.map((part) => name + '.Drawer.' + part).join(',')}];
  `,
    )
    .join('\n');
  writeFileSync(join(dir, 'app.ts'), source);
  writeFileSync(join(dir, 'css.d.ts'), "declare module '*.css';\n");
  run(join(root, 'node_modules/.bin/tsc'), [
    '--strict',
    '--noEmit',
    '--moduleResolution',
    'bundler',
    '--module',
    'esnext',
    '--target',
    'es2022',
    'app.ts',
    'css.d.ts',
  ]);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
