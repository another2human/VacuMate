import { valueAt } from './patterns.js';
import { offsetSpeed } from './engine.js';

// Best-case motor-only sampling. Valve traffic and network delays can add gaps.
export function pacedPath(pattern, { start, span }, { interval, rate, limit, offset }, x, y) {
  const end = Math.min(pattern.duration, start + span);
  const step = interval * rate;
  if (!(step > 0) || end <= start) return '';
  const count = Math.ceil(end / step) - Math.floor(start / step);
  const stride = Math.max(1, Math.ceil(count / 2400));
  const parts = [];
  let previous;
  for (let i = Math.floor(start / step); i * step < end; i += stride) {
    const at = i * step;
    const value = Math.min(limit, Math.round(offsetSpeed(valueAt(pattern, 'speed', at), offset)));
    if (value === previous) continue;
    parts.push(previous === undefined ? `M ${x(start)} ${y(value)}` : `H ${x(at)} V ${y(value)}`);
    previous = value;
  }
  return parts.join(' ') + ' H ' + x(end);
}
