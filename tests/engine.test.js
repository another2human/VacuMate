import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { PlaybackEngine } from '../src/engine.js';
import { SimulatedDevice } from '../src/api.js';
import { generatePattern } from '../src/patterns.js';
async function setup() {
  let time = 0; const logs = [];
  const engine = new PlaybackEngine({ now: () => time, interval: 0, onLog: message => logs.push(message) });
  const device = new SimulatedDevice({ delay: 0 }); await engine.attach(device);
  engine.load(generatePattern({ duration: 4000, period: 1000 }));
  return { engine, device, logs, advance: delta => { time += delta; engine.tick(time); }, time: delta => { time += delta; } };
}
test('manual speed overrides only speed until explicitly returned', async () => {
  const { engine, advance } = await setup(); engine.start(); engine.setValue('speed', 72); advance(600);
  assert.equal(engine.desired.speed, 72); assert.equal(engine.owners.speed, 'manual');
  assert.equal(engine.owners.plus, 'pattern'); assert.equal(engine.desired.plus, true);
  engine.returnToPattern('speed'); assert.equal(engine.desired.speed, 72); advance(1000); assert.equal(engine.desired.speed, 55); await engine.stop();
});
test('both stop behaviors stop playback and preserve or open valves', async () => {
  const { engine, device } = await setup();
  engine.setValue('plus', false); engine.setValue('minus', true); await sleep(15);
  await engine.stop(false); assert.equal(device.data.strokeMinusValve, true); assert.equal(device.data.strokePlusValve, false);
  await engine.stop(true); assert.equal(device.data.targetSpeed, 0); assert.equal(device.data.strokePlusValve, true); assert.equal(device.data.strokeMinusValve, true); assert.equal(engine.playing, false);
});
test('connection loss clears queued work and reconnecting never resumes a pattern', async () => {
  const { engine, device } = await setup(); engine.start(); device.online = false;
  engine.connectionLost(Error('offline')); assert.equal(engine.playing, false); assert.equal(engine.queue.pending.length, 0);
  await sleep(15); await engine.attach(device);
  assert.equal(engine.connected, true); assert.equal(engine.playing, false); assert.equal(engine.position, 0); await engine.stop();
});
test('a long browser gap halts playback instead of jumping through missed changes', async () => {
  const { engine, advance, logs } = await setup(); engine.start(); advance(2000); await sleep(15);
  assert.equal(engine.playing, false); assert.ok(logs.some(m => m.includes('timing interrupted'))); await engine.stop();
});
test('rate and loop update playback position without changing stored pattern data', async () => {
  const { engine, advance } = await setup(); const original = JSON.stringify(engine.pattern);
  assert.equal(engine.loop, true); engine.rate = 4; engine.start(); advance(1000); assert.equal(engine.position, 0);
  assert.equal(engine.playing, true); assert.equal(JSON.stringify(engine.pattern), original); await engine.stop();
});
test('recording captures combined pattern playback and manual changes in a new take', async () => {
  const { engine, advance, time } = await setup(); engine.start(); engine.beginRecording();
  advance(600); engine.setValue('speed', 70); time(300); const take = engine.finishRecording();
  assert.equal(take.duration, 900); assert.ok(take.tracks.plus.some(p => p.value === true)); assert.equal(take.tracks.speed.at(-1).value, 70);
  assert.notEqual(take.id, engine.pattern.id); await engine.stop();
});
test('built-in script selection closes valves and manual speed leaves built-in mode', async () => {
  const { engine } = await setup(); await engine.playBuiltin(4); assert.equal(engine.builtin, 4);
  assert.equal(engine.desired.plus, false); engine.setValue('speed', 12); assert.equal(engine.builtin, null); await engine.stop();
});
test('a reported device fault leaves live controls disconnected', async () => {
  const { engine, device } = await setup(); device.data.operationalMode = 'ERROR_MOTOR_STUCK';
  await assert.rejects(engine.attach(device), /not ready/);
  assert.equal(engine.connected, false); assert.equal(engine.playing, false);
});

