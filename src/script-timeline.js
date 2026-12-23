import { visibleKeyframes } from './keyframe-visibility.js';
import { EditGesture } from './edit-gesture.js';
import { TRACKS, clamp, clone, validatePattern, valueAt, resizePattern } from './patterns.js';
import { moveAnchor } from './curves.js';

export function timeWindow(duration, start, span) {
  const size = clamp(Number.isFinite(span) ? span : duration, Math.min(250, duration), duration);
  return { start: clamp(Number.isFinite(start) ? start : 0, 0, duration - size), span: size };
}
export function panTimeWindow(duration, viewport, deltaX, width) {
  const current = timeWindow(duration, viewport.start, viewport.span);
  if (!Number.isFinite(deltaX) || !Number.isFinite(width) || width <= 0) return current;
  return timeWindow(duration, current.start - deltaX / width * current.span, current.span);
}
export function changeScriptDuration(value, duration, scale = false) {
  if (scale) return resizePattern(value, duration);
  const pattern = validatePattern(value);
  if (TRACKS.some(t => pattern.tracks[t].some(p => p.at > duration || p.in?.at > duration || p.out?.at > duration))) throw Error('Move or remove keyframes beyond the new end, or choose Scale keyframes.');
  return validatePattern({ ...pattern, duration });
}
export function moveKeyframe(value, track, index, at) {
  const pattern = validatePattern(value), points = pattern.tracks[track];
  if (!points?.[index] || !Number.isFinite(at)) throw Error('Unknown keyframe.');
  if (index === 0) return pattern;
  const time = clamp(at, points[index - 1].at + 1, (points[index + 1]?.at ?? pattern.duration + 1) - 1);
  if (track === 'speed') moveAnchor(points, index, time, points[index].value); else points[index].at = time;
  return validatePattern(pattern);
}
export class ScriptTimeline {
  constructor({ root, panRoot = root, onView, onSelect, onEdit, onPlay, canEdit, onError, onGestureStart, onGestureEnd }) {
    Object.assign(this, { root, onView, onSelect, onEdit, onPlay, canEdit, onError, onGestureStart, onGestureEnd });
    this.gesture = new EditGesture(root, { onStart: onGestureStart, onEnd: onGestureEnd, onError });
    this.start = 0; this.span = 30000; this.defaultView = true; this.cursor = 0; this.follow = true; this.selectedTrack = 'speed'; this.selectedIndex = 0;
    root.innerHTML = `<div class="animation-tools"><label class="inline-label">Visible range (s)<input title="Zoom only. Change Script duration in Script settings to change the script length." data-field="zoom" type="number" min="0.25" step="0.25"></label><button data-action="out" class="secondary" aria-label="Zoom out">−</button><input data-field="zoom-slider" type="range" min="0" max="1000" value="0" aria-label="Script timeline zoom" data-tooltip="Drag right to zoom in. Changes only the visible range."><button data-action="in" class="secondary" aria-label="Zoom in">+</button><button data-action="fit" class="secondary">Fit script</button><label class="inline-label"><input data-field="follow" type="checkbox" checked> Follow playhead</label><label class="inline-label">Edit cursor (s)<input data-field="cursor" type="number" min="0" step="0.01" value="0"></label><button data-action="play" class="primary">Play from cursor</button></div><label class="animation-pan"><span class="sr-only">Scroll timeline</span> <input data-field="pan" type="range" min="0" step="1" value="0"></label><div class="animation-ruler-row"><span class="animation-property-heading">Properties</span><div class="animation-ruler" data-part="ruler"></div></div><div class="animation-tracks" data-part="tracks"></div><div class="animation-tools"><button data-action="add" class="secondary">◆ Add keyframe at cursor</button><span data-part="status" class="mono"></span></div>`;
    const act = (name, fn) => root.querySelector(`[data-action="${name}"]`).onclick = () => this.run(fn);
    act('in', () => this.view(this.start, this.window().span / 2));
    act('out', () => this.view(this.start, this.window().span * 2));
    act('fit', () => this.view(0, this.pattern.duration));
    act('play', () => this.onPlay(clamp(Number(this.field('cursor').value) * 1000 || 0, 0, this.pattern.duration - .001)));
    act('add', () => {
      this.canEdit(); const next = clone(this.pattern), track = this.selectedTrack, at = this.cursor;
      const existing = next.tracks[track].findIndex(p => Math.abs(p.at - at) < .001);
      if (existing >= 0) { this.onSelect(track, existing); return; }
      next.tracks[track].push({ at, value: valueAt(next, track, at) }); next.tracks[track].sort((a, b) => a.at - b.at);
      const index = next.tracks[track].findIndex(p => p.at === at); this.onEdit(validatePattern(next), track, index);
    });
    this.field('zoom-slider').oninput = () => this.view(this.start, this.pattern.duration * Math.pow(250 / this.pattern.duration, Number(this.field('zoom-slider').value) / 1000));
    this.field('zoom').onchange = () => this.view(this.start, Number(this.field('zoom').value) * 1000);
    this.field('zoom').oninput = () => { const span = Number(this.field('zoom').value) * 1000; if (span >= 250) this.view(this.start, span); };
    this.field('pan').oninput = () => { this.follow = false; this.field('follow').checked = false; this.view(Number(this.field('pan').value), this.window().span); };
    this.field('follow').onchange = () => { this.follow = this.field('follow').checked; };
    this.field('cursor').oninput = () => { this.cursor = clamp(Number(this.field('cursor').value) * 1000 || 0, 0, this.pattern.duration - .001); this.drawCursors(); };
    this.surface = panRoot;
    this.workspaceCursor = document.createElement('span'); this.workspaceCursor.className = 'workspace-edit-cursor'; this.workspaceCursor.setAttribute('aria-hidden', 'true'); panRoot.append(this.workspaceCursor);
    const ruler = this.part('ruler');
    const moveCursor = event => {
      const rect = ruler.getBoundingClientRect(), viewport = this.window();
      if (!rect.width) return;
      this.cursor = clamp(viewport.start + (event.clientX - rect.left) / rect.width * viewport.span, 0, this.pattern.duration - .001);
      this.field('cursor').value = +(this.cursor / 1000).toFixed(3); this.drawCursors();
    };
    const finishCursor = () => {
      const id = this.cursorDrag; this.cursorDrag = null;
      if (id !== null && id !== undefined && ruler.hasPointerCapture(id)) ruler.releasePointerCapture(id);
    };
    this.finishCursor = finishCursor;
    ruler.onpointerdown = event => {
      if (event.button !== 0 || !this.pattern) return;
      event.preventDefault(); this.cursorDrag = event.pointerId; ruler.setPointerCapture(event.pointerId); moveCursor(event);
    };
    ruler.onpointermove = event => { if (this.cursorDrag !== event.pointerId) return; if (!(event.buttons & 1)) { finishCursor(); return; } event.preventDefault(); moveCursor(event); };
    ruler.onpointerup = event => { if (event.pointerId === this.cursorDrag) { moveCursor(event); finishCursor(); } };
    ruler.onpointercancel = ruler.onlostpointercapture = finishCursor;
    ruler.onkeydown = event => { if (event.key === 'Escape') finishCursor(); if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return; event.preventDefault(); this.cursor = event.key === 'Home' ? 0 : event.key === 'End' ? this.pattern.duration - .001 : clamp(this.cursor + (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 1000 : 100), 0, this.pattern.duration - .001); this.field('cursor').value = +(this.cursor / 1000).toFixed(3); this.drawCursors(); };
    window.addEventListener('blur', finishCursor);
    document.addEventListener('visibilitychange', () => { if (document.hidden) finishCursor(); });
    this.bindMiddlePan(panRoot);
  }
  bindMiddlePan(surface) {
    let gesture = null;
    const finish = () => {
      const previous = gesture; gesture = null;
      surface.classList.remove('is-panning');
      if (previous && surface.hasPointerCapture(previous.id)) surface.releasePointerCapture(previous.id);
    };
    surface.addEventListener('pointerdown', event => {
      if (gesture) { event.preventDefault(); event.stopPropagation(); return; }
      if (event.button !== 1 || !event.target.closest('.animation-ruler, .animation-keyframes, #timeline, .valve-lane')) return;
      const width = this.part('ruler').getBoundingClientRect().width;
      if (!this.pattern || width <= 0) return;
      event.preventDefault(); event.stopPropagation();
      gesture = { id: event.pointerId, x: event.clientX, viewport: this.window(), width };
      // Capture on the stable workspace; graph and lane elements are replaced as the view pans.
      surface.setPointerCapture(event.pointerId); surface.classList.add('is-panning');
      this.follow = false; this.field('follow').checked = false;
    }, true);
    surface.addEventListener('pointermove', event => {
      if (!gesture || event.pointerId !== gesture.id) return;
      event.preventDefault(); event.stopPropagation();
      if (!(event.buttons & 4)) { finish(); return; }
      const next = panTimeWindow(this.pattern.duration, gesture.viewport, event.clientX - gesture.x, gesture.width);
      this.view(next.start, next.span);
    }, true);
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) surface.addEventListener(name, event => {
      if (!gesture || event.pointerId !== gesture.id) return;
      if (name === 'pointerup' && event.button !== 1) return;
      event.preventDefault(); event.stopPropagation(); finish();
    }, true);
    surface.addEventListener('auxclick', event => {
      if (event.button === 1 && (event.target === surface || event.target.closest('.animation-ruler, .animation-keyframes, #timeline, .valve-lane'))) { event.preventDefault(); event.stopPropagation(); }
    }, true);
    window.addEventListener('blur', finish);
    document.addEventListener('visibilitychange', () => { if (document.hidden) finish(); });
    surface.addEventListener('keydown', event => { if (gesture && event.key === 'Escape') { event.preventDefault(); finish(); } }, true);
  }
  run(fn) { try { fn(); } catch (e) { this.onError(e); } }
  field(name) { return this.root.querySelector(`[data-field="${name}"]`); }
  part(name) { return this.root.querySelector(`[data-part="${name}"]`); }
  window() { return timeWindow(this.pattern.duration, this.start, this.span); }
  view(start, span) { const window = timeWindow(this.pattern.duration, start, span); this.start = window.start; this.span = window.span; this.render(this.pattern, this.selectedTrack, this.selectedIndex); this.onView(); }
  cancelGesture() { this.gesture.finish(); }
  reset() { this.finishCursor?.(); this.cancelGesture(); this.start = 0; this.span = 30000; this.defaultView = true; this.cursor = 0; }
  render(pattern, track, index, valveMode = this.valveMode || 'combined') {
    const active = this.root.contains(document.activeElement) ? document.activeElement : null;
    const focusKey = active?.classList.contains('animation-keyframe') ? `${active.parentElement.dataset.track}:${active.dataset.index}` : null;
    this.valveMode = valveMode;
    // A changed script length should be visible immediately, even after Fit or zoom.
    if (!this.defaultView && this.pattern && this.pattern.duration !== pattern.duration) {
      this.start = 0;
      this.span = Infinity;
    }
    this.defaultView = false;
    this.pattern = pattern; this.selectedTrack = track; this.selectedIndex = index; this.cursor = Math.min(this.cursor, pattern.duration - .001);
    const window = this.window(); this.start = window.start;
    if (document.activeElement !== this.field('zoom')) this.field('zoom').value = +(window.span / 1000).toFixed(3);
    if (document.activeElement !== this.field('cursor')) this.field('cursor').value = +(this.cursor / 1000).toFixed(3);
    this.field('zoom-slider').value = pattern.duration > 250 ? Math.log(window.span / pattern.duration) / Math.log(250 / pattern.duration) * 1000 : 0;
    this.field('pan').max = pattern.duration - window.span; this.field('pan').value = window.start;
    const ruler = this.part('ruler'); ruler.replaceChildren();
    for (let i = 0; i <= 4; i++) { const span = document.createElement('span'); span.textContent = this.time(window.start + i / 4 * window.span); ruler.append(span); }
    const handle = document.createElement('button'); handle.type = 'button'; handle.className = 'animation-ruler-handle'; handle.setAttribute('aria-label', 'Drag editing cursor; arrow keys move 0.1 seconds, Shift moves 1 second'); handle.dataset.tooltip = 'Move the editing position. Playback continues independently. Arrow keys move 0.1 seconds; Shift moves 1 second.'; ruler.append(handle);
    const tracks = this.part('tracks'); tracks.replaceChildren();
    // Valve keyframes are edited in the dedicated timing lanes, avoiding duplicate rows.
    for (const t of ['speed']) {
      const row = document.createElement('div'); row.className = 'animation-track';
      const label = document.createElement('button'); label.className = 'animation-track-label'; label.textContent = { speed: 'Motor speed', plus: 'Valve +', minus: 'Valve −' }[t]; label.setAttribute('aria-pressed', String(t === track)); label.onclick = () => this.onSelect(t, 0);
      const lane = document.createElement('div'); lane.className = 'animation-keyframes'; lane.dataset.track = t;
      const visibility = visibleKeyframes(pattern.tracks[t], window, this.root.clientWidth - 120, t === track ? index : -1);
      this.denseKeys = visibility.omitted > 0; const shown = new Set(visibility.indices);
      pattern.tracks[t].forEach((point, i) => {
        if (!shown.has(i)) return;
        if (point.at < window.start || point.at > window.start + window.span) return;
        const key = document.createElement('button'); key.type = 'button'; key.className = 'animation-keyframe'; key.style.left = `${(point.at - window.start) / window.span * 100}%`;
        key.dataset.index = i;
        key.setAttribute('aria-label', `${label.textContent} keyframe ${i + 1}, ${this.time(point.at)}, ${t === 'speed' ? point.value + '%' : point.value ? 'open' : 'closed'}`); key.title = key.getAttribute('aria-label'); key.setAttribute('aria-pressed', String(t === track && i === index));
        key.onclick = () => this.onSelect(t, i);
        key.onpointerdown = event => {
          if (event.button !== 0 || this.locked) return;
          const original = clone(pattern), x = event.clientX, rect = lane.getBoundingClientRect(); let previous = point.at;
          this.gesture.begin(event, move => {
            this.canEdit();
            const next = moveKeyframe(original, t, i, Math.round(clamp(point.at + (move.clientX - x) / rect.width * window.span, 0, pattern.duration)));
            const at = next.tracks[t][i].at;
            if (at === previous) return; previous = at;
            this.onEdit(next, t, i);
          });
          this.onSelect(t, i);
        }; lane.append(key);
      });
      const edit = document.createElement('span'); edit.className = 'animation-edit-cursor'; lane.append(edit);
      const head = document.createElement('span'); head.className = 'animation-live-cursor'; lane.append(head);
      row.append(label, lane); tracks.append(row);
    }
    this.drawCursors();
    if (focusKey) {
      const key = [...this.root.querySelectorAll('.animation-keyframe')].find(el => `${el.parentElement.dataset.track}:${el.dataset.index}` === focusKey);
      key?.focus({ preventScroll: true });
    }
  }
  time(ms) { const s = ms / 1000; return `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}`; }
  drawCursors() {
    if (!this.pattern) return; const window = this.window();
    for (const el of this.root.querySelectorAll('.animation-edit-cursor')) { el.style.left = `${(this.cursor - window.start) / window.span * 100}%`; el.hidden = this.cursor < window.start || this.cursor > window.start + window.span; }
    const handle = this.root.querySelector('.animation-ruler-handle');
    if (handle) { handle.style.left = `${(this.cursor - window.start) / window.span * 100}%`; handle.hidden = this.cursor < window.start || this.cursor > window.start + window.span; }
    if (this.workspaceCursor) {
      const ruler = this.part('ruler').getBoundingClientRect(), surface = this.surface.getBoundingClientRect(), bottom = this.surface.querySelector('#valve-editor')?.getBoundingClientRect().bottom ?? surface.bottom;
      this.workspaceCursor.style.left = `${ruler.left - surface.left + (this.cursor - window.start) / window.span * ruler.width}px`;
      const top = this.surface.querySelector('#timeline-container')?.getBoundingClientRect().top ?? ruler.bottom;
      this.workspaceCursor.style.top = `${top - surface.top}px`; this.workspaceCursor.style.height = `${Math.max(0, bottom - top)}px`;
      this.workspaceCursor.hidden = !ruler.width || this.cursor < window.start || this.cursor > window.start + window.span;
    }
    this.part('status').textContent = `Edit cursor ${this.time(this.cursor)} · ${this.time(this.pattern.duration)} script${this.denseKeys ? ' · Zoom in to separate dense keys; all keys are retained.' : ''}`;
  }
  playback(engine) {
    if (!this.pattern) return; this.drawCursors(); this.locked = engine.stopping;
    this.root.querySelector('[data-action="add"]').disabled = this.locked;
    this.root.querySelector('[data-action="play"]').disabled = !engine.connected || engine.stopping || !!engine.recording;
    const window = this.window();
    if (engine.playing && this.follow && this.cursorDrag == null && !this.editing && (engine.position < window.start || engine.position >= window.start + window.span)) { this.view(Math.floor(engine.position / window.span) * window.span, window.span); return; }
    for (const el of this.root.querySelectorAll('.animation-live-cursor')) { el.style.left = `${(engine.position - window.start) / window.span * 100}%`; el.hidden = !engine.playing || engine.position < window.start || engine.position > window.start + window.span; }
  }
}
