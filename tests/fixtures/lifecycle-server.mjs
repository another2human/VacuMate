import http from 'node:http';
import { supervise } from '../../backend/lifecycle.mjs';
import { LiveDevice } from '../../src/api.js';
const server = http.createServer((req, res) => {
  if (!lifecycle.hostOK(req)) return res.writeHead(403).end();
  if (!lifecycle.handle(req, res)) res.writeHead(404).end();
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const lifecycle = supervise(server, { port, startupMs: 800, graceMs: 150,
  makeDevice: token => new LiveDevice(token, { fetchFn: (url, opts) => fetch(process.env.VACUMATE_TEST_VENDOR + new URL(url).pathname, opts) }) });
console.log('TEST_PORT', port);
