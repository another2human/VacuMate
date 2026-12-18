import { clone, uid, valueAt } from './patterns.js';
import { EditGesture } from './edit-gesture.js';
import { clipRanges, clipTime, locateClip, patternClip, validateSequence, readSequences, writeSequences, parseSequences } from './sequences.js';

export const timeLabel = ms => {
  const seconds = Math.max(0, ms / 1000), hours = Math.floor(seconds / 3600);
  return `${hours ? hours + ':' : ''}${String(Math.floor(seconds / 60) % (hours ? 60 : Infinity)).padStart(2, '0')}:${(seconds % 60).toFixed(seconds % 1 ? 2 : 0).padStart(seconds % 1 ? 5 : 2, '0')}`;
};
const blank = () => validateSequence({ kind: 'vacuglide-sequence', version: 1, id: uid(), name: 'Untitled sequence', clips: [] });
export class SequenceStudio {
  constructor({ root, getPatterns, canEdit, canReplace, onChange, onPlay, onOffset, onError, download }) {
    Object.assign(this, { root, getPatterns, canEdit, canReplace, onChange, onPlay, onOffset, onError, download });
    this.sequence = blank(); this.selected = null; this.cursor = 0; this.window = 300_000; this.offset = 0;
    this.follow = true; this.undo = []; this.redo = []; this.dirty = true; this.locked = false;
    try { this.library = readSequences(); } catch (e) { this.library = []; this.storageError = e.message; onError(e); }
    root.innerHTML = `<div class="seq-header"><label>Sequence name<input data-field="name" maxlength="100"></label><span data-info="status" role="status"></span><div class="button-row"><button data-action="new" class="secondary">New sequence</button><button data-action="save" class="primary">Save sequence</button><button data-action="export" class="secondary">Export sequence</button></div></div>
      <details class="seq-library"><summary>Sequence library</summary><div class="sequence-toolbar"><label>Saved sequences<select data-field="saved"></select></label><button data-action="load" class="secondary">Load sequence</button><button data-action="delete-saved" class="text-button">Remove saved copy</button><button data-action="export-library" class="secondary">Export library</button><button data-action="import" class="secondary">Import sequences</button><input data-field="import" type="file" accept=".json,application/json" hidden></div></details>
      <div class="sequence-toolbar"><div class="script-picker"><select data-field="pattern" hidden aria-label="Selected library script"></select><details data-part="picker"><summary data-part="picker-label">Choose library script</summary><div data-part="picker-options" role="group" aria-label="Library scripts"></div></details></div><button data-action="add" class="secondary">Add after selection</button><button data-action="pause" class="secondary">Add pause</button><button data-action="undo" class="secondary">Undo</button><button data-action="redo" class="secondary">Redo</button></div>
      <div class="sequence-toolbar seq-offset"><label>Sequence level <output data-info="level">0 pp</output><input aria-label="Sequence level offset (percentage points)" data-field="level" type="range" min="-50" max="50" step="1" value="0" data-tooltip="Playback-only offset across the active sequence. Exact-zero sections remain stopped; manual controls retain priority."></label><button data-action="reset-level" class="text-button">Reset level</button><span data-info="source"></span><button data-action="play" class="primary">Play sequence</button></div>
      <div class="sequence-overview" data-part="overview" aria-label="Full sequence overview"><div data-part="overview-clips"></div><div data-part="window"></div></div><div class="sequence-overview-labels"><span>00:00</span><span data-info="total"></span></div>
      <div class="sequence-toolbar"><label>Visible range (s)<input data-field="window" type="number" min="0.25" step="0.25" value="300"></label><button data-action="zoom-out" aria-label="Zoom out sequence" class="secondary">−</button><input data-field="zoom-slider" type="range" min="0" max="1000" value="0" aria-label="Sequence timeline zoom" data-tooltip="Drag right to zoom in; changes only the visible range."><button data-action="zoom-in" aria-label="Zoom in sequence" class="secondary">+</button><button data-action="fit" class="secondary">Fit sequence</button><label class="inline-label"><input data-field="follow" type="checkbox" checked> Follow playhead</label><label>Edit cursor (s)<input data-field="cursor" type="number" min="0" step="0.01" value="0"></label><button data-action="play-here" class="secondary">Play from cursor</button></div>
      <label class="sequence-pan-label">Scroll timeline<input data-field="pan" type="range" min="0" step="1" value="0"></label>
      <div class="seq-timeline"><div class="sequence-ruler" data-part="ruler"></div><div class="sequence-track" data-part="track"><div data-part="clips"></div><span data-part="cursor" class="sequence-cursor"></span><span data-part="playhead" class="sequence-playhead" hidden></span></div></div>
      <div class="sequence-toolbar seq-inspector"><strong data-info="clip">Select a clip</strong><label>Clip length (s)<input data-field="duration" type="number" min="0.25" step="0.25"></label><button data-action="duration" class="secondary">Apply length</button><label>Fit mode<select data-field="mode"><option value="repeat">Repeat / trim</option><option value="stretch">Stretch once</option></select></label><label>Repeats<input data-field="repeats" type="number" min="0.001" step="0.25" value="1"></label><button data-action="repeats" class="secondary">Apply repeats</button><button data-action="left" class="secondary">Move earlier</button><button data-action="right" class="secondary">Move later</button><button data-action="duplicate" class="secondary">Duplicate</button><button data-action="remove" class="text-button">Remove clip</button><button data-action="replace" class="secondary" data-tooltip="Replace this independent placement with the selected library script, adopting its full length and shifting later clips.">Replace from library</button></div>
      <div class="sequence-toolbar"><label>Join before selected clip<select data-field="join"><option value="direct">Direct</option><option value="smooth">Smooth speed transition</option></select></label><label>Transition (s)<input data-field="transition" type="number" min="0.01" step="0.25" value="2"></label><button data-action="transition" class="secondary">Apply transition</button><span class="small muted">Adds time. Valves keep preceding state.</span></div><p data-info="hint" class="small muted"></p><p data-info="playing" class="mono" role="status"></p>`;
    this.gesture = new EditGesture(root, { onStart: () => { this.dragSnapshot = this.snapshot(); this.dragRemembered = false; }, onEnd: () => { this.dragSnapshot = null; }, onError });
    this.field('name').onchange = () => this.run(() => this.change(next => { next.name = this.field('name').value; }));
    this.field('window').oninput = () => { const n = Number(this.field('window').value) * 1000; if (Number.isFinite(n) && n >= 250) { this.window = n; this.renderTimeline(); } };
    this.field('zoom-slider').oninput = () => { const max = Math.max(250, this.sequence.duration); this.window = max * Math.pow(250 / max, Number(this.field('zoom-slider').value) / 1000); this.renderTimeline(); };
    this.field('mode').onchange = () => this.run(() => this.change(next => { next.clips[this.selectedIndex()].mode = this.field('mode').value; }));
    this.field('pan').oninput = () => { this.offset = Number(this.field('pan').value); this.follow = false; this.field('follow').checked = false; this.renderTimeline(); };
    this.field('follow').onchange = () => { this.follow = this.field('follow').checked; };
    this.field('cursor').oninput = () => { this.cursor = this.clampTime(Number(this.field('cursor').value) * 1000 || 0); this.renderTimeline(); };
    this.field('level').oninput = () => this.run(() => this.onOffset(Number(this.field('level').value)));
    this.part('overview').onclick = event => { const r = this.part('overview').getBoundingClientRect(); this.offset = Math.max(0, (event.clientX - r.left) / r.width * this.sequence.duration - this.visibleWindow() / 2); this.follow = false; this.field('follow').checked = false; this.renderTimeline(); };
    this.bindNavigation();
    const actions = {
      new: () => { this.canReplace(); if (!this.confirmReplace()) return; this.sequence = blank(); this.selected = null; this.undo = []; this.redo = []; this.cursor = this.offset = 0; this.dirty = true; this.render(); },
      save: () => { this.canEdit(); if (this.storageError) throw Error(this.storageError); const next = validateSequence({ ...this.sequence, name: this.field('name').value }), list = clone(this.library), index = list.findIndex(s => s.id === next.id); if (index >= 0) list[index] = next; else list.push(next); this.library = writeSequences(list); this.sequence = next; this.dirty = false; this.render(); },
      export: () => this.exportData(`sequence-${this.sequence.id}.json`, validateSequence({ ...this.sequence, name: this.field('name').value })),
      'export-library': () => { if (this.storageError) throw Error(this.storageError); this.exportData('vacumate-sequences.json', { kind: 'vacuglide-sequence-library', version: 1, sequences: this.library }); },
      import: () => this.field('import').click(),
      load: () => { this.canReplace(); const saved = this.library.find(s => s.id === this.field('saved').value); if (!saved) throw Error('Choose a saved sequence.'); if (!this.confirmReplace()) return; this.sequence = clone(saved); this.selected = this.sequence.clips[0]?.id ?? null; this.cursor = this.offset = 0; this.undo = []; this.redo = []; this.dirty = false; this.render(); },
      'delete-saved': () => { if (!confirm('Remove this saved sequence? Export a backup first.')) return; if (this.storageError) throw Error(this.storageError); this.library = writeSequences(this.library.filter(s => s.id !== this.field('saved').value)); this.render(); },
      add: () => this.insert(patternClip(this.libraryPattern())),
      pause: () => this.insert({ id: uid(), type: 'pause', duration: 10_000 }),
      duplicate: () => { const c = clone(this.currentClip()); if (!c) return; c.id = uid(); delete c.pinnedStart; if (c.pattern) c.pattern.id = uid(); this.insert(c); },
      replace: () => { const p = this.libraryPattern(); this.change(next => { const c = next.clips[this.selectedIndex()]; if (!c) return; const replacement = patternClip(p); next.clips[this.selectedIndex()] = { ...replacement, id: c.id, mode: c.mode, pinTime: c.pinTime, ...(c.pinTime ? { duration: c.duration } : {}), ...(c.pinnedStart !== undefined ? { pinnedStart: c.pinnedStart } : {}), ...(c.transition ? { transition: c.transition } : {}) }; }); },
      duration: () => this.change(next => { if (next.clips[this.selectedIndex()].pinTime) throw Error('Unpin time before changing clip length.'); next.clips[this.selectedIndex()].duration = Number(this.field('duration').value) * 1000; }),
      repeats: () => this.change(next => { const c = next.clips[this.selectedIndex()]; if (!c?.pattern) throw Error('Select a script clip to repeat.'); if (c.pinTime) throw Error('Unpin time before changing repeats.'); if (c.mode === 'stretch') throw Error('Choose Repeat mode to set repeats.'); c.duration = Number(this.field('repeats').value) * c.pattern.duration; }),
      transition: () => this.change(next => { const c = next.clips[this.selectedIndex()]; if (!c || this.selectedIndex() <= 0) return; const n = this.field('join').value === 'smooth' ? Number(this.field('transition').value) * 1000 : 0; if (!Number.isFinite(n) || n < 0 || (this.field('join').value === 'smooth' && n <= 0)) throw Error('Choose a positive transition duration.'); if (n) c.transition = { duration: n }; else delete c.transition; }),
      left: () => this.move(-1), right: () => this.move(1),
      remove: () => this.change(next => { const i = this.selectedIndex(); if (i < 0) return; next.clips.splice(i, 1); this.selected = next.clips[Math.min(i, next.clips.length - 1)]?.id ?? null; }),
      undo: () => this.restore(this.undo, this.redo), redo: () => this.restore(this.redo, this.undo),
      'zoom-in': () => { this.window = Math.max(250, this.visibleWindow() / 2); this.renderTimeline(); },
      'zoom-out': () => { this.window = Math.max(250, Math.min(this.sequence.duration, this.visibleWindow() * 2)); this.renderTimeline(); },
      fit: () => { this.window = Math.max(250, this.sequence.duration); this.offset = 0; this.renderTimeline(); },
      play: () => this.onPlay(0), 'play-here': () => this.onPlay(this.cursor), 'reset-level': () => this.onOffset(0),
    };
    for (const [action, fn] of Object.entries(actions)) this.button(action).onclick = () => this.run(fn);
    this.field('import').onchange = () => this.run(async () => { const file = this.field('import').files[0]; this.field('import').value = ''; if (!file) return; if (this.storageError) throw Error(this.storageError); if (file.size > 5_000_000) throw Error('Sequence import limit: 5 MB.'); const imported = parseSequences(await file.text()); this.library = writeSequences([...this.library, ...imported]); this.render(); });
    const help = { add: 'Insert an independent copy of the selected library script after the selected clip.', pause: 'Insert ten seconds of zero automated speed and inherited valves. Change its length in the selection tools.', duplicate: 'Copy the selected placement, including its length and join settings.', duration: 'Set total placement length. The source repeats, with a partial final repeat if needed.', repeats: 'Set the number of source cycles in this placement. Fractions create partial repeats.', transition: 'Apply the join before this placement. Smooth adds extra time, holding preceding scripted valves.', undo: 'Restore the previous arrangement at the current playback time. Past output and recording are unchanged.', redo: 'Restore the next arrangement at the current playback time.', play: 'Choose this sequence as the playback source and start at its beginning. Stop before switching from another active document.', 'play-here': 'Explicitly start this sequence at the editing cursor. Moving the cursor alone never seeks playback.', save: 'Save a self-contained sequence in this browser, including independent scripts and joins.', export: 'Download this sequence with all its placed script copies and transition settings.', 'export-library': 'Download every saved sequence as one self-contained library.', load: 'Load a saved arrangement draft after stopping playback. Press Play sequence to use it.', replace: 'Replace only this placement from the script picker, adopting the new source length and moving later clips.', remove: 'Remove this placement. Live playback stays at its current overall timestamp and follows Loop if the end moves behind it.' };
    for (const [action, text] of Object.entries(help)) this.button(action).dataset.tooltip = text;
    this.field('cursor').dataset.tooltip = 'Move the editing cursor without starting or seeking playback. The ruler can also be dragged.';
    this.render();
  }
  field(name) { return this.root.querySelector(`[data-field="${name}"]`); }
  part(name) { return this.root.querySelector(`[data-part="${name}"]`); }
  info(name) { return this.root.querySelector(`[data-info="${name}"]`); }
  button(name) { return this.root.querySelector(`[data-action="${name}"]`); }
  async run(fn) { try { await fn(); } catch (e) { this.onError(e); this.render(); } }
  exportData(name, data) { if (new Blob([JSON.stringify(data, null, 2)]).size > 5_000_000) throw Error('Sequence export exceeds the 5 MB import limit. Export smaller arrangements or individual saved sequences.'); this.download(name, data); }
  libraryPattern() { const p = this.getPatterns().find(p => p.id === this.field('pattern').value); if (!p) throw Error('Save a script in the Scripts library first.'); return p; }
  currentClip() { return this.sequence.clips.find(c => c.id === this.selected); }
  selectedIndex() { return this.sequence.clips.findIndex(c => c.id === this.selected); }
  confirmReplace() { return !this.dirty || confirm('Replace the unsaved sequence draft? Saved copies remain unchanged.'); }
  snapshot() { return { sequence: clone(this.sequence), selected: this.selected }; }
  change(fn) {
    this.canEdit(); const before = this.snapshot(), next = clone(this.sequence);
    try { fn(next); for (const old of this.sequence.clips) { const c = next.clips.find(c => c.id === old.id); if (c && old.pinTime && c.pinTime && c.duration !== old.duration) throw Error('Unpin time before resizing this clip.'); } const valid = validateSequence(next); this.onChange(valid); this.sequence = valid;
      if (!this.dragSnapshot || !this.dragRemembered) { this.undo.push(this.dragSnapshot || before); if (this.undo.length > 50) this.undo.shift(); this.redo = []; this.dragRemembered = true; }
      this.dirty = true; this.cursor = this.clampTime(this.cursor); this.render();
    } catch (e) { this.selected = before.selected; throw e; }
  }
  insert(clip) { this.change(next => { next.clips.splice(this.selectedIndex() + 1, 0, clip); this.selected = clip.id; }); }
  move(delta) { if (this.currentClip()?.pinnedStart !== undefined) throw Error('Unpin position before moving this clip.'); const i = this.selectedIndex(), next = i + delta; if (i < 0 || next < 0 || next >= this.sequence.clips.length) return; this.change(seq => { const [c] = seq.clips.splice(i, 1); seq.clips.splice(next, 0, c); }); }
  restore(from, to) { this.canEdit(); if (!from.length) return; const state = from.at(-1), valid = validateSequence(state.sequence); this.onChange(valid); to.push(this.snapshot()); from.pop(); this.sequence = valid; this.selected = state.selected; this.dirty = true; this.cursor = this.clampTime(this.cursor); this.render(); }
  clampTime(time) { return Math.max(0, Math.min(time, Math.max(0, this.sequence.duration - .001))); }
  visibleWindow() { return Math.max(250, Math.min(this.window, this.sequence.duration || 250)); }
  bindNavigation() {
    const ruler = this.part('ruler'), track = this.part('track');
    const cursorAt = event => { const r = ruler.getBoundingClientRect(); if (r.width) { this.cursor = this.clampTime(this.offset + (event.clientX - r.left) / r.width * this.visibleWindow()); this.renderTimeline(); } };
    ruler.onpointerdown = event => { if (event.button !== 0) return; event.preventDefault(); this.cursorDrag = event.pointerId; ruler.setPointerCapture(event.pointerId); cursorAt(event); };
    ruler.onpointermove = event => { if (this.cursorDrag === event.pointerId) { if (!(event.buttons & 1)) this.endCursor(); else cursorAt(event); } };
    ruler.onpointerup = ruler.onpointercancel = ruler.onlostpointercapture = () => this.endCursor();
    this.endCursor = () => { const id = this.cursorDrag; this.cursorDrag = null; if (id != null && ruler.hasPointerCapture(id)) ruler.releasePointerCapture(id); };
    let pan = null;
    this.root.addEventListener('pointerdown', event => { if (event.button !== 1 || !event.target.closest('.seq-timeline')) return; event.preventDefault(); event.stopPropagation(); pan = { id: event.pointerId, x: event.clientX, start: this.offset, width: track.getBoundingClientRect().width, span: this.visibleWindow() }; this.root.setPointerCapture(event.pointerId); this.follow = false; this.field('follow').checked = false; }, true);
    this.root.addEventListener('pointermove', event => { if (!pan || pan.id !== event.pointerId) return; event.preventDefault(); if (!(event.buttons & 4)) return endPan(); this.offset = pan.start - (event.clientX - pan.x) / pan.width * pan.span; this.renderTimeline(); }, true);
    const endPan = () => { const old = pan; pan = null; if (old && this.root.hasPointerCapture(old.id)) this.root.releasePointerCapture(old.id); };
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) this.root.addEventListener(name, event => { if (pan?.id === event.pointerId) endPan(); }, true);
    this.root.addEventListener('auxclick', e => { if (e.button === 1 && e.target.closest('.seq-timeline')) e.preventDefault(); });
    const finish = () => { endPan(); this.endCursor(); this.gesture.finish(); };
    window.addEventListener('blur', finish); document.addEventListener('visibilitychange', () => { if (document.hidden) finish(); });
    this.root.addEventListener('keydown', e => { if (e.key === 'Escape') finish(); });
  }
  render() {
    if (document.activeElement !== this.field('name')) this.field('name').value = this.sequence.name;
    this.info('status').textContent = this.storageError || `${this.dirty ? 'Unsaved' : 'Saved locally'} · ${this.sequence.clips.length} clips · ${timeLabel(this.sequence.duration)}`;
    const fill = (name, items, placeholder) => { const el = this.field(name), current = el.value; el.replaceChildren(); if (!items.length) el.append(new Option(placeholder, '')); for (const p of items) el.append(new Option(p.name, p.id)); if (items.some(p => p.id === current)) el.value = current; };
    fill('pattern', this.getPatterns(), 'Save a script to add it'); this.renderPicker(); fill('saved', this.library, 'No saved sequences');
    const c = this.currentClip(); this.info('clip').textContent = c ? `${this.selectedIndex() + 1}. ${c.pattern?.name || 'Pause'}` : 'Select a clip';
    if (document.activeElement !== this.field('duration')) this.field('duration').value = c ? +(c.duration / 1000).toFixed(4) : '';
    this.field('join').value = c?.transition ? 'smooth' : 'direct'; if (document.activeElement !== this.field('transition')) this.field('transition').value = c?.transition ? c.transition.duration / 1000 : 2;
    this.info('hint').textContent = !c ? 'Add scripts from your library or insert a pause to begin.' : c.type === 'pause' ? 'Pause: automated speed 0%; retain preceding valves. Manual takeover keeps priority.' : `Script cycle ${timeLabel(c.pattern.duration)} · ${c.mode === 'stretch' ? 'stretches once to' : 'repeats to fill'} ${timeLabel(c.duration)} · independent copy.`;
    this.button('undo').disabled = this.locked || !this.undo.length; this.button('redo').disabled = this.locked || !this.redo.length;
    for (const name of ['duration', 'left', 'right', 'duplicate', 'remove', 'replace']) this.button(name).disabled = this.locked || !c;
    this.field('duration').disabled = this.button('duration').disabled = this.locked || !c || !!c.pinTime;
    this.field('mode').value = c?.mode || 'repeat'; this.field('mode').disabled = this.locked || !c?.pattern;
    this.field('repeats').disabled = this.button('repeats').disabled = this.locked || !c?.pattern || !!c.pinTime || c?.mode === 'stretch';
    if (document.activeElement !== this.field('repeats')) this.field('repeats').value = c?.pattern ? +(c.duration / c.pattern.duration).toFixed(4) : '';
    for (const name of ['join', 'transition']) this.field(name).disabled = this.locked || this.selectedIndex() <= 0;
    this.button('transition').disabled = this.locked || this.selectedIndex() <= 0;
    for (const name of ['add', 'pause', 'save']) this.button(name).disabled = this.locked;
    this.button('replace').disabled ||= !this.getPatterns().length; this.button('add').disabled ||= !this.getPatterns().length;
    this.button('left').disabled ||= this.selectedIndex() <= 0 || c?.pinnedStart !== undefined; this.button('right').disabled ||= this.selectedIndex() >= this.sequence.clips.length - 1 || c?.pinnedStart !== undefined;
    const overview = this.part('overview-clips'); overview.replaceChildren();
    for (const { clip, start, end } of clipRanges(this.sequence)) { const span = document.createElement('span'); span.style.left = `${start / this.sequence.duration * 100}%`; span.style.width = `${(end - start) / this.sequence.duration * 100}%`; span.className = clip.type; span.dataset.tooltip = clip.pattern?.name || 'Pause'; overview.append(span); }
    this.renderTimeline();
  }
  renderPicker() {
    const options = this.part('picker-options'); options.replaceChildren();
    const selected = this.getPatterns().find(p => p.id === this.field('pattern').value);
    this.part('picker-label').textContent = selected ? `Script library: ${selected.name}` : 'Save a script to add it';
    for (const p of this.getPatterns()) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'script-picker-option'; button.setAttribute('aria-pressed', String(p.id === selected?.id));
      const name = document.createElement('span'); name.textContent = `${p.name} · ${(p.duration / 1000).toFixed(1)}s`;
      const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path'); svg.setAttribute('viewBox', '0 0 120 30'); svg.setAttribute('aria-hidden', 'true'); let d = ''; for (let i = 0; i <= 60; i++) d += `${i ? 'L' : 'M'}${i * 2},${29 - valueAt(p, 'speed', p.duration * i / 60) * .28}`; path.setAttribute('d', d); svg.append(path); button.append(svg, name);
      button.onclick = () => { this.field('pattern').value = p.id; this.part('picker').open = false; this.renderPicker(); this.part('picker-label').focus(); };
      button.onkeydown = e => { const list = [...options.children], i = list.indexOf(button); if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) { e.preventDefault(); list[e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus(); } if (e.key === 'Escape') { this.part('picker').open = false; this.part('picker-label').focus(); } }; options.append(button);
    }
  }
  renderTimeline() {
    const duration = this.sequence.duration, span = this.visibleWindow(); this.offset = Math.max(0, Math.min(this.offset, Math.max(0, duration - span)));
    this.info('total').textContent = timeLabel(duration);
    if (document.activeElement !== this.field('window')) this.field('window').value = +(span / 1000).toFixed(3);
    this.field('zoom-slider').value = duration > 250 ? Math.log(span / duration) / Math.log(250 / duration) * 1000 : 0;
    this.field('pan').max = Math.max(0, duration - span); this.field('pan').value = this.offset;
    this.part('window').style.left = `${duration ? this.offset / duration * 100 : 0}%`; this.part('window').style.width = `${duration ? Math.min(100, span / duration * 100) : 100}%`;
    const ruler = this.part('ruler'); ruler.replaceChildren(); for (let i = 0; i <= 4; i++) { const tick = document.createElement('span'); tick.textContent = timeLabel(this.offset + span * i / 4); ruler.append(tick); }
    const container = this.part('clips'); container.replaceChildren();
    for (const { clip, index, start, end, transitionStart, transitionDuration, gapStart, gapEnd } of clipRanges(this.sequence)) {
      if (gapEnd > gapStart && gapEnd > this.offset && gapStart < this.offset + span) { const pause = document.createElement('span'); pause.className = 'sequence-gap'; this.place(pause, gapStart, gapEnd, span); pause.textContent = 'Automatic pause'; pause.dataset.tooltip = `${timeLabel(gapStart)}–${timeLabel(gapEnd)}: stopped motor, preceding valves.`; container.append(pause); }
      if (transitionDuration && start > this.offset && transitionStart < this.offset + span) {
        const join = document.createElement('button'); join.className = 'sequence-transition'; this.place(join, transitionStart, start, span); join.textContent = '↔'; join.setAttribute('aria-label', `Transition before ${clip.pattern?.name || 'Pause'}, ${transitionDuration / 1000} seconds`); join.dataset.tooltip = `${timeLabel(transitionStart)}–${timeLabel(start)}: smooth speed; valves retain preceding state.`; join.onclick = () => { this.selected = clip.id; this.render(); }; container.append(join);
      }
      if (end <= this.offset || start >= this.offset + span) continue;
      const button = document.createElement('div'); button.className = `sequence-clip ${clip.type}`; button.setAttribute('role', 'group'); this.place(button, start, end, span); button.dataset.selected = String(clip.id === this.selected); const select = document.createElement('button'); select.type = 'button'; select.className = 'clip-select'; select.setAttribute('aria-label', `Select ${clip.pattern?.name || 'Pause'}`); select.setAttribute('aria-pressed', String(clip.id === this.selected)); select.onclick = () => { this.selected = clip.id; this.render(); }; button.append(select); button.setAttribute('aria-label', `${index + 1}. ${clip.pattern?.name || 'Pause'}, ${timeLabel(start)} to ${timeLabel(end)}`); button.dataset.tooltip = button.getAttribute('aria-label');
      const title = document.createElement('span'); title.textContent = clip.pattern?.name || 'Pause'; select.append(title);
      if (clip.pattern) {
        const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path'); svg.setAttribute('viewBox', '0 0 200 44'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
        let d = ''; for (let i = 0; i <= 60; i++) { const time = Math.max(0, this.offset - start) + i / 60 * (Math.min(end, this.offset + span) - Math.max(start, this.offset)); d += `${i ? 'L' : 'M'}${i / 60 * 200},${42 - valueAt(clip.pattern, 'speed', clipTime(clip, time)) / 100 * 40}`; } path.setAttribute('d', d); svg.append(path); select.append(svg);
      }
      
      button.draggable = !this.locked && clip.pinnedStart === undefined; button.ondragstart = event => { this.dragging = true; event.dataTransfer.setData('text/plain', clip.id); }; button.ondragend = () => { this.dragging = false; }; button.ondragover = event => event.preventDefault();
      button.ondrop = event => { event.preventDefault(); this.dragging = false; this.run(() => { const id = event.dataTransfer.getData('text/plain'), from = this.sequence.clips.findIndex(c => c.id === id); if (from < 0 || id === clip.id) return; if (this.sequence.clips[from].pinnedStart !== undefined) throw Error('Unpin position before moving this clip.'); this.change(seq => { const [c] = seq.clips.splice(from, 1); seq.clips.splice(seq.clips.findIndex(c => c.id === clip.id), 0, c); this.selected = id; }); }); };
      const pins = document.createElement('div'); pins.className = 'clip-pins';
      for (const [kind, label, icon] of [['time', 'Pin time: keep duration fixed', '<circle cx="12" cy="13" r="8"/><path d="M9 2h6m-3 3v3m0 5 3-2"/>'], ['position', 'Pin position: keep timeline start fixed', '<path d="m9 3 6 0-1 6 4 4v2h-5v7l-2-3v-4H6v-2l4-4z"/>']]) {
        const l = document.createElement('label'), check = document.createElement('input'); check.type = 'checkbox'; check.checked = kind === 'time' ? !!clip.pinTime : clip.pinnedStart !== undefined; check.disabled = this.locked; check.setAttribute('aria-label', `${label}: ${clip.pattern?.name || 'Pause'}`); l.dataset.tooltip = label;
        const symbol = document.createElement('span'); symbol.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>`; l.append(check, symbol); l.onclick = e => e.stopPropagation(); check.onchange = () => this.run(() => this.change(next => { const c = next.clips.find(c => c.id === clip.id); if (kind === 'time') c.pinTime = check.checked; else if (check.checked) c.pinnedStart = start; else delete c.pinnedStart; })); pins.append(l);
      } button.append(pins);
      if (!clip.pinTime && end <= this.offset + span) { const handle = document.createElement('span'); handle.className = 'clip-resize'; handle.textContent = '⋮'; handle.dataset.tooltip = 'Drag clip length; the source repeats to fill it.'; handle.onpointerdown = event => { if (event.button !== 0 || this.locked || clip.pinTime) return; const x = event.clientX, original = clip.duration, width = this.part('track').getBoundingClientRect().width, window = this.visibleWindow(); this.selected = clip.id; this.gesture.begin(event, move => { const value = Math.max(250, Math.round((original + (move.clientX - x) / width * window) / 50) * 50); if (this.sequence.clips.find(c => c.id === clip.id)?.duration === value) return; this.change(next => { next.clips.find(c => c.id === clip.id).duration = value; }); }); }; button.append(handle); }
      container.append(button);
    }
    if (document.activeElement !== this.field('cursor')) this.field('cursor').value = +(this.cursor / 1000).toFixed(3);
    this.part('cursor').hidden = !duration || this.cursor < this.offset || this.cursor > this.offset + span; this.part('cursor').style.left = `${(this.cursor - this.offset) / span * 100}%`;
  }
  place(el, start, end, span) { el.style.left = `${(Math.max(start, this.offset) - this.offset) / span * 100}%`; el.style.width = `${(Math.min(end, this.offset + span) - Math.max(start, this.offset)) / span * 100}%`; }
  playback(engine) {
    const locked = engine.stopping;
    if (locked !== this.locked) { this.locked = locked; if (locked) this.gesture.finish(); this.render(); }
    const active = engine.pattern?.id === this.sequence.id && engine.pattern?.kind === 'vacuglide-sequence', playing = active && engine.playing;
    const span = this.visibleWindow();
    if (playing && this.follow && this.cursorDrag == null && !this.gesture.active && !this.dragging && (engine.position < this.offset || engine.position >= this.offset + span)) { this.offset = Math.floor(engine.position / span) * span; this.renderTimeline(); }
    const line = this.part('playhead'); line.hidden = !playing || engine.position < this.offset || engine.position > this.offset + span; line.style.left = `${(engine.position - this.offset) / span * 100}%`;
    for (const action of ['play', 'play-here']) this.button(action).disabled = !engine.connected || engine.stopping || !!engine.recording || !this.sequence.duration || (engine.playing && !active);
    this.button('play').disabled ||= engine.playing;
    for (const action of ['new', 'load']) this.button(action).disabled = engine.playing || engine.stopping || !!engine.recording;
    this.info('source').textContent = active ? 'Active playback source: this sequence' : 'Sequence draft · press Play sequence to use it';
    this.field('level').disabled = this.button('reset-level').disabled = !active || engine.stopping || engine.builtin !== null;
    this.field('level').value = active ? engine.levelOffset : 0; this.info('level').textContent = `${active && engine.levelOffset > 0 ? '+' : ''}${active ? engine.levelOffset : 0} pp`;
    const location = playing ? locateClip(this.sequence, engine.position) : null;
    this.info('playing').textContent = playing ? `${timeLabel(engine.position)} / ${timeLabel(this.sequence.duration)} · ${timeLabel(this.sequence.duration - engine.position)} remaining · ${location?.gap ? 'Automatic pause before ' : location?.transition ? 'Transition to ' : ''}${location?.clip.pattern?.name || 'Pause'}` : 'Sequence ready · editing cursor does not move playback';
  }
}
