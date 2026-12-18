import { isSequence, clipRanges, playableValueAt } from './sequences.js';
import { clamp, clone, uid, validatePattern, valueAt } from './patterns.js';

export const DEFAULT_EXPERIMENT = {
  name: 'Rhythm experiment', duration: 30000, cycle: 6000, source: 'manual', mode: 'constant', speed: 20, gain: 1, maxSpeed: 60, offset: 0,
  direction: { enabled: true, up: { plus: false, minus: true }, down: { plus: true, minus: false } },
  zones: { enabled: false, low: 20, high: 80, lowState: { plus: true, minus: false }, highState: { plus: false, minus: true } },
  pulses: { enabled: false, start: .1, width: .15, every: 1, state: { plus: true, minus: null } },
};
const finite = (n, low, high, label) => { if (!Number.isFinite(n) || n < low || n > high) throw Error(`${label} must be between ${low} and ${high}.`); return n; };
export function parseFunscript(text) {
  if (text.length > 5000000) throw Error('Funscript limit: 5 MB.');
  const data = JSON.parse(text), actions = data.actions;
  if (!Array.isArray(actions) || actions.length < 3 || actions.length > 5000) throw Error('Import 3–5,000 funscript actions.');
  let previous = -1;
  const result = actions.map(p => {
    finite(p.at, 0, Number.MAX_SAFE_INTEGER, 'Action time'); finite(p.pos, 0, 100, 'Position');
    if (p.at <= previous) throw Error('Funscript times must be unique and increasing.'); previous = p.at;
    return { at: p.at, pos: p.pos };
  });
  if (result[0].at > 0) result.unshift({ at: 0, pos: result[0].pos });
  if (result.at(-1).at < 250) throw Error('Funscript must last at least 0.25 seconds.');
  return result;
}
export function cycleRanges(actions) {
  const turns = []; let direction = 0;
  for (let i = 0; i < actions.length - 1; i++) {
    const next = Math.sign(actions[i+1].pos - actions[i].pos);
    if (!next) continue;
    if (direction && next !== direction) turns.push(actions[i].at);
    direction = next;
  }
  // Only infer a boundary endpoint when its adjacent movement reaches the same
  // turning level later. Partial leading/trailing motion remains uncalibrated.
  if (actions.length > 2 && (actions[0].pos === Math.min(...actions.map(p => p.pos)) || actions[0].pos === Math.max(...actions.map(p => p.pos)))) turns.unshift(0);
  if (actions.at(-1).pos === actions[0].pos && turns[0] === 0) turns.push(actions.at(-1).at);
  const ranges = [];
  for (let i = 0; i + 2 < turns.length; i += 2) ranges.push({ start: turns[i], end: turns[i + 2] });
  return ranges;
}
export function observedCalibration(marks, speed, name = 'Calibration') {
  finite(speed, 1, 100, 'Motor speed');
  if (!Array.isArray(marks) || marks.length < 4 || marks.some((t, i) => !Number.isFinite(t) || (i && t <= marks[i - 1]))) throw Error('Mark at least four successive visits to the same turning point.');
  const periods = marks.slice(1).map((t, i) => t - marks[i]), mean = periods.reduce((a, b) => a + b) / periods.length;
  return { speed, cpm: 60000 / mean, cycles: periods.length, elapsed: marks.at(-1) - marks[0], variation: Math.sqrt(periods.reduce((n, t) => n + (t - mean) ** 2, 0) / periods.length) / mean, name: String(name).slice(0, 100), observedAt: new Date().toISOString() };
}
export function calibrationSpeed(cpm, profile) {
  const samples = profile?.samples?.filter(p => Number.isFinite(p.cpm) && p.cpm > 0 && Number.isFinite(p.speed) && p.speed >= 0 && p.speed <= 100).sort((a, b) => a.cpm - b.cpm) || [];
  if (!samples.length || cpm < samples[0].cpm - .0001 || cpm > samples.at(-1).cpm + .0001) throw Error(`Extend calibration to cover ${cpm.toFixed(1)} complete cycles/min.`);
  const upper = samples.findIndex(p => p.cpm >= cpm);
  if (upper <= 0) return samples[0].speed;
  const a = samples[upper - 1], b = samples[upper];
  if (b.speed < a.speed) throw Error('Calibration samples conflict. Repeat the observations.');
  return a.speed + (b.speed - a.speed) * (cpm - a.cpm) / (b.cpm - a.cpm || 1);
}
export function compileExperiment(input, profile = null, { preview = false } = {}) {
  const coverageErrors = new Set();
  const r = clone(input);
  finite(r.duration, 250, Number.MAX_SAFE_INTEGER, 'Test duration'); finite(r.cycle, 500, Number.MAX_SAFE_INTEGER, 'Cycle duration');
  finite(r.speed, 0, 100, 'Motor speed'); finite(r.maxSpeed, 0, 100, 'Maximum speed'); finite(r.gain, .01, 100, 'Movement gain'); finite(r.offset, -3600000, 3600000, 'Valve offset');
  if (!['manual', 'funscript'].includes(r.source) || !['constant', 'velocity', 'calibrated'].includes(r.mode)) throw Error('Unknown experiment source or motor mode.');
  finite(r.zones.low, 0, 100, 'Lower zone'); finite(r.zones.high, 0, 100, 'Upper zone'); if (r.zones.low >= r.zones.high) throw Error('Lower zone must be below upper zone.');
  finite(r.pulses.start, 0, 1, 'Pulse phase'); finite(r.pulses.width, .001, 1, 'Pulse width'); finite(r.pulses.every, 1, 10000, 'Pulse repeat');
  if (!Number.isInteger(r.pulses.every) || r.pulses.start + r.pulses.width > 1) throw Error('Pulse must fit within a complete cycle; repeat must be a whole number.');
  for (const state of [r.direction.up, r.direction.down, r.zones.lowState, r.zones.highState, r.pulses.state]) for (const t of ['plus', 'minus']) if (![true, false, null].includes(state?.[t])) throw Error('Choose Open, Closed or Inherit for each rule.');
  let actions, cycles;
  if (r.source === 'funscript') {
    actions = parseFunscript(JSON.stringify({ actions: r.actions })); r.duration = actions.at(-1).at;
    cycles = cycleRanges(actions);
  } else {
    if (r.duration / r.cycle > 2000) throw Error('Use fewer than 2,000 cycles per generated test.');
    actions = [{ at: 0, pos: 0 }]; cycles = [];
    for (let at = 0; at < r.duration; at += r.cycle) {
      cycles.push({ start: at, end: at + r.cycle });
      for (const [phase, pos] of [[.5, 100], [1, 0]]) if (at + phase * r.cycle <= r.duration) actions.push({ at: at + phase * r.cycle, pos });
    }
    if (actions.at(-1).at < r.duration) { const phase = r.duration % r.cycle / r.cycle; actions.push({ at: r.duration, pos: phase < .5 ? phase * 200 : (1 - phase) * 200 }); }
  }
  let cursor = 0;
  function motion(time) {
    while (cursor && actions[cursor].at > time) cursor--;
    while (cursor + 1 < actions.length - 1 && actions[cursor + 1].at <= time) cursor++;
    const a = actions[cursor], b = actions[cursor + 1] || a, delta = b.pos - a.pos, dt = b.at - a.at;
    return { pos: a.pos + (dt ? delta * clamp((time - a.at) / dt, 0, 1) : 0), direction: Math.sign(delta), velocity: dt ? Math.abs(delta) / dt * 1000 : 0 };
  }
  const edges = new Set([0, r.duration]);
  for (const a of actions) { edges.add(a.at); const shifted = ((a.at + r.offset) % r.duration + r.duration) % r.duration; edges.add(shifted); }
  for (let i = 0; i < actions.length - 1; i++) for (const threshold of [r.zones.low, r.zones.high]) {
    const a = actions[i], b = actions[i + 1], t = (threshold - a.pos) / (b.pos - a.pos);
    if (t > 0 && t < 1) edges.add(((a.at + t * (b.at - a.at) + r.offset) % r.duration + r.duration) % r.duration);
  }
  for (const [i, c] of cycles.entries()) if (i % r.pulses.every === 0) for (const phase of [r.pulses.start, r.pulses.start + r.pulses.width]) edges.add(((c.start + phase * (c.end - c.start) + r.offset) % r.duration + r.duration) % r.duration);
  const times = [...edges].sort((a, b) => a - b).filter((t, i, a) => !i || t - a[i - 1] > .001);
  if (times.length > 4500) throw Error('Generated test is too detailed. Use a shorter test or fewer actions.');
  const tracks = { speed: [], plus: [], minus: [] };
  for (const at of times) {
    const m = motion(Math.min(at + .00001, r.duration)), phaseTime = ((at - r.offset) % r.duration + r.duration) % r.duration, v = motion(phaseTime + .00001);
    let speed = r.speed;
    if (r.mode === 'velocity') speed = m.velocity * r.gain;
    if (r.mode === 'calibrated') {
      if (m.direction === 0) speed = 0;
      else { const c = cycles.find(c => at >= c.start && at < c.end) || (at === r.duration ? cycles.at(-1) : null); try { if (!c) throw Error('Calibrated mode needs complete cycles covering this source. Use constant/movement mode or trim incomplete motion.'); speed = calibrationSpeed(60000 / (c.end - c.start), profile); } catch (error) { if (!preview) throw error; coverageErrors.add(error.message); speed = 0; } }
    }
    if (r.mode === 'calibrated' && speed > r.maxSpeed + .00001) { const message = 'Calibrated speed exceeds Maximum speed. Raise the cap explicitly or choose another rhythm.'; if (!preview) throw Error(message); coverageErrors.add(message); speed = 0; }
    tracks.speed.push({ at, value: clamp(speed, 0, r.maxSpeed) });
    const state = { plus: false, minus: false }, apply = s => { for (const t of ['plus', 'minus']) if (s?.[t] !== null && s?.[t] !== undefined) state[t] = s[t]; };
    if (r.direction.enabled) { let direction = v.direction; if (!direction) { let i = actions.findIndex(p => p.at >= phaseTime); if (i < 0) i = actions.length - 1; while (i > 0 && !direction) { direction = Math.sign(actions[i].pos - actions[i-1].pos); i--; } } apply(direction >= 0 ? r.direction.up : r.direction.down); }
    if (r.zones.enabled) { if (v.pos <= r.zones.low) apply(r.zones.lowState); else if (v.pos >= r.zones.high) apply(r.zones.highState); }
    const ci = cycles.findIndex(c => phaseTime >= c.start && phaseTime < c.end), c = cycles[ci];
    if (r.pulses.enabled && c && ci % r.pulses.every === 0) { const f = (phaseTime + .00001 - c.start) / (c.end - c.start); if (f >= r.pulses.start && f < r.pulses.start + r.pulses.width) apply(r.pulses.state); }
    for (const t of ['plus', 'minus']) if (!tracks[t].length || tracks[t].at(-1).value !== state[t]) tracks[t].push({ at, value: state[t] });
  }
  // Speed is a target state, not a position. Compress identical targets.
  tracks.speed = tracks.speed.filter((p, i, a) => !i || p.value !== a[i - 1].value);
  return validatePattern({ version: 1, id: uid(), name: String(r.name || 'Experiment').slice(0, 100), duration: r.duration, interpolation: 'step', tracks, experimental: { version: 1, recipe: r, profile: profile ? clone(profile) : null, ...(coverageErrors.size ? { coverageErrors: [...coverageErrors] } : {}) } });
}

