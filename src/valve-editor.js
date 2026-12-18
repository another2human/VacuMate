import { EditGesture } from './edit-gesture.js';
import { clone, validatePattern, valueAt } from './patterns.js';
import { createValveControl } from './valve-control.js';

export function valveTimes(pattern, tracks) {
  return [...new Set(tracks.flatMap(t => pattern.tracks[t].map(p => p.at)).filter(at => at < pattern.duration))].sort((a, b) => a - b);
}
export function editValveEvent(value, tracks, at, nextAt, values, remove = false) {
  const pattern = validatePattern(value), times = valveTimes(pattern, tracks), index = times.indexOf(at);
  if (!Number.isFinite(nextAt) || nextAt < 0 || nextAt >= pattern.duration) throw Error('Choose a valve time inside the script.');
  if (index >= 0 && ((index === 0 && nextAt !== 0) || (index > 0 && nextAt <= times[index - 1]) || nextAt >= (times[index + 1] ?? pattern.duration))) throw Error('Keep a valve boundary between its neighbors.');
  if (remove && at === 0) throw Error('The initial valve state cannot be deleted.');
  // Combined lanes share boundaries, preserving both states at every union time.
  for (const track of tracks) {
    let points = tracks.length === 2 ? times.map(time => ({ at: time, value: valueAt(pattern, track, time) })) : clone(pattern.tracks[track]);
    const endpoint = pattern.tracks[track].find(p => p.at === pattern.duration);
    if (tracks.length === 2 && endpoint) points.push(clone(endpoint));
    if (remove) points = points.filter(p => p.at !== at);
    else {
      const current = points.find(p => p.at === at);
      if (current) { current.at = nextAt; current.value = values[track]; }
      else points.push({ at: nextAt, value: values[track] });
    }
    pattern.tracks[track] = points.sort((a, b) => a.at - b.at);
  }
  return validatePattern(pattern);
}

export function valveClickTime(duration, viewport, fraction) {
  if (![duration, viewport.start, viewport.span, fraction].every(Number.isFinite) || duration <= 0 || viewport.span <= 0) throw Error('Invalid valve timeline position.');
  // Match the speed graph's 50 ms grid, keeping events strictly before the end.
  return Math.max(0, Math.min(Math.floor((duration - 1) / 50) * 50, Math.round((viewport.start + Math.max(0, Math.min(1, fraction)) * viewport.span) / 50) * 50));
}

export function insertValveKeyframe(value, tracks, at) {
  const pattern = validatePattern(value);
  if (!Number.isFinite(at) || at < 0 || at >= pattern.duration) throw Error('Choose a valve time inside the script.');
  if (valveTimes(pattern, tracks).includes(at)) return pattern;
  // Splitting a block retains its state until the user edits the new keyframe.
  return editValveEvent(pattern, tracks, at, at, { plus: valueAt(pattern, 'plus', at), minus: valueAt(pattern, 'minus', at) });
}

