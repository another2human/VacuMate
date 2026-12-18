import test from 'node:test';
import assert from 'node:assert/strict';
import { changeScriptDuration, moveKeyframe, panTimeWindow, timeWindow } from '../src/script-timeline.js';
import { generatePattern, valueAt, validatePattern } from '../src/patterns.js';

test('zoom and pan clamp the visible range without changing script data', () => {
  const p = generatePattern(), before = JSON.stringify(p);
  assert.deepEqual(timeWindow(p.duration, 19000, 5000), { start: 15000, span: 5000 });
  assert.deepEqual(timeWindow(p.duration, -500, Infinity), { start: 0, span: p.duration });
  assert.deepEqual(timeWindow(p.duration, 5000, 0), { start: 5000, span: 250 });
  assert.equal(JSON.stringify(p), before);
});
test('hand panning moves the visible time window in the drag direction at the current zoom', () => {
  const viewport = { start: 20000, span: 10000 };
  assert.deepEqual(panTimeWindow(60000, viewport, -200, 1000), { start: 22000, span: 10000 });
  assert.deepEqual(panTimeWindow(60000, viewport, 200, 1000), { start: 18000, span: 10000 });
  assert.deepEqual(panTimeWindow(60000, { start: 20000, span: 5000 }, -200, 1000), { start: 21000, span: 5000 });
  assert.deepEqual(viewport, { start: 20000, span: 10000 });
});
test('hand panning clamps both script ends without changing the zoom', () => {
  assert.deepEqual(panTimeWindow(60000, { start: 1000, span: 10000 }, 500, 1000), { start: 0, span: 10000 });
  assert.deepEqual(panTimeWindow(60000, { start: 49000, span: 10000 }, -500, 1000), { start: 50000, span: 10000 });
  assert.deepEqual(panTimeWindow(60000, { start: 0, span: 60000 }, -500, 1000), { start: 0, span: 60000 });
});
test('hand panning ignores unavailable geometry instead of corrupting the visible range', () => {
  const viewport = { start: 20000, span: 10000 };
  assert.deepEqual(panTimeWindow(60000, viewport, 200, 0), viewport);
  assert.deepEqual(panTimeWindow(60000, viewport, NaN, 1000), viewport);
});
test('extending composition duration preserves keyframe and handle times by default', () => {
  const p = generatePattern({ type: 'ramp' }); p.interpolation = 'bezier'; p.tracks.speed[0].out = { at: 400, value: 30 };
  const long = changeScriptDuration(p, 7_200_000);
  assert.deepEqual(long.tracks, p.tracks); assert.equal(long.duration, 7_200_000);
  assert.equal(valueAt(long, 'speed', 7_000_000), p.tracks.speed.at(-1).value);
  assert.equal(validatePattern(long).duration, 7_200_000);
});
test('shortening refuses to drop keyframes silently and scaling is explicit', () => {
  const p = generatePattern(); assert.throws(() => changeScriptDuration(p, 1000), /Move or remove/);
  const scaled = changeScriptDuration(p, 1000, true); assert.equal(scaled.duration, 1000);
  assert.equal(scaled.tracks.speed.at(-1).at, 1000);
});
test('dragging a speed keyframe retains its value and moves its tangent handles', () => {
  const p = generatePattern({ type: 'ramp', duration: 12000, period: 12000 }); p.interpolation = 'bezier';
  p.tracks.speed[1].in = { at: 5000, value: 50 }; p.tracks.speed[1].out = { at: 7000, value: 50 };
  const shifted = moveKeyframe(p, 'speed', 1, 6500);
  assert.equal(shifted.tracks.speed[1].at, 6500); assert.equal(shifted.tracks.speed[1].value, p.tracks.speed[1].value);
  assert.equal(shifted.tracks.speed[1].in.at, 5500); assert.equal(shifted.tracks.speed[1].out.at, 7500);
  assert.equal(p.tracks.speed[1].at, 6000);
});
test('valve keyframe dragging preserves ordering and other tracks', () => {
  const p = generatePattern(), next = moveKeyframe(p, 'plus', 1, 999999);
  assert.equal(next.tracks.plus[1].at, next.tracks.plus[2].at - 1);
  assert.deepEqual(next.tracks.minus, p.tracks.minus); assert.deepEqual(next.tracks.speed, p.tracks.speed);
  assert.deepEqual(moveKeyframe(p, 'plus', 0, 500), p);
});
