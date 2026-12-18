import { EXTRA_VALVE_DEFAULTS, validateExtraValves, addExtraValveActions } from './extra-valves.js';
import { clamp, clone, MAX_DURATION, uid, validatePattern } from './patterns.js';
import { generateFlowingWaves } from './flowing-waves.js';

export const GENERATOR_PRESETS = {
  gentle: { low: 10, high: 35, primary: 6000, secondary: 2500, pause: 4000, cooldown: 16000, period: 6000, transitionTime: 2500, peakHold: 2000 },
  balanced: { low: 25, high: 65, primary: 12000, secondary: 4000, pause: 1000, cooldown: 8000, period: 4000, transitionTime: 2000, peakHold: 2000 },
  intense: { low: 60, high: 90, primary: 16000, secondary: 5000, pause: 250, cooldown: 3000, period: 2500, transitionTime: 500, peakHold: 1000 },
};

export function variationSettings(value) {
  if (!Number.isInteger(value) || value < 1 || value > 100) throw Error('General variance must be 1–100.');
  return { timingVariation: value / 2, speedVariation: value / 2, shapeMix: value };
}

export const flowVariationSettings = value => ({ peakVariation: value, valleyVariation: value, durationVariation: value, riseFallVariation: value });

const recipeDefaults = { peakBreadth: 50, slowEnvelope: false, envelopeStrength: 25, envelopePeriod: 120000, waveDuration: 30000, asymmetry: 50, mode: 'long-short', shape: 'pulse', count: 2, shortIntensity: 65, pauseLow: 5, pauseHigh: 20, pauseMode: 'hold', cooldownLow: 5, cooldownHigh: 20, cooldownMode: 'smooth', transitionTime: 2000, peakHold: 2000, smoothness: 65, smoothLoop: true, finishCooldown: true, generalVariance: 30 };
Object.assign(GENERATOR_PRESETS, {
  'flowing-waves': { ...GENERATOR_PRESETS.balanced, label: 'Flowing Waves', description: 'Broad rounded waves with modest variation and no flat holds.', mode: 'flowing', low: 20, high: 50, waveDuration: 30000, asymmetry: 50, peakHold: 0, smoothness: 200, generalVariance: 20, finishCooldown: false },
  'calm-waves': { label: 'Calm Waves', description: 'Low, broad waves with long recovery.', low: 10, high: 35, primary: 14000, secondary: 6000, pause: 5000, cooldown: 18000, period: 10000, transitionTime: 3000, peakHold: 3000, mode: 'bursts', shape: 'sine', smoothness: 250, generalVariance: 15 },
  'rolling-hills': { label: 'Rolling Hills', description: 'Moderate rises and falls with varied peaks.', low: 20, high: 60, primary: 18000, secondary: 8000, pause: 2000, cooldown: 10000, period: 7000, transitionTime: 2200, peakHold: 2500, mode: 'bursts', shape: 'triangle', smoothness: 160, generalVariance: 35 },
  'steady-pulse': { label: 'Steady Pulse', description: 'Regular pulses with very little variation.', low: 25, high: 60, primary: 20000, secondary: 8000, pause: 1000, cooldown: 8000, period: 3000, transitionTime: 800, peakHold: 1400, mode: 'bursts', shape: 'pulse', smoothness: 80, generalVariance: 1 },
  'short-surges': { label: 'Short Surges', description: 'Brief higher-speed bursts separated by recovery.', low: 35, high: 85, primary: 3500, secondary: 1500, pause: 3000, cooldown: 10000, period: 1800, transitionTime: 600, peakHold: 1000, mode: 'long-short', shape: 'pulse', count: 2, smoothness: 90, generalVariance: 40 },
  'build-recover': { label: 'Build & Recover', description: 'Gradually stronger bursts, followed by a longer cooldown.', low: 20, high: 80, primary: 16000, secondary: 4000, pause: 1500, cooldown: 18000, period: 4000, transitionTime: 2000, peakHold: 3000, mode: 'build', shape: 'ramp', count: 4, smoothness: 130, generalVariance: 25 },
  'mixed-journey': { label: 'Mixed Journey', description: 'Varied shapes, burst lengths, and recovery periods.', low: 20, high: 75, primary: 14000, secondary: 5000, pause: 2000, cooldown: 10000, period: 4500, transitionTime: 1800, peakHold: 2500, mode: 'long-short', shape: 'sine', smoothness: 140, generalVariance: 75 },
});
for (const [key, preset] of Object.entries(GENERATOR_PRESETS)) {
  const variance = preset.generalVariance ?? 30;
  GENERATOR_PRESETS[key] = { ...recipeDefaults, ...variationSettings(variance), ...flowVariationSettings(variance), ...preset, label: preset.label ?? key[0].toUpperCase() + key.slice(1) };
}

