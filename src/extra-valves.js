import { clone, validatePattern, valueAt } from './patterns.js';

export const EXTRA_VALVE_DEFAULTS = { extraValveActions: false, extraValveTiming: 'irregular', extraValveGap: 5000, extraValveGapMin: 3000, extraValveGapMax: 8000, extraValveDurationMode: 'range', extraValveDuration: 1500, extraValveDurationMin: 1000, extraValveDurationMax: 2000, extraValveStates: ['plus', 'minus'], extraValvePlacement: 'all' };
const states = { plus: { plus: true, minus: false }, minus: { plus: false, minus: true }, both: { plus: true, minus: true }, closed: { plus: false, minus: false } };
export function validateExtraValves(o) {
  if (typeof o.extraValveActions !== 'boolean') throw Error('Invalid extra valve activity switch.');
  if (!o.generateValves || !o.extraValveActions) return;
  if (!['regular', 'irregular'].includes(o.extraValveTiming) || !['fixed', 'range'].includes(o.extraValveDurationMode) || !['all', 'active'].includes(o.extraValvePlacement)) throw Error('Choose extra valve timing, duration, and placement.');
  const ranges = [o.extraValveTiming === 'regular' ? [o.extraValveGap, o.extraValveGap] : [o.extraValveGapMin, o.extraValveGapMax], o.extraValveDurationMode === 'fixed' ? [o.extraValveDuration, o.extraValveDuration] : [o.extraValveDurationMin, o.extraValveDurationMax]];
  for (const [min, max] of ranges) if (![min, max].every(Number.isFinite) || min < 1000 || max < min || max > Number.MAX_SAFE_INTEGER) throw Error('Extra valve gaps and durations need at least 1 second, with minimum ≤ maximum.');
  if (!Array.isArray(o.extraValveStates) || !o.extraValveStates.length || o.extraValveStates.some(s => !Object.hasOwn(states, s))) throw Error('Choose at least one allowed extra valve state.');
}
export function activeValveSpans(result) {
  const spans = result.sections.flatMap(section => section.kind === 'flowing' ? [[section.start, section.end]] : (section.cycles || []).map(c => [c.start, c.fallEnd]));
  const merged = [];
  for (const [start, end] of spans) {
    if (merged.length && merged.at(-1)[1] >= start) merged.at(-1)[1] = Math.max(end, merged.at(-1)[1]);
    else merged.push([start, end]);
  }
  return merged;
}
export function addExtraValveActions(result, o, randomSource) {
  validateExtraValves(o);
  if (!o.generateValves || !o.extraValveActions) return { ...result, valveActions: [] };
  const timing = randomSource(o.seed + ':extra-valve-timing'), choice = randomSource(o.seed + ':extra-valve-states');
  const range = (min, max) => min + timing() * (max - min);
  const gap = () => o.extraValveTiming === 'regular' ? o.extraValveGap : range(o.extraValveGapMin, o.extraValveGapMax);
  const duration = () => o.extraValveDurationMode === 'fixed' ? o.extraValveDuration : range(o.extraValveDurationMin, o.extraValveDurationMax);
  const allowed = [...new Set(o.extraValveStates)].sort(), actions = [];
  const spans = o.extraValvePlacement === 'active' ? activeValveSpans(result) : [[0, o.duration]];
  for (const [start, end] of spans) {
    let at = start + gap();
    while (at < end) {
      const finish = Math.min(end, at + duration());
      if (finish - at < 1000) break;
      if (actions.length >= 15000) throw Error('Too many valve actions. Increase gaps or reduce script length.');
      actions.push({ start: at, end: finish, state: allowed[Math.floor(choice() * allowed.length)] });
      const next = finish + gap();
      if (!(next > at)) throw Error('Valve timing exceeds representable precision. Increase gaps.');
      at = next;
    }
  }
  const base = result.pattern, pattern = clone(base);
  for (const track of ['plus', 'minus']) {
    const times = [...new Set([...base.tracks[track].map(p => p.at), ...actions.flatMap(a => [a.start, a.end])])].sort((a, b) => a - b);
    const points = []; let index = 0;
    for (const at of times) {
      if (at > o.duration) continue;
      while (index < actions.length && actions[index].end <= at) index++;
      const action = actions[index], value = action && action.start <= at ? states[action.state][track] : valueAt(base, track, at);
      if (!points.length || points.at(-1).value !== value) points.push({ at, value });
    }
    pattern.tracks[track] = points;
  }
  if (Object.values(pattern.tracks).some(p => p.length > 10000) || Object.values(pattern.tracks).reduce((n, p) => n + p.length, 0) > 15000) throw Error('Too many generated points. Increase valve gaps or reduce script length.');
  return { ...result, pattern: validatePattern(pattern), valveActions: actions, summary: { ...result.summary, extraValveActions: actions.length } };
}
