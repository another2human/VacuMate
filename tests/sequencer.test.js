import test from 'node:test';
import assert from 'node:assert/strict';
import { createStepPattern, readSteps, stepCountOf, toStepPattern, updateStep } from '../src/sequencer.js';
import { generatePattern, parseLibrary, resizePattern, validatePattern, valueAt } from '../src/patterns.js';
import { PlaybackEngine } from '../src/engine.js';
import { SimulatedDevice } from '../src/api.js';

test('starter sequence uses equal steps and explicit boolean valves', () => {
  const pattern = createStepPattern();
  assert.equal(stepCountOf(pattern), 8); assert.equal(pattern.duration, 12000);
  assert.deepEqual(pattern.tracks.speed.map(p => p.at), [0, 1500, 3000, 4500, 6000, 7500, 9000, 10500]);
  for (const track of ['plus', 'minus']) assert.ok(pattern.tracks[track].every(p => typeof p.value === 'boolean'));
});

test('changing one step leaves the remaining speed and valve cells untouched', () => {
  const original = createStepPattern(), before = JSON.stringify(original);
  const edited = updateStep(original, 2, { speed: 83, plus: false });
  assert.equal(edited.tracks.speed[2].value, 83); assert.equal(edited.tracks.plus[2].value, false);
  assert.equal(edited.tracks.minus[2].value, original.tracks.minus[2].value);
  assert.deepEqual(edited.tracks.speed[1], original.tracks.speed[1]); assert.equal(JSON.stringify(original), before);
});

test('invalid speeds, nonboolean valve values, and invalid cell indices are rejected', () => {
  const pattern = createStepPattern();
  for (const changes of [{ speed: -1 }, { speed: 101 }, { speed: NaN }, { plus: 75 }, { minus: 'open' }, { unknown: true }]) assert.throws(() => updateStep(pattern, 0, changes));
  for (const index of [-1, 8, 1.5]) assert.throws(() => updateStep(pattern, index, { speed: 50 }));
});

test('duration changes scale all step times without changing step values or count', () => {
  const pattern = createStepPattern(), longer = resizePattern(pattern, 24000);
  assert.equal(stepCountOf(longer), 8); assert.deepEqual(readSteps(longer, 8), readSteps(pattern, 8));
  assert.equal(longer.tracks.plus[3].at, 9000);
});

test('doubling the step count repeats each existing step and retains the same duration', () => {
  const pattern = createStepPattern(), more = toStepPattern(pattern, 16);
  assert.equal(stepCountOf(more), 16); assert.equal(more.duration, 12000);
  const original = readSteps(pattern, 8), values = readSteps(more, 16);
  values.forEach((value, i) => assert.deepEqual(value, original[Math.floor(i / 2)]));
});

test('previewing a Bézier curve never mutates or converts it', () => {
  const curve = generatePattern({ type: 'ramp' }); curve.interpolation = 'bezier';
  const before = JSON.stringify(curve); const cells = readSteps(curve, 8);
  assert.equal(cells.length, 8); assert.equal(stepCountOf(curve), null); assert.equal(JSON.stringify(curve), before);
  assert.throws(() => updateStep(curve, 0, { speed: 30 }), /Convert/);
});

test('explicit conversion samples at step starts and drops Bézier handles in the new working copy', () => {
  const curve = generatePattern({ type: 'ramp', duration: 12000, period: 12000 }); curve.interpolation = 'bezier';
  curve.tracks.speed[0].out = { at: 1000, value: 10 };
  const converted = toStepPattern(curve, 8);
  assert.equal(converted.interpolation, 'step'); assert.equal(stepCountOf(converted), 8);
  converted.tracks.speed.forEach((p, i) => { assert.equal(p.value, Math.round(valueAt(curve, 'speed', i * 1500))); assert.equal(p.out, undefined); });
  assert.ok(curve.tracks.speed[0].out); assert.equal(curve.interpolation, 'bezier');
});

test('sequencer metadata and cell values survive export/import', () => {
  const pattern = updateStep(createStepPattern(), 4, { speed: 92, plus: true, minus: true });
  const [copy] = parseLibrary(JSON.stringify({ kind: 'vacuglide-library', version: 1, patterns: [pattern] }));
  assert.equal(stepCountOf(copy), 8); assert.deepEqual(copy, pattern);
});

test('advanced off-grid edits remove only the sequencer hint and preserve actual events', () => {
  const pattern = createStepPattern(); pattern.tracks.speed[1].at = 1800;
  const advanced = validatePattern(pattern); assert.equal(advanced.sequencer, undefined); assert.equal(advanced.tracks.speed[1].at, 1800);
  pattern.tracks.speed[1].at = 1500; pattern.interpolation = 'bezier';
  assert.equal(validatePattern(pattern).sequencer, undefined);
});

test('invalid sequencer step counts are rejected', () => {
  for (const steps of [0, 1, 33, 8.5, NaN]) {
    assert.throws(() => createStepPattern({ steps })); assert.throws(() => toStepPattern(createStepPattern(), steps));
    const pattern = createStepPattern(); pattern.sequencer.steps = steps; assert.throws(() => validatePattern(pattern));
  }
});

test('new blank sequences keep both valves closed and all speeds at zero', () => {
  const pattern = createStepPattern({ steps: 4, duration: 20000, blank: true });
  assert.equal(stepCountOf(pattern), 4); assert.ok(readSteps(pattern, 4).every(s => s.speed === 0 && !s.plus && !s.minus));
});

test('playback uses step boundaries and supports manual override without changing saved cells', async () => {
  let time = 0;
  const pattern = updateStep(createStepPattern(), 1, { speed: 84, plus: true });
  const engine = new PlaybackEngine({ now: () => time, interval: 0 }); await engine.attach(new SimulatedDevice({ delay: 0 })); engine.load(pattern); engine.start();
  time = 1499; engine.tick(); assert.equal(engine.desired.speed, 20);
  time = 1500; engine.tick(); assert.equal(engine.desired.speed, 84); assert.equal(engine.desired.plus, true);
  engine.setValue('speed', 12); time = 2500; engine.tick(); assert.equal(engine.desired.speed, 12); assert.equal(engine.owners.plus, 'pattern');
  engine.returnToPattern('speed'); assert.equal(engine.desired.speed, 12); time += 1000; engine.tick(); assert.equal(engine.desired.speed, pattern.tracks.speed[2].value); assert.equal(pattern.tracks.speed[1].value, 84); await engine.stop();
});

test('independent valve timing stays editable alongside a speed grid and survives speed resampling', () => {
  const p = createStepPattern(); p.tracks.plus[1].at = 1800;
  const valid = validatePattern(p); assert.equal(stepCountOf(valid), 8);
  const edited = updateStep(valid, 1, { speed: 91 }); assert.deepEqual(edited.tracks.plus, valid.tracks.plus);
  const resampled = toStepPattern(edited, 16); assert.deepEqual(resampled.tracks.plus, valid.tracks.plus);
  assert.equal(stepCountOf(resampled), 16);
});
