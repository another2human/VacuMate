import { clone, uid, validatePattern, valueAt } from './patterns.js';

export const isSequence = value => value?.kind === 'vacuglide-sequence';
export function patternClip(pattern, duration = pattern.duration) {
  return { id: uid(), type: 'pattern', duration, pattern: validatePattern({ ...clone(pattern), id: uid() }) };
}
export function createSequence(pattern) {
  return validateSequence({ kind: 'vacuglide-sequence', version: 1, id: uid(), name: 'New sequence', clips: [patternClip(pattern)] });
}
export function validateSequence(value) {
  if (!isSequence(value) || value.version !== 1) throw Error('Unsupported sequence format.');
  if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 100) throw Error('Sequence name must contain 1–100 characters.');
  if (!Array.isArray(value.clips) || value.clips.length > 2000) throw Error('A sequence supports up to 2,000 clips.');
  const ids = new Set(); let duration = 0, points = 0;
  const clips = value.clips.map((c, index) => {
    if (!c || !['pattern', 'pause'].includes(c.type) || !Number.isFinite(c.duration) || c.duration < 250) throw Error('Clip duration must be at least 0.25 seconds.');
    const transition = c.transition?.duration ?? 0;
    if (!Number.isFinite(transition) || transition < 0) throw Error('Transition duration must be zero or a positive number of milliseconds.');
    if (c.mode !== undefined && !['repeat', 'stretch'].includes(c.mode)) throw Error('Unknown clip fit mode.');
    if (c.pinTime !== undefined && typeof c.pinTime !== 'boolean') throw Error('Invalid duration pin.');
    if (c.pinnedStart !== undefined && (!Number.isFinite(c.pinnedStart) || c.pinnedStart < 0)) throw Error('Invalid pinned start.');
    const earliest = duration + (index ? transition : 0);
    if (c.pinnedStart !== undefined && c.pinnedStart + .001 < earliest) throw Error(`Pinned clip ${c.pattern?.name || 'Pause'} starts at ${(c.pinnedStart / 1000).toFixed(2)}s; this edit would overlap it.`);
    duration = (c.pinnedStart ?? earliest) + c.duration;
    if (!Number.isSafeInteger(Math.ceil(duration))) throw Error('Sequence time is too large to represent accurately.');
    const id = typeof c.id === 'string' && c.id.length <= 100 && !ids.has(c.id) ? c.id : uid(); ids.add(id);
    const result = { id, type: c.type, duration: c.duration };
    if (c.pinTime) result.pinTime = true;
    if (c.pinnedStart !== undefined) result.pinnedStart = c.pinnedStart;
    if (c.mode === 'stretch') result.mode = 'stretch';
    if (transition) result.transition = { duration: transition };
    if (c.type === 'pattern') {
      result.pattern = validatePattern(c.pattern);
      points += Object.values(result.pattern.tracks).reduce((n, track) => n + track.length, 0);
      if (points > 150_000) throw Error('Sequence contains too many source points. Export smaller sections.');
    }
    return result;
  });
  return { kind: 'vacuglide-sequence', version: 1, id: typeof value.id === 'string' && value.id.length <= 100 ? value.id : uid(), name: value.name.trim(), duration, clips };
}
export function clipRanges(sequence) {
  let at = 0;
  return sequence.clips.map((clip, index) => {
    const previousEnd = at, transitionDuration = index ? clip.transition?.duration || 0 : 0;
    const start = clip.pinnedStart ?? (at + transitionDuration);
    const transitionStart = start - transitionDuration;
    at = start + clip.duration;
    return { clip, index, previousEnd, gapStart: previousEnd, gapEnd: transitionStart, transitionStart, transitionDuration, start, end: at };
  });
}
export function locateClip(sequence, time) {
  const at = Math.max(0, Math.min(time, sequence.duration));
  for (const range of clipRanges(sequence)) {
    if (at < range.transitionStart) return { ...range, gap: true, transition: false, local: at - range.previousEnd };
    if (at < range.start) return { ...range, transition: true, local: at - range.transitionStart };
    if (at < range.end || range.index === sequence.clips.length - 1) return { ...range, transition: false, local: Math.max(0, Math.min(at - range.start, range.clip.duration)) };
  }
  return null;
}
// Evaluate the actual terminal event, without wrapping to the next repetition.
export function clipTime(clip, local) { return clip.mode === 'stretch' ? Math.min(clip.pattern.duration, local / clip.duration * clip.pattern.duration) : local >= clip.duration ? finalCycleTime(clip) : local % clip.pattern.duration; }
function finalCycleTime(clip) { return clip.mode === 'stretch' ? clip.pattern.duration : clip.duration % clip.pattern.duration || clip.pattern.duration; }
function precedingValue(sequence, index, track, baseline) {
  for (let i = index - 1; i >= 0; i--) {
    const previous = sequence.clips[i];
    if (previous.type === 'pattern') return valueAt(previous.pattern, track, finalCycleTime(previous));
    if (track === 'speed') return 0;
  }
  return track === 'speed' ? 0 : !!baseline[track];
}
export function sequenceValueAt(sequence, track, time, baseline = { plus: false, minus: false }) {
  const location = locateClip(sequence, time);
  if (!location) return track === 'speed' ? 0 : !!baseline[track];
  const { clip } = location;
  if (location.gap) return track === 'speed' ? 0 : precedingValue(sequence, location.index, track, baseline);
  if (location.transition) {
    const previous = track === 'speed' && location.gapEnd > location.gapStart ? 0 : precedingValue(sequence, location.index, track, baseline);
    if (track !== 'speed') return previous;
    const next = clip.type === 'pause' ? 0 : valueAt(clip.pattern, 'speed', 0);
    const t = Math.max(0, Math.min(1, location.local / location.transitionDuration));
    return previous + (next - previous) * t * t * (3 - 2 * t);
  }
  if (clip.type === 'pattern') return valueAt(clip.pattern, track, clipTime(clip, location.local));
  return track === 'speed' ? 0 : precedingValue(sequence, location.index, track, baseline);
}
export const validatePlayable = value => isSequence(value) ? validateSequence(value) : validatePattern(value);
export const playableValueAt = (value, track, time, baseline) => isSequence(value) ? sequenceValueAt(value, track, time, baseline) : valueAt(value, track, time);

const KEY = 'vacuglide-studio.sequences.v1';
export function readSequences(storage = localStorage) {
  const items = JSON.parse(storage.getItem(KEY) || '[]');
  if (!Array.isArray(items) || items.length > 100) throw Error('Saved sequence library is invalid. Existing data was preserved.');
  return items.map(validateSequence);
}
export function writeSequences(items, storage = localStorage) {
  if (items.length > 100) throw Error('Sequence library limit: 100 sequences.');
  const valid = items.map(validateSequence); storage.setItem(KEY, JSON.stringify(valid)); return valid;
}
export function parseSequences(text) {
  if (text.length > 5_000_000) throw Error('Sequence import limit: 5 MB.');
  const data = JSON.parse(text), list = data.kind === 'vacuglide-sequence-library' && data.version === 1 ? data.sequences : [data];
  if (!Array.isArray(list) || !list.length || list.length > 100) throw Error('Invalid sequence library.');
  return list.map(value => validateSequence({ ...value, id: uid() }));
}
