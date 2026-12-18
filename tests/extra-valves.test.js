import test from 'node:test';
import assert from 'node:assert/strict';
import { generateProgram, generatorOptions } from '../src/generator.js';
import { activeValveSpans } from '../src/extra-valves.js';
import { valueAt, generatePattern, validatePattern } from '../src/patterns.js';
const options = { profile: 'flowing-waves', duration: 60000, seed: 'extra-test', generateValves: true, extraValveActions: true, extraValveTiming: 'regular', extraValveGap: 3000, extraValveDurationMode: 'fixed', extraValveDuration: 2000, extraValveStates: ['both'] };
test('temporary actions replace both tracks and restore the moving base rhythm at the exact end', () => {
  const base = generateProgram({ ...options, extraValveActions: false });
  const result = generateProgram(options);
  assert.deepEqual(result.pattern.tracks.speed, base.pattern.tracks.speed);
  assert.equal(result.valveActions[0].start, 3000); assert.equal(result.valveActions[1].start, 8000);
  for (const action of result.valveActions) {
    assert.equal(valueAt(result.pattern, 'plus', action.start), true);
    assert.equal(valueAt(result.pattern, 'minus', action.end - .001), true);
    if (action.end < options.duration) for (const t of ['plus', 'minus']) assert.equal(valueAt(result.pattern, t, action.end), valueAt(base.pattern, t, action.end));
  }
  assert.deepEqual(validatePattern(result.pattern), result.pattern);
});
test('base event at an action end wins, while events inside are suppressed', () => {
  const o = { ...options, duration: 30000, waveDuration: 30000, durationVariation: 0, riseFallVariation: 0, asymmetry: 50, extraValveGap: 10000, extraValveDuration: 5000, extraValveStates: ['closed'] };
  const result = generateProgram(o);
  assert.equal(valueAt(result.pattern, 'plus', 14999), false);
  assert.equal(valueAt(result.pattern, 'plus', 15000), true);
  const spanning = generateProgram({ ...o, extraValveDuration: 10000 });
  assert.equal(valueAt(spanning.pattern, 'plus', 16000), false);
  assert.equal(valueAt(spanning.pattern, 'plus', 20000), true);
});
test('irregular timing reproduces seeds and changing states preserves timing and speed', () => {
  const o = { ...options, extraValveTiming: 'irregular', extraValveDurationMode: 'range' };
  const a = generateProgram(o), b = generateProgram(o), c = generateProgram({ ...o, extraValveStates: ['closed', 'plus'] }), d = generateProgram({ ...o, seed: 'different' });
  assert.deepEqual(a.pattern.tracks, b.pattern.tracks);
  assert.deepEqual(a.valveActions.map(({start,end}) => [start,end]), c.valveActions.map(({start,end}) => [start,end]));
  assert.deepEqual(a.pattern.tracks.speed, c.pattern.tracks.speed);
  assert.notDeepEqual(a.valveActions, d.valveActions);
  for (let i=0;i<a.valveActions.length;i++) {
    const action=a.valveActions[i]; assert.ok(action.end-action.start >= 1000 && action.end-action.start <= 2000);
    const gap=action.start-(a.valveActions[i-1]?.end ?? 0); assert.ok(gap>=3000 && gap<=8000);
  }
});
test('active-only uses explicit phases, excludes recovery despite high recovery speeds, and flow valleys remain active', () => {
  const o = { ...options, profile: 'balanced', mode: 'long-short', duration: 180000, extraValvePlacement: 'active', pauseLow: 90, pauseHigh: 100, cooldownLow: 90, cooldownHigh: 100 };
  const r = generateProgram(o), spans=activeValveSpans(r);
  assert.ok(r.valveActions.length>0);
  for (const action of r.valveActions) assert.ok(spans.some(([a,b])=>action.start>=a && action.end<=b));
  assert.deepEqual(activeValveSpans(generateProgram(options)), [[0,60000]]);
});
test('master off retains existing tracks, extra off keeps the base, and disabled settings ignore invalid extras', () => {
  const existing=generatePattern({duration:60000,period:8000});
  const kept=generateProgram({...options,generateValves:false,extraValveGap:NaN,extraValveStates:[]},existing);
  for(const t of ['plus','minus']) assert.deepEqual(kept.pattern.tracks[t], existing.tracks[t].filter(p=>p.at<=60000));
  assert.equal(kept.valveActions.length,0);
  assert.deepEqual(generateProgram({...options,extraValveActions:false}).pattern.tracks,generateProgram({...options,extraValveActions:false,extraValveStates:[]}).pattern.tracks);
});
test('actions do not overlap and sub-second clipped tails are skipped', () => {
  const r=generateProgram({...options,duration:9500,extraValveGap:3000,extraValveDuration:3500});
  assert.deepEqual(r.valveActions.map(({start,end})=>[start,end]),[[3000,6500]]);
  const clipped=generateProgram({...options,duration:8000,extraValveDuration:6000});
  assert.deepEqual(clipped.valveActions.map(({start,end})=>[start,end]),[[3000,8000]]);
  const base=generateProgram({...options,duration:8000,extraValveActions:false});
  for(const t of ['plus','minus']) assert.equal(valueAt(clipped.pattern,t,8000),valueAt(base.pattern,t,8000));
});
test('invalid controls fail without changing existing data and excessive results fail clearly', () => {
  for(const invalid of [{extraValveGap:999},{extraValveStates:[]},{extraValveStates:['unknown']},{extraValveTiming:'bad'},{extraValveDurationMode:'range',extraValveDurationMin:3000,extraValveDurationMax:1000}]) assert.throws(()=>generatorOptions({...options,...invalid}));
  const existing=generatePattern(),before=JSON.stringify(existing);
  assert.throws(()=>generateProgram({...options,duration:40000000,waveDuration:40000000,extraValveGap:1000,extraValveDuration:1000},existing),/Too many.*(actions|points)/);
  assert.equal(JSON.stringify(existing),before);
});

test('master-off retention preserves a terminal restoration at the unchanged end time', () => {
 const source=generateProgram({...options,duration:8000,extraValveDuration:6000}).pattern;
 const retained=generateProgram({...options,duration:8000,generateValves:false},source).pattern;
 for(const t of ['plus','minus']) assert.deepEqual(retained.tracks[t],source.tracks[t]);
});