function randomSource(seed) {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return () => { state += 0x6D2B79F5; let n = state; n = Math.imul(n ^ n >>> 15, n | 1); n ^= n + Math.imul(n ^ n >>> 7, n | 61); return ((n ^ n >>> 14) >>> 0) / 4294967296; };
}

export function generatorOptions(input = {}) {
  const profile = input.profile ?? (input.mode && input.mode !== 'flowing' ? 'balanced' : 'flowing-waves');
  if (profile !== 'custom' && !Object.hasOwn(GENERATOR_PRESETS, profile)) throw Error('Choose a generator profile.');
  const options = { ...EXTRA_VALVE_DEFAULTS, ...GENERATOR_PRESETS[profile === 'custom' ? 'balanced' : profile], duration: 120000, seed: 'vacumate', generateValves: false, valves: 'alternate', restValves: 'open', shapeVariation: false, ...(input.generalVariance !== undefined ? variationSettings(input.generalVariance) : {}), ...input, profile };
  if (input.generalVariance !== undefined) for (const [key, value] of Object.entries(flowVariationSettings(input.generalVariance))) if (input[key] === undefined) options[key] = value;
  for (const [key, legacy, scale] of [['peakVariation', 'speedVariation', 1], ['valleyVariation', 'speedVariation', 1], ['durationVariation', 'timingVariation', 1], ['riseFallVariation', 'shapeMix', 1]]) {
    if (input[key] === undefined && input[legacy] !== undefined) options[key] = input[legacy] * scale;
  }
  validateExtraValves(options);
  if (input.shapeMix === undefined && input.shapeVariation !== undefined) options.shapeMix = input.shapeVariation ? 100 : 0;
  // Accept the old programmatic fixed-rest option without coupling recovery to active speeds.
  if (input.cooldownSpeed !== undefined) {
    for (const prefix of ['pause', 'cooldown']) for (const side of ['Low', 'High']) if (input[prefix + side] === undefined) options[prefix + side] = input.cooldownSpeed;
  }
  if (options.mode !== 'flowing' && (!['hold', 'smooth'].includes(options.pauseMode) || !['hold', 'smooth'].includes(options.cooldownMode))) throw Error('Choose a recovery speed mode.');
  if (!['continuous', 'bursts', 'long-short', 'build', 'flowing'].includes(options.mode) || (options.mode !== 'flowing' && !['pulse', 'ramp', 'sine', 'triangle', 'random'].includes(options.shape)) || !['alternate', 'together', 'closed'].includes(options.valves) || (options.mode !== 'flowing' && !['hold', 'open', 'closed'].includes(options.restValves))) throw Error('Unknown generator setting.');
  const numeric = options.mode === 'flowing' ? ['duration', 'low', 'high', 'waveDuration', 'asymmetry', 'smoothness', 'timingVariation', 'speedVariation', 'shapeMix'] : ['duration', 'low', 'high', 'primary', 'secondary', 'pause', 'cooldown', 'period', 'count', 'shortIntensity', 'pauseLow', 'pauseHigh', 'cooldownLow', 'cooldownHigh', 'smoothness', 'transitionTime', 'peakHold', 'timingVariation', 'speedVariation', 'shapeMix'];
  if (numeric.some(key => !Number.isFinite(options[key]))) throw Error('Complete all generator number fields.');
  if (options.mode === 'flowing') {
    if (options.duration < 250 || options.duration > MAX_DURATION || options.waveDuration < 250 || options.waveDuration > MAX_DURATION) throw Error('Script length and Wave duration must be at least 0.25 seconds and within accurately representable time.');
    for (const key of ['peakVariation', 'valleyVariation', 'durationVariation', 'riseFallVariation', 'peakBreadth']) if (!Number.isFinite(options[key]) || options[key] < 0 || options[key] > 100) throw Error('Wave variation, breadth, and envelope strength must be 0–100%.');
    if (typeof options.slowEnvelope !== 'boolean' || (options.slowEnvelope && (!Number.isFinite(options.envelopeStrength) || options.envelopeStrength < 0 || options.envelopeStrength > 100 || !Number.isFinite(options.envelopePeriod) || options.envelopePeriod < 250 || options.envelopePeriod > MAX_DURATION))) throw Error('Choose a slow build/recede cycle of at least 0.25 seconds.');
    if (options.asymmetry < 10 || options.asymmetry > 90) throw Error('Asymmetry must be 10–90%.');
  }
  if (options.mode !== 'flowing' && (options.duration < 250 || options.duration > MAX_DURATION || options.primary < 250 || options.secondary < 250 || options.period < 250 || options.pause < 0 || options.cooldown < 0)) throw Error('Duration, bursts, and period need at least 0.25 seconds; rest times cannot be negative.');
  if (options.mode !== 'flowing' && (options.transitionTime < 1 || options.peakHold < 0 || options.transitionTime > MAX_DURATION || options.peakHold > MAX_DURATION)) throw Error('Transition time must be positive; peak hold cannot be negative. Use accurately representable durations.');
  if (options.low < 0 || options.high > 100 || options.low > options.high) throw Error('Use 0–100% active speeds with low ≤ high.');
  if (options.mode !== 'flowing') for (const prefix of ['pause', 'cooldown']) if (options[prefix + 'Low'] < 0 || options[prefix + 'High'] > 100 || options[prefix + 'Low'] > options[prefix + 'High']) throw Error('Use 0–100% recovery speeds with minimum ≤ maximum.');
  if (options.smoothness < 0 || options.smoothness > 400) throw Error('Smoothness must be 0–400%.');
  if ((options.mode !== 'flowing' && (!Number.isInteger(options.count) || options.count < 1 || options.count > 16 || options.shortIntensity < 0 || options.shortIntensity > 100)) || options.timingVariation < 0 || options.timingVariation > 50 || options.speedVariation < 0 || options.speedVariation > 50) throw Error('Use 1–16 bursts/pairs, 0–100% short intensity, and 0–50% variation.');
  if (options.shapeMix < 0 || options.shapeMix > 100) throw Error('Shape mixing must be 0–100%.');
  for (const key of ['finishCooldown', 'shapeVariation', 'generateValves', 'smoothLoop']) if (typeof options[key] !== 'boolean') throw Error('Invalid generator switch.');
  if (typeof options.seed !== 'string' || options.seed.length > 64) throw Error('Variation seed must be at most 64 characters.');
  if (!['continuous', 'flowing'].includes(options.mode) && options.finishCooldown && options.cooldown >= options.duration) throw Error('The final cooldown must be shorter than the script.');
  return options;
}

