import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { CommandHistory } from '../src/command-history.js';
import { PlaybackEngine } from '../src/engine.js';
import { SimulatedDevice } from '../src/api.js';
import { generatePattern } from '../src/patterns.js';

test('history keeps reported values, timing and no other device fields', () => {
  const history = new CommandHistory();
  const request = history.request('speed', 35, 'Script', 120, 10);
  request.sent(28);
  assert.equal(history.entries[0].status, 'Sent');
  request.reply({targetSpeed:30, privateName:'secret'}, 12);
  const [row] = history.entries;
  assert.equal(row.queueMs, 18);
  assert.equal(row.responseMs, 12);
  assert.equal(row.reported, 30);
  assert.equal(row.status, 'Different');
  assert.ok(!JSON.stringify(row).includes('secret'));
  history.request('minus', false, 'Manual', null, 0).reply({}, 10);
  assert.equal(history.entries.at(-1).status, 'Unknown');
  history.request('minus', false, 'Manual', null, 0).reply({strokeMinusValve:false}, 10);
  assert.equal(history.entries.at(-1).status, 'Matched');
});

test('history is bounded and late replies cannot restore cleared entries', () => {
  const history = new CommandHistory();
  for (let i=0; i<201; i++) history.request('speed', 1, 'Script', i, i);
  assert.equal(history.entries.length, 200);
  assert.equal(history.entries[0].position, 1);
  const pending = history.request('plus', true, 'Manual', null, 220);
  history.clear();
  pending.reply({strokePlusValve:true}, 10);
  assert.deepEqual(history.entries, []);
});

test('rapid updates distinguish actual replies from coalesced requests and reset on attach', async () => {
  const engine = new PlaybackEngine({interval:0});
  await engine.attach(new SimulatedDevice({delay:0}));
  engine.setValue('speed', 10);
  await Promise.resolve(); // Let the first command dispatch before replacing the second.
  engine.setValue('speed', 20);
  engine.setValue('speed', 30);
  while (engine.queue.busy) await sleep(2);
  assert.deepEqual(engine.history.entries.map(r=>r.status), ['Matched','Skipped','Matched']);
  assert.equal(engine.history.entries[1].queueMs, undefined);
  assert.equal(engine.history.entries[2].reported, 30);
  await engine.stop();
  await sleep(0);
  await engine.attach(new SimulatedDevice({delay:0}));
  assert.equal(engine.history.entries.length, 0);
});

test('Stop cancels queued playback requests and rejected commands record no sensitive details', async () => {
  const engine = new PlaybackEngine({interval:500});
  const device = new SimulatedDevice({delay:0});
  await engine.attach(device);
  engine.load(generatePattern());
  engine.start();
  await engine.stop();
  await sleep(0);
  assert.ok(engine.history.entries.every(r=>r.source === 'Script' && r.status === 'Skipped'));
  device.speed = async () => { throw Error('private-error'); };
  engine.queue.interval = 0;
  engine.setValue('speed', 15);
  while (engine.queue.busy) await sleep(2);
  assert.equal(engine.history.entries.at(-1).status,'Failed');
  assert.equal(engine.connected,false);
  assert.ok(!JSON.stringify(engine.history.entries).includes('private-error'));
});
