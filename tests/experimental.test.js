import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_EXPERIMENT, compileExperiment, parseFunscript, calibrationSpeed, observedCalibration, commandPlan, adjustedExperiments, cycleRanges } from '../src/experimental.js';
import { valueAt, validatePattern, clone } from '../src/patterns.js';
import { PlaybackEngine } from '../src/engine.js';
import { SimulatedDevice } from '../src/api.js';

const recipe = () => clone(DEFAULT_EXPERIMENT);
test('manual generation is deterministic, finite and preserves its self-contained recipe', () => {
  const a = compileExperiment(recipe()), b = compileExperiment(recipe());
  assert.deepEqual(a.tracks, b.tracks); assert.equal(a.duration, 30000);
  assert.equal(valueAt(a, 'speed', 5000), 20);
  assert.equal(valueAt(a, 'plus', 2999), false); assert.equal(valueAt(a, 'plus', 3000), true);
  assert.deepEqual(validatePattern(JSON.parse(JSON.stringify(a))).experimental, a.experimental);
});
test('pulse overrides zones, then returns to current underlying state', () => {
  const r = recipe(); r.duration = r.cycle = 10000; r.zones.enabled = true;
  r.pulses = { enabled: true, start: .3, width: .25, every: 1, state: { plus: true, minus: null } };
  const p = compileExperiment(r);
  assert.equal(valueAt(p, 'plus', 2000), false);
  assert.equal(valueAt(p, 'plus', 4500), true); // pulse beats upper zone
  assert.equal(valueAt(p, 'plus', 5500), false); // upper zone still active
  assert.equal(valueAt(p, 'plus', 7000), true); // falling direction now active
});
test('every-N cycle pulses and offsets move complete actions', () => {
  const r = recipe(); r.direction.enabled = false; r.pulses.enabled = true; r.pulses.every = 2; r.offset = 200;
  const p = compileExperiment(r);
  assert.equal(valueAt(p, 'plus', 799), false); assert.equal(valueAt(p, 'plus', 801), true);
  assert.equal(valueAt(p, 'plus', 1701), false); assert.equal(valueAt(p, 'plus', 6801), false);
  assert.equal(valueAt(p, 'plus', 12801), true);
});
test('funscript validates timestamps and distinguishes movement velocity from position', () => {
  const actions = parseFunscript(JSON.stringify({ actions: [{at:0,pos:0},{at:1000,pos:100},{at:3000,pos:0}] }));
  const r = recipe(); r.source = 'funscript'; r.actions = actions; r.mode = 'velocity'; r.maxSpeed = 100; r.gain = .5;
  const p = compileExperiment(r);
  assert.equal(p.duration, 3000); assert.equal(valueAt(p, 'speed', 500), 50); assert.equal(valueAt(p, 'speed', 1500), 25);
  for (const actions of [[{at:0,pos:0},{at:0,pos:100},{at:1000,pos:0}], [{at:0,pos:0},{at:1000,pos:101},{at:2000,pos:0}]]) assert.throws(() => parseFunscript(JSON.stringify({actions})));
  assert.throws(() => parseFunscript('{'));
  assert.deepEqual(cycleRanges([{at:0,pos:100},{at:1000,pos:0},{at:2000,pos:100}]), [{start:0,end:2000}]);
});
test('guided observations calculate complete cycles and calibration never extrapolates', () => {
  const s = observedCalibration([0,2000,4000,6000],20,'Setup');
  assert.equal(s.cpm,30); assert.equal(s.cycles,3); assert.equal(s.variation,0);
  const profile = { samples: [{speed:10,cpm:10},{speed:30,cpm:30}] };
  assert.equal(calibrationSpeed(20,profile),20);
  assert.throws(() => calibrationSpeed(31,profile), /Extend calibration/);
  assert.throws(() => observedCalibration([0,100,100,200],20));
  const r=recipe(); r.mode='calibrated'; r.cycle=3000;
  assert.equal(valueAt(compileExperiment(r,profile),'speed',0),20);
  r.cycle=1000; assert.throws(() => compileExperiment(r,profile), /Extend calibration/);
});
test('out-of-coverage calibration still previews intended motion and valves but cannot play', () => {
  const r = recipe(); r.mode = 'calibrated';
  const p = compileExperiment(r, null, { preview: true });
  assert.ok(p.experimental.coverageErrors.length);
  assert.ok(p.tracks.plus.length > 1);
  assert.equal(commandPlan(p).feasible, false);
  const e = new PlaybackEngine(); e.load(p);
  assert.throws(() => e.checkTiming(), /timing exceeds/);
});
test('pacing analysis detects skipped short pulses, serial skew and loop demand', () => {
  const r=recipe(); r.direction.enabled=false; r.pulses.enabled=true; r.pulses.start=.2; r.pulses.width=.01;
  const p=compileExperiment(r), plan=commandPlan(p);
  assert.equal(plan.feasible,false); assert.equal(plan.compressedPulse,true);
  assert.equal(plan.requests[1].dispatch-plan.requests[0].dispatch,550);
  assert.ok(commandPlan(compileExperiment(recipe())).feasible);
  assert.ok(plan.requests.some(p=>p.at>=30000));
});
test('adjustments retain original, preserve complete pulse closures and provide both methods', () => {
  const r=recipe(); r.cycle=1000; const before=clone(r);
  const candidates=adjustedExperiments(r,null,{});
  assert.deepEqual(r,before); assert.deepEqual(candidates.map(c=>c.kind),['slower','reduced']);
  for(const c of candidates) assert.equal(c.plan.feasible,true);
  assert.equal(candidates[1].pattern.duration,r.duration);
  assert.ok(candidates[0].pattern.duration>r.duration);
});
test('experimental playback rechecks actual pacing and freezes time/valves during Quick set', async () => {
  let time=0; const e=new PlaybackEngine({now:()=>time,interval:1}); await e.attach(new SimulatedDevice({delay:0}));
  const r=recipe(); r.duration=6000; e.load(compileExperiment(r)); e.start();
  e.toggleQuickSet(11); const valves={plus:e.desired.plus,minus:e.desired.minus};
  time+=600; e.tick(); assert.equal(e.position,0); assert.equal(e.desired.speed,11); assert.equal(e.desired.plus,valves.plus); assert.equal(e.desired.minus,valves.minus);
  e.toggleQuickSet(); time+=100; e.tick(); assert.equal(e.position,100);
  await e.stop();
  r.cycle=500; e.queue.interval=500; e.load(compileExperiment(r)); assert.throws(()=>e.start(), /timing exceeds/); assert.equal(e.playing,false);
});
test('invalid settings fail atomically without generating corrupt scripts', () => {
  for(const [key,value] of [['speed',NaN],['cycle',0],['duration',Infinity],['mode','bogus']]) {const r=recipe();r[key]=value;assert.throws(()=>compileExperiment(r));}
  const r=recipe();r.pulses.start=.9;r.pulses.width=.2;assert.throws(()=>compileExperiment(r),/fit within/);
});
test('a released manual hold cancels its pending valve command before automated control resumes', async () => {
  const e = new PlaybackEngine({ interval: 1 }); const device = new SimulatedDevice({ delay: 0 });
  await e.attach(device);
  let release; const gate = new Promise(resolve => { release = resolve; });
  const originalSpeed = device.speed.bind(device), originalValve = device.valve.bind(device), valves = [];
  device.speed = async value => { await gate; return originalSpeed(value); };
  device.valve = async (track, value) => { valves.push({ track, value }); return originalValve(track, value); };
  e.load(compileExperiment(recipe())); e.start();
  const hold = e.beginValveHold(true, ['plus']); e.endValveHold(hold);
  release(); await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(e.desired.plus, false);
  assert.equal(valves.some(v => v.track === 'plus' && v.value), false);
  await e.stop();
});