function generateBaseProgram(input = {}, existing = null) {
  const o = generatorOptions(input);
  if (o.mode === 'flowing') return generateFlowingWaves(o, existing, randomSource);
  const sectionRandom = randomSource(o.seed + ':sections'), rhythmRandom = randomSource(o.seed + ':rhythm');
  const envelopeRandom = randomSource(o.seed + ':envelopes'), recoveryTimingRandom = randomSource(o.seed + ':recovery-timing');
  const speedRandom = randomSource(o.seed + ':speed'), shapeRandom = randomSource(o.seed + ':shapes'), recoveryRandom = randomSource(o.seed + ':recovery');
  const sections = [], smooth = Math.min(1, o.smoothness / 100);
  const jitter = (time, source = sectionRandom) => time ? Math.max(1, Math.round(time * (1 + (source() * 2 - 1) * o.timingVariation / 100))) : 0;
  // User timing values are minimums, including when a seed varies the rhythm.
  const minimum = (time, source) => Math.ceil(time * (1 + source() * o.timingVariation / 100));
  const finalTransition = minimum(o.transitionTime, recoveryTimingRandom);
  const requestedFinalCooldown = o.mode !== 'continuous' && o.finishCooldown && o.cooldown > 0 ? jitter(o.cooldown) : 0;
  const finalCooldown = requestedFinalCooldown ? Math.max(requestedFinalCooldown, finalTransition) : 0;
  const workEnd = o.duration - finalCooldown;
  const tooShort = needed => Error(`These timings need at least ${(needed / 1000).toFixed(2)} seconds for a complete cycle and final cooldown. Increase script length or reduce Transition time, Peak hold, or cooldown.`);
  let at = 0, cycleCount = 0, extendedCycles = 0, extendedBursts = 0, extendedRecovery = finalCooldown > requestedFinalCooldown ? 1 : 0;
  function append(part) {
    if (part.end <= part.start) throw Error('Generator timing exceeds representable precision.');
    if (sections.length >= 10000) throw Error('Too many sections. Use longer bursts or a shorter script.');
    sections.push(part); at = part.end;
  }
  function cycle(start, strength) {
    const transition = minimum(o.transitionTime, envelopeRandom), hold = minimum(o.peakHold, envelopeRandom);
    const requested = Math.max(250, jitter(o.period, rhythmRandom));
    const length = Math.max(requested, transition * 2 + hold);
    const alternatives = ['pulse', 'ramp', 'sine', 'triangle', 'random'].filter(shape => shape !== o.shape);
    const shape = shapeRandom() * 100 < o.shapeMix ? alternatives[Math.floor(shapeRandom() * alternatives.length)] : o.shape;
    return { start, end: start + length, riseEnd: start + transition, holdEnd: start + transition + hold, fallEnd: start + transition * 2 + hold, transition, hold, requested, shape,
      peak: o.low + (o.high - o.low) * strength * (1 - speedRandom() * o.speedVariation / 100) };
  }
  // Remaining fractions hold the active low value. They require no new speed
  // transition and cannot accidentally compress a recovery entry into a sliver.
  function leftover(end) {
    if (end > at) append({ kind: 'rest', start: at, end, strength: 0, lowHold: true, transition: 0 });
  }
  function active(kind, requested, strength = 1) {
    const first = cycle(at, strength);
    if (first.end > workEnd) {
      if (!cycleCount) throw tooShort(first.end + finalCooldown);
      leftover(workEnd); return false;
    }
    const target = Math.min(workEnd, at + Math.max(requested, first.end - at));
    const part = { kind, start: at, end: target, strength, cycles: [] };
    let next = first;
    while (next.end <= target) {
      part.cycles.push(next); cycleCount++;
      if (cycleCount > 3000) throw Error('Too many keyframes. Increase the period or reduce the script duration.');
      if (next.end - next.start > next.requested) extendedCycles++;
      if (next.end >= target) break;
      next = cycle(next.end, strength);
    }
    part.lowStart = part.cycles.at(-1).end;
    if (first.end - first.start > requested) extendedBursts++;
    append(part); return true;
  }
  function recovery(kind, requested) {
    if (at >= workEnd || requested <= 0) return;
    const transition = minimum(o.transitionTime, recoveryTimingRandom);
    if (workEnd - at < transition) { leftover(workEnd); return; }
    const length = Math.max(requested, transition);
    if (length > requested) extendedRecovery++;
    append({ kind, start: at, end: Math.min(workEnd, at + length), strength: 0, transition });
  }
  if (o.mode === 'continuous') active('long', o.duration);
  else while (at < workEnd) {
    for (let i = 0; i < o.count && at < workEnd; i++) {
      const progress = o.count === 1 ? 1 : i / (o.count - 1);
      if (!active('long', jitter(o.mode === 'build' ? o.secondary + (o.primary - o.secondary) * progress : o.primary), o.mode === 'build' ? .4 + .6 * progress : 1)) break;
      recovery('rest', jitter(o.pause));
      if (o.mode === 'long-short' && at < workEnd) {
        if (!active('short', jitter(o.secondary), o.shortIntensity / 100)) break;
        recovery('rest', jitter(o.pause));
      }
    }
    recovery('cooldown', jitter(o.cooldown));
  }
  if (!cycleCount) throw tooShort(o.transitionTime * 2 + o.peakHold + finalCooldown);
  if (at < workEnd) leftover(workEnd);
  if (finalCooldown) append({ kind: 'cooldown', start: workEnd, end: o.duration, strength: 0, transition: finalTransition });

  const tracks = { speed: [], plus: [], minus: [] };
  function put(track, time, value) {
    const list = tracks[track], point = { at: time, value }, last = list.at(-1);
    if (!Number.isFinite(time) || time < 0 || time > o.duration) throw Error('Generator timing exceeds representable precision.');
    if (last?.at === time) last.value = value;
    else if (!last || time > last.at) {
      if (track !== 'speed' && last?.value === value) return;
      list.push(point);
      if (list.length > 10000 || Object.values(tracks).reduce((sum, points) => sum + points.length, 0) > 15000) throw Error('Too many keyframes. Increase the period or reduce the script duration.');
    }
  }
  const speed = (time, value) => put('speed', time, clamp(value, 0, 100));
  function valveState(time, plus, minus) { if (o.generateValves && time < o.duration) { put('plus', time, plus); put('minus', time, minus); } }
  function restValves(time) { if (o.restValves !== 'hold') valveState(time, o.restValves === 'open', o.restValves === 'open'); }
  const lastSpeed = fallback => tracks.speed.at(-1)?.value ?? fallback;
  // All profiles travel monotonically between endpoints. Quarter anchors retain
  // each silhouette; Random varies its profile without adding fast local spikes.
  function transition(start, end, from, to, shape) {
    speed(start, from);
    const randomProfile = shape === 'random' ? [.12 + shapeRandom() * .23, .42 + shapeRandom() * .16, .7 + shapeRandom() * .2] : null;
    for (let i = 1; i < 4; i++) {
      const t = i / 4;
      const fraction = shape === 'sine' ? (1 - Math.cos(t * Math.PI)) / 2
        : shape === 'ramp' ? (to >= from ? t * t : 1 - (1 - t) ** 2)
        : shape === 'pulse' ? t * t * (3 - 2 * t)
        : shape === 'random' ? randomProfile[i - 1] : t;
      speed(start + (end - start) * t, from + (to - from) * fraction);
    }
    speed(end, to);
  }
  for (const part of sections) {
    if (!part.cycles) {
      const prefix = part.kind === 'cooldown' ? 'cooldown' : 'pause';
      const low = part.lowHold ? o.low : o[prefix + 'Low'], high = part.lowHold ? o.low : o[prefix + 'High'];
      const next = () => clamp((low + high) / 2 + (recoveryRandom() - .5) * (high - low) * o.speedVariation / 50, low, high);
      part.transitionEnd = part.start + part.transition;
      if (part.lowHold) { const held = lastSpeed(o.low); speed(part.start, held); speed(part.end, held); }
      else {
        transition(part.start, part.transitionEnd, lastSpeed(next()), next(), 'pulse');
        let time = part.transitionEnd;
        if (o[prefix + 'Mode'] === 'smooth') {
          const period = Math.max(o.period, o.transitionTime, 2000);
          while (time + period <= part.end) {
            transition(time, time + period, lastSpeed(low), next(), 'sine'); time += period;
          }
        }
        speed(part.end, lastSpeed(low));
      }
      restValves(part.start); continue;
    }
    for (const c of part.cycles) {
      transition(c.start, c.riseEnd, lastSpeed(o.low), c.peak, c.shape);
      speed(c.holdEnd, c.peak);
      transition(c.holdEnd, c.fallEnd, c.peak, o.low, c.shape);
      speed(c.end, o.low);
      valveState(c.start, false, o.valves === 'alternate');
      if (o.valves !== 'closed') valveState(o.valves === 'alternate' ? c.holdEnd : c.riseEnd, true, o.valves === 'together');
      if (c.fallEnd < c.end) restValves(c.fallEnd);
    }
    speed(part.end, o.low);
    if (part.lowStart < part.end) restValves(part.lowStart);
  }
  const points = tracks.speed;
  if (o.smoothLoop) points[0].value = points.at(-1).value;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1], dt = (b.at - a.at) / 3, dy = (b.value - a.value) / 3 * (1 - smooth);
    a.out = { at: a.at + dt, value: a.value + dy };
    b.in = { at: b.at - dt, value: b.value - dy };
    a.tangent = 'corner'; b.tangent = 'corner';
  }
  if (o.smoothness > 100) {
    // Strong smoothing joins monotone tangents within transitions. Flat peak
    // holds remain flat, at the same speed and with their complete duration.
    const blend = (o.smoothness - 100) / 300;
    for (let i = 1; i < points.length - 1; i++) {
      const a = points[i - 1], b = points[i], c = points[i + 1];
      const left = (b.value - a.value) / (b.at - a.at), right = (c.value - b.value) / (c.at - b.at);
      if (left * right <= 0) continue;
      const slope = 2 * left * right / (left + right) * blend;
      b.in.value = clamp(b.value - slope * (b.at - b.in.at), Math.min(a.value, b.value), Math.max(a.value, b.value));
      b.out.value = clamp(b.value + slope * (b.out.at - b.at), Math.min(b.value, c.value), Math.max(b.value, c.value));
    }
  }
  if (o.smoothLoop && points.length > 1) {
    points[0].out.value = points[0].value; points.at(-1).in.value = points.at(-1).value;
  }
  if (!o.generateValves) {
    const previous = existing ? validatePattern(existing) : null;
    for (const track of ['plus', 'minus']) tracks[track] = previous ? clone(previous.tracks[track].filter(point => point.at <= o.duration)) : [{ at: 0, value: false }];
  }
  const profileName = GENERATOR_PRESETS[o.profile]?.label ?? 'Custom';
  const pattern = validatePattern({ version: 1, id: uid(), name: `${profileName} ${o.mode === 'continuous' ? o.shape : 'interval'} study`, duration: o.duration, interpolation: 'bezier', tracks });
  const restDuration = sections.reduce((sum, part) => sum + (part.cycles ? part.end - part.lowStart + part.cycles.reduce((n, c) => n + c.end - c.fallEnd, 0) : part.end - part.start), 0);
  return { pattern, sections, summary: { peak: Math.max(...tracks.speed.map(point => point.value)), restPercent: restDuration / o.duration * 100,
    bursts: sections.filter(part => part.cycles).length, cycles: cycleCount, extendedCycles, extendedBursts, extendedRecovery, generatedValves: o.generateValves, seed: o.seed } };
}

export function generateProgram(input = {}, existing = null) {
  const options = generatorOptions(input);
  return addExtraValveActions(generateBaseProgram(options, existing), options, randomSource);
}
