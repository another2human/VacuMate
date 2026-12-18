import test from 'node:test';
import assert from 'node:assert/strict';
import { GENERATOR_PRESETS, generateProgram, generatorOptions, variationSettings } from '../src/generator.js';
import { generatePattern, parseLibrary, validatePattern, valueAt } from '../src/patterns.js';

const fixed = { profile: 'balanced', duration: 120000, timingVariation: 0, speedVariation: 0, shapeMix: 0, seed: 'test' };

test('all generator structures and shapes produce valid editable patterns', () => {
  for (const mode of ['continuous', 'bursts', 'long-short', 'build']) for (const shape of ['pulse', 'ramp', 'sine', 'triangle', 'random']) {
    const { pattern } = generateProgram({ ...fixed, mode, shape, generateValves: true });
    assert.deepEqual(validatePattern(pattern), pattern);
    assert.equal(pattern.duration, fixed.duration);
    assert.equal(pattern.tracks.speed[0].at, 0);
    assert.ok(pattern.tracks.speed.every(p => p.value >= 0 && p.value <= 65));
    const [copy] = parseLibrary(JSON.stringify(pattern)); assert.deepEqual(copy, pattern);
  }
});
test('gentle and intense presets differ in both maximum speed and downtime', () => {
  const gentle = generateProgram({ ...fixed, profile: 'gentle' });
  const intense = generateProgram({ ...fixed, profile: 'intense' });
  assert.equal(gentle.summary.peak, GENERATOR_PRESETS.gentle.high);
  assert.equal(intense.summary.peak, GENERATOR_PRESETS.intense.high);
  assert.ok(intense.summary.peak > gentle.summary.peak);
  assert.ok(intense.summary.restPercent < gentle.summary.restPercent);
  assert.ok(intense.summary.restPercent < 40); // Includes active low portions and spare time now.
  assert.ok(gentle.summary.restPercent > 50);
});
test('long/short programs include shorter, lower-intensity bursts and bounded recovery sections', () => {
  const { pattern, sections } = generateProgram(fixed);
  assert.equal(sections[0].kind, 'long'); assert.equal(sections[2].kind, 'short');
  assert.equal(sections[0].end - sections[0].start, 12000);
  assert.equal(sections[2].end - sections[2].start, 6000); // Extend to fit a complete cycle.
  assert.ok(sections[2].strength < sections[0].strength);
  for (const part of sections.filter(p => p.kind === 'rest' || p.kind === 'cooldown')) {
    for (const fraction of [0, .1, .5, .9, 1]) {
      const value = valueAt(pattern, 'speed', part.transitionEnd + (part.end - part.transitionEnd) * fraction);
      assert.ok(value >= 5 && value <= 20, `Recovery speed ${value}`);
    }
  }
  assert.equal(sections.at(-1).kind, 'cooldown'); assert.equal(sections.at(-1).end - sections.at(-1).start, 8000);
});
test('optional valve generation retains or synchronizes timings without changing generated speed', () => {
  const source = generatePattern({ duration: 20000, period: 3000 }), before = JSON.stringify(source);
  const kept = generateProgram({ ...fixed, duration: 18000, generateValves: false }, source);
  for (const track of ['plus', 'minus']) assert.deepEqual(kept.pattern.tracks[track], source.tracks[track].filter(p => p.at <= 18000));
  const generated = generateProgram({ ...fixed, duration: 18000, generateValves: true, restValves: 'open' }, source);
  assert.deepEqual(generated.pattern.tracks.speed, kept.pattern.tracks.speed);
  const last = generated.sections.at(-1);
  assert.equal(valueAt(generated.pattern, 'plus', last.start), true);
  assert.equal(valueAt(generated.pattern, 'minus', last.start), true);
  assert.equal(JSON.stringify(source), before);
});
test('valve rhythm modes and hold/open/closed rest states follow generated phases', () => {
  for (const valves of ['alternate', 'together', 'closed']) for (const restValves of ['hold', 'open', 'closed']) {
    const { pattern, sections } = generateProgram({ ...fixed, generateValves: true, valves, restValves });
    assert.equal(valueAt(pattern, 'plus', 0), false);
    assert.equal(valueAt(pattern, 'minus', 0), valves === 'alternate');
    const rest = sections.find(p => p.kind === 'rest');
    for (const track of ['plus', 'minus']) {
      assert.equal(valueAt(pattern, track, rest.start + 100), restValves === 'hold' ? valueAt(pattern, track, rest.start - 1) : restValves === 'open');
    }
  }
});
test('variation is reproducible and stays inside the configured speed bounds', () => {
  const options = { ...fixed, timingVariation: 30, speedVariation: 30, shapeVariation: true, seed: 'alpha' };
  const a = generateProgram(options), b = generateProgram(options), c = generateProgram({ ...options, seed: 'beta' });
  assert.deepEqual(a.pattern.tracks, b.pattern.tracks); assert.deepEqual(a.sections, b.sections);
  assert.notDeepEqual(a.pattern.tracks.speed, c.pattern.tracks.speed);
  assert.ok(a.pattern.tracks.speed.every(p => p.value >= 0 && p.value <= 65));
});
test('zero variation remains regular and build mode increases burst length and intensity', () => {
  const regular = { ...fixed, pauseLow: 10, pauseHigh: 10, cooldownLow: 10, cooldownHigh: 10 };
  const a = generateProgram({ ...regular, seed: 'a' }), b = generateProgram({ ...regular, seed: 'b' });
  assert.deepEqual(a.pattern.tracks, b.pattern.tracks);
  const { sections } = generateProgram({ ...fixed, mode: 'build', count: 3 });
  const first = sections.filter(p => p.kind === 'long').slice(0, 3);
  assert.ok(first[0].end - first[0].start < first[2].end - first[2].start);
  assert.ok(first[0].strength < first[2].strength);
});
test('invalid inputs and excessive resource use fail with actionable errors', () => {
  for (const invalid of [{ high: 101 }, { low: 70, high: 65 }, { cooldownLow: 30, cooldownHigh: 20 }, { pauseLow: -1 }, { pauseMode: 'invalid' }, { smoothness: 401 }, { shapeMix: 101 }, { generalVariance: 0 }, { smoothLoop: 'yes' }, { count: 0 }, { duration: Infinity }, { seed: 'a'.repeat(65) }, { cooldown: 120000 }]) assert.throws(() => generatorOptions({ ...fixed, ...invalid }));
  assert.throws(() => generateProgram({ ...fixed, duration: 7200000, mode: 'continuous', shape: 'sine', period: 250 }), /Too many keyframes/);
});
test('a thirty-minute varied program stays compact and within existing storage limits', () => {
  const { pattern } = generateProgram({ duration: 1800000, profile: 'intense', generateValves: true, shapeVariation: true });
  assert.equal(pattern.duration, 1800000);
  assert.ok(Object.values(pattern.tracks).reduce((sum, points) => sum + points.length, 0) <= 15000);
});
test('fixed cooldowns stay above zero through the endpoint', () => {
  const { pattern, sections } = generateProgram({ ...fixed, cooldownSpeed: 10 });
  const end = sections.at(-1);
  for (const fraction of [0, .5, .9]) assert.equal(valueAt(pattern, 'speed', end.transitionEnd + (end.end - end.transitionEnd) * fraction), 10);
  assert.equal(valueAt(pattern, 'speed', pattern.duration), 10);
});
test('fractional millisecond endpoints keep whole cycles and use spare time at low speed', () => {
  for (const shape of ['pulse', 'ramp', 'sine', 'triangle', 'random']) {
    const { pattern } = generateProgram({ ...fixed, duration: 250.8, period: 250, transitionTime: 50, peakHold: 50, mode: 'continuous', shape, generateValves: true });
    assert.equal(pattern.duration, 250.8); assert.equal(pattern.tracks.speed.at(-1).at, 250.8);
    assert.deepEqual(validatePattern(pattern), pattern);
  }
});
test('decimal maximum speeds remain hard bounds after point rounding', () => {
  const { pattern } = generateProgram({ ...fixed, mode: 'continuous', high: 35.06 });
  assert.ok(pattern.tracks.speed.every(point => point.value <= 35.06));
});


