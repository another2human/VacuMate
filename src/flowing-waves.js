import { clamp, clone, uid, validatePattern } from './patterns.js';

// A sparse sequence of alternating extrema. Flat tangent handles round each
// peak/valley without inserting plateaus, cooldowns, or fast internal pulses.
export function generateFlowingWaves(o, existing, randomSource) {
  const timeRandom = randomSource(o.seed + ':flow-time'), speedRandom = randomSource(o.seed + ':flow-speed');
  const shapeRandom = randomSource(o.seed + ':flow-shape');
  const count = Math.max(1, Math.round(o.duration / o.waveDuration));
  if (count * 2 + 1 > 10000 || (o.generateValves && count * 6 + 1 > 15000)) throw Error('Too many keyframes. Increase Wave duration or reduce script length.');
  const weights = Array.from({ length: count }, () => 1 + (timeRandom() * 2 - 1) * Math.min(.95, o.durationVariation / 100));
  const total = weights.reduce((sum, weight) => sum + weight, 0), range = o.high - o.low;
  const period = o.smoothLoop ? o.duration / Math.max(1, Math.round(o.duration / o.envelopePeriod)) : o.envelopePeriod;
  const envelope = at => o.slowEnvelope ? 1 - .8 * o.envelopeStrength / 100 * (1 + Math.cos(2 * Math.PI * at / period)) / 2 : 1;
  const valley = at => o.low + speedRandom() * range * .45 * o.valleyVariation / 100 * envelope(at);
  const peak = at => o.low + range * (1 - speedRandom() * .45 * o.peakVariation / 100) * envelope(at);
  const first = valley(0), points = [{ at: 0, value: first }], cycles = [];
  let start = 0, accumulated = 0;
  for (let i = 0; i < count; i++) {
    accumulated += weights[i];
    const end = i === count - 1 ? o.duration : o.duration * accumulated / total;
    const riseShare = clamp(o.asymmetry / 100 + (shapeRandom() - .5) * 1.2 * o.riseFallVariation / 100, .1, .9);
    const peakAt = start + (end - start) * riseShare;
    if (!(start < peakAt && peakAt < end)) throw Error('Wave timing exceeds representable precision. Use fewer waves.');
    const low = i === count - 1 && o.smoothLoop ? first : valley(end);
    const high = Math.min(o.high, Math.max(peak(peakAt), points.at(-1).value + range * .02, low + range * .02));
    points.push({ at: peakAt, value: high }, { at: end, value: low });
    cycles.push({ start, end, peakAt, peak: high, valley: low });
    start = end;
  }
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    // Smoothness widens the round shoulders. The arms remain in their half
    // segments and values stay at their anchor heights, preventing overshoot.
    const valleyExtent = clamp(.2 + .2 * o.smoothness / 400, .2, .49);
    const peakExtent = clamp(.12 + .3 * o.peakBreadth / 100 + .08 * o.smoothness / 400, .12, .49);
    const aExtent = i % 2 ? peakExtent : valleyExtent, bExtent = i % 2 ? valleyExtent : peakExtent;
    a.out = { at: a.at + (b.at - a.at) * aExtent, value: a.value };
    b.in = { at: b.at - (b.at - a.at) * bExtent, value: b.value };
    a.tangent = 'smooth'; b.tangent = 'smooth';
  }
  const tracks = { speed: points, plus: [], minus: [] };
  if (o.generateValves) {
    const put = (track, at, value) => {
      if (at < o.duration && tracks[track].at(-1)?.value !== value) tracks[track].push({ at, value });
    };
    for (const c of cycles) {
      put('plus', c.start, false); put('minus', c.start, o.valves === 'alternate');
      if (o.valves !== 'closed') {
        put('plus', c.peakAt, true); put('minus', c.peakAt, o.valves === 'together');
      }
    }
  } else {
    const previous = existing ? validatePattern(existing) : null;
    for (const track of ['plus', 'minus']) tracks[track] = previous ? clone(previous.tracks[track].filter(p => p.at <= o.duration)) : [{ at: 0, value: false }];
  }
  const pattern = validatePattern({ version: 1, id: uid(), name: 'Flowing Waves study', duration: o.duration, interpolation: 'bezier', tracks });
  return { pattern, sections: [{ kind: 'flowing', start: 0, end: o.duration, cycles }], summary: {
    mode: 'flowing', waves: count, cycles: count, bursts: 1, peak: Math.max(...points.map(p => p.value)), low: Math.min(...points.map(p => p.value)),
    restPercent: 0, extendedCycles: 0, extendedBursts: 0, extendedRecovery: 0, generatedValves: o.generateValves, seed: o.seed,
  } };
}
