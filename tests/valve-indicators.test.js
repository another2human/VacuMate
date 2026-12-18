import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { PlaybackEngine } from '../src/engine.js';
import { SimulatedDevice } from '../src/api.js';
import { valveIndicator } from '../src/valve-indicators.js';

async function setup() {
  const engine = new PlaybackEngine({ interval: 0 });
  const device = new SimulatedDevice({ delay: 0 });
  await engine.attach(device);
  const calls = [];
  device.valve = (track, value) => new Promise(resolve => calls.push({ track, value, ack() {
    device.data[track === 'plus' ? 'strokePlusValve' : 'strokeMinusValve'] = value;
    resolve({ ...device.data });
  } }));
  return { engine, device, calls };
}
async function waitFor(predicate) {
  for (let i = 0; i < 100; i++) { if (predicate()) return; await sleep(2); }
  assert.fail('Timed out waiting for queued command');
}

test('pending retains the reported fill and an older reply cannot clear its replacement', async () => {
  const { engine, calls } = await setup();
  engine.setValue('plus', true); await waitFor(() => calls.length === 1);
  assert.deepEqual(valveIndicator(engine, 'plus'), { state: 'closed', pending: true, label: 'Valve +: reported closed; pending open' });
  engine.setValue('plus', false);
  calls[0].ack(); await waitFor(() => calls.length === 2);
  assert.deepEqual(valveIndicator(engine, 'plus'), { state: 'open', pending: true, label: 'Valve +: reported open; pending closed' });
  calls[1].ack(); await waitFor(() => !engine.pendingValve('plus'));
  assert.equal(valveIndicator(engine, 'plus').state, 'closed');
});

test('coalescing and cancellation remove queued requests while retaining an in-flight one', async () => {
  const { engine, calls } = await setup();
  engine.setValue('plus', true); await waitFor(() => calls.length === 1);
  engine.setValue('minus', true, false); engine.setValue('minus', false, false);
  await sleep(0);
  assert.equal(engine.valveRequests.minus.size, 1);
  engine.resetControl('minus'); await sleep(0);
  assert.equal(engine.pendingValve('minus'), null);
  assert.equal(engine.pendingValve('plus').value, true);
  calls[0].ack(); await waitFor(() => !engine.queue.busy);
  assert.equal(calls.length, 1);
});

test('Stop & open reports each valve separately as its command is acknowledged', async () => {
  const { engine, calls } = await setup();
  const stopping = engine.stop(true);
  assert.equal(valveIndicator(engine, 'plus').pending, true);
  assert.equal(valveIndicator(engine, 'minus').pending, true);
  await waitFor(() => calls.length === 1);
  assert.equal(calls[0].track, 'plus'); calls[0].ack();
  await waitFor(() => calls.length === 2);
  assert.equal(valveIndicator(engine, 'plus').state, 'open');
  assert.equal(valveIndicator(engine, 'plus').pending, false);
  assert.equal(valveIndicator(engine, 'minus').state, 'closed');
  assert.equal(valveIndicator(engine, 'minus').pending, true);
  calls[1].ack(); await stopping;
  assert.equal(valveIndicator(engine, 'minus').pending, false);
  assert.equal(valveIndicator(engine, 'minus').state, 'open');
});

test('missing, malformed and disconnected reports are unknown; external changes are not pending', async () => {
  const { engine, device, calls } = await setup();
  engine.acceptState({ operationalMode: 'MANUAL', strokePlusValve: 1 });
  assert.equal(valveIndicator(engine, 'plus').state, 'unknown');
  assert.equal(valveIndicator(engine, 'minus').state, 'unknown');
  engine.acceptState({ ...device.data, strokePlusValve: true });
  assert.equal(engine.desired.plus, false);
  assert.equal(valveIndicator(engine, 'plus').state, 'open');
  assert.equal(valveIndicator(engine, 'plus').pending, false);
  engine.setValue('minus', true); await waitFor(() => calls.length === 1);
  engine.connectionLost(Error('Disconnected'));
  assert.equal(valveIndicator(engine, 'plus').state, 'unknown');
  assert.equal(valveIndicator(engine, 'minus').pending, false);
  calls[0].ack(); await waitFor(() => !engine.queue.busy);
  await engine.attach(device);
  assert.equal(valveIndicator(engine, 'minus').state, 'open');
  assert.equal(valveIndicator(engine, 'minus').pending, false);
});

test('Stop keep valves cancels queued targets without inventing an open request', async () => {
  const { engine, calls } = await setup();
  engine.setValue('plus', true); await waitFor(() => calls.length === 1);
  engine.setValue('minus', true);
  const stopping = engine.stop(false);
  assert.equal(valveIndicator(engine, 'plus').pending, false);
  assert.equal(valveIndicator(engine, 'minus').pending, false);
  calls[0].ack(); await stopping;
  assert.equal(valveIndicator(engine, 'plus').state, 'open');
  assert.equal(valveIndicator(engine, 'minus').state, 'closed');
  assert.equal(calls.length, 1);
});

test('hold and release track their own valve targets through acknowledgements', async () => {
  const { engine, calls } = await setup();
  const hold = engine.beginValveHold(true, ['plus']);
  await waitFor(() => calls.length === 1);
  assert.equal(engine.pendingValve('plus').value, true);
  assert.equal(engine.pendingValve('minus'), null);
  calls[0].ack(); await waitFor(() => !engine.pendingValve('plus'));
  engine.endValveHold(hold);
  await waitFor(() => calls.length === 2);
  assert.equal(engine.pendingValve('plus').value, false);
  assert.equal(valveIndicator(engine, 'plus').state, 'open');
  calls[1].ack(); await waitFor(() => !engine.pendingValve('plus'));
  assert.equal(valveIndicator(engine, 'plus').state, 'closed');
});

test('failed valve command clears pending and makes the last report unknown', async () => {
  const { engine, device } = await setup();
  device.valve = async () => { throw Error('Connection interrupted'); };
  engine.setValue('plus', true);
  await waitFor(() => !engine.connected);
  assert.equal(valveIndicator(engine, 'plus').state, 'unknown');
  assert.equal(engine.pendingValve('plus'), null);
});
