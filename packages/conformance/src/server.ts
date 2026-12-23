import { cp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Framework } from './demo.js';

const types: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};

/** Writes the page the suite drives. Each framework's module goes where its entry says. */
export async function writeShell(dir: string, frameworks: Framework[]) {
  await cp(fileURLToPath(new URL('./shell', import.meta.url)), dir, { recursive: true });
  await cp(fileURLToPath(import.meta.resolve('@vaul/core/style.css')), join(dir, 'vaul.css'));
  await writeFile(join(dir, 'frameworks.js'), 'export default ' + JSON.stringify(frameworks) + ';\n');
}

export async function serve(dir: string, { port = 0, host = '127.0.0.1' } = {}) {
  const root = resolve(dir);
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url!, 'http://localhost').pathname);
      const file = join(root, path === '/' ? 'index.html' : path);
      const type = types[extname(file)];
      if (!type || !file.startsWith(root + sep)) throw new Error();
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  });
  await new Promise<void>((done, fail) => server.once('error', fail).listen(port, host, done));
  return {
    url: `http://${host}:${(server.address() as AddressInfo).port}`,
    close: () => server.close(),
  };
}
