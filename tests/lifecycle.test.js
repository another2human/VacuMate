import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import WebSocket from 'ws';

const goBinary = '/tmp/vacumate-lifecycle-tests';
const built = spawnSync('go', ['test', '-c', '-o', goBinary, '.'], { env: { ...process.env, ...(process.env.GOMODCACHE ? { GOMODCACHE: process.env.GOMODCACHE } : {}), GOCACHE: process.env.GOCACHE || '/tmp/vacumate-go-cache' }, encoding: 'utf8' });
assert.equal(built.status, 0, built.stderr);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(fn, timeout = 4000) { const start = Date.now(); while (!fn()) { if (Date.now() - start > timeout) throw Error('Timed out waiting for condition'); await sleep(10); } }
async function harness(t, kind, { delaySpeed = 0, delayStop = 0, failStop = false } = {}) {
  const calls = [];
  const vendor = http.createServer(async (req, res) => {
    calls.push({ path: req.url, at: Date.now() });
    if (req.url.endsWith('/target-speed') && req.method === 'PUT') await sleep(delaySpeed);
    if (req.url.endsWith('/stop')) await sleep(delayStop);
    res.setHeader('Content-Type', 'application/json');
    if (failStop && req.url.endsWith('/stop')) return res.writeHead(502).end('{}');
    res.end(JSON.stringify(req.url.endsWith('/connected') ? { connected: true, deviceType: 'vacuglide', cluster: 'eu-central-1.autoblowapi.com' } : { operationalMode: 'TARGET_SPEED_PAUSED', targetSpeed: 0, strokePlusValve: true, strokeMinusValve: true }));
  });
  await new Promise(resolve => vendor.listen(0, '127.0.0.1', resolve));
  const env = { ...process.env, VACUMATE_TEST_PROCESS: '1', VACUMATE_TEST_VENDOR: `http://127.0.0.1:${vendor.address().port}` };
  const child = kind === 'Go' ? spawn(goBinary, ['-test.run=^TestLifecycleProcess$'], { env }) : spawn(process.execPath, ['tests/fixtures/lifecycle-server.mjs'], { env });
  let output = '', errors = '';
  child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { errors += data; });
  t.after(() => { child.kill(); for (const ws of clients) ws.terminate(); vendor.closeAllConnections(); vendor.close(); });
  const clients = [];
  await waitFor(() => output.match(/TEST_PORT (\d+)/) || child.exitCode !== null);
  assert.equal(child.exitCode, null, errors);
  const port = Number(output.match(/TEST_PORT (\d+)/)[1]);
  const host = kind === 'Go' ? 'localhost:4174' : `localhost:${port}`;
  function get(path = '/__vacumate/session', extra = {}) {
    return new Promise((resolve, reject) => {
      const req = http.get({ host: '127.0.0.1', port, path, headers: { Host: host, ...extra } }, res => { let data = ''; res.on('data', part => data += part); res.on('end', () => resolve({ status: res.statusCode, data })); }); req.on('error', reject);
    });
  }
  async function connect() {
    const info = JSON.parse((await get()).data);
    const ws = new WebSocket(`ws://127.0.0.1:${port}/__vacumate/socket`, { headers: { Host: host, Origin: `http://${host}` } }); clients.push(ws);
    await once(ws, 'open');
    const ready = once(ws, 'message'); ws.send(JSON.stringify({ key: info.key }));
    assert.equal(JSON.parse((await ready)[0]).type, 'ready');
    let id = 0; const pending = new Map();
    ws.on('message', raw => { const msg = JSON.parse(raw); const p = pending.get(msg.id); if (p) { pending.delete(msg.id); msg.error ? p.reject(Error(msg.error)) : p.resolve(msg.result); } });
    ws.on('close', () => { for (const p of pending.values()) p.reject(Error('closed')); pending.clear(); });
    return { ws, call(method, ...args) { return new Promise((resolve, reject) => { const serial = ++id; pending.set(serial, { resolve, reject }); ws.send(JSON.stringify({ id: serial, method, args })); }); } };
  }
  async function exited() { await waitFor(() => child.exitCode !== null, 5000); assert.equal(child.exitCode, 0, errors); }
  return { connect, get, calls, child, exited, port, host };
}