test('Bézier handles are explicit, bounded and survive export/import', () => {
  const { pattern } = generateProgram({ ...fixed, shapeVariation: true });
  assert.equal(pattern.interpolation, 'bezier');
  for (let i = 0; i < pattern.tracks.speed.length - 1; i++) {
    const a = pattern.tracks.speed[i], b = pattern.tracks.speed[i + 1];
    for (const handle of [a.out, b.in]) {
      assert.ok(handle.at >= a.at && handle.at <= b.at);
      assert.ok(handle.value >= Math.min(a.value, b.value) && handle.value <= Math.max(a.value, b.value));
    }
    for (let j = 0; j <= 10; j++) {
      const value = valueAt(pattern, 'speed', a.at + (b.at - a.at) * j / 10);
      assert.ok(value >= Math.min(a.value, b.value) - 1e-8 && value <= Math.max(a.value, b.value) + 1e-8);
    }
  }
  assert.deepEqual(parseLibrary(JSON.stringify(pattern))[0], pattern);
});
test('pause and cooldown ranges and modes are independent, including overlapping active speeds', () => {
  for (const pauseMode of ['hold', 'smooth']) for (const cooldownMode of ['hold', 'smooth']) {
    const { pattern, sections } = generateProgram({ ...fixed, speedVariation: 30, profile: 'gentle', pauseLow: 45, pauseHigh: 55, cooldownLow: 5, cooldownHigh: 20, pauseMode, cooldownMode });
    for (const part of sections.filter(p => p.transitionEnd)) {
      const low = part.kind === 'rest' ? 45 : 5, high = part.kind === 'rest' ? 55 : 20;
      const values = [];
      for (let i = 0; i <= 20; i++) {
        const value = valueAt(pattern, 'speed', part.transitionEnd + (part.end - part.transitionEnd) * i / 20);
        assert.ok(value >= low - 1e-8 && value <= high + 1e-8); values.push(value);
      }
      if ((part.kind === 'rest' ? pauseMode : cooldownMode) === 'hold') assert.ok(values.every(v => Math.abs(v - values[0]) < 1e-8));
      else if (part.end - part.transitionEnd >= Math.max(6000, 2500)) assert.ok(values.some(v => Math.abs(v - values[0]) > .01));
    }
  }
});
test('Smooth loop matches endpoint values and slopes; turning it off preserves independent ends', () => {
  for (const smoothness of [0, 40, 100]) {
    const { pattern } = generateProgram({ ...fixed, smoothness });
    const first = pattern.tracks.speed[0], last = pattern.tracks.speed.at(-1);
    assert.equal(first.value, last.value); assert.equal(first.out.value, first.value); assert.equal(last.in.value, last.value);
    assert.ok(last.value >= 5 && last.value <= 20);
  }
  const { pattern } = generateProgram({ ...fixed, smoothLoop: false });
  assert.notEqual(pattern.tracks.speed[0].value, pattern.tracks.speed.at(-1).value);
});
test('Smoothness changes transitions while preserving section timing and valve events', () => {
  const quick = generateProgram({ ...fixed, smoothness: 0, generateValves: true });
  const gradual = generateProgram({ ...fixed, smoothness: 100, generateValves: true });
  assert.notDeepEqual(quick.pattern.tracks.speed, gradual.pattern.tracks.speed);
  assert.deepEqual(quick.sections.map(({ transitionEnd, ...p }) => p), gradual.sections.map(({ transitionEnd, ...p }) => p));
  assert.deepEqual(quick.pattern.tracks.plus, gradual.pattern.tracks.plus);
  assert.deepEqual(quick.pattern.tracks.minus, gradual.pattern.tracks.minus);
});