test('disabling the default loop stops at the pattern end', async () => {
  const { engine, advance } = await setup(); engine.loop = false; engine.rate = 4;
  engine.start(); advance(1000); await sleep(15);
  assert.equal(engine.playing, false); assert.equal(engine.position, 4000);
  assert.equal(engine.desired.speed, 0); await engine.stop();
});

test('momentary valves restore independent manual values without changing speed', async () => {
  const { engine } = await setup(); engine.setValue('speed', 37); engine.setValue('plus', true); engine.setValue('minus', false);
  const hold = engine.beginValveHold(false);
  assert.deepEqual(engine.desired, { speed: 37, plus: false, minus: false });
  engine.endValveHold(hold);
  assert.deepEqual(engine.desired, { speed: 37, plus: true, minus: false });
  assert.deepEqual(engine.owners, { speed: 'manual', plus: 'manual', minus: 'manual' }); await engine.stop();
});
test('releasing a momentary hold follows current pattern time and preserves a manual valve', async () => {
  const { engine, advance } = await setup(); engine.start(); engine.setValue('minus', true);
  const hold = engine.beginValveHold(false); advance(600);
  assert.equal(engine.desired.plus, false); assert.equal(engine.desired.minus, false);
  engine.endValveHold(hold);
  assert.equal(engine.desired.plus, true); assert.equal(engine.owners.plus, 'pattern');
  assert.equal(engine.desired.minus, true); assert.equal(engine.owners.minus, 'manual'); await engine.stop();
});
test('new valve edits during a hold supersede the saved state', async () => {
  const { engine } = await setup(); const hold = engine.beginValveHold(true);
  engine.setValue('plus', true); engine.endValveHold(hold);
  assert.equal(engine.desired.plus, true); assert.equal(engine.desired.minus, false); await engine.stop();
});
test('stop and connection loss invalidate a hold so a late release never restores motion', async () => {
  const { engine, device } = await setup(); const hold = engine.beginValveHold(true);
  await engine.stop(true); engine.endValveHold(hold);
  assert.equal(engine.desired.plus, true); assert.equal(engine.desired.minus, true);
  const second = engine.beginValveHold(false); engine.connectionLost(Error('offline'));
  await sleep(15); await engine.attach(device); const state = { ...engine.desired };
  engine.endValveHold(second); assert.deepEqual(engine.desired, state); assert.equal(engine.valveHold, null); await engine.stop();
});
test('overlapping presses cannot replace the original hold snapshot', async () => {
  const { engine } = await setup(); const hold = engine.beginValveHold(true);
  assert.equal(engine.beginValveHold(false), null); engine.endValveHold({}); assert.equal(engine.desired.plus, true);
  engine.endValveHold(hold); assert.equal(engine.desired.plus, false); assert.equal(engine.desired.minus, false); await engine.stop();
});

