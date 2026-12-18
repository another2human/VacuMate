const KEY = 'vacumate.panel-layouts.v1';
const WORKSPACES = ['live', 'scripts', 'generator', 'sequencer', 'experimental'];
export function validateLayouts(data) {
  if (!data || data.version !== 1 || !data.workspaces || typeof data.workspaces !== 'object') throw Error('Saved layout is invalid.');
  const workspaces = {};
  for (const name of WORKSPACES) {
    const panels = data.workspaces[name]; if (panels === undefined) continue;
    if (!Array.isArray(panels) || panels.length > 40) throw Error('Saved layout has too many panels.');
    const seen = new Set();
    workspaces[name] = panels.map(p => {
      if (!p || typeof p.id !== 'string' || !/^[a-z][a-z0-9-]{0,60}$/.test(p.id) || seen.has(p.id) || !Number.isInteger(p.span) || p.span < 1 || p.span > 3 || !Number.isInteger(p.height) || p.height < 130 || p.height > 1600) throw Error('Saved panel dimensions are invalid.');
      seen.add(p.id); return { id: p.id, span: p.span, height: p.height };
    });
  }
  return { version: 1, workspaces };
}
export function readLayouts(storage = localStorage) {
  const raw = storage.getItem(KEY); return raw ? validateLayouts(JSON.parse(raw)) : { version: 1, workspaces: {} };
}
export function saveLayouts(data, storage = localStorage) {
  const valid = validateLayouts(data); storage.setItem(KEY, JSON.stringify(valid)); return valid;
}
export function reconcilePanels(saved, defaults) {
  const names = new Set(defaults.map(p => p.id));
  return [...(saved || []).filter(p => names.has(p.id)).map(p => ({ ...p })), ...defaults.filter(p => !(saved || []).some(s => s.id === p.id)).map(p => ({ ...p }))];
}
export class PanelLayout {
  constructor({ toolbar, onError = () => {}, onResize = () => {} }) {
    Object.assign(this, { toolbar, onError, onResize }); this.grids = new Map(); this.current = null; this.editing = false; this.gesture = null; this.pending = null;
    try { this.saved = readLayouts(); } catch (e) { this.saved = { version: 1, workspaces: {} }; onError(Error('Could not read panel layouts. Defaults are shown; existing storage was preserved.')); }
    toolbar.innerHTML = '<button type="button" class="secondary" data-layout-action="edit">Editor mode</button><span data-layout-status role="status"></span><div class="layout-edit-actions" hidden><button type="button" class="primary" data-layout-action="save">Save layout</button><button type="button" class="secondary" data-layout-action="cancel">Cancel</button><button type="button" class="text-button" data-layout-action="reset">Reset layout</button></div>';
    toolbar.addEventListener('click', e => {
      const action = e.target.closest('[data-layout-action]')?.dataset.layoutAction;
      try { if (action === 'edit') this.begin(); if (action === 'save') this.save(); if (action === 'cancel') this.cancel(); if (action === 'reset') { this.draftDefault = true; this.draft = this.defaults(); this.apply(); this.status('Default arrangement preview. Save to keep it.'); } } catch (error) { onError(error); }
    });
    this.dialog = document.createElement('dialog'); this.dialog.className = 'layout-dialog'; this.dialog.innerHTML = '<h2>Unsaved layout</h2><p>Save your panel arrangement before leaving Editor mode?</p><div class="button-row"><button type="button" data-choice="save" class="primary">Save</button><button type="button" data-choice="discard" class="secondary">Discard</button><button type="button" data-choice="stay" class="secondary">Keep editing</button></div>'; document.body.append(this.dialog);
    this.dialog.addEventListener('cancel', () => { this.pending = null; });
    this.dialog.addEventListener('click', e => { const choice = e.target.dataset.choice; if (!choice) return; const next = this.pending; try { if (choice === 'stay') { this.pending = null; this.dialog.close(); return; } if (choice === 'save') this.save(); else this.cancel(); this.pending = null; this.dialog.close(); next?.(); } catch (error) { onError(error); } });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && this.gesture) { e.preventDefault(); this.endGesture(false); } });
    window.addEventListener('blur', () => this.endGesture(false));
    window.addEventListener('resize', () => this.applyGrid(this.current));
    window.addEventListener('beforeunload', e => { if (this.dirty()) { e.preventDefault(); e.returnValue = ''; } });
  }
  status(text) { this.toolbar.querySelector('[data-layout-status]').textContent = text; }
  defaults() { return this.grids.get(this.current)?.defaults.map(p => ({ ...p })) || []; }
  arrangement() { return this.editing ? this.draft : reconcilePanels(this.saved.workspaces[this.current], this.defaults()); }
  dirty() { return this.editing && (this.draftDefault !== this.baselineDefault || JSON.stringify(this.draft) !== JSON.stringify(this.baseline)); }
  guard(next) { this.endGesture(false); if (this.editing && this.dirty()) { this.pending = next; this.dialog.showModal(); return false; } if (this.editing) this.cancel(); next(); return true; }
  setWorkspace(name) { if (name === this.current) return; this.endGesture(false); this.current = name; this.toolbar.hidden = !this.grids.has(name); this.apply(); }
  begin() { if (!this.grids.has(this.current)) return; this.baselineDefault = this.draftDefault = !this.saved.workspaces[this.current]; this.baseline = this.arrangement(); if (this.draftDefault) { const grid = this.grids.get(this.current); this.baseline = this.baseline.map(p => ({ ...p, height: Math.max(130, Math.min(1600, Math.round(grid.panels.get(p.id).getBoundingClientRect().height) || p.height)) })); } this.draft = structuredClone(this.baseline); this.editing = true; this.apply(); this.status('Drag a top bar or resize an edge. Changes are not saved yet.'); }
  save() {
    this.endGesture(false); if (!this.editing) return;
    const workspaces = { ...this.saved.workspaces };
    if (this.draftDefault) delete workspaces[this.current]; else workspaces[this.current] = this.draft;
    const next = saveLayouts({ version: 1, workspaces });
    this.saved = next; this.editing = false; this.apply(); this.status('Layout saved. Panels are locked.');
  }
  cancel() { this.endGesture(false); this.editing = false; this.apply(); this.status('Panels locked. Layout changes discarded.'); }
  register(name, host, definitions) {
    this.grids.get(name)?.observer.disconnect(); host.classList.add('panel-grid'); host.dataset.workspace = name;
    const panels = new Map(), defaults = [];
    for (const { id, title, node, span = 1, height = 260 } of definitions) {
      if (!node) continue;
      const panel = document.createElement('section'); panel.className = 'panel-shell'; panel.dataset.layoutPanel = id; panel.setAttribute('aria-label', title);
      const header = document.createElement('div'); header.className = 'panel-topbar';
      const grip = document.createElement('button'); grip.type = 'button'; grip.disabled = true; grip.className = 'panel-grip'; grip.dataset.title = title; grip.textContent = `⠿ ${title}`; grip.setAttribute('aria-label', `Move ${title}; use arrow keys in Editor mode`);
      header.append(grip);
      for (const [label, delta] of [['Move earlier', -1], ['Move later', 1]]) { const b = document.createElement('button'); b.type = 'button'; b.disabled = true; b.className = 'panel-move text-button'; b.textContent = delta < 0 ? '↑' : '↓'; b.setAttribute('aria-label', `${label}: ${title}`); b.onclick = () => this.move(id, delta); header.append(b); }
      const body = document.createElement('div'); body.className = 'panel-content'; body.append(node);
      const resize = document.createElement('button'); resize.type = 'button'; resize.disabled = true; resize.className = 'panel-resize'; resize.textContent = '◢'; resize.setAttribute('aria-label', `Resize ${title}; arrows change size`);
      panel.append(header, body, resize); host.append(panel); panels.set(id, panel); defaults.push({ id, span, height });
      header.addEventListener('pointerdown', e => { if (e.target === grip) this.startGesture(e, name, id, 'move', grip); });
      resize.addEventListener('pointerdown', e => this.startGesture(e, name, id, 'resize', resize));
      grip.addEventListener('keydown', e => { if (!this.editing || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return; e.preventDefault(); e.stopPropagation(); this.move(id, ['ArrowUp', 'ArrowLeft'].includes(e.key) ? -1 : 1); grip.focus(); });
      resize.addEventListener('keydown', e => { if (!this.editing || !e.key.startsWith('Arrow')) return; e.preventDefault(); e.stopPropagation(); this.draftDefault = false; const p = this.draft.find(p => p.id === id); if (e.key === 'ArrowLeft') p.span = Math.max(1, p.span - 1); if (e.key === 'ArrowRight') p.span = Math.min(3, p.span + 1); if (e.key === 'ArrowUp') p.height = Math.max(130, p.height - 34); if (e.key === 'ArrowDown') p.height = Math.min(1600, p.height + 34); this.apply(); resize.focus(); });
    }
    const observer = new ResizeObserver(() => this.applyGrid(name)); observer.observe(host);
    this.grids.set(name, { host, panels, defaults, observer }); if (name === this.current) this.apply();
  }
  move(id, delta) { if (!this.editing) return; const index = this.draft.findIndex(p => p.id === id), target = Math.max(0, Math.min(this.draft.length - 1, index + delta)); this.draftDefault = false; this.draft.splice(target, 0, this.draft.splice(index, 1)[0]); this.apply(); this.status('Panel moved. Save layout to keep it.'); }
  apply() {
    const grid = this.grids.get(this.current); if (!grid) return;
    this.toolbar.querySelector('.layout-edit-actions').hidden = !this.editing;
    this.toolbar.querySelector('[data-layout-action=edit]').hidden = this.editing;
    for (const panel of grid.panels.values()) { panel.classList.toggle('layout-editing', this.editing); for (const el of panel.querySelectorAll(':scope > .panel-topbar .panel-grip, :scope > .panel-topbar .panel-move, :scope > .panel-resize')) el.disabled = !this.editing; }
    this.applyGrid(this.current);
  }
  applyGrid(name) {
    const grid = this.grids.get(name); if (!grid) return;
    const width = grid.host.clientWidth; if (!width) return;
    const columns = width < 600 ? 1 : width < 920 ? 2 : 3; grid.columns = columns; grid.host.style.setProperty('--panel-columns', columns);
    const automatic = name === this.current && this.editing ? this.draftDefault : !this.saved.workspaces[name];
    grid.host.dataset.layout = automatic ? 'default' : 'custom';
    const bottom = document.querySelector('.transport')?.getBoundingClientRect().top || window.innerHeight;
    grid.host.style.setProperty('--workspace-height', `${Math.max(260, Math.floor(bottom - grid.host.getBoundingClientRect().top - 14))}px`);
    const order = name === this.current && this.editing ? this.draft : reconcilePanels(this.saved.workspaces[name], grid.defaults);
    for (const [index, p] of order.entries()) {
      const el = grid.panels.get(p.id); if (!el) continue;
      // Moving existing nodes preserves the controls and their listeners.
      const panelChildren = [...grid.host.children].filter(n => n.classList.contains('panel-shell'));
      if (panelChildren[index] !== el) grid.host.insertBefore(el, panelChildren[index] || null);
      el.style.gridColumn = automatic ? '' : `span ${Math.min(columns, p.span)}`; el.style.gridRow = automatic ? '' : `span ${Math.ceil((p.height + 10) / 34)}`;
    }
    this.onResize();
  }
  startGesture(e, name, id, kind, handle) {
    if (!this.editing || name !== this.current || e.button !== 0) return;
    e.preventDefault(); this.endGesture(false); document.body.classList.add('panel-gesture-active'); const before = structuredClone(this.draft), grid = this.grids.get(name);
    this.gesture = { id, kind, before, beforeDefault: this.draftDefault, x: e.clientX, y: e.clientY, handle, moved: false, target: null, columns: grid.columns, width: grid.host.clientWidth };
    handle.setPointerCapture(e.pointerId);
    this.pointerMove = event => {
      const g = this.gesture; if (!g) return;
      const dx = event.clientX - g.x, dy = event.clientY - g.y; if (Math.hypot(dx, dy) < 6 && !g.moved) return; g.moved = true; this.draftDefault = false;
      if (kind === 'move') this.applyGrid(name);
      if (kind === 'resize') { const original = before.find(p => p.id === id), p = this.draft.find(p => p.id === id); p.span = Math.max(1, Math.min(3, original.span + Math.round(dx / (g.width / g.columns)))); p.height = Math.max(130, Math.min(1600, Math.round(original.height + dy))); this.applyGrid(name); }
      else { for (const el of grid.panels.values()) el.classList.remove('panel-drop-target'); const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-layout-panel]'); if (target && target.parentElement === grid.host && target.dataset.layoutPanel !== id) { g.target = target.dataset.layoutPanel; target.classList.add('panel-drop-target'); } else g.target = null; }
    };
    this.pointerUp = () => this.endGesture(true); this.pointerCancel = () => this.endGesture(false);
    handle.addEventListener('pointermove', this.pointerMove); handle.addEventListener('pointerup', this.pointerUp); handle.addEventListener('pointercancel', this.pointerCancel); handle.addEventListener('lostpointercapture', this.pointerCancel);
  }
  endGesture(commit) {
    const g = this.gesture; if (!g) return; this.gesture = null; document.body.classList.remove('panel-gesture-active');
    g.handle.removeEventListener('pointermove', this.pointerMove); g.handle.removeEventListener('pointerup', this.pointerUp); g.handle.removeEventListener('pointercancel', this.pointerCancel); g.handle.removeEventListener('lostpointercapture', this.pointerCancel);
    if (!commit) { this.draft = g.before; this.draftDefault = g.beforeDefault; }
    else if (g.kind === 'move' && g.target) { const i = this.draft.findIndex(p => p.id === g.id), target = this.draft.findIndex(p => p.id === g.target), panel = this.draft.splice(i, 1)[0]; this.draft.splice(target, 0, panel); }
    for (const el of this.grids.get(this.current)?.panels.values() || []) el.classList.remove('panel-drop-target');
    this.apply();
  }
}
