import test from 'node:test';
import assert from 'node:assert/strict';
import { generatePattern, validatePattern, valueAt, parseLibrary, recordPoint, resizePattern } from '../src/patterns.js';
import { readLibrary, writeLibrary, readSettings } from '../src/storage.js';

test('all generator shapes produce validated three-track patterns', () => {
  for (const type of ['pulse', 'ramp', 'sine']) {
    const p = generatePattern({ type, duration: 5000, period: 1500 });
    assert.deepEqual(validatePattern(p), p);
    for (const t of ['speed', 'plus', 'minus']) assert.equal(p.tracks[t][0].at, 0);
  }
});
test('linear curves interpolate speed while valves remain discrete', () => {
  const p = generatePattern({ type: 'ramp', duration: 2000, period: 2000, low: 0, high: 100 });
  assert.equal(valueAt(p, 'speed', 500), 50);
  assert.equal(valueAt(p, 'plus', 999), false);
  assert.equal(valueAt(p, 'plus', 1000), true);
  p.interpolation = 'step'; assert.equal(valueAt(p, 'speed', 500), 0);
});
test('malformed imports reject unsafe values, duplicate times, and unsupported versions', () => {
  const p = generatePattern();
  for (const change of [p => p.tracks.speed[0].value = 101, p => p.tracks.plus[0].value = 1, p => p.tracks.minus[0].at = 1, p => p.version = 2, p => p.tracks.speed[1].at = 0, p => p.duration = Infinity]) {
    const invalid = structuredClone(p); change(invalid); assert.throws(() => validatePattern(invalid));
  }
  assert.throws(() => parseLibrary('{'));
  assert.throws(() => parseLibrary(JSON.stringify({ kind: 'vacuglide-library', version: 1, patterns: Array(101).fill(p) })));
});
test('library round trip retains all tracks and strips unknown credential properties', () => {
  const p = generatePattern(); p.deviceToken = 'test-secret';
  const [clean] = parseLibrary(JSON.stringify({ kind: 'vacuglide-library', version: 1, patterns: [p] }));
  assert.equal(clean.deviceToken, undefined); assert.deepEqual(clean.tracks, p.tracks);
  const storage = new Map(); const adapter = { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) };
  writeLibrary([clean], adapter); assert.deepEqual(readLibrary(adapter), [clean]);
});
test('storage quota failures propagate rather than pretending a save succeeded', () => {
  assert.throws(() => writeLibrary([generatePattern()], { setItem() { throw Error('quota'); } }), /quota/);
  assert.throws(() => readLibrary({ getItem() { return '{bad'; } }));
});
test('corrupt settings recover to a bounded default', () => {
  assert.equal(readSettings({ getItem: () => '{' }).commandInterval, 500);
  assert.equal(readSettings({ getItem: () => '{"commandInterval":1}' }).commandInterval, 100);
});
test('recorded samples merge events with the same timestamp', () => {
  const points = [{ at: 0, value: 0 }]; recordPoint(points, 10.1, 25); recordPoint(points, 10.2, 30); recordPoint(points, 20, 30);
  assert.deepEqual(points, [{ at: 0, value: 0 }, { at: 10, value: 30 }]);
});
test('sequence resizing stretches all tracks while preserving their values and leaving the original untouched', () => {
  const p = generatePattern({ duration: 12000, period: 4000 }); const original = JSON.stringify(p);
  const longer = resizePattern(p, 24000);
  for (const track of ['speed', 'plus', 'minus']) longer.tracks[track].forEach((point, i) => {
    assert.equal(point.at, p.tracks[track][i].at * 2); assert.equal(point.value, p.tracks[track][i].value);
  });
  assert.equal(JSON.stringify(p), original); assert.equal(longer.duration, 24000);
});
test('resizing preserves curve shape and handle geometry on a different time scale', () => {
  const p = generatePattern({ type: 'ramp', duration: 12000, period: 12000 }); p.interpolation = 'bezier';
  p.tracks.speed[0].out = { at: 1500, value: 30 }; p.tracks.speed[1].in = { at: 4000, value: 80 };
  const short = resizePattern(p, 6000);
  assert.deepEqual(short.tracks.speed[0].out, { at: 750, value: 30 });
  for (const time of [0, 1000, 3500, 8000, 12000]) assert.ok(Math.abs(valueAt(p, 'speed', time) - valueAt(short, 'speed', time / 2)) < 0.00001);
});
test('sequence resizing rejects unsupported durations', () => {
  for (const duration of [0, 249, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => resizePattern(generatePattern(), duration), /Sequence length/);
});

test('tooltip preference defaults on and persists independently of mappings', async () => {
  const { writeSettings } = await import('../src/storage.js');
  let value = null; const storage = { getItem: () => value, setItem: (key, data) => { value = data; } };
  assert.equal(readSettings(storage).showTooltips, true);
  writeSettings({ ...readSettings(storage), showTooltips: false }, storage);
  assert.equal(readSettings(storage).showTooltips, false);
  assert.deepEqual(readSettings(storage).mappings, []);
});