test('Quick set pauses script time and holds valves, then resumes from the frozen position', async () => {
  const { engine, advance } = await setup(); engine.start();
  engine.toggleQuickSet(11); advance(600);
  assert.equal(engine.quickSetSpeed, 11); assert.equal(engine.desired.speed, 11);
  assert.equal(engine.position, 0); assert.equal(engine.playing, true);
  assert.equal(engine.owners.plus, 'pattern'); assert.equal(engine.desired.plus, false);
  engine.updateQuickSet(18); assert.equal(engine.desired.speed, 18);
  engine.toggleQuickSet();
  assert.equal(engine.quickSetSpeed, null); assert.equal(engine.owners.speed, 'pattern');
  assert.equal(engine.desired.speed, 18); assert.equal(engine.position, 0);
  advance(1000); assert.equal(engine.desired.speed, 20);
  await engine.stop();
});
test('Quick set clears on manual motor takeover, return to script, restart, Stop and connection loss', async () => {
  const { engine } = await setup(); engine.start();
  engine.toggleQuickSet(11); engine.setValue('speed', 32);
  assert.equal(engine.quickSetSpeed, null); assert.equal(engine.desired.speed, 32);
  engine.toggleQuickSet(11); engine.returnToPattern('speed'); assert.equal(engine.quickSetSpeed, null);
  engine.toggleQuickSet(11); engine.start(500); assert.equal(engine.quickSetSpeed, null);
  engine.toggleQuickSet(11); await engine.stop(); assert.equal(engine.quickSetSpeed, null); assert.equal(engine.desired.speed, 0);
  engine.start(); engine.toggleQuickSet(11); engine.connectionLost(Error('test loss')); assert.equal(engine.quickSetSpeed, null);
});
test('Quick set is inactive without a running script and validates percentages without changing speed', async () => {
  const { engine } = await setup(); engine.toggleQuickSet(11);
  assert.equal(engine.quickSetSpeed, null); assert.equal(engine.desired.speed, 0);
  engine.start();
  for (const invalid of [-1, 101, NaN, 1.5]) assert.throws(() => engine.toggleQuickSet(invalid), /whole percentage/);
  assert.equal(engine.quickSetSpeed, null);
  engine.toggleQuickSet(0); assert.equal(engine.desired.speed, 0);
  engine.toggleQuickSet(); engine.toggleQuickSet(100); assert.equal(engine.desired.speed, 100);
  await engine.stop();
});
test('momentary valve release preserves a latched Quick set speed', async () => {
  const { engine } = await setup(); engine.start(); engine.toggleQuickSet(11);
  const hold = engine.beginValveHold(true); engine.endValveHold(hold);
  assert.equal(engine.quickSetSpeed, 11); assert.equal(engine.desired.speed, 11);
  await engine.stop();
});

test('individual holds can overlap and release only their own valve while Quick set remains exact', async () => {
 const {engine,advance}=await setup();engine.start();engine.toggleQuickSet(11);
 const previousMinus=engine.desired.minus; const plus=engine.beginValveHold(true,['plus']);assert.equal(engine.desired.minus,previousMinus);
 const minus=engine.beginValveHold(true,['minus']);advance(600);
 assert.equal(engine.desired.plus,true);assert.equal(engine.desired.minus,true);assert.equal(engine.desired.speed,11);
 engine.endValveHold(plus);assert.equal(engine.owners.plus,'pattern');assert.equal(engine.owners.minus,'manual');assert.equal(engine.desired.minus,true);
 engine.endValveHold(minus);assert.equal(engine.owners.minus,'pattern');assert.equal(engine.desired.speed,11);await engine.stop();
});
test('manual takeover, Stop and disconnect invalidate independent holds and late releases', async () => {
 const {engine}=await setup();engine.setValue('speed',28);
 const plus=engine.beginValveHold(true,['plus']),minus=engine.beginValveHold(true,['minus']);
 engine.setValue('plus',false);engine.endValveHold(plus);assert.equal(engine.desired.plus,false);assert.equal(engine.desired.minus,true);
 await engine.stop();engine.endValveHold(minus);assert.equal(engine.desired.speed,0);assert.equal(engine.valveHolds.size,0);
 const late=engine.beginValveHold(true,['plus']);engine.connectionLost(Error('test'));engine.endValveHold(late);assert.equal(engine.valveHolds.size,0);
});

