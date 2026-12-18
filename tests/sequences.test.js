import test from 'node:test';
import assert from 'node:assert/strict';
import { createSequence, patternClip, validateSequence, sequenceValueAt, locateClip, parseSequences, readSequences, writeSequences } from '../src/sequences.js';
import { createStepPattern } from '../src/sequencer.js';
import { editValveEvent, valveTimes } from '../src/valve-editor.js';
import { PlaybackEngine } from '../src/engine.js';
import { SimulatedDevice } from '../src/api.js';
const pattern = () => createStepPattern({ duration: 12000 });
const pause = duration => ({ type: 'pause', duration });
const seq = clips => validateSequence({ kind: 'vacuglide-sequence', version: 1, name: 'Study', clips });
const memory = () => ({ value: null, getItem() { return this.value; }, setItem(k, v) { this.value = v; } });

test('long repeated clips stay compact and have no 30-minute or one-hour ceiling', () => {
  const s = seq([patternClip(pattern(), 7_200_000)]);
  assert.equal(s.duration, 7_200_000); assert.equal(s.clips[0].pattern.tracks.speed.length, 8);
  assert.equal(sequenceValueAt(s, 'speed', 7_199_999), 20);
  assert.ok(JSON.stringify(s).length < 3000);
});
test('half-open joins, repeat boundaries, and a partial final repeat resolve correctly', () => {
  const s = seq([patternClip(pattern(), 50000), pause(10000), patternClip(pattern())]);
  assert.equal(sequenceValueAt(s, 'speed', 12000), 20);
  assert.equal(sequenceValueAt(s, 'speed', 49999), 35);
  assert.equal(locateClip(s, 50000).clip.type, 'pause');
  assert.equal(sequenceValueAt(s, 'speed', 50000), 0);
  assert.equal(sequenceValueAt(s, 'minus', 50000), true);
  assert.equal(sequenceValueAt(s, 'speed', 60000), 20);
});
test('pause inheritance uses the final effective sample rather than a new cycle', () => {
  const s = seq([patternClip(pattern()), pause(1000), pause(1000)]);
  assert.equal(sequenceValueAt(s, 'plus', 12000), true);
  assert.equal(sequenceValueAt(s, 'minus', 13500), false);
});
test('initial pauses use supplied baseline and later pauses resolve preceding state when seeking', () => {
  const s = seq([pause(1000), patternClip(pattern()), pause(1000)]);
  assert.equal(sequenceValueAt(s, 'plus', 500, { plus: true }), true);
  assert.equal(sequenceValueAt(s, 'plus', 13500, { plus: false }), true);
});
test('placed patterns are independent and library originals remain unchanged', () => {
  const p = pattern(), a = patternClip(p), b = patternClip(p); a.pattern.tracks.speed[0].value = 99;
  assert.equal(p.tracks.speed[0].value, 20); assert.equal(b.pattern.tracks.speed[0].value, 20);
});
test('sequence persistence and export/import retain partial durations and strip unknown properties', () => {
  const s = seq([patternClip(pattern(), 50000), pause(3000)]), storage = memory();
  writeSequences([s], storage); assert.deepEqual(readSequences(storage), [s]);
  const [copy] = parseSequences(JSON.stringify({ kind: 'vacuglide-sequence-library', version: 1, sequences: [{ ...s, token: 'discard' }] }));
  assert.notEqual(copy.id, s.id); assert.equal(copy.token, undefined); assert.equal(copy.clips[0].duration, 50000);
});
test('invalid sequence values and failed storage writes are reported', () => {
  for (const duration of [0, -1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => seq([pause(duration)]));
  assert.equal(validateSequence({ ...createSequence(pattern()), clips: [] }).duration, 0);
  assert.throws(() => parseSequences('{"version":1,"name":"old pattern"}'));
  assert.throws(() => writeSequences([createSequence(pattern())], { setItem() { throw Error('quota'); } }), /quota/);
});
test('combined valve edits retain unrelated timing and separate edits leave the other valve untouched', () => {
  const p = pattern(); p.tracks.minus.splice(1, 0, { at: 800, value: false }); delete p.sequencer;
  const combined = editValveEvent(p, ['plus', 'minus'], 1500, 1700, { plus: true, minus: false });
  assert.ok(valveTimes(combined, ['plus', 'minus']).includes(800));
  assert.equal(sequenceValueAt(seq([patternClip(combined)]), 'plus', 1700), true);
  const separate = editValveEvent(p, ['plus'], 1500, 1800, { plus: true });
  assert.deepEqual(separate.tracks.minus, p.tracks.minus);
  assert.throws(() => editValveEvent(p, ['plus'], 0, 50, { plus: true }));
  assert.throws(() => editValveEvent(p, ['plus'], 1500, 3500, { plus: true }));
});
test('adding and removing a combined boundary preserves a valid pattern', () => {
  const p = pattern(), added = editValveEvent(p, ['plus', 'minus'], 500, 500, { plus: true, minus: true });
  assert.equal(sequenceValueAt(seq([patternClip(added)]), 'plus', 600), true);
  const removed = editValveEvent(added, ['plus', 'minus'], 500, 500, {}, true);
  assert.equal(removed.tracks.plus.some(p => p.at === 500), false);
});
async function engineFor(s) {
  let time = 0; const engine = new PlaybackEngine({ now: () => time, interval: 0 }); await engine.attach(new SimulatedDevice({ delay: 0 })); engine.load(s);
  return { engine, tick: delta => { time += delta; engine.tick(time); } };
}
test('Play from here samples the selected time and manual speed retains priority through pauses', async () => {
  const s = seq([patternClip(pattern(), 50000), pause(10000)]), { engine, tick } = await engineFor(s);
  engine.start(49000); engine.setValue('speed', 40); tick(1000);
  assert.equal(engine.position, 50000); assert.equal(engine.desired.speed, 40);
  engine.returnToPattern('speed'); assert.equal(engine.desired.speed, 0);
  engine.start(1000); assert.equal(engine.position, 1000); assert.equal(engine.owners.speed, 'pattern'); await engine.stop();
});
test('looping into an initial pause carries the preceding lap valve state', async () => {
  const s = seq([pause(500), patternClip(pattern(), 1500)]), { engine, tick } = await engineFor(s);
  engine.start(1500); tick(500); assert.equal(engine.position, 0);
  assert.equal(engine.desired.minus, true); assert.equal(engine.desired.speed, 0); await engine.stop();
});
test('momentary valve restoration follows a clip boundary and stale holds cannot survive a seek', async () => {
  const { engine, tick } = await engineFor(seq([patternClip(pattern(), 1500), pause(1000)]));
  engine.start(1000); const hold = engine.beginValveHold(true); tick(500); engine.endValveHold(hold);
  assert.equal(engine.desired.plus, false); assert.equal(engine.desired.minus, true);
  const stale = engine.beginValveHold(false); engine.start(0); engine.endValveHold(stale);
  assert.equal(engine.desired.minus, true); assert.equal(engine.owners.minus, 'pattern'); await engine.stop();
});

test('accelerated two-hour simulator run reaches the end without expanding repeats or losing clock precision', async () => {
  const { engine, tick } = await engineFor(seq([patternClip(pattern(), 1_800_000), pause(10_000), patternClip(pattern(), 5_390_000)]));
  engine.loop = false; engine.start();
  for (let second = 1; second <= 7200; second++) { tick(1000); if (second === 1805) assert.equal(engine.desired.speed, 0); }
  assert.equal(engine.position, 7_200_000); assert.equal(engine.playing, false); assert.equal(engine.maxGap, 1000);
  assert.equal(engine.pattern.clips[0].pattern.tracks.speed.length, 8);
});