test('all six new presets are complete, distinct, editable recipes', () => {
  const names = ['Calm Waves', 'Rolling Hills', 'Steady Pulse', 'Short Surges', 'Build & Recover', 'Mixed Journey'];
  const recipes = Object.values(GENERATOR_PRESETS).filter(p => names.includes(p.label));
  assert.equal(recipes.length, 6);
  const fingerprints = new Set();
  for (const [profile, recipe] of Object.entries(GENERATOR_PRESETS)) {
    const { pattern } = generateProgram({ profile, seed: 'preset-review', duration: 180000 });
    assert.deepEqual(validatePattern(pattern), pattern);
    assert.ok(pattern.name.startsWith(recipe.label));
    fingerprints.add(JSON.stringify(pattern.tracks.speed));
    const edited = generateProgram({ profile, low: 7, high: 40, duration: 180000 });
    assert.equal(edited.pattern.duration, 180000);
    assert.ok(edited.pattern.tracks.speed.every(p => p.value <= 40));
  }
  assert.equal(fingerprints.size, Object.keys(GENERATOR_PRESETS).length);
});
test('100, 200 and 400 percent smoothing preserve full peak holds and keep timings fixed', () => {
  const options = { ...fixed, mode: 'continuous', shape: 'pulse', low: 20, high: 80, smoothLoop: false };
  const results = [100, 200, 400].map(smoothness => generateProgram({ ...options, smoothness }));
  for (const result of results) {
    assert.deepEqual(result.sections, results[0].sections);
    assert.deepEqual(result.pattern.tracks.speed.map(p => p.at), results[0].pattern.tracks.speed.map(p => p.at));
    for (const c of result.sections.flatMap(p => p.cycles ?? [])) {
      for (let i = 0; i <= 8; i++) assert.equal(valueAt(result.pattern, 'speed', c.riseEnd + (c.holdEnd - c.riseEnd) * i / 8), c.peak);
    }
  }
  assert.notDeepEqual(results[0].pattern.tracks.speed, results[2].pattern.tracks.speed);
});
test('strong smoothing preserves recovery modes, bounds, loop joins and valve schedules', () => {
  for (const mode of ['hold', 'smooth']) {
    const normal = generateProgram({ profile: 'mixed-journey', seed: 'bounds', smoothness: 100, generateValves: true, pauseMode: mode, cooldownMode: mode });
    const strong = generateProgram({ profile: 'mixed-journey', seed: 'bounds', smoothness: 400, generateValves: true, pauseMode: mode, cooldownMode: mode });
    assert.deepEqual(strong.sections, normal.sections);
    for (const track of ['plus', 'minus']) assert.deepEqual(strong.pattern.tracks[track], normal.pattern.tracks[track]);
    const speed = strong.pattern.tracks.speed;
    assert.equal(speed[0].value, speed.at(-1).value);
    assert.equal(speed[0].out.value, speed[0].value); assert.equal(speed.at(-1).in.value, speed.at(-1).value);
    for (const part of strong.sections.filter(p => p.transitionEnd !== undefined)) {
      const values = Array.from({ length: 11 }, (_, i) => valueAt(strong.pattern, 'speed', part.transitionEnd + (part.end - part.transitionEnd) * i / 10));
      assert.ok(values.every(value => value >= 5 - 1e-8 && value <= 20 + 1e-8));
      if (mode === 'hold') assert.ok(values.every(value => Math.abs(value - values[0]) < 1e-8));
    }
  }
});
test('General variance sets all advanced values and explicit fine-tuning overrides it', () => {
  assert.deepEqual(variationSettings(1), { timingVariation: .5, speedVariation: .5, shapeMix: 1 });
  assert.deepEqual(variationSettings(100), { timingVariation: 50, speedVariation: 50, shapeMix: 100 });
  const options = generatorOptions({ generalVariance: 100, timingVariation: 0, shapeMix: 0, smoothness: 250 });
  assert.equal(options.timingVariation, 0); assert.equal(options.shapeMix, 0);
  assert.equal(options.speedVariation, 50); assert.equal(options.smoothness, 250);
  for (const value of [0, 101, 2.5, NaN]) assert.throws(() => variationSettings(value));
});
test('higher General variance changes speeds, rhythm, burst/recovery lengths and shapes', () => {
  const make = generalVariance => generateProgram({ profile: 'balanced', duration: 1800000, seed: 'dynamic', generalVariance });
  const quiet = make(1), varied = make(100);
  const cycles = result => result.sections.flatMap(p => p.cycles ?? []);
  const q = cycles(quiet), v = cycles(varied);
  const deviation = values => { const mean = values.reduce((a, b) => a + b, 0) / values.length; return Math.sqrt(values.reduce((sum, n) => sum + (n - mean) ** 2, 0) / values.length); };
  const long = result => result.sections.filter(p => p.kind === 'long').map(p => p.end - p.start);
  assert.ok(deviation(long(varied)) > deviation(long(quiet)) * 10);
  const fullCycles = result => result.sections.flatMap(p => (p.cycles ?? []).slice(0, -1)).map(c => c.end - c.start);
  assert.ok(deviation(fullCycles(varied)) > deviation(fullCycles(quiet)) * 10);
  assert.ok(v.filter(p => p.shape !== 'pulse').length / v.length > q.filter(p => p.shape !== 'pulse').length / q.length);
  const peaks = result => cycles(result).filter(c => result.sections.find(p => c.start >= p.start && c.start < p.end)?.kind === 'long').map(c => c.peak);
  assert.ok(deviation(peaks(varied)) > deviation(peaks(quiet)) * 10);
  assert.notEqual(quiet.sections.at(-1).end - quiet.sections.at(-1).start, varied.sections.at(-1).end - varied.sections.at(-1).start);
  assert.equal(quiet.pattern.duration, varied.pattern.duration);
  assert.deepEqual(make(100).pattern.tracks, varied.pattern.tracks);
});
test('shape mixing also works in continuous mode and zero disables it', () => {
  const varied = generateProgram({ ...fixed, mode: 'continuous', shapeMix: 100 });
  assert.ok(new Set(varied.sections[0].cycles.map(c => c.shape)).size > 1);
  const fixedShape = generateProgram({ ...fixed, mode: 'continuous', shapeMix: 0 });
  assert.ok(fixedShape.sections[0].cycles.every(c => c.shape === 'pulse'));
});
test('strong dynamic generation retains motor/valve independence and export compatibility', () => {
  const options = { profile: 'mixed-journey', generalVariance: 100, smoothness: 400, duration: 1800000, seed: 'release' };
  const a = generateProgram(options), b = generateProgram({ ...options, generateValves: true });
  assert.deepEqual(a.pattern.tracks.speed, b.pattern.tracks.speed);
  assert.deepEqual(parseLibrary(JSON.stringify(b.pattern))[0], b.pattern);
  assert.ok(Object.values(b.pattern.tracks).reduce((sum, points) => sum + points.length, 0) <= 15000);
});

