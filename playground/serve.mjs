import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const port = Number(process.env.PORT ?? 3460);
const host = process.env.HOST ?? '127.0.0.1';
createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  const file = path === '/' ? '/index.html' : path;
  const type = types[extname(file)];
  try {
    if (!type || !/^\/(?:[\w-]+\/)*[\w-]+\.\w+$/.test(file)) throw new Error();
    const body = await readFile(join('dist', file));
    res.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
}).listen(port, host, () => console.log(`Vaul playground at http://${host}:${port}/`));
