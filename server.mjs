import http from 'node:http';
import { supervise } from './backend/lifecycle.mjs';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';

const root = resolve(import.meta.dirname);
const port = Number(process.env.PORT || 4173);
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
  if (!lifecycle.hostOK(req)) { res.writeHead(403).end(); return; }
  if (lifecycle.handle(req, res)) return;
  try {
    const url = new URL(req.url, 'http://localhost');
    const path = resolve(root, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    const relative = path.slice(root.length + 1);
    if (!path.startsWith(root + sep) || relative.split(sep).some(p => p.startsWith('.')) || !['index.html', 'styles.css', 'src'].includes(relative.split(sep)[0])) {
      res.writeHead(404).end('Not found'); return;
    }
    const body = await readFile(path);
    res.writeHead(200, {
      'Content-Type': (mime[extname(path)] || 'application/octet-stream') + '; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws://localhost:* ws://127.0.0.1:*; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    });
    res.end(body);
  } catch { res.writeHead(404).end('Not found'); }
});
const lifecycle = supervise(server, { port });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { void lifecycle.shutdown(); });
server.listen(port, '127.0.0.1', () => console.log(`VacuMate: http://localhost:${port}\nOpen within 60 seconds. Closing the last UI quits after about 5 seconds and device cleanup.`));
