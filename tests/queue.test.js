import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { CommandQueue } from '../src/queue.js';
test('Stop discards pending movement, runs after the in-flight command, and bypasses pacing', async () => {
  const calls = []; let finish;
  const queue = new CommandQueue({ interval: 10000 });
  const first = queue.enqueue('speed', () => new Promise(resolve => { calls.push('speed'); finish = resolve; }));
  await sleep(0);
  const stale = queue.enqueue('plus', () => calls.push('stale-valve'));
  const stop = queue.enqueue('STOP', () => calls.push('STOP'), true);
  assert.deepEqual(await stale, { skipped: true }); finish(); await first; await stop;
  assert.deepEqual(calls, ['speed', 'STOP']);
});
test('coalescing keeps the newest queued value per parameter', async () => {
  let finish; const calls = []; const queue = new CommandQueue({ interval: 0 });
  const active = queue.enqueue('active', () => new Promise(resolve => { finish = resolve; })); await sleep(0);
  const obsolete = queue.enqueue('speed', () => calls.push(10));
  const newest = queue.enqueue('speed', () => calls.push(80));
  assert.deepEqual(await obsolete, { skipped: true }); finish(); await active; await newest; assert.deepEqual(calls, [80]);
});
test('an in-flight failure does not discard an explicitly queued Stop', async () => {
  let fail; const calls = []; const queue = new CommandQueue({ interval: 0 });
  const active = queue.enqueue('active', () => new Promise((resolve, reject) => { fail = reject; })).catch(() => {}); await sleep(0);
  const stop = queue.enqueue('STOP', () => calls.push('STOP'), true); fail(Error('offline')); await active; await stop;
  assert.deepEqual(calls, ['STOP']); assert.equal(queue.closed, true);
  assert.deepEqual(await queue.enqueue('speed', () => calls.push('unwanted')), { skipped: true });
});