export class ValveEditor {
  constructor({ root, onEdit, onError, inspectorRoot = null, onSelect = () => {}, onModeChange = () => {}, onGestureStart, onGestureEnd, getCursor = () => 0 }) {
    this.gesture = new EditGesture(root, { onStart: onGestureStart, onEnd: onGestureEnd, onError });
    this.getCursor = getCursor;
    this.root = root; this.onSelect = onSelect; this.onEdit = onEdit; this.onError = onError; this.locked = false; this.mode = 'combined'; this.selected = { track: 'both', at: 0 };
    root.innerHTML = `<div class="section-heading"><div><h3>Valve timing</h3><p>Click a section to select. Double-click to split. Drag boundaries to adjust timing.</p></div><label class="inline-label">View<select data-field="mode"><option value="combined">Combined</option><option value="separate">Separate</option></select></label></div><div class="valve-time-ruler"></div><div class="valve-lanes"></div><div class="valve-event-fields"><label>Keyframe time (s)<input data-field="time" type="number" min="0" step="0.01"></label><p class="small muted">State changes apply immediately to this section. New boundaries keep the state at their time.</p><div class="valve-event-state"></div><label class="single-valve-state" hidden>Selected valve state<select data-field="single"><option value="true">Open</option><option value="false">Closed</option></select></label><div class="button-row"><button data-action="apply" class="secondary">Apply time</button><button data-action="split" class="secondary">Split at cursor</button><button data-action="add" class="secondary">Add keyframe</button><button data-action="delete" class="text-button danger-text">Delete keyframe</button></div></div>`;
    this.fields = root.querySelector('.valve-event-fields');
    if (inspectorRoot) inspectorRoot.append(this.fields);
    this.field('mode').onchange = () => { this.mode = this.field('mode').value; this.selected = { track: this.mode === 'combined' ? 'both' : 'plus', at: 0 }; this.render(this.pattern, this.locked); onModeChange(this.mode); };
    this.field('single').onchange = () => this.applyState({ ...this.values, [this.selected.track]: this.field('single').value === 'true' });
    this.control = createValveControl({ label: 'Selected valve state', onChange: values => this.applyState(values) });
    this.fields.querySelector('.valve-event-state').append(this.control.root);
    for (const action of ['apply', 'add', 'delete', 'split']) this.fields.querySelector(`[data-action="${action}"]`).onclick = () => {
      try {
        if (this.locked) throw Error('Stop playback before editing valves.');
        const tracks = this.selected.track === 'both' ? ['plus', 'minus'] : [this.selected.track];
        const time = action === 'split' ? this.getCursor() : Number(this.field('time').value) * 1000;
        const adding = action === 'add' || action === 'split';
        const at = adding ? time : this.selected.at;
        if (adding && valveTimes(this.pattern, tracks).includes(time)) throw Error('A keyframe already exists at that time.');
        const next = adding ? insertValveKeyframe(this.pattern, tracks, time) : editValveEvent(this.pattern, tracks, at, time, this.values, action === 'delete');
        this.selected.at = action === 'delete' ? 0 : time; this.onSelect(this.selected); this.onEdit(next);
      } catch (e) { this.onError(e); }
    };
  }
  field(name) { return this.root.querySelector(`[data-field="${name}"]`) || this.fields.querySelector(`[data-field="${name}"]`); }
  applyState(values) {
    try {
      if (this.locked) throw Error('Wait for Stop to complete.');
      const tracks = this.selected.track === 'both' ? ['plus', 'minus'] : [this.selected.track];
      if (tracks.every(track => valueAt(this.pattern, track, this.selected.at) === values[track])) return;
      const next = editValveEvent(this.pattern, tracks, this.selected.at, this.selected.at, values);
      this.values = values; this.onEdit(next);
    } catch (error) { this.onError(error); this.render(this.pattern, this.locked); }
  }
  select(track, at) { this.selected = { track, at }; this.render(this.pattern, this.locked, this.viewport, true, false); this.onSelect(this.selected); }
  render(pattern, locked = false, viewport = this.viewport, refreshFields = true, rebuild = true) {
    const focusKey = this.root.contains(document.activeElement) ? document.activeElement.dataset.selectionKey : null;
    this.viewport = viewport || { start: 0, span: pattern.duration };
    const window = this.viewport;
    this.pattern = pattern; this.locked = locked;
    const groups = this.mode === 'combined' ? [['both', 'Valves', ['plus', 'minus']]] : [['plus', 'Valve +', ['plus']], ['minus', 'Valve −', ['minus']]];
    if (!groups.some(g => g[0] === this.selected.track)) this.selected = { track: groups[0][0], at: 0 };
    const selectedTracks = groups.find(g => g[0] === this.selected.track)[2];
    if (!valveTimes(pattern, selectedTracks).includes(this.selected.at)) this.selected.at = 0;
    if (refreshFields) {
      this.values = { plus: valueAt(pattern, 'plus', this.selected.at), minus: valueAt(pattern, 'minus', this.selected.at) };
      this.fields.querySelector('.valve-event-state').hidden = this.selected.track !== 'both';
      this.fields.querySelector('.single-valve-state').hidden = this.selected.track === 'both';
      this.field('single').value = String(this.values[this.selected.track]); this.field('single').disabled = locked;
      this.control.render(this.values, locked); this.field('time').value = +(this.selected.at / 1000).toFixed(4);
      for (const el of this.fields.querySelectorAll('button[data-action], input')) el.disabled = locked;
      this.fields.querySelector('[data-action="delete"]').disabled = locked || this.selected.at === 0;
      this.fields.querySelector('.valve-event-state').setAttribute('aria-label', this.selected.track === 'both' ? 'Both valves' : `Only Valve ${this.selected.track === 'plus' ? '+' : '−'} is edited`);
    }
    if (!rebuild) {
      for (const block of this.root.querySelectorAll('.valve-block')) block.setAttribute('aria-pressed', String(block.dataset.selectionKey === `${this.selected.track}:${this.selected.at}`));
      return;
    }
    const ruler = this.root.querySelector('.valve-time-ruler'); ruler.replaceChildren();
    for (const fraction of [0, .25, .5, .75, 1]) { const span = document.createElement('span'); span.textContent = `${+((window.start + window.span * fraction) / 1000).toFixed(2)}s`; ruler.append(span); }
    const lanes = this.root.querySelector('.valve-lanes'); lanes.replaceChildren();
    for (const [track, label, tracks] of groups) {
      const row = document.createElement('div'); row.className = 'valve-lane-row';
      const heading = document.createElement('span'); heading.textContent = label;
      const lane = document.createElement('div'); lane.className = 'valve-lane';
      const times = valveTimes(pattern, tracks);
      lane.title = locked ? 'Stop playback and recording to add valve keyframes.' : 'Click a section to select it. Double-click to split. Drag a boundary to move it.';
      lane.ondblclick = event => {
        if (event.button !== 0) return;
        if (event.target.closest('.valve-boundary')) return;
        try {
          if (this.locked) throw Error('Stop playback and recording before adding valve keyframes.');
          const rect = lane.getBoundingClientRect(), fraction = (event.clientX - rect.left) / rect.width;
          const rawTime = window.start + fraction * window.span;
          const nearby = times.filter(time => Math.abs(time - rawTime) <= window.span * 7 / rect.width).sort((a, b) => Math.abs(a - rawTime) - Math.abs(b - rawTime))[0];
          const at = nearby ?? valveClickTime(pattern.duration, window, fraction);
          if (times.includes(at)) { this.select(track, at); return; }
          const next = insertValveKeyframe(pattern, tracks, at);
          this.selected = { track, at }; this.onSelect(this.selected); this.onEdit(next);
        } catch (e) { this.onError(e); }
      };
      for (let i = 0; i < times.length; i++) {
        const at = times[i], end = times[i + 1] ?? pattern.duration;
        if (end <= window.start || at >= window.start + window.span) continue;
        const plus = valueAt(pattern, 'plus', at), minus = valueAt(pattern, 'minus', at);
        const text = track === 'both' ? plus ? minus ? 'Both open' : '+ open' : minus ? '− open' : 'Both closed' : valueAt(pattern, track, at) ? 'Open' : 'Closed';
        const block = document.createElement('button'); block.type = 'button'; block.className = 'valve-block'; block.style.left = `${(Math.max(at, window.start) - window.start) / window.span * 100}%`; block.style.width = `${(Math.min(end, window.start + window.span) - Math.max(at, window.start)) / window.span * 100}%`;
        block.textContent = text; block.title = `${label}: ${text}, ${+(at / 1000).toFixed(3)}–${+(end / 1000).toFixed(3)}s`;
        block.dataset.selectionKey = `${track}:${at}`;
        block.setAttribute('aria-label', block.title); block.setAttribute('aria-pressed', String(this.selected.track === track && this.selected.at === at));
        // Selection keeps the lane DOM stable so a second click can form a double-click.
        block.onclick = event => { event.stopPropagation(); this.select(track, at); };
        lane.append(block);
        if (i > 0 && at >= window.start && at <= window.start + window.span) {
          const handle = document.createElement('button'); handle.type = 'button'; handle.className = 'valve-boundary'; handle.style.left = `${(Math.max(at, window.start) - window.start) / window.span * 100}%`; handle.setAttribute('aria-label', `${label} keyframe at ${+(at / 1000).toFixed(4)} seconds`); handle.disabled = locked; handle.onclick = event => { event.stopPropagation(); if (event.detail === 0) this.select(track, at); };
          handle.onpointerdown = event => {
            if (event.button !== 0 || this.locked) return;
            const original = clone(pattern), rect = lane.getBoundingClientRect(); let previous = at;
            this.gesture.begin(event, move => {
              const nextAt = Math.round(Math.max(times[i - 1] + 1, Math.min((times[i + 1] ?? pattern.duration) - 1, window.start + (move.clientX - rect.left) / rect.width * window.span)));
              if (nextAt === previous) return; previous = nextAt;
              const next = editValveEvent(original, tracks, at, nextAt, { plus, minus });
              this.selected = { track, at: nextAt }; this.onSelect(this.selected); this.onEdit(next);
            });
            this.select(track, at);
          };
          lane.append(handle);
        }
      }
      row.append(heading, lane); lanes.append(row);
    }
    if (focusKey) [...this.root.querySelectorAll('.valve-block')].find(el => el.dataset.selectionKey === focusKey)?.focus({ preventScroll: true });
  }
  cancelGesture() { this.gesture.finish(); }
  setLocked(locked) { if (locked !== this.locked) this.render(this.pattern, locked); }
}