for (const kind of ['Node', 'Go']) {
  test(`${kind}: startup timeout exits the actual process and releases its port`, async t => {
    const h = await harness(t, kind); await h.exited();
    const probe = http.createServer(); await new Promise(resolve => probe.listen(h.port, '127.0.0.1', resolve)); await new Promise(resolve => probe.close(resolve));
  });
  test(`${kind}: multiple tabs, exclusive owner, idle close, refresh and manual restart`, async t => {
    const h = await harness(t, kind), owner = await h.connect(), idle = await h.connect();
    await owner.call('connect', 'test-token'); await owner.call('speed', 35);
    await assert.rejects(idle.call('connect', 'test-token'), /another UI|cleanup/);
    idle.ws.close(); await sleep(250); assert.equal(h.child.exitCode, null); assert.equal(h.calls.filter(c => c.path.endsWith('/stop')).length, 0);
    const remaining = await h.connect(); owner.ws.close();
    await waitFor(() => h.calls.some(c => c.path.endsWith('/stroke-minus')));
    assert.equal(h.child.exitCode, null);
    assert.deepEqual(h.calls.slice(-3).map(c => c.path), ['/vacuglide/target-speed/stop', '/vacuglide/valve/stroke-plus', '/vacuglide/valve/stroke-minus']);
    const count = h.calls.length; await sleep(200); assert.equal(h.calls.length, count);
    // New UI remains unconnected; it cannot silently inherit output.
    await assert.rejects(remaining.call('speed', 50), /Reconnect/);
    await remaining.call('connect', 'test-token'); await remaining.call('speed', 20);
    remaining.ws.close();
    const refreshed = await h.connect(); await sleep(250); assert.equal(h.child.exitCode, null);
    await assert.rejects(refreshed.call('speed', 70), /Reconnect/);
    refreshed.ws.close(); await h.exited();
  });
  test(`${kind}: waits for in-flight write, fences queued writes, finishes cleanup beyond grace`, async t => {
    const h = await harness(t, kind, { delaySpeed: 250, delayStop: 250 }), owner = await h.connect();
    await owner.call('connect', 'test-token');
    const admitted = owner.call('speed', 35).catch(() => {});
    await waitFor(() => h.calls.some(c => c.path.endsWith('/target-speed')));
    const queued = owner.call('speed', 90).catch(() => {});
    owner.ws.terminate();
    await sleep(200); assert.equal(h.child.exitCode, null);
    await h.exited(); await admitted; await queued;
    assert.equal(h.calls.filter(c => c.path.endsWith('/target-speed')).length, 1);
    assert.deepEqual(h.calls.slice(-3).map(c => c.path), ['/vacuglide/target-speed/stop', '/vacuglide/valve/stroke-plus', '/vacuglide/valve/stroke-minus']);
  });
  test(`${kind}: motor-stop failure still attempts both valves and exits`, async t => {
    const h = await harness(t, kind, { failStop: true }), owner = await h.connect();
    await owner.call('connect', 'test-token'); owner.ws.terminate(); await h.exited();
    assert.deepEqual(h.calls.slice(-3).map(c => c.path), ['/vacuglide/target-speed/stop', '/vacuglide/valve/stroke-plus', '/vacuglide/valve/stroke-minus']);
  });
  test(`${kind}: Host and Origin guards, authenticated sessions, no arbitrary proxy`, async t => {
    const h = await harness(t, kind); assert.equal((await h.get('/__vacumate/session', { Host: 'attacker.example' })).status, 403);
    const bad = new WebSocket(`ws://127.0.0.1:${h.port}/__vacumate/socket`, { headers: { Host: h.host, Origin: 'https://attacker.example' } });
    await once(bad, 'error'); bad.terminate();
    const unauthorized = new WebSocket(`ws://127.0.0.1:${h.port}/__vacumate/socket`, { headers: { Host: h.host, Origin: `http://${h.host}` } });
    await once(unauthorized, 'open'); const rejected = once(unauthorized, 'close'); unauthorized.send(JSON.stringify({ key: 'wrong-key' })); await rejected;
    const client = await h.connect();
    await assert.rejects(client.call('connect', 'bad code')); assert.equal(h.calls.length, 0);
    await client.call('connect', 'test-token');
    await assert.rejects(client.call('https://attacker.example', 50));
    client.ws.close(); await h.exited(); assert.ok(h.calls.every(c => c.path.startsWith('/vacuglide/')));
  });
}
