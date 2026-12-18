import test from 'node:test';
import assert from 'node:assert/strict';
import { generateProgram, generatorOptions } from '../src/generator.js';
import { generatePattern, parseLibrary, validatePattern, valueAt } from '../src/patterns.js';

const fixed = { mode: 'flowing', duration: 120000, waveDuration: 30000, low: 20, high: 48, asymmetry: 50, timingVariation: 0, speedVariation: 0, shapeMix: 0, smoothness: 200, seed: 'flow-test' };

test('flowing waves use sparse rounded extrema without holds, pauses, or overshoot', () => {
  const { pattern, sections, summary } = generateProgram(fixed);
  assert.equal(summary.mode, 'flowing'); assert.equal(summary.waves, 4);
  assert.equal(pattern.tracks.speed.length, 9); assert.equal(sections.length, 1);
  assert.equal(sections[0].kind, 'flowing'); assert.equal(pattern.duration, fixed.duration);
  assert.deepEqual(validatePattern(pattern), pattern);
  for (const c of sections[0].cycles) {
    assert.equal(valueAt(pattern, 'speed', c.peakAt), 48);
    assert.ok(valueAt(pattern, 'speed', c.peakAt - 100) < 48);
    assert.ok(valueAt(pattern, 'speed', c.peakAt + 100) < 48);
    assert.equal(valueAt(pattern, 'speed', c.end), 20);
  }
  for (let t = 0; t <= fixed.duration; t += 50) assert.ok(valueAt(pattern, 'speed', t) >= 20 && valueAt(pattern, 'speed', t) <= 48);
  const points = pattern.tracks.speed;
  for (let i = 1; i < points.length - 1; i++) {
    assert.equal(points[i].in.value, points[i].value); assert.equal(points[i].out.value, points[i].value);
    assert.notEqual(points[i].value, points[i - 1].value);
  }
});
test('wave duration and asymmetry shape full waves over the exact script length', () => {
  const { pattern, sections, summary } = generateProgram({ ...fixed, duration: 90000, asymmetry: 70 });
  assert.equal(summary.waves, 3);
  for (const c of sections[0].cycles) assert.equal((c.peakAt - c.start) / (c.end - c.start), .7);
  assert.equal(pattern.tracks.speed.at(-1).at, 90000);
  const slow = generateProgram({ ...fixed, waveDuration: 60000 });
  assert.equal(slow.summary.waves, 2);
  const short = generateProgram({ ...fixed, duration: 250.8, waveDuration: 30000 });
  assert.equal(short.summary.waves, 1); assert.equal(short.pattern.tracks.speed.at(-1).at, 250.8);
});
test('seeded variation changes broad wave widths, heights and curvature reproducibly', () => {
  const options = { ...fixed, generalVariance: 70, timingVariation: 35, speedVariation: 35, shapeMix: 70, smoothLoop: false };
  const a = generateProgram(options), b = generateProgram(options), c = generateProgram({ ...options, seed: 'different' });
  assert.deepEqual(a.pattern.tracks, b.pattern.tracks); assert.deepEqual(a.sections, b.sections);
  assert.notDeepEqual(a.pattern.tracks.speed, c.pattern.tracks.speed);
  const cycles = a.sections[0].cycles;
  assert.ok(new Set(cycles.map(c => c.end - c.start)).size > 1);
  assert.ok(new Set(cycles.map(c => c.peak)).size > 1);
  assert.ok(cycles.every(c => c.peak >= 48 - 28 * .35 && c.valley <= 20 + 28 * .35 / 2));
  for (let t = 0; t <= options.duration; t += 100) assert.ok(valueAt(a.pattern, 'speed', t) >= 20 && valueAt(a.pattern, 'speed', t) <= 48);
  const regularA = generateProgram({ ...fixed, seed: 'a' }), regularB = generateProgram({ ...fixed, seed: 'b' });
  assert.deepEqual(regularA.pattern.tracks, regularB.pattern.tracks);
});
test('smooth loop joins speed and slope, while smoothing retains peaks and keyframe count', () => {
  const options = { ...fixed, speedVariation: 30, smoothLoop: true };
  const a = generateProgram({ ...options, smoothness: 0 }).pattern;
  const b = generateProgram({ ...options, smoothness: 400 }).pattern;
  assert.equal(a.tracks.speed[0].value, a.tracks.speed.at(-1).value);
  assert.equal(a.tracks.speed[0].out.value, a.tracks.speed[0].value);
  assert.equal(a.tracks.speed.at(-1).in.value, a.tracks.speed.at(-1).value);
  assert.deepEqual(a.tracks.speed.map(p => [p.at, p.value]), b.tracks.speed.map(p => [p.at, p.value]));
  assert.notDeepEqual(a.tracks.speed, b.tracks.speed);
  const independent = generateProgram({ ...options, smoothLoop: false }).pattern.tracks.speed;
  assert.notEqual(independent[0].value, independent.at(-1).value);
});
test('optional valve rhythms follow actual flowing peaks and valleys without changing the speed curve', () => {
  const plain = generateProgram(fixed);
  for (const valves of ['alternate', 'together', 'closed']) {
    const result = generateProgram({ ...fixed, generateValves: true, valves });
    assert.deepEqual(result.pattern.tracks.speed, plain.pattern.tracks.speed);
    for (const c of result.sections[0].cycles) {
      assert.equal(valueAt(result.pattern, 'plus', c.start), false);
      assert.equal(valueAt(result.pattern, 'minus', c.start), valves === 'alternate');
      assert.equal(valueAt(result.pattern, 'plus', c.peakAt), valves !== 'closed');
      assert.equal(valueAt(result.pattern, 'minus', c.peakAt), valves === 'together');
    }
  }
});
test('retained valves and exported Bézier tracks preserve their existing contracts', () => {
  const source = generatePattern({ duration: 20000, period: 3000 }), before = JSON.stringify(source);
  const { pattern } = generateProgram({ ...fixed, duration: 12000, generateValves: false }, source);
  for (const track of ['plus', 'minus']) assert.deepEqual(pattern.tracks[track], source.tracks[track].filter(p => p.at <= 12000));
  assert.deepEqual(parseLibrary(JSON.stringify(pattern))[0], pattern);
  assert.equal(JSON.stringify(source), before);
});
test('flowing waves ignore interval holds and recovery scheduling, with independent validation', () => {
  const normal = generateProgram(fixed);
  const ignored = generateProgram({ ...fixed, transitionTime: NaN, peakHold: NaN, primary: NaN, secondary: NaN, period: NaN, pause: NaN, cooldown: NaN, count: 0, shortIntensity: NaN, pauseHigh: 110, cooldownLow: -10, pauseMode: 'unused', shape: 'unused', finishCooldown: true });
  assert.deepEqual(normal.pattern.tracks, ignored.pattern.tracks);
  for (const invalid of [{ waveDuration: 0 }, { waveDuration: Infinity }, { waveDuration: NaN }, { asymmetry: 9 }, { asymmetry: 91 }, { asymmetry: NaN }]) assert.throws(() => generatorOptions({ ...fixed, ...invalid }));
  assert.throws(() => generateProgram({ ...fixed, duration: 7200000, waveDuration: 250 }), /Too many keyframes/);
});
test('long flowing scripts stay compact and support fixed speed ranges', () => {
  const { pattern, summary } = generateProgram({ profile: 'flowing-waves', duration: 1800000, seed: 'long-flow', generateValves: true });
  assert.equal(summary.waves, 60); assert.equal(pattern.tracks.speed.length, 121);
  assert.ok(Object.values(pattern.tracks).reduce((sum, p) => sum + p.length, 0) <= 15000);
  const constant = generateProgram({ ...fixed, low: 25, high: 25 }).pattern;
  assert.ok(constant.tracks.speed.every(p => p.value === 25));
});
