// Packs Vaul the way npm publishes it, installs the tarball into an empty project, and checks that
// it imports in Node (as during SSR) and type-checks for a TypeScript app.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'vaul-package-'));
const run = (command, args, cwd = dir) => execFileSync(command, args, { cwd, stdio: 'inherit' });

try {
  run('pnpm', ['pack', '--pack-destination', dir], root);
  const tarball = readdirSync(dir).find((file) => file.endsWith('.tgz'));

  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module' }));
  run('npm', [
    'install',
    '--no-audit',
    '--no-fund',
    join(dir, tarball),
    'react@19',
    'react-dom@19',
    '@types/react@19.2.10',
    'typescript@5.9',
  ]);

  writeFileSync(
    join(dir, 'import.js'),
    "import { readFileSync } from 'node:fs';\n" +
      "const vaul = await import('vaul');\n" +
      "if (typeof vaul.Drawer.Root !== 'function') throw new Error('Drawer.Root is missing');\n" +
      // The ambient CSS declaration below would also accept a missing stylesheet.
      "const css = readFileSync(new URL(import.meta.resolve('vaul/style.css')), 'utf8');\n" +
      "if (!css.includes('[data-vaul-drawer]')) throw new Error('Missing published drawer styles');\n" +
      "console.log('Public stylesheet ok:', css.length, 'characters');\n" +
      "console.log('Node import ok:', Object.keys(vaul.Drawer).join(', '));\n",
  );
  run('node', ['import.js']);

  writeFileSync(
    join(dir, 'app.tsx'),
    "import * as React from 'react';\n" +
      "import { Drawer, type DialogProps } from 'vaul';\n" +
      "import 'vaul/style.css';\n" +
      'export const props: DialogProps = { direction: "bottom", snapPoints: [0.5, 1] };\n' +
      // Wrappers in the style of shadcn/ui's drawer.tsx, before and since React 19.
      'export const Overlay = React.forwardRef<React.ElementRef<typeof Drawer.Overlay>, React.ComponentPropsWithoutRef<typeof Drawer.Overlay>>(\n' +
      '  (props, ref) => <Drawer.Overlay ref={ref} {...props} />,\n' +
      ');\n' +
      'export const Content = (props: React.ComponentProps<typeof Drawer.Content>) => <Drawer.Content data-slot="drawer-content" {...props} />;\n' +
      'export const App = () => (\n' +
      '  <Drawer.Root {...props} onDrag={(event) => event.currentTarget.dataset}>\n' +
      '    <Drawer.Trigger>Open</Drawer.Trigger>\n' +
      '    <Drawer.Portal><Overlay /><Content><Drawer.Title>Hi</Drawer.Title>\n' +
      '      <Drawer.Handle ref={React.createRef<HTMLButtonElement | HTMLDivElement>()}\n' +
      '        onClick={(event) => { if (event.currentTarget instanceof HTMLButtonElement) event.currentTarget.focus(); }} />\n' +
      '    </Content></Drawer.Portal>\n' +
      '  </Drawer.Root>\n' +
      ');\n',
  );
  writeFileSync(join(dir, 'css.d.ts'), "declare module '*.css';\n");
  for (const moduleResolution of ['bundler', 'node16']) {
    const module = moduleResolution === 'node16' ? 'node16' : 'esnext';
    run('npx', [
      'tsc',
      '--noEmit',
      '--strict',
      '--jsx',
      'react-jsx',
      '--module',
      module,
      '--moduleResolution',
      moduleResolution,
      '--skipLibCheck',
      'false',
      '--target',
      'es2022',
      '--lib',
      'es2022,dom,dom.iterable',
      'app.tsx',
      'css.d.ts',
    ]);
    console.log(`TypeScript (${moduleResolution}) ok`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