test('strong smoothing joins monotone curve tangents without overshooting', () => {
  const { pattern } = generateProgram({ ...fixed, mode: 'continuous', shape: 'sine', smoothness: 400 });
  const points = pattern.tracks.speed;
  let movingTangents = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    const incoming = (b.value - b.in.value) / (b.at - b.in.at);
    const outgoing = (b.out.value - b.value) / (b.out.at - b.at);
    assert.ok(Math.abs(incoming - outgoing) < 1e-8);
    if (Math.abs(incoming) > 1e-8) movingTangents++;
    assert.ok(b.in.value >= Math.min(a.value, b.value) && b.in.value <= Math.max(a.value, b.value));
    assert.ok(b.out.value >= Math.min(b.value, c.value) && b.out.value <= Math.max(b.value, c.value));
  }
  assert.ok(movingTangents > 0);
});

test('all shapes honor minimum rise, peak and fall durations through every smoothing level', () => {
  for (const shape of ['pulse', 'ramp', 'sine', 'triangle', 'random']) for (const smoothness of [0, 65, 100, 250, 400]) {
    const { pattern, sections } = generateProgram({ ...fixed, duration: 20000, mode: 'continuous', transitionTime: 2000, peakHold: 3000, period: 1000, shape, smoothness, smoothLoop: false });
    const cycles = sections.flatMap(p => p.cycles ?? []);
    assert.equal(cycles.length, 2);
    for (const c of cycles) {
      assert.equal(c.riseEnd - c.start, 2000); assert.equal(c.holdEnd - c.riseEnd, 3000); assert.equal(c.fallEnd - c.holdEnd, 2000);
      assert.equal(c.end - c.start, 7000);
      for (const t of [c.riseEnd, c.riseEnd + 1500, c.holdEnd]) assert.equal(valueAt(pattern, 'speed', t), c.peak);
      assert.equal(valueAt(pattern, 'speed', c.fallEnd), 25);
    }
    assert.equal(valueAt(pattern, 'speed', 19000), 25);
    assert.equal(pattern.duration, 20000);
  }
});
test('longer transition settings produce gentler changes with the same speed range', () => {
  const maximumChange = transitionTime => {
    const { pattern } = generateProgram({ ...fixed, duration: 24000, mode: 'continuous', period: 1000, transitionTime, peakHold: 2000, smoothness: 400, smoothLoop: false });
    let maximum = 0;
    for (let t = 10; t <= transitionTime; t += 10) maximum = Math.max(maximum, Math.abs(valueAt(pattern, 'speed', t) - valueAt(pattern, 'speed', t - 10)));
    return maximum;
  };
  assert.ok(maximumChange(3000) < maximumChange(500) / 4);
});
test('timing variance only lengthens minima and all mixed shapes use complete cycles', () => {
  const { pattern, sections } = generateProgram({ ...fixed, duration: 180000, transitionTime: 1200, peakHold: 2200, timingVariation: 50, shapeMix: 100 });
  const cycles = sections.flatMap(p => p.cycles ?? []);
  assert.ok(new Set(cycles.map(c => c.shape)).size > 1);
  for (const c of cycles) {
    assert.ok(c.riseEnd - c.start >= 1200); assert.ok(c.holdEnd - c.riseEnd >= 2200); assert.ok(c.fallEnd - c.holdEnd >= 1200);
    assert.ok(c.transition <= 1800); assert.ok(c.hold <= 3300);
    assert.ok(c.end <= pattern.duration);
  }
  for (const part of sections.filter(p => p.transition)) assert.ok(part.transition >= 1200);
});
test('short bursts and recovery extend while final cooldown and total duration are preserved', () => {
  const { sections, summary, pattern } = generateProgram({ ...fixed, duration: 40000, primary: 1000, secondary: 1000, period: 1000, transitionTime: 2000, peakHold: 3000, pause: 100, cooldown: 8000 });
  for (const part of sections.filter(p => p.cycles)) assert.ok(part.end - part.start >= 7000);
  for (const part of sections.filter(p => p.transition)) assert.ok(part.end - part.start >= 2000);
  assert.equal(pattern.duration, 40000); assert.equal(sections.at(-1).end - sections.at(-1).start, 8000);
  assert.ok(summary.extendedCycles > 0); assert.ok(summary.extendedBursts > 0); assert.ok(summary.extendedRecovery > 0);
  assert.equal(sections[0].start, 0); assert.equal(sections.at(-1).end, 40000);
  for (let i = 1; i < sections.length; i++) assert.equal(sections[i].start, sections[i - 1].end);
});
test('spare time stays at low or recovery speed without a shortened final cycle', () => {
  const { sections, pattern } = generateProgram({ ...fixed, mode: 'continuous', duration: 15000, period: 1000, transitionTime: 2000, peakHold: 2000, smoothLoop: false });
  assert.equal(sections[0].cycles.length, 2);
  assert.equal(sections[0].lowStart, 12000);
  for (const t of [12000, 13500, 15000]) assert.equal(valueAt(pattern, 'speed', t), 25);
});
test('incompatible script length and invalid timing values fail without mutating an existing pattern', () => {
  const source = generatePattern({ duration: 12000 }), before = JSON.stringify(source);
  for (const options of [{ duration: 5000, mode: 'continuous' }, { duration: 10000, cooldown: 8000 }, { duration: 10000, cooldown: 1000, transitionTime: 4000 }]) {
    assert.throws(() => generateProgram({ ...fixed, ...options }, source), /complete cycle.*cooldown/);
    assert.equal(JSON.stringify(source), before);
  }
  for (const invalid of [{ transitionTime: 0 }, { transitionTime: -1 }, { transitionTime: NaN }, { peakHold: -1 }, { peakHold: Infinity }]) assert.throws(() => generatorOptions({ ...fixed, ...invalid }));
});
test('zero peak hold is supported and generated valve events align with the completed schedule', () => {
  for (const valves of ['alternate', 'together', 'closed']) {
    const { pattern, sections } = generateProgram({ ...fixed, duration: 18000, mode: 'continuous', period: 1000, transitionTime: 2000, peakHold: 0, generateValves: true, valves });
    for (const c of sections.flatMap(p => p.cycles ?? [])) {
      assert.equal(c.holdEnd, c.riseEnd);
      assert.equal(valueAt(pattern, 'plus', c.start), false);
      assert.equal(valueAt(pattern, 'minus', c.start), valves === 'alternate');
      if (valves !== 'closed') {
        assert.equal(valueAt(pattern, 'plus', c.riseEnd), true);
        assert.equal(valueAt(pattern, 'minus', c.riseEnd), valves === 'together');
      }
    }
  }
});
