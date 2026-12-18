const clamp = (n, low, high) => Math.min(high, Math.max(low, n));

export const cubic = (a, b, c, d, t) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d;

// Handle X coordinates stay in their half of the neighboring segment. This
// makes time monotonic and keeps a curve from folding back on itself.
export function handleBounds(points, index, side) {
  const point = points[index], neighbor = points[index + (side === 'in' ? -1 : 1)];
  if (!neighbor) return null;
  const middle = (neighbor.at + point.at) / 2;
  return side === 'in' ? [middle, point.at] : [point.at, middle];
}

export function getHandle(points, index, side) {
  const point = points[index], bounds = handleBounds(points, index, side);
  if (!bounds) return null;
  const neighbor = points[index + (side === 'in' ? -1 : 1)];
  const previous = points[index - 1] || point, next = points[index + 1] || point;
  const slope = (next.value - previous.value) / (next.at - previous.at || 1);
  const at = point.at + (neighbor.at - point.at) / 3;
  const handle = point[side] || { at, value: point.value + (at - point.at) * slope };
  const dx = handle.at - point.at, dy = handle.value - point.value;
  let scale = 1;
  if (dx < 0) scale = Math.min(scale, (bounds[0] - point.at) / dx);
  if (dx > 0) scale = Math.min(scale, (bounds[1] - point.at) / dx);
  if (dy < 0) scale = Math.min(scale, -point.value / dy);
  if (dy > 0) scale = Math.min(scale, (100 - point.value) / dy);
  scale = clamp(scale, 0, 1);
  return { at: point.at + dx * scale, value: clamp(point.value + dy * scale, 0, 100) };
}

export function segmentControls(points, index) {
  return [getHandle(points, index, 'out'), getHandle(points, index + 1, 'in')];
}

export function bezierValueAt(points, index, time) {
  const a = points[index], b = points[index + 1];
  const [out, incoming] = segmentControls(points, index);
  let low = 0, high = 1;
  // Solve X(t) for the requested time; time is not the Bézier parameter.
  for (let i = 0; i < 32; i++) {
    const t = (low + high) / 2;
    const x = cubic(a.at, out.at, incoming.at, b.at, t);
    if (x === time) return clamp(cubic(a.value, out.value, incoming.value, b.value, t), 0, 100);
    if (x < time) low = t; else high = t;
  }
  return clamp(cubic(a.value, out.value, incoming.value, b.value, (low + high) / 2), 0, 100);
}

export function normalizeHandles(points) {
  points.forEach((point, index) => {
    for (const side of ['in', 'out']) {
      if (!handleBounds(points, index, side)) delete point[side];
      else if (point[side]) point[side] = getHandle(points, index, side);
    }
  });
}

export function moveAnchor(points, index, at, value) {
  const point = points[index], dx = at - point.at, dy = value - point.value;
  for (const side of ['in', 'out']) if (point[side]) point[side] = { at: point[side].at + dx, value: point[side].value + dy };
  point.at = at; point.value = value; normalizeHandles(points);
}

export function moveHandle(points, index, side, at, value, linked = true) {
  const point = points[index], bounds = handleBounds(points, index, side);
  if (!bounds) return;
  const opposite = side === 'in' ? 'out' : 'in';
  const other = getHandle(points, index, opposite);
  point[side] = { at: clamp(at, ...bounds), value: clamp(value, 0, 100) };
  point.tangent = linked ? 'smooth' : 'corner';
  if (linked && other) {
    const dx = point[side].at - point.at, dy = point[side].value - point.value;
    const otherDx = other.at - point.at;
    if (Math.abs(dx) > 0.001) {
      const desiredDy = dy / dx * otherDx;
      const allowed = desiredDy > 0 ? 100 - point.value : point.value;
      const scale = Math.abs(desiredDy) > allowed ? allowed / Math.abs(desiredDy) : 1;
      point[opposite] = { at: point.at + otherDx * scale, value: point.value + desiredDy * scale };
    } else point[opposite] = { at: point.at, value: clamp(point.value - dy, 0, 100) };
  }
}

export function resetTangents(points, index, flat = false) {
  const point = points[index]; delete point.in; delete point.out; point.tangent = 'smooth';
  for (const side of ['in', 'out']) {
    const handle = getHandle(points, index, side);
    if (handle) point[side] = { ...handle, value: flat ? point.value : handle.value };
  }
}
