import { randomBytes } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { LiveDevice } from '../src/api.js';

// The browser owns scheduling; this gateway owns admitted writes and cleanup.
export function supervise(server, { port, exit, startupMs = 60000, graceMs = 5000,
  makeDevice = token => new LiveDevice(token, { fetchFn: (url, options) => fetch(url, { ...options, redirect: 'error' }) }), pingMs = 10000 } = {}) {
  const key = randomBytes(32).toString('hex');
  const sessions = new Set(), devices = new Map(), cleanups = new Set();
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  let quitting = false, grace;
  const startup = setTimeout(() => { if (!sessions.size) void shutdown(); }, startupMs);
  const hostOK = req => [`localhost:${port}`, `127.0.0.1:${port}`].includes(req.headers.host);
  const originOK = req => hostOK(req) && req.headers.origin === `http://${req.headers.host}`;
  const send = (s, data) => { if (s.ws.readyState === 1) s.ws.send(JSON.stringify(data)); };
  const failure = (message, status = 409) => Object.assign(Error(message), { status });
  function scheduleExit() {
    clearTimeout(grace);
    if (!sessions.size && !quitting) grace = setTimeout(() => { if (!sessions.size) void shutdown(); }, graceMs);
  }
  function revoke(s) {
    const entry = s.entry;
    s.entry = null;
    if (!entry || entry.owner !== s) return;
    entry.owner = null; // Fence queued commands immediately, before waiting for the gate.
    entry.cleaning = true;
    const cleanup = entry.tail.then(async () => {
      const results = [];
      for (const [method, args] of [['stop', []], ['valve', ['plus', true]], ['valve', ['minus', true]]]) {
        try { await entry.device[method](...args); results.push(`${method === 'valve' ? `valve-${args[0]}` : method}:ok`); }
        catch { results.push(`${method === 'valve' ? `valve-${args[0]}` : method}:failed`); }
      }
      console.log(`VacuMate device cleanup: ${results.join(', ')} (physical state requires device confirmation).`);
      entry.device.forget();
      devices.delete(entry.token);
    }).finally(() => cleanups.delete(cleanup));
    entry.tail = cleanup.catch(() => {});
    cleanups.add(cleanup);
  }
  function detach(s) {
    if (!s.active) return;
    s.active = false; sessions.delete(s); revoke(s); scheduleExit();
  }
  async function invoke(s, method, args) {
    if (!s.active || quitting) throw failure('Session closed. Reconnect and press Play yourself.');
    if (method === 'forget') { revoke(s); return {}; }
    if (method === 'connect') {
      if (s.entry) {
        if (s.entry.token !== args[0]) throw failure('Disconnect this UI before changing devices.');
        return gate(s, s.entry, 'state', []);
      }
      const [token] = args;
      if (typeof token !== 'string' || !/^[\x21-\x7e]{1,512}$/.test(token) || /["']/.test(token)) throw failure('Invalid connection code.', 400);
      if (devices.has(token)) throw failure('Another UI controls this device, or cleanup is finishing. Wait, then reconnect.');
      const entry = { token, device: makeDevice(token), owner: s, tail: Promise.resolve(), cleaning: false };
      devices.set(token, entry); s.entry = entry;
      return gate(s, entry, 'connect', []);
    }
    if (!['state', 'speed', 'valve', 'script', 'stop'].includes(method) || args.length !== ({ state: 0, speed: 1, valve: 2, script: 1, stop: 0 })[method]) throw failure('Unknown command.', 400);
    if (!s.entry) throw failure('Reconnect to your device before continuing.');
    return gate(s, s.entry, method, args);
  }
  function gate(s, entry, method, args) {
    const work = entry.tail.then(async () => {
      if (!s.active || entry.owner !== s || quitting) throw failure('Control ended. Reconnect and restart manually.');
      try { return await entry.device[method](...args); }
      catch (error) { revoke(s); throw error; }
    });
    entry.tail = work.catch(() => {});
    return work;
  }
  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/__vacumate/socket' || !originOK(req) || quitting) { socket.destroy(); return; }
    sockets.handleUpgrade(req, socket, head, ws => {
      const s = { ws, active: false, entry: null, alive: true, requests: 0 };
      const authTimer = setTimeout(() => ws.terminate(), 3000);
      ws.on('pong', () => { s.alive = true; });
      ws.on('error', () => {});
      ws.on('close', () => { clearTimeout(authTimer); detach(s); });
      ws.on('message', async raw => {
        let msg;
        try {
          msg = JSON.parse(raw.toString());
          if (!s.active) {
            if (msg.key !== key || quitting) { ws.terminate(); return; }
            clearTimeout(authTimer); clearTimeout(startup); clearTimeout(grace);
            s.active = true; sessions.add(s); send(s, { type: 'ready', protocol: 1 }); return;
          }
          if (!Number.isSafeInteger(msg.id) || !Array.isArray(msg.args) || msg.args.length > 2) throw failure('Invalid command.', 400);
          if (++s.requests > 32) { ws.terminate(); return; }
          try { const result = await invoke(s, msg.method, msg.args); send(s, { id: msg.id, result }); }
          finally { s.requests--; }
        } catch (error) { send(s, { id: msg?.id, error: error.status ? error.message.replace('Browser request', 'Device request') : 'Device request failed. Reconnect before restarting.', status: error.status || 502, retryAfter: error.retryAfter || 0 }); }
      });
      s.heartbeat = setInterval(() => {
        if (!s.alive) { ws.terminate(); return; }
        s.alive = false; ws.ping();
      }, pingMs);
      ws.on('close', () => clearInterval(s.heartbeat));
    });
  });
  async function shutdown() {
    if (quitting) return;
    quitting = true; clearTimeout(startup); clearTimeout(grace);
    for (const s of [...sessions]) { detach(s); s.ws.terminate(); }
    for (const ws of sockets.clients) ws.terminate();
    await Promise.allSettled([...cleanups]);
    sockets.close();
    server.close(() => exit?.());
    server.closeIdleConnections();
    // Bound clients that left an incomplete HTTP request open.
    server.closeAllConnections();
  }
  return { hostOK, shutdown, handle(req, res) {
    if (req.url !== '/__vacumate/session') return false;
    if (!hostOK(req) || req.method !== 'GET' || quitting) { res.writeHead(403).end(); return true; }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify({ protocol: 1, key })); return true;
  } };
}
