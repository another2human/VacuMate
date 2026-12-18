import test from 'node:test';
import assert from 'node:assert/strict';
import { getHandle, moveAnchor, moveHandle, normalizeHandles, resetTangents } from '../src/curves.js';
import { valueAt, validatePattern, parseLibrary } from '../src/patterns.js';
import { PlaybackEngine } from '../src/engine.js';
import { SimulatedDevice } from '../src/api.js';

const makePattern = () => ({ version: 1, id: 'curve-test', name: 'Curve test', duration: 1000, interpolation: 'bezier', tracks: {
  speed: [{ at: 0, value: 0, out: { at: 0, value: 100 } }, { at: 1000, value: 100, in: { at: 1000, value: 100 } }],
  plus: [{ at: 0, value: false }, { at: 500, value: true }], minus: [{ at: 0, value: false }],
} });

test('playback evaluates the actual cubic curve, not a straight line between anchors', () => {
  const p = validatePattern(makePattern());
  assert.ok(Math.abs(valueAt(p, 'speed', 500) - 87.5) < 0.00001);
  assert.equal(valueAt(p, 'speed', 0), 0); assert.equal(valueAt(p, 'speed', 1000), 100);
  assert.equal(valueAt(p, 'plus', 499), false); assert.equal(valueAt(p, 'plus', 500), true);
});

test('Bézier evaluation solves time rather than treating elapsed time as its parameter', () => {
  const p = makePattern(); p.tracks.speed[0].out = { at: 100, value: 0 }; p.tracks.speed[1].in = { at: 600, value: 100 };
  assert.ok(Math.abs(valueAt(p, 'speed', 387.5) - 50) < 0.00001);
});

test('handle data and tangent modes survive validation, save, and import', () => {
  const p = makePattern(); p.tracks.speed[0].tangent = 'corner';
  const [copy] = parseLibrary(JSON.stringify({ kind: 'vacuglide-library', version: 1, patterns: [p] }));
  assert.deepEqual(copy, p); assert.equal(valueAt(copy, 'speed', 500), valueAt(p, 'speed', 500));
});

test('invalid curve handles are rejected on import', () => {
  for (const bad of [{ at: -1, value: 20 }, { at: 50, value: 101 }, { at: NaN, value: 40 }, { at: 1001, value: 30 }]) {
    const p = makePattern(); p.tracks.speed[0].out = bad; assert.throws(() => validatePattern(p), /handle/);
  }
  const p = makePattern(); p.tracks.speed[1].in = { at: 1001, value: 10 }; assert.throws(() => validatePattern(p), /handle/);
});

test('linked handles keep their slopes aligned while independent handles remain unchanged', () => {
  const points = [{ at: 0, value: 20 }, { at: 500, value: 50 }, { at: 1000, value: 80 }];
  resetTangents(points, 1, true); moveHandle(points, 1, 'out', 650, 80, true);
  const a = getHandle(points, 1, 'in'), b = getHandle(points, 1, 'out');
  assert.ok(Math.abs((a.value - 50) / (a.at - 500) - (b.value - 50) / (b.at - 500)) < 0.000001);
  const before = structuredClone(points[1].in); moveHandle(points, 1, 'out', 700, 60, false);
  assert.deepEqual(points[1].in, before); assert.equal(points[1].tangent, 'corner');
});

test('moving an anchor carries its handles and clips them to the new neighboring bounds', () => {
  const points = [{ at: 0, value: 10 }, { at: 500, value: 50, in: { at: 400, value: 40 }, out: { at: 600, value: 60 } }, { at: 1000, value: 90 }];
  moveAnchor(points, 1, 600, 60);
  assert.deepEqual(points[1].in, { at: 500, value: 50 }); assert.deepEqual(points[1].out, { at: 700, value: 70 });
  points.splice(1, 0, { at: 450, value: 40 }); normalizeHandles(points);
  assert.ok(points[2].in.at >= 525);
});

test('handles cannot create backward time or out-of-range speed', () => {
  const p = makePattern(); const points = p.tracks.speed;
  moveHandle(points, 0, 'out', 950, 500, false); moveHandle(points, 1, 'in', 10, -400, false);
  assert.equal(points[0].out.at, 500); assert.equal(points[1].in.at, 500);
  for (let time = 0; time <= 1000; time += 5) { const speed = valueAt(p, 'speed', time); assert.ok(speed >= 0 && speed <= 100); }
});

test('endpoints only expose handles for existing segments; flatten creates horizontal tangents', () => {
  const points = [{ at: 0, value: 10 }, { at: 500, value: 80 }, { at: 1000, value: 20 }];
  assert.equal(getHandle(points, 0, 'in'), null); assert.equal(getHandle(points, 2, 'out'), null);
  resetTangents(points, 1, true); assert.equal(points[1].in.value, 80); assert.equal(points[1].out.value, 80);
});
test('automatic smooth tangents remain aligned when a handle reaches a speed boundary', () => {
  const points = [{ at: 0, value: 0 }, { at: 500, value: 98 }, { at: 1000, value: 100 }];
  resetTangents(points, 1);
  const slope = side => (points[1][side].value - points[1].value) / (points[1][side].at - points[1].at);
  assert.ok(Math.abs(slope('in') - slope('out')) < 0.000001);
  moveAnchor(points, 1, 500, 99);
  assert.ok(Math.abs(slope('in') - slope('out')) < 0.000001);
  assert.ok(points[1].out.value <= 100);
});

test('legacy linear and stepped patterns retain their playback behavior', () => {
  const p = makePattern(); delete p.tracks.speed[0].out; delete p.tracks.speed[1].in;
  p.interpolation = 'linear'; assert.equal(valueAt(validatePattern(p), 'speed', 500), 50);
  p.interpolation = 'step'; assert.equal(valueAt(validatePattern(p), 'speed', 500), 0);
});

test('the playback engine sends the curved speed at the current time', async () => {
  let time = 0;
  const engine = new PlaybackEngine({ now: () => time, interval: 0 });
  await engine.attach(new SimulatedDevice({ delay: 0 })); engine.load(makePattern()); engine.start();
  time = 500; engine.tick(); assert.equal(engine.desired.speed, 88);
  await engine.stop();
});
