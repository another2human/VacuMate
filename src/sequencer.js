import { TRACKS, uid, validatePattern, valueAt } from './patterns.js';

export function stepCountOf(pattern) {
  const n = pattern.sequencer?.steps;
  if (!Number.isInteger(n) || pattern.interpolation !== 'step') return null;
  return (pattern.tracks.speed.length === n && pattern.tracks.speed.every((p, i) => Math.abs(p.at - i * pattern.duration / n) < 0.000001 && !p.in && !p.out)) ? n : null;
}

export function readSteps(pattern, count) {
  if (!Number.isInteger(count) || count < 2 || count > 32) throw Error('Choose between 2 and 32 steps.');
  return Array.from({ length: count }, (_, i) => {
    const at = i * pattern.duration / count;
    return { speed: Math.round(valueAt(pattern, 'speed', at)), plus: valueAt(pattern, 'plus', at), minus: valueAt(pattern, 'minus', at) };
  });
}

export function toStepPattern(value, count = 8) {
  const pattern = validatePattern(value), steps = readSteps(pattern, count);
  return validatePattern({ ...pattern, interpolation: 'step', sequencer: { steps: count }, tracks: { ...pattern.tracks, speed: steps.map((step, i) => ({ at: i * pattern.duration / count, value: step.speed })) } });
}

export function createStepPattern({ name = 'First sequence', duration = 12000, steps = 8, blank = false } = {}) {
  const speeds = [20, 35, 55, 70, 70, 55, 35, 20];
  if (!Number.isInteger(steps) || steps < 2 || steps > 32) throw Error('Choose between 2 and 32 steps.');
  const values = Array.from({ length: steps }, (_, i) => {
    const source = Math.floor(i * 8 / steps);
    return { speed: blank ? 0 : speeds[source], plus: blank ? false : source % 4 >= 2, minus: blank ? false : source % 4 < 2 };
  });
  return validatePattern({ version: 1, id: uid(), name, duration, interpolation: 'step', sequencer: { steps }, tracks: Object.fromEntries(TRACKS.map(t => [t, values.map((step, i) => ({ at: i * duration / steps, value: step[t] }))])) });
}

export function updateStep(value, index, changes) {
  const pattern = validatePattern(value), count = stepCountOf(pattern);
  if (!count) throw Error('Convert this pattern to steps before editing its cells.');
  if (!Number.isInteger(index) || index < 0 || index >= count) throw Error('Unknown step.');
  for (const [track, next] of Object.entries(changes)) {
    if (!TRACKS.includes(track)) throw Error('Unknown step control.');
    const at = index * pattern.duration / count, point = pattern.tracks[track].find(p => Math.abs(p.at - at) < .000001);
    if (point) point.value = next; else { pattern.tracks[track].push({ at, value: next }); pattern.tracks[track].sort((a, b) => a.at - b.at); }
  }
  return validatePattern(pattern);
}
