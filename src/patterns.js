import { validateImportProject } from './funscript-project.js';
import { bezierValueAt } from './curves.js';

export const TRACKS = ['speed', 'plus', 'minus'];
export const MAX_DURATION = Number.MAX_SAFE_INTEGER;
export const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
export const clone = value => structuredClone(value);
export const uid = () => globalThis.crypto.randomUUID();

export function validatePattern(value) {
  if (!value || typeof value !== 'object' || value.version !== 1) throw Error('Unsupported pattern format. Expected version 1.');
  if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 100) throw Error('Pattern name must contain 1–100 characters.');
  if (!Number.isFinite(value.duration) || value.duration < 250 || value.duration > MAX_DURATION) throw Error('Pattern duration must be at least 0.25 seconds and within accurately representable time.');
  if (!['linear', 'step', 'bezier'].includes(value.interpolation)) throw Error('Unknown speed interpolation.');
  const tracks = {};
  let total = 0;
  for (const track of TRACKS) {
    const points = value.tracks?.[track];
    if (!Array.isArray(points) || !points.length || points.length > 10_000) throw Error(`Invalid ${track} track (1–10,000 points required).`);
    total += points.length;
    let last = -1;
    tracks[track] = points.map(p => {
      if (!p || !Number.isFinite(p.at) || p.at < 0 || p.at > value.duration || p.at <= last) throw Error(`${track} times must be unique, sorted, and within the pattern.`);
      if (track === 'speed' ? !Number.isFinite(p.value) || p.value < 0 || p.value > 100 : typeof p.value !== 'boolean') throw Error(`Invalid ${track} value.`);
      last = p.at;
      const point = { at: p.at, value: p.value };
      if (track === 'speed') {
        for (const side of ['in', 'out']) if (p[side] !== undefined) {
          const h = p[side];
          if (!h || !Number.isFinite(h.at) || !Number.isFinite(h.value) || h.at < 0 || h.at > value.duration || h.value < 0 || h.value > 100 || (side === 'in' ? h.at > p.at : h.at < p.at)) throw Error(`Invalid ${side} curve handle.`);
          point[side] = { at: h.at, value: h.value };
        }
        if (p.tangent !== undefined) {
          if (!['smooth', 'corner'].includes(p.tangent)) throw Error('Unknown tangent mode.');
          point.tangent = p.tangent;
        }
      }
      return point;
    });
    if (points[0].at !== 0) throw Error(`The ${track} track must begin at zero.`);
  }
  if (total > 15_000) throw Error('Pattern has too many points.');
  const result = { version: 1, id: typeof value.id === 'string' && value.id.length <= 100 ? value.id : uid(), name: value.name.trim(), duration: value.duration, interpolation: value.interpolation, tracks };
  if (value.funscriptImport !== undefined) result.funscriptImport = validateImportProject(value.funscriptImport);
  if (value.experimental !== undefined) {
    if (value.experimental?.version !== 1 || typeof value.experimental.recipe !== 'object' || !value.experimental.recipe || JSON.stringify(value.experimental).length > 750000) throw Error('Invalid experimental recipe metadata.');
    result.experimental = clone(value.experimental);
  }
  if (value.sequencer !== undefined) {
    const steps = value.sequencer?.steps;
    if (!Number.isInteger(steps) || steps < 2 || steps > 32) throw Error('A step sequence must contain 2–32 steps.');
    // The grid describes motor speed. Valve event times remain independent.
    // Off-grid speed edits drop the hint while preserving the original events.
    if (result.interpolation === 'step' && tracks.speed.length === steps && tracks.speed.every((p, i) => Math.abs(p.at - i * result.duration / steps) < 0.000001 && !p.in && !p.out)) result.sequencer = { steps };
  }
  return result;
}

export function valueAt(pattern, track, time) {
  const points = pattern.tracks[track];
  let lo = 0, hi = points.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (points[mid].at <= time) lo = mid; else hi = mid - 1;
  }
  const a = points[lo], b = points[lo + 1];
  if (track !== 'speed' || pattern.interpolation === 'step' || !b || time <= a.at) return a.value;
  if (pattern.interpolation === 'bezier') return bezierValueAt(points, lo, time);
  return a.value + (b.value - a.value) * clamp((time - a.at) / (b.at - a.at), 0, 1);
}

export function generatePattern({ type = 'pulse', duration = 20_000, period = 4_000, low = 20, high = 55, valves = 'alternate' } = {}) {
  if (!['pulse', 'ramp', 'sine'].includes(type) || !['closed', 'alternate', 'together'].includes(valves)) throw Error('Unknown generator setting.');
  if (![duration, period, low, high].every(Number.isFinite) || duration < 250 || duration > MAX_DURATION || period < 250 || low < 0 || high > 100 || low > high) throw Error('Check generator duration, period, and speed range.');
  const speed = [], plus = [], minus = [];
  const step = type === 'sine' ? Math.max(100, period / 24) : period / 2;
  for (let at = 0; at < duration; at += step) {
    if (speed.length > 10_000) throw Error('Too many points. Increase the period or reduce duration.');
    const phase = (at % period) / period;
    let value = phase < 0.5 ? low : high;
    if (type === 'ramp') value = low + (high - low) * (1 - Math.abs(phase * 2 - 1));
    if (type === 'sine') value = low + (high - low) * (1 - Math.cos(phase * Math.PI * 2)) / 2;
    speed.push({ at: Math.round(at), value: Math.round(value) });
  }
  for (let at = 0; at < duration; at += period / 2) {
    const open = Math.round(at / (period / 2)) % 2 === 1;
    plus.push({ at: Math.round(at), value: valves !== 'closed' && open });
    minus.push({ at: Math.round(at), value: valves === 'alternate' ? !open : valves === 'together' && open });
  }
  speed.push({ at: duration, value: low });
  return validatePattern({ version: 1, id: uid(), name: `${type[0].toUpperCase() + type.slice(1)} study`, duration, interpolation: type === 'pulse' ? 'step' : 'linear', tracks: { speed, plus, minus } });
}

export function parseLibrary(text) {
  if (text.length > 50_000_000) throw Error('Library import is limited to 50 MB.');
  const data = JSON.parse(text);
  const list = data.kind === 'vacuglide-library' && data.version === 1 ? data.patterns : [data];
  if (!Array.isArray(list) || list.length > 100) throw Error('A library can contain up to 100 patterns.');
  return list.map(validatePattern);
}

export function recordPoint(points, at, value) {
  const time = Math.max(0, Math.round(at));
  const last = points.at(-1);
  if (last?.at === time) last.value = value;
  else if (!last || last.value !== value) points.push({ at: time, value });
}

export function resizePattern(value, duration) {
  const pattern = validatePattern(value);
  if (!Number.isFinite(duration) || duration < 250 || duration > MAX_DURATION) throw Error('Sequence length must be at least 0.25 seconds and within accurately representable time.');
  const ratio = duration / pattern.duration;
  const scaleTime = at => at === pattern.duration ? duration : at * ratio;
  const tracks = Object.fromEntries(TRACKS.map(track => [track, pattern.tracks[track].map(point => {
    const scaled = { ...point, at: scaleTime(point.at) };
    for (const side of ['in', 'out']) if (point[side]) scaled[side] = { ...point[side], at: scaleTime(point[side].at) };
    return scaled;
  })]));
  return validatePattern({ ...pattern, duration, tracks });
}
