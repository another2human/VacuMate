import test from 'node:test';
import assert from 'node:assert/strict';
import { PlaybackEngine, offsetSpeed, compatibleLiveEdit } from '../src/engine.js';
import { SimulatedDevice } from '../src/api.js';
const script = () => ({ version: 1, id: 'live-test', name: 'Test', duration: 4000, interpolation: 'step', tracks: {
  speed: [{ at: 0, value: 40 }, { at: 2000, value: 0 }, { at: 3000, value: 30 }],
  plus: [{ at: 0, value: false }], minus: [{ at: 0, value: false }]
} });
async function setup() {
  let time = 0;
  const engine = new PlaybackEngine({ now: () => time, interval: 0 });
  await engine.attach(new SimulatedDevice({ delay: 0 })); engine.load(script()); engine.start();
  return { engine, advance: delta => { time += delta; engine.tick(time); } };
}
test('offset is additive, bounded and preserves intentional zero', () => {
  assert.equal(offsetSpeed(40, 15), 55); assert.equal(offsetSpeed(90, 50), 100);
  assert.equal(offsetSpeed(20, -50), 0); assert.equal(offsetSpeed(0, 50), 0);
});
test('live replacement preserves clock, loop, owners, recording and held valves', async () => {
  const { engine, advance } = await setup(); advance(500); engine.beginRecording();
  engine.toggleQuickSet(11); const hold = engine.beginValveHold(true);
  const recording = engine.recording, lastTick = engine.lastTick, generation = engine.generation;
  const next = script(); next.tracks.speed[0].value = 80; next.tracks.plus[0].value = true;
  engine.updatePattern(next); next.tracks.speed[0].value = 2;
  assert.equal(engine.position, 500); assert.equal(engine.lastTick, lastTick); assert.equal(engine.generation, generation);
  assert.equal(engine.loop, true); assert.equal(engine.recording, recording); assert.equal(engine.valveHold, hold);
  assert.equal(engine.quickSetSpeed, 11); assert.equal(engine.desired.speed, 11); assert.equal(engine.pattern.tracks.speed[0].value, 80);
  engine.endValveHold(hold); await engine.stop();
});
test('invalid updates are atomic and incompatible script or duration is rejected', async () => {
  const { engine, advance } = await setup(); advance(500); const before = structuredClone(engine.pattern);
  for (const change of [p => p.duration++, p => p.id = 'other', p => p.tracks.speed[0].value = 101]) {
    const next = script(); change(next); assert.throws(() => engine.updatePattern(next));
    assert.deepEqual(engine.pattern, before); assert.equal(engine.position, 500); assert.equal(engine.playing, true);
  }
  assert.equal(compatibleLiveEdit(before, { ...before, duration: 99 }), false); await engine.stop();
});
test('repeated live changes retain blend deadline, follow the moving curve and stay bounded', async () => {
  const { engine, advance } = await setup();
  const next = script(); next.interpolation = 'linear'; next.tracks.speed = [{ at: 0, value: 80 }, { at: 4000, value: 100 }];
  engine.updatePattern(next); assert.equal(engine.desired.speed, 40);
  advance(500); assert.equal(engine.desired.speed, 61);
  engine.setLevelOffset(10); assert.equal(engine.speedBlend.end, 1000);
  advance(500); assert.equal(engine.desired.speed, 95); assert.equal(engine.speedBlend, null);
  advance(500); assert.equal(engine.desired.speed, 98); await engine.stop();
});
test('future-only edits do not blend the speed at the playhead', async () => {
  const { engine } = await setup(); const next = script(); next.tracks.speed[2].value = 80;
  engine.updatePattern(next); assert.equal(engine.speedBlend, null); assert.equal(engine.desired.speed, 40); await engine.stop();
});
test('zero bypasses an unfinished blend and leaving zero applies offset', async () => {
  const { engine, advance } = await setup(); advance(1000); advance(500);
  engine.setLevelOffset(50); advance(500); assert.equal(engine.desired.speed, 0); assert.equal(engine.speedBlend, null);
  advance(1000); assert.equal(engine.desired.speed, 80); await engine.stop();
});
test('offset persists across stop and same-script save/load, resets for another script', async () => {
  const { engine } = await setup(); engine.setLevelOffset(15); await engine.stop(); assert.equal(engine.desired.speed, 0);
  engine.load(script()); assert.equal(engine.levelOffset, 15); engine.start(); assert.equal(engine.desired.speed, 55);
  await engine.stop(); engine.load({ ...script(), id: 'new' }); assert.equal(engine.levelOffset, 0);
  for (const value of [-51, 51, NaN, Infinity]) assert.throws(() => engine.setLevelOffset(value));
});
test('manual and Quick set overrides remain exact; Return blends into latest edited script', async () => {
  const { engine, advance } = await setup(); engine.setValue('speed', 12); engine.setLevelOffset(20);
  const next = script(); next.tracks.speed[0].value = 60; engine.updatePattern(next);
  assert.equal(engine.desired.speed, 12); engine.returnToPattern('speed'); assert.equal(engine.desired.speed, 12);
  advance(1000); assert.equal(engine.desired.speed, 80);
  engine.toggleQuickSet(11); engine.setLevelOffset(30); assert.equal(engine.desired.speed, 11);
  engine.toggleQuickSet(); assert.equal(engine.desired.speed, 11); advance(500); assert.equal(engine.desired.speed, 51);
  engine.setValue('speed', 7); assert.equal(engine.speedBlend, null); assert.equal(engine.desired.speed, 7); await engine.stop();
});
test('recording captures effective offset and blend requests without rewriting earlier take history', async () => {
  const { engine, advance } = await setup(); engine.beginRecording(); engine.setLevelOffset(20); advance(500);
  const earlier = structuredClone(engine.recording.tracks.speed); assert.equal(earlier.at(-1).value, 50);
  const next = script(); next.tracks.speed[0].value = 20; engine.updatePattern(next); advance(500);
  assert.equal(engine.desired.speed, 40);
  assert.deepEqual(engine.recording.tracks.speed.slice(0, earlier.length), earlier);
  const take = engine.finishRecording(); assert.equal(take.interpolation, 'step'); assert.equal(take.tracks.speed.at(-1).value, 40);
  assert.equal(engine.pattern.tracks.speed[0].value, 20); assert.equal(engine.pattern.levelOffset, undefined); await engine.stop();
});
test('disconnection clears blends and requires explicit restart', async () => {
  const { engine } = await setup(); engine.setLevelOffset(20); engine.connectionLost(Error('offline'));
  assert.equal(engine.speedBlend, null); assert.equal(engine.playing, false);
});

test('single-pass endpoint valve restoration completes after Stop without taking over manual valves', async () => {
 const {engine,advance}=await setup();
 await engine.stop();
 const p=script();p.tracks.plus=[{at:0,value:true},{at:4000,value:false}];p.tracks.minus=[{at:0,value:true},{at:4000,value:false}];
 engine.load(p);engine.loop=false;engine.start();engine.setValue('minus',true);engine.beginRecording();
 await new Promise(resolve=>setTimeout(resolve,20));
 advance(1000);advance(1000);advance(1000);advance(1000);
 await new Promise(resolve=>setTimeout(resolve,30));
 assert.equal(engine.playing,false);assert.equal(engine.desired.speed,0);
 assert.equal(engine.desired.plus,false);assert.equal(engine.desired.minus,true);
 assert.equal(engine.device.data.strokePlusValve,false);assert.equal(engine.device.data.strokeMinusValve,true);
 assert.equal(engine.recorded.tracks.plus.at(-1).value,false);
});
