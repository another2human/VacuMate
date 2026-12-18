import { segmentControls } from './curves.js';

const SVG = 'http://www.w3.org/2000/svg';
const node = (tag, attrs, text) => {
  const el = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  if (text !== undefined) el.textContent = text;
  return el;
};

// Read-only overview: it owns no playback or editor state.
export function renderGeneratorPreview(root, pattern) {
  root.replaceChildren();
  if (!pattern) return;
  const width = Math.max(300, root.clientWidth), left = 40, right = width - 12;
  const x = at => left + at / pattern.duration * (right - left);
  const y = value => 20 + (100 - value) * 1.8;
  const svg = node('svg', { viewBox: `0 0 ${width} 294`, role: 'img', 'aria-label': `Generated Bézier speed curve and both valve timings, ${(pattern.duration / 1000).toFixed(2)} seconds` });
  for (const value of [0, 25, 50, 75, 100]) {
    svg.append(node('line', { x1: left, x2: right, y1: y(value), y2: y(value), class: 'preview-grid' }));
    svg.append(node('text', { x: left - 5, y: y(value) + 4, 'text-anchor': 'end' }, `${value}%`));
  }
  const points = pattern.tracks.speed;
  let path = `M${x(points[0].at)},${y(points[0].value)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = segmentControls(points, i), end = points[i + 1];
    path += `C${x(a.at)},${y(a.value)} ${x(b.at)},${y(b.value)} ${x(end.at)},${y(end.value)}`;
  }
  svg.append(node('path', { d: path, class: 'preview-speed', fill: 'none' }));
  for (const [i, track] of ['plus', 'minus'].entries()) {
    const top = 228 + i * 27, events = pattern.tracks[track];
    svg.append(node('text', { x: 8, y: top + 13 }, track === 'plus' ? 'V+' : 'V−'));
    events.forEach((point, index) => {
      const end = events[index + 1]?.at ?? pattern.duration;
      svg.append(node('rect', { x: x(point.at), y: top, width: Math.max(0, x(end) - x(point.at)), height: 17, class: point.value ? 'preview-valve-open' : 'preview-valve-closed' }));
    });
  }
  svg.append(node('text', { x: left, y: 218 }, '0s'));
  svg.append(node('text', { x: right, y: 218, 'text-anchor': 'end' }, `${+(pattern.duration / 1000).toFixed(2)}s`));
  root.append(svg);
}
