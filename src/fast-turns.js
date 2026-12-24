// Treat each additional CC value as one pulse, never as a speed or multiplier.
export function validSignals(encoder) {
  const { up, down, fastUp = [], fastDown = [] } = encoder;
  if (!Array.isArray(fastUp) || !Array.isArray(fastDown)) return false;
  const extra = [...fastUp, ...fastDown];
  const all = [up, down, ...extra];
  return all.every(n => Number.isInteger(n) && n >= 0 && n <= 127) &&
    !extra.includes(0) && !extra.includes(64) && new Set(all).size === all.length;
}

export class FastTurns {
  constructor(encoder) {
    this.base = { up: encoder.up, down: encoder.down };
    this.samples = [new Map(), new Map()];
    this.phase = 0;
  }
  record(raw) {
    if (this.phase > 1) return;
    const counts = this.samples[this.phase];
    counts.set(raw, (counts.get(raw) || 0) + 1);
  }
  advance() {
    const { up, down } = this.base;
    const current = this.samples[this.phase];
    const expected = this.phase === 0 ? up : down;
    if (!current.has(expected)) throw Error('Start with a slow click in the indicated direction, then turn faster.');
    if (current.has(this.phase === 0 ? down : up)) throw Error('Both directions detected. Cancel and try again.');
    if (this.phase === 0) { this.phase++; return null; }
    const [cw, ccw] = this.samples;
    const extra = (a, b) => [...a].filter(([raw, count]) =>
      count >= 2 && !b.has(raw) && ![up, down, 0, 64].includes(raw)).map(([raw]) => raw);
    const fastUp = extra(cw, ccw), fastDown = extra(ccw, cw);
    if (!fastUp.length && !fastDown.length) throw Error('No distinct fast signals yet. Repeat the turn or cancel to keep your current setup.');
    this.phase++;
    return { up, down, fastUp, fastDown };
  }
}