export const isExperimental = pattern => !!pattern?.experimental || !!pattern?.clips?.some(c => c.pattern?.experimental);
export function commandPlan(pattern, { interval = 500, rate = 1, offset = 0, loop = true, latency = 0 } = {}) {
  finite(interval, 1, 10000, 'Command interval'); finite(rate, .01, 100, 'Playback rate');
  const coverageMissing = pattern.experimental?.coverageErrors?.length || pattern.clips?.some(c=>c.pattern?.experimental?.coverageErrors?.length);
  const duration = pattern.duration, requests = []; let previous = { speed: null, plus: null, minus: null };
  const passes = loop ? 2 : 1;
  if (duration * passes / 50 > 500000) throw Error('Test is too long for timing analysis. Use a shorter section.');
  const edges = new Set([0]);
  if (isSequence(pattern)) {
    for (const range of clipRanges(pattern)) {
      edges.add(range.previousEnd); edges.add(range.transitionStart); edges.add(range.start);
      if (!range.clip.pattern) continue;
      const c = range.clip, source = c.pattern;
      for (let base = 0; base < c.duration; base += c.mode === 'stretch' ? c.duration : source.duration) for (const track of Object.values(source.tracks)) for (const p of track) { const t = range.start + base + p.at * (c.mode === 'stretch' ? c.duration / source.duration : 1); if (t <= range.end) edges.add(t); if (edges.size > 200000) throw Error('Sequence is too detailed for timing analysis.'); }
    }
  } else for (const track of Object.values(pattern.tracks)) for (const p of track) edges.add(p.at);
  if (pattern.interpolation !== 'step') for (let t = 0; t < duration; t += 50) edges.add(t);
  for (let pass = 0; pass < passes; pass++) for (const t of [...edges].sort((a, b) => a - b)) {
    if (loop && t === duration) continue;
    for (const track of ['speed', 'plus', 'minus']) {
      const base = playableValueAt(pattern, track, t), value = track === 'speed' ? Math.round(base === 0 ? 0 : clamp(base + offset, 0, 100)) : base;
      if (previous[track] !== value) requests.push({ track, value, at: (t + pass * duration) / rate, startup: pass === 0 && t === 0 }); previous[track] = value;
    }
  }
  let available = 0, worst = 0, lastValve = {}; let compressedPulse = false;
  const service = Math.max(interval, latency) * 1.1;
  // Shared curve experiments use the same latest-speed queue semantics as the
  // engine. Valve edges remain distinct; no valve event is discarded here.
  if (pattern.experimental?.workspace || pattern.experimental?.comparison || pattern.clips?.some(c=>c.pattern?.experimental?.workspace || c.pattern?.experimental?.comparison)) {
    const queued = [], sent = []; let next = 0;
    const dispatch = () => { const r = queued.shift(); const at = Math.max(next, r.at); sent.push({ ...r, plannedDispatch: at }); next = at + service; };
    for (const r of requests) {
      while (queued.length && next <= r.at) dispatch();
      if (r.track === 'speed') { const old = queued.findIndex(p => p.track === 'speed'); if (old >= 0) queued.splice(old, 1); }
      queued.push(r);
      if (next <= r.at) dispatch();
    }
    while (queued.length) dispatch();
    requests.length = 0; for (const request of sent) requests.push(request);
  }
  for (const r of requests) { r.dispatch = r.plannedDispatch ?? Math.max(r.at, available); r.delay = r.dispatch - r.at; if (r.track !== 'speed') { const old = lastValve[r.track]; if (old && r.at - old.at < service - .001) compressedPulse = true; lastValve[r.track] = r; } available = r.dispatch + service; if (!r.startup) worst = Math.max(worst, r.delay); }
  const curveWorkspace = pattern.experimental?.workspace || pattern.experimental?.comparison || pattern.clips?.some(c=>c.pattern?.experimental?.workspace || c.pattern?.experimental?.comparison);
  const tolerance = Math.max(interval * 2, latency * 2, 150, curveWorkspace ? service * 3 : 0);
  return { requests, worst, tolerance, feasible: !coverageMissing && !compressedPulse && worst <= tolerance, compressedPulse, interval, latency, rate, offset, loop };
}
export function adjustedExperiments(recipe, profile, options) {
  const candidates = [];
  for (const kind of ['slower', 'reduced']) {
    let found = null;
    for (const factor of [1.5, 2, 3, 4, 6, 8, 12, 16]) {
      const r = clone(recipe);
      if (kind === 'slower') { r.duration *= factor; r.cycle *= factor; r.offset *= factor; if (r.actions) r.actions = r.actions.map(a => ({ ...a, at: a.at * factor })); }
      else { r.pulses.every = Math.ceil(factor); if (factor >= 3) r.zones.enabled = false; if (factor >= 6) r.direction.enabled = false; }
      try { const pattern = compileExperiment(r, profile), plan = commandPlan(pattern, options); if (plan.feasible) { pattern.experimental.requestedRecipe = clone(recipe); pattern.experimental.adjustment = { kind, factor }; found = { kind, factor, pattern, plan }; break; } } catch { /* No extrapolation or invalid candidate. */ }
    }
    if (found) candidates.push(found);
  }
  return candidates;
}
