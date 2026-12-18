import test from 'node:test';
import assert from 'node:assert/strict';
import { LiveDevice } from '../src/api.js';
const state = { targetSpeed: 0, strokePlusValve: false, strokeMinusValve: false, operationalMode: 'TARGET_SPEED_PAUSED' };
test('fetch is invoked with the browser global receiver, not the device instance', async () => {
  const api = new LiveDevice('test-token', { fetchFn: async function (url) {
    assert.equal(this, globalThis, 'Native browser fetch throws Illegal invocation for the wrong receiver');
    return Response.json(url.endsWith('/connected') ? { connected: true, cluster: 'eu-central-1.autoblowapi.com', deviceType: 'vacuglide' } : state);
  } });
  await api.connect(); await api.state();
});
test('discovery routes commands to the returned allowlisted cluster and does not send movement', async () => {
  const calls = [];
  const api = new LiveDevice('test-token', { fetchFn: async (url, options) => {
    calls.push({ url, options });
    return Response.json(url.endsWith('/connected') ? { connected: true, cluster: 'eu-central-1.autoblowapi.com', deviceType: 'vacuglide' } : state);
  } });
  await api.connect(); assert.equal(calls.length, 2); assert.ok(calls.every(c => c.options.method === 'GET'));
  await api.speed(22); await api.valve('plus', true); await api.script(29); await api.stop();
  assert.equal(calls[2].url, 'https://eu-central-1.autoblowapi.com/vacuglide/target-speed');
  assert.equal(calls[2].options.body, '{"targetSpeed":22}');
  assert.equal(calls[3].options.body, '{"valveState":true}');
  assert.equal(calls[4].options.body, '{"localScriptIndex":29}');
  assert.equal(calls[5].options.body, undefined);
  assert.equal(calls[5].options.headers['Content-Type'], undefined);
  assert.equal(calls[5].options.headers['x-device-token'], 'test-token');
  api.forget(); assert.equal(api.token, '');
});
test('discovery rejects a foreign cluster before sending the token to it', async () => {
  let count = 0;
  const api = new LiveDevice('test-token', { fetchFn: async () => { count++; return Response.json({ connected: true, cluster: 'attacker.example', deviceType: 'vacuglide' }); } });
  await assert.rejects(api.connect(), /unsupported cluster/); assert.equal(count, 1);
});
test('429 preserves retry cooldown and does not retry commands', async () => {
  let count = 0;
  const api = new LiveDevice('test-token', { fetchFn: async () => { count++; return new Response('', { status: 429, headers: { 'Retry-After': '8' } }); } });
  await assert.rejects(api.connect(), e => e.status === 429 && e.retryAfter === 8000); assert.equal(count, 1);
});
test('offline and network errors do not claim a known device state', async () => {
  const api = new LiveDevice('test-token', { fetchFn: async () => Response.json({ connected: false }) });
  await assert.rejects(api.connect(), /offline/);
  const failed = new LiveDevice('test-token', { fetchFn: async () => { throw Error('network'); } });
  await assert.rejects(failed.connect(), /Browser request failed during device discovery/);
});
test('network failures report discovery stage without exposing a device token', async () => {
  const metrics = [], token = 'private-test-token';
  const api = new LiveDevice(token, { onMetric: metric => metrics.push(metric), fetchFn: async () => { throw new TypeError(`Rejected ${token}`); } });
  await assert.rejects(api.connect(), error => error.message.includes('device discovery') && !error.message.includes(token));
  assert.equal(metrics[0].failure, 'browser-network'); assert.equal(metrics[0].status, 0);
});
test('missing or whitespace-containing tokens fail with guidance before any request', async () => {
  let count = 0;
  for (const token of ['', 'token with spaces', 'token\nline']) {
    const api = new LiveDevice(token, { fetchFn: async () => { count++; return Response.json({}); } });
    await assert.rejects(api.connect(), /without spaces/);
  }
  assert.equal(count, 0);
});
