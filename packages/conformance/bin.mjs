#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, writeShell } from './dist/server.js';

const usage = `Usage: vaul-conformance <module> [playwright options]

  <module>   A browser-ready ES module that exports mount(target, demo).

  vaul-conformance dist/fixture.js                          Run every test in every browser.
  vaul-conformance dist/fixture.js --project=chromium -g autofocus
                                                            Run some of them.
  vaul-conformance dist/fixture.js --serve                  Print a URL to try the examples.
  vaul-conformance --install                                Download the browsers.`;

const version = async (url) => JSON.parse(await readFile(url, 'utf8')).version;
// The specs and the runner have to share one copy of Playwright, so never use the project's own.
const playwright = (args, env) =>
  new Promise((done) =>
    spawn(process.execPath, [fileURLToPath(import.meta.resolve('@playwright/test/cli')), ...args], {
      stdio: 'inherit',
      env: { ...process.env, ...env },
    }).on('exit', (code) => done(code ?? 1)),
  );

const [entry, ...options] = process.argv.slice(2);
if (entry === '--install') process.exit(await playwright(['install', 'chromium', 'webkit', 'firefox']));
if (!entry || entry.startsWith('-')) {
  console.log(usage);
  process.exit(entry === '--help' || entry === '-h' ? 0 : 1);
}
const file = resolve(entry);
if (!existsSync(file)) {
  console.error(`No module at ${file}. Build the fixture first.`);
  process.exit(1);
}

const dir = await mkdtemp(join(tmpdir(), 'vaul-conformance-'));
let server;
let code = 1;
try {
  await writeShell(dir, [
    { id: 'adapter', label: 'Adapter', package: basename(file), module: './adapter/' + basename(file) },
  ]);
  await symlink(dirname(file), join(dir, 'adapter'), 'junction');
  server = await serve(dir, { port: Number(process.env.PORT ?? 0) });
  if (options[0] === '--serve') {
    console.log(`Serving ${entry} at ${server.url}/`);
    await new Promise((done) => process.once('SIGINT', done).once('SIGTERM', done));
    code = 0;
  } else {
    const suite = '@vaul/conformance ' + (await version(new URL('./package.json', import.meta.url)));
    console.log(`${suite}\n`);
    const config = fileURLToPath(new URL('./dist/playwright.config.js', import.meta.url));
    code = await playwright(['test', '-c', config, ...options], { VAUL_CONFORMANCE_URL: server.url });
    if (code === 0) {
      console.log(options.length ? '\nA partial run. Run it without options to check the port.' : `\nPassed ${suite}.`);
    }
  }
} finally {
  server?.close();
  await rm(dir, { recursive: true, force: true });
}
process.exit(code);