test('same-valve holds share the original snapshot until the final release', async () => {
  const { engine, advance } = await setup(); engine.start();
  const first = engine.beginValveHold(true, ['plus']);
  const second = engine.beginValveHold(true, ['plus']); assert.ok(second);
  engine.endValveHold(first); assert.equal(engine.desired.plus, true); assert.equal(engine.owners.plus, 'manual');
  advance(600); engine.tick(); engine.endValveHold(second); assert.equal(engine.owners.plus, 'pattern');
  await engine.stop();
});
test('manual valve changes invalidate every overlapping hold token', async () => {
  const { engine } = await setup();
  const first = engine.beginValveHold(true, ['plus']), second = engine.beginValveHold(true, ['plus']);
  engine.setValue('plus', false); engine.endValveHold(first); engine.endValveHold(second);
  assert.equal(engine.desired.plus, false); assert.equal(engine.valveHolds.size, 0); await engine.stop();
});
test('two Quick sets switch directly with equal-speed identity, paused time and held valves', async () => {
 const {engine,advance}=await setup();engine.start();advance(300);engine.selectQuickSet(1,11);const at=engine.position, valves=[engine.desired.plus,engine.desired.minus];
 advance(1000);engine.selectQuickSet(2,25);assert.equal(engine.quickSetSlot,2);assert.equal(engine.desired.speed,25);advance(500);assert.equal(engine.position,at);assert.deepEqual([engine.desired.plus,engine.desired.minus],valves);
 engine.selectQuickSet(1,25);assert.equal(engine.quickSetSlot,1);assert.equal(engine.quickSetSpeed,25);
 engine.selectQuickSet(1,undefined);assert.equal(engine.quickSetSlot,null);assert.equal(engine.quickSetSpeed,null);advance(200);assert.equal(engine.position,at+200);await engine.stop();
});
test('manual takeover and Stop clear the second Quick set identity',async()=>{
 const {engine}=await setup();engine.start();engine.selectQuickSet(2,25);engine.setValue('speed',30);assert.equal(engine.quickSetSlot,null);
 engine.selectQuickSet(2,25);await engine.stop();assert.equal(engine.quickSetSlot,null);
});

test('Release upgrades a pending Stop and repeated requests wait for both valves', async () => {
  const { engine, device, logs } = await setup();
  const calls = []; let finishStop;
  device.stop = () => { calls.push('stop'); return new Promise(resolve => { finishStop = () => resolve({ ...device.data, targetSpeed: 0 }); }); };
  device.valve = async (track, open) => {
    calls.push([track, open]); device.data[track === 'plus' ? 'strokePlusValve' : 'strokeMinusValve'] = open;
    return { ...device.data, targetSpeed: 0 };
  };
  const stopping = engine.stop(false, { plus: false, minus: false });
  await new Promise(resolve => setImmediate(resolve));
  let released = false;
  const release = engine.stop(true).then(() => { released = true; });
  const repeated = engine.stop(true);
  assert.equal(released, false);
  assert.equal(engine.pendingValve('plus').value, true);
  assert.equal(engine.pendingValve('minus').value, true);
  finishStop();
  await Promise.all([stopping, release, repeated]);
  assert.deepEqual(calls, ['stop', ['plus', true], ['minus', true]]);
  assert.equal(engine.stopping, false);
  assert.equal(engine.pendingValve('plus'), null);
  assert.equal(engine.pendingValve('minus'), null);
  assert.deepEqual(engine.desired, { speed: 0, plus: true, minus: true });
  assert.match(logs.at(-1), /both valve-open commands acknowledged/);
});

test('live speed buttons accumulate requested changes, respect limits and leave script valves alone', async () => {
  const { engine } = await setup();
  engine.speedLimit = 37;
  engine.start();
  const start = engine.desired.speed;
  engine.adjustSpeed(1);
  engine.adjustSpeed(5);
  assert.equal(engine.desired.speed, Math.min(start + 6, 37));
  assert.deepEqual(engine.owners, { speed:'manual', plus:'pattern', minus:'pattern' });
  engine.setValue('speed', 36);
  engine.adjustSpeed(5);
  assert.equal(engine.desired.speed, 37);
  engine.adjustSpeed(-1);
  assert.equal(engine.desired.speed, 36);
  engine.setValue('speed', 3);
  engine.adjustSpeed(-5);
  assert.equal(engine.desired.speed, 0);
  await engine.stop();
});

test('speed buttons ignore setup, pending release and disconnection', async () => {
  const { engine } = await setup();
  engine.knobSetup = true;
  engine.adjustSpeed(5);
  assert.equal(engine.desired.speed, 0);
  engine.knobSetup = false;
  engine.adjustSpeed(1);
  assert.equal(engine.desired.speed, 1);
  const pending = engine.stop(true);
  engine.adjustSpeed(5);
  await pending;
  assert.equal(engine.desired.speed, 0);
  engine.connectionLost(Error('offline'));
  engine.adjustSpeed(5);
  assert.equal(engine.desired.speed, 0);
});
