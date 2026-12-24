import { installHistory } from './command-history.js';
import { pacedPath } from './pacing-preview.js';
import { installPreferences } from './preferences.js';
import { installRecovery } from './recovery.js';
import { visibleKeyframes } from './keyframe-visibility.js';
import { FunscriptImporter } from './funscript-importer.js';
import { APP_VERSION } from './version.js';
import { installGeneratorPreferences } from './generator-preferences.js';
import { PanelLayout } from './panel-layout.js';
import { installWorkspacePanels, installExperimentalPanels } from './workspace-panels.js';
import { renderValveIndicators } from './valve-indicators.js';
import { compileExperiment } from './experimental.js';
import { ExperimentalWorkspaceStudio as ExperimentalStudio } from './experimental-workspace-studio.js';
import { SequenceStudio } from './sequence-studio.js';
import { isSequence } from './sequences.js';
import { installTooltips } from './tooltips.js';
import { readConnectionCodes, rememberConnectionCode, forgetConnectionCode, connectionCodeLabel } from './connections.js';
import { TRACKS, clamp, clone, generatePattern, parseLibrary, uid, validatePattern, valueAt } from './patterns.js';
import { SimulatedDevice } from './api.js';
import { LocalDevice, LocalSession } from './local-session.js';
import { PlaybackEngine, offsetSpeed, compatibleLiveEdit } from './engine.js';
import { installKnobPreview } from './knob-preview.js';
import { ACTIONS, ANALOG_ACTIONS, HOLD_ACTIONS, STEP_ACTIONS, validStep, bindingStep, steppedValue, INPUT_TABS, bindingTabs, scopeLabel, bindingConflicts, overlappingTabs, assignBinding, InputManager } from './inputs.js';
import { mergeLibrary, lockLibrary, readLibrary, readSettings, writeLibrary, writeSettings } from './storage.js';
import { getHandle, segmentControls, moveAnchor, moveHandle, normalizeHandles, resetTangents } from './curves.js';
import { createValveControl } from './valve-control.js';
import { ValveEditor } from './valve-editor.js';
import { ScriptTimeline, changeScriptDuration } from './script-timeline.js';
import { GENERATOR_PRESETS, generateProgram, variationSettings, flowVariationSettings } from './generator.js';
import { renderGeneratorPreview } from './generator-preview.js';

const $ = id => document.getElementById(id);
$('app-version').textContent = `v${APP_VERSION}`;
const liveValves = createValveControl({ label: 'Valve state', onChange: values => {
  engine.setValue('plus', values.plus); engine.setValue('minus', values.minus);
} });
$('live-valves').append(liveValves.root);
const SVG = 'http://www.w3.org/2000/svg';
const labels = { speed: 'Motor speed', plus: 'Valve +', minus: 'Valve −' };
const colors = { speed: 'var(--accent)', plus: 'var(--purple)', minus: 'var(--orange)' };
let view = 'live', lastWorkspace = 'live', inspectorKind = 'general', pattern = { ...generatePattern({ type: 'ramp', duration: 30000, period: 30000 }), name: 'Untitled script', interpolation: 'bezier' }, dirty = true, library = [], libraryHealthy = true;
let generatedPattern = null, generatorOpen = false;
let editGesture = null, editWasRunning = false, editWasConnected = false;
const valveGestures = new Map();
let panelLayout = null, funscriptImporter = null, funscriptOpen = false;
let scriptTimeline = null, valveEditor = null, sequenceStudio = null, experimentalStudio = null;
let settings = readSettings(), selectedTrack = 'speed', selectedIndex = 1, drag = null;
const undoStack = [], redoStack = [];
const GRAPH = { left: 85, right: 970, top: 30, height: 300, plus: 382, minus: 446, valveHeight: 26 };
let renderedOffsetCurve = null, renderedOffsetLevel = null;
const visibleTime = () => scriptTimeline?.window() || { start: 0, span: pattern.duration };
const graphX = at => GRAPH.left + (at - visibleTime().start) / visibleTime().span * (GRAPH.right - GRAPH.left);
const graphTime = x => visibleTime().start + (x - GRAPH.left) / (GRAPH.right - GRAPH.left) * visibleTime().span;
const graphY = value => GRAPH.top + GRAPH.height * (1 - value / 100);
let toastTimer, lastStateAt = 0, lastLatency = null, cooldownUntil = 0, renderAt = 0, relearnIndex = null;
const logs = [], metrics = [], visibility = [];

function toast(message, error = false) {
  $('toast').textContent = message; $('toast').className = `toast${error ? ' error' : ''}`; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, error ? 7000 : 3500);
}
function log(message, level = 'info') {
  logs.unshift({ time: new Date().toISOString(), message, level }); if (logs.length > 200) logs.pop();
  renderLogs();
}
function bind(id, event, fn) {
  $(id).addEventListener(event, async e => { try { await fn(e); } catch (error) { if (id === 'connection-form') $('connection-error').textContent = error.message; else toast(error.message, true); } });
}
function setView(next, layoutApproved = false) {
  if (next === 'studio') next = 'live'; // Keep old bookmarks usable.
  if (next === 'library') { next = 'scripts'; setLibraryOpen(true); }
  if (!['live', 'scripts', 'sequencer', 'experimental', 'settings', 'diagnostics'].includes(next)) return;
  if (panelLayout?.editing && !layoutApproved) { panelLayout.guard(() => setView(next, true)); return; }
  releaseValveGesture(); cancelEditingGestures(); sequenceStudio?.gesture.finish(); sequenceStudio?.endCursor();
  view = next; inputs.setContext(next);
  if (view === 'diagnostics') renderHistory();
  panelLayout?.setWorkspace(next === 'scripts' ? funscriptOpen ? 'funscript' : generatorOpen ? 'generator' : 'scripts' : next);
  if (next === 'live' || next === 'scripts' || next === 'sequencer' || next === 'experimental') lastWorkspace = next;
  document.querySelectorAll('.view').forEach(el => { el.hidden = el.id !== `view-${next}`; });
  document.querySelectorAll('[data-view]').forEach(el => { el.classList.toggle('active', el.dataset.view === next); if (el.getAttribute('role') === 'tab') el.setAttribute('aria-selected', String(el.dataset.view === next)); });
  $('settings-button').classList.toggle('active', next === 'settings' || next === 'diagnostics');
  $('page-title').textContent = { live: 'Live control', scripts: 'Scripts', sequencer: 'Sequencer', experimental: 'Experimental', settings: 'Input settings', diagnostics: 'Diagnostics' }[next];
  if (next === 'sequencer') sequenceStudio?.render();
  renderLive();
  history.replaceState(null, '', `#${next}`);
}
document.querySelectorAll('[data-view]').forEach(el => el.addEventListener('click', () => setView(el.dataset.view)));
document.querySelectorAll('[data-back-workspace]').forEach(el => el.addEventListener('click', () => setView(lastWorkspace)));
document.querySelector('.workspace-tabs').addEventListener('keydown', event => {
  const tabs = [...document.querySelectorAll('.workspace-tabs button')];
  const current = tabs.indexOf(event.target); if (current < 0 || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault(); const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (current + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1) + tabs.length) % tabs.length;
  tabs[index].focus(); setView(tabs[index].dataset.view);
});
function setLibraryOpen(open) {
  if (open && generatorOpen) setGeneratorOpen(false);
  if (open && funscriptOpen) setFunscriptOpen(false);
  $('view-library').hidden = !open; $('script-workspace').classList.toggle('library-open', open);
  $('toggle-library').setAttribute('aria-expanded', String(open));
  if (open) renderLibrary();
}
bind('toggle-library', 'click', () => setLibraryOpen($('view-library').hidden));
bind('close-library', 'click', () => { setLibraryOpen(false); $('toggle-library').focus(); });
function showInspector(kind) {
  inspectorKind = kind;
  for (const id of ['general', 'point', 'valve']) $(`inspector-${id}`).hidden = kind !== id;
  $('selection-title').textContent = { general: 'Script settings', point: 'Speed keyframe', valve: 'Valve keyframe' }[kind];
}
bind('script-settings', 'click', () => { showInspector('general'); renderTimeline(false); });

const engine = new PlaybackEngine({ interval: settings.commandInterval, onChange: () => renderLive(), onLog: (message, level) => { log(message, level); if (level === 'error') toast(message, true); } });
const renderHistory = installHistory(engine.history, $);
const pristineDraft = JSON.stringify(pattern);
const requireIdle = installPreferences({
  $, bind, engine, download, toast, render: renderLive, getSettings: () => settings,
  getLibrary: () => library, getPattern: () => pattern,
  isLearning: () => inputs.learning || inputs.gate || pendingOptions,
  onSettings: next => { settings = next; },
  onRestore: result => {
    library = result.patterns; settings = result.settings; sequenceStudio.library = result.sequences;
    engine.queue.interval = settings.commandInterval;
    $('command-interval').value = settings.commandInterval;
    $('quick-set-speed').value = settings.quickSetSpeed;
    $('quick-set-speed-2').value = settings.quickSetSpeed2;
    inputs.setMappings(settings.mappings); chooseMapping('speed','midi');
    renderLibrary(); sequenceStudio.render(); renderTimeline();
  }
});
const speedSteps = document.querySelectorAll('[data-speed-step]');
for (const button of speedSteps) {
  const step = Number(button.dataset.speedStep);
  button.addEventListener('click', () => engine.adjustSpeed(step));
}
const originalAcceptState = engine.acceptState.bind(engine);
engine.acceptState = state => { lastStateAt = Date.now(); originalAcceptState(state); };
const originalLost = engine.connectionLost.bind(engine);
engine.connectionLost = error => {
  cooldownUntil = Math.max(cooldownUntil, Date.now() + (error.retryAfter || 0));
  originalLost(error);
};

const mappedValveHolds = new Map();
function dispatch(action, value, source) {
  try {
    if (action === 'speed') engine.setValue('speed', value);
    else if (action === 'levelOffset') engine.setLevelOffset(value);
    else if (action === 'quickSet1' || action === 'quickSet2') selectQuickSet(action === 'quickSet1' ? 1 : 2);
    else if (action === 'speedUp' || action === 'speedDown') engine.setValue('speed', steppedValue(action, engine.desired.speed, value ?? STEP_ACTIONS[action]));
    else if (action === 'levelOffsetUp' || action === 'levelOffsetDown') engine.setLevelOffset(steppedValue(action, engine.levelOffset, value ?? STEP_ACTIONS[action]));
    else if (action === 'plus' || action === 'minus' || HOLD_ACTIONS[action]) {
      const track = HOLD_ACTIONS[action] || action;
      if (source && typeof value === 'boolean') {
        if (value) { const hold = engine.beginValveHold(true, [track]); if (hold) mappedValveHolds.set(source, hold); }
        else { engine.endValveHold(mappedValveHolds.get(source)); mappedValveHolds.delete(source); }
      } else if (!HOLD_ACTIONS[action]) engine.setValue(track, !engine.desired[track]);
    }
    else if (action === 'play') { if (view === 'scripts' && funscriptOpen) funscriptImporter.test(); else if (view === 'sequencer') playDocument('sequence'); else if (view === 'scripts') playDocument('script'); else if (view === 'experimental') experimentalStudio.button('test').click(); else engine.start(); }
    else if (action === 'stop') void engine.stop(false);
    else if (action === 'release') void engine.stop(true);
    else if (action === 'record') toggleRecord();
    else if (action.startsWith('return')) engine.returnToPattern({ returnSpeed: 'speed', returnPlus: 'plus', returnMinus: 'minus' }[action]);
  } catch (error) { toast(error.message, true); }
}
const inputs = new InputManager({
  mappings: settings.mappings,
  onAction: dispatch,
  getValue: action => action === 'speed' ? engine.desired.speed : engine.levelOffset,
  onPickup: () => renderPickup(),
  onLearn: mapping => capturedMapping(mapping),
  onLearningEnd: reason => finishLearningUI(reason),
  onStatus: (type, devices) => {
    if (type === 'guide') { $('learn-status').textContent = devices; return; }
    if (type === 'error') { toast(devices, true); return; }
    const id = type === 'midi' ? 'midi-device' : 'gamepad-device';
    const previous = $(id).value;
    $(id).replaceChildren(new Option(type === 'midi' ? 'All connected inputs' : 'All connected gamepads', '*'), ...devices.map(d => new Option(d.label, d.id)));
    $(id).value = [...$(id).options].some(o => o.value === previous) ? previous : '*';
    if (type === 'midi') inputs.midiDevice = $(id).value; else inputs.padDevice = $(id).value;
    $(`${type === 'midi' ? 'midi' : 'gamepad'}-status`).textContent = devices.length ? `${devices.length} ${type === 'midi' ? 'MIDI input(s)' : 'gamepad(s)'} detected.` : type === 'midi' ? 'No MIDI input connected. Onscreen controls remain available.' : 'No gamepad detected. Press a controller button to make it visible.';
    log(`${type === 'midi' ? 'MIDI inputs' : 'Gamepads'} changed: ${devices.length} connected. Playback is unchanged.`);
  },
});

inputs.speedBlocked = () => !engine.connected || engine.stopping;
let lastConnection;
let inputPlaybackId = engine.pattern?.id;
function renderPickup() {
  const status = inputs.pickupStatus();
  $('input-pickup').textContent = status.length ? `Waiting for pickup · ${status.join(' · ')}` : '';
  $('input-pickup').hidden = !status.length;
}

function renderLive() {
  if (!$('speed')) return;
  const connection = engine.connected && !engine.stopping;
  if (lastConnection !== connection) { lastConnection = connection; inputs.rearm('speed'); }
  if (typeof inputPlaybackId !== 'undefined' && inputPlaybackId !== engine.pattern?.id) { inputPlaybackId = engine.pattern?.id; inputs.rearm('levelOffset'); }
  renderPickup();
  const live = engine.device?.kind === 'live';
  const connected = engine.connected;
  $('connection-badge').textContent = connected ? live ? 'Live device' : 'Simulator' : 'Disconnected';
  $('connection-badge').className = `badge${!connected ? ' offline' : live ? ' live' : ''}`;
  $('notice').hidden = connected;
  $('notice').className = `notice${!connected ? ' error' : live ? ' live' : ''}`;
  $('notice').textContent = !connected ? 'Connection lost · State unknown. Reconnect, then press Play to restart.' : live ? 'Live device · Controls send real commands. Device timing and physical vacuum release remain unverified.' : 'Simulator · No physical device commands. Scripts and settings stay in this browser.';
  const remaining = engine.deadline === null ? '' : Math.max(0, Math.ceil((engine.deadline - engine.now()) / 1000)) + ' s left';
  $('limit-status').textContent = [engine.speedLimit < 100 ? (engine.builtin !== null ? 'Built-in · uncapped' : 'Max ' + engine.speedLimit + '%') : '', remaining].filter(Boolean).join(' · ');
  $('speed-value').textContent = engine.desired.speed;
  $('speed-gauge').style.setProperty('--speed', engine.desired.speed);
  $('speed').value = engine.desired.speed;
  $('speed').disabled = !connected || engine.stopping || engine.knobSetup;
  for (const button of speedSteps) {
    button.disabled = $('speed').disabled || (Number(button.dataset.speedStep) < 0
      ? engine.desired.speed <= 0 : engine.desired.speed >= engine.speedLimit);
  }
  for (const track of TRACKS) {
    $(`owner-${track}`).textContent = engine.playing && engine.owners[track] === 'pattern' ? 'Script' : 'Manual';
    $(`owner-${track}`).classList.toggle('automated', engine.playing && engine.owners[track] === 'pattern');
    document.querySelector(`[data-return="${track}"]`).disabled = !engine.playing || engine.owners[track] === 'pattern';
    const raw = track === 'speed' ? engine.confirmed?.targetSpeed : engine.confirmed?.[track === 'plus' ? 'strokePlusValve' : 'strokeMinusValve'];
    $(`confirmed-${track}`).textContent = `Confirmed: ${!connected || raw === undefined ? 'unknown' : track === 'speed' ? `${raw}%` : raw ? 'open' : 'closed'}`;
  }
  for (const [id, gesture] of valveGestures) if (!engine.valveHolds.has(gesture.hold)) valveGestures.delete(id);
  for (const button of document.querySelectorAll('[data-valve-hold]')) {
    button.disabled = !connected || engine.stopping;
    const held = [...engine.valveHolds].some(hold => hold.open && hold.tracks[button.dataset.valveHold]);
    button.classList.toggle('held', held);
    button.setAttribute('aria-pressed', String(held));
  }
  liveValves.render(engine.desired, !connected || engine.stopping);
  renderValveIndicators(engine);
  if (![...$('rate').options].some(o => Number(o.value) === engine.rate)) $('rate').append(new Option(`${engine.rate.toFixed(2)}×`, String(engine.rate)));
  $('rate').value = String(engine.rate);
  $('loop').checked = engine.loop;
  $('play').textContent = view === 'scripts' && funscriptOpen ? '▶ Test import' : view === 'experimental' ? '▶ Test pattern' : view === 'sequencer' || (view !== 'scripts' && isSequence(engine.pattern)) ? '▶ Play sequence' : '▶ Play script';
  $('play').disabled = engine.knobSetup || (view === 'scripts' && funscriptOpen && !funscriptImporter?.preview) || !connected || engine.playing || engine.stopping || !!engine.recording || (view === 'sequencer' && !sequenceStudio?.sequence.duration) || (view !== 'scripts' && otherPlayback() && !engine.pattern.duration);
  $('stop').disabled = !engine.device || engine.stopping;
  $('release').disabled = !engine.device;
  $('quick-set').disabled = !connected || !engine.playing || engine.stopping;
  $('quick-set').setAttribute('aria-pressed', String(engine.quickSetSpeed !== null && engine.quickSetSlot === 1));
  $('quick-set-2').disabled = $('quick-set').disabled;
  $('quick-set-2').setAttribute('aria-pressed', String(engine.quickSetSpeed !== null && engine.quickSetSlot === 2));
  $('play-builtin').disabled = !connected || engine.stopping || engine.knobSetup;
  $('record').disabled = !connected || engine.stopping;
  $('record').classList.toggle('recording', !!engine.recording);
  $('record').lastChild.textContent = engine.recording ? ' Finish take' : ' Record';
  $('take-banner').hidden = !engine.recorded;
  $('playback-status').textContent = engine.stopping ? 'Stopping…' : engine.recording ? 'Recording' : engine.playing ? `Playing ${isSequence(engine.pattern) ? 'sequence' : otherPlayback() ? 'experiment' : 'script'} · ${engine.pattern.name}` : engine.builtin !== null ? `Device script ${engine.builtin + 1}` : 'Idle';
  $('time-display').textContent = `${formatTime(engine.position)} / ${formatTime(engine.pattern?.duration || pattern.duration)}`;
  $('max-gap').textContent = `${Math.round(engine.maxGap)} ms`;
  $('queue-count').textContent = engine.queue.pending.length + (engine.queue.busy ? 1 : 0);
  $('latency').textContent = lastLatency === null ? '—' : `${lastLatency} ms`;
  $('simulate-loss').disabled = engine.device?.kind !== 'simulator' || !connected;
  if ((editWasRunning && !engine.playing) || (editWasConnected && !connected) || engine.stopping) cancelEditingGestures();
  editWasRunning = engine.playing; editWasConnected = connected;
  $('level-offset-value').textContent = otherPlayback() ? '0 pp' : `${engine.levelOffset > 0 ? '+' : ''}${engine.levelOffset} pp`;
  $('level-offset').value = otherPlayback() ? 0 : engine.levelOffset;
  $('level-offset').disabled = $('reset-level-offset').disabled = otherPlayback() || engine.stopping || engine.builtin !== null;
  renderOffsetCurve();
  $('script-output').textContent = otherPlayback() ? `${isSequence(engine.pattern) ? 'Sequence' : 'Experiment'} is the active source` : `Requested ${engine.desired.speed}%`;
  const scriptActive = !otherPlayback();
  scriptTimeline?.playback(scriptActive ? engine : { ...engine, playing: false });
  sequenceStudio?.playback(engine); experimentalStudio?.playback();
  valveEditor?.setLocked(engine.stopping);
  const locked = (scriptActive && (engine.playing || !!engine.recording)) || engine.stopping;
  $('generator-fields').disabled = locked; for (const fieldset of document.querySelectorAll('.generator-control-fields')) fieldset.disabled = locked; $('generator-lock').hidden = !locked;
  $('generate').disabled = locked; $('generator-open').disabled = locked || !generatedPattern;
  $('inspector-fields').disabled = engine.stopping;
  for (const id of ['pattern-duration', 'duration-mode', 'apply-duration']) $(id).disabled = locked; $('editor-lock').hidden = !locked || inspectorKind !== 'general';
  for (const id of ['new-pattern']) $(id).disabled = locked;
  $('pattern-name').disabled = $('save-pattern').disabled = engine.stopping;
  for (const [id, stack] of [['undo-curve', undoStack], ['redo-curve', redoStack]]) {
    $(id).disabled = engine.stopping || !historyAvailable(stack);
    $(id).title = stack.length && !historyAvailable(stack) ? 'Stop playback and recording to undo or redo a duration or script change.' : '';
  }
  if (performance.now() - renderAt > 200) {
    if (view === 'diagnostics') renderHistory();
    $('device-state').textContent = JSON.stringify({ connection: connected ? engine.device?.kind : 'unknown', lastConfirmedState: engine.confirmed, requested: engine.desired, ownership: engine.owners }, null, 2);
    $('state-age').textContent = lastStateAt ? `Last confirmed state: ${Math.round((Date.now() - lastStateAt) / 1000)} seconds ago. ${connected ? '' : 'State may no longer be valid.'}` : 'No confirmed state yet.';
    renderAt = performance.now();
  }
  const cursor = $('playhead');
  if (cursor) {
    cursor.style.visibility = engine.playing && !otherPlayback() ? 'visible' : 'hidden';
    const x = graphX(clamp(engine.position, 0, pattern.duration));
    cursor.setAttribute('x1', x); cursor.setAttribute('x2', x);
  }
}

function formatTime(ms) { const seconds = Math.floor(ms / 1000); return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`; }
function svg(tag, attrs, text) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}
function pathFor(track, points, width = GRAPH.right - GRAPH.left, xStart = GRAPH.left, height = GRAPH.height, yStart = GRAPH.top, spec = pattern) {
  const y = v => track === 'speed' ? yStart + height * (1 - v / 100) : yStart + (v ? 0 : height);
  let d = `M ${xStart} ${y(points[0].value)}`;
  for (let i = 1; i < points.length; i++) {
    const x = xStart + points[i].at / spec.duration * width;
    if (track !== 'speed' || spec.interpolation === 'step') d += ` H ${x} V ${y(points[i].value)}`;
    else if (spec.interpolation === 'bezier') {
      const [out, incoming] = segmentControls(points, i - 1);
      d += ` C ${xStart + out.at / spec.duration * width} ${y(out.value)}, ${xStart + incoming.at / spec.duration * width} ${y(incoming.value)}, ${x} ${y(points[i].value)}`;
    } else d += ` L ${x} ${y(points[i].value)}`;
  }
  return d + ` H ${xStart + width}`;
}
let pacedKey;
function renderPacing(curve, offset) {
  const target = $('timeline').querySelector('#paced-curve');
  if (!target) return;
  const interval = engine.queue.interval;
  const enabled = $('show-pacing').checked;
  const key = [enabled, offset, interval, engine.rate, engine.speedLimit].join('/');
  if (curve === renderedOffsetCurve && key === pacedKey) return;
  pacedKey = key;
  $('pace-summary').textContent = enabled ? `· ${interval} ms · max ${engine.speedLimit}%` : '';
  target.setAttribute('d', enabled ? pacedPath(pattern, visibleTime(), {
    interval, offset, rate: engine.rate, limit: engine.speedLimit
  }, graphX, graphY) : '');
}
bind('show-pacing','change',renderOffsetCurve);
function renderOffsetCurve() {
  const curve = $('timeline').querySelector('#offset-curve');
  if (!curve) return;
  const offset = otherPlayback() ? 0 : engine.levelOffset;
  renderPacing(curve, offset);
  // Engine notifications also cover mapped inputs and playback-source changes.
  // Keep the existing editor nodes intact and skip unchanged playback ticks.
  if (curve === renderedOffsetCurve && offset === renderedOffsetLevel) return;
  const window = visibleTime(), end = Math.min(pattern.duration, window.start + window.span);
  const times = new Set(Array.from({ length: 801 }, (_, i) => window.start + (end - window.start) * i / 800));
  for (const point of pattern.tracks.speed) if (point.at >= window.start && point.at <= end) {
    times.add(point.at); if (point.at > window.start) times.add(Math.max(window.start, point.at - .001));
  }
  curve.setAttribute('d', [...times].sort((a, b) => a - b).map((at, i) => `${i ? 'L' : 'M'} ${graphX(at)} ${graphY(offsetSpeed(valueAt(pattern, 'speed', at), offset))}`).join(' '));
  renderedOffsetCurve = curve; renderedOffsetLevel = offset;
}
function renderTimeline(refreshInspector = true) {
  if (valveEditor?.mode === 'combined' && selectedTrack !== 'speed') { selectedTrack = 'speed'; selectedIndex = 0; }
  scriptTimeline?.render(pattern, selectedTrack, inspectorKind === 'point' || inspectorKind === 'valve' ? selectedIndex : -1, valveEditor?.mode);
  const graphWidth = $('timeline').getBoundingClientRect().width || 1000;
  const graphHeight = $('timeline').getBoundingClientRect().height || 370;
  const pixelX = 1000 / graphWidth, pixelY = 370 / graphHeight;
  const labelWidth = document.querySelector('.animation-track-label')?.getBoundingClientRect().width || 130;
  GRAPH.left = labelWidth / graphWidth * 1000; GRAPH.right = 1000;
  const root = $('timeline'); root.replaceChildren();
  const width = GRAPH.right - GRAPH.left, left = GRAPH.left;
  root.append(svg('rect', { x: left, y: GRAPH.top, width, height: GRAPH.height, fill: 'var(--graph-bg)', 'data-track': 'speed' }));
  for (let i = 0; i <= 16; i++) {
    const x = left + i / 16 * width;
    root.append(svg('line', { x1: x, y1: GRAPH.top, x2: x, y2: GRAPH.top + GRAPH.height, class: i % 4 === 0 ? 'grid major-grid' : 'grid', 'pointer-events': 'none' }));
    if (i % 4 === 0) root.append(svg('text', { x, y: 354, 'text-anchor': i === 16 ? 'end' : 'middle' }, `${+((visibleTime().start + visibleTime().span * i / 16) / 1000).toFixed(2)}s`));
  }
  for (let i = 0; i <= 8; i++) {
    const y = GRAPH.top + i / 8 * GRAPH.height;
    root.append(svg('line', { x1: left, x2: GRAPH.right, y1: y, y2: y, class: i % 2 === 0 ? 'grid major-grid' : 'grid', 'pointer-events': 'none' }));
    if (i % 2 === 0) root.append(svg('text', { x: left - 12, y: y + 4, 'text-anchor': 'end' }, `${100 - i * 12.5}%`));
  }
  root.append(svg('path', { d: `M ${left} ${graphY(0)} L ${GRAPH.right} ${graphY(100)}`, class: 'reference-line', fill: 'none', 'pointer-events': 'none' }));
  const defs = svg('defs', {}), clip = svg('clipPath', { id: 'speed-window-clip' }); clip.append(svg('rect', { x: left, y: 0, width, height: 370 })); defs.append(clip); root.append(defs);
  const curveLayer = svg('g', { 'clip-path': 'url(#speed-window-clip)' }); root.append(curveLayer);
  const speedPath = pathFor('speed', pattern.tracks.speed, width * pattern.duration / visibleTime().span, left - visibleTime().start / visibleTime().span * width);
  curveLayer.append(svg('path', { d: `${speedPath} L ${GRAPH.right} ${graphY(0)} L ${left} ${graphY(0)} Z`, fill: 'var(--curve-fill)', 'pointer-events': 'none' }));
  curveLayer.append(svg('path', { d: speedPath, fill: 'none', stroke: 'var(--muted)', 'stroke-dasharray': '5 4', 'stroke-width': 2, 'pointer-events': 'none' }));
  curveLayer.append(svg('path', { id: 'offset-curve', fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2.5, 'pointer-events': 'none' }));
  curveLayer.append(svg('path', { id: 'paced-curve', fill: 'none', stroke: '#92c9ef', 'stroke-width': 2, 'pointer-events': 'none' }));
  // Only the active anchor's handles are shown, keeping dense curves readable.
  const speedPoints = pattern.tracks.speed;
  if (inspectorKind === 'point' && selectedTrack === 'speed' && pattern.interpolation === 'bezier' && speedPoints[selectedIndex]) {
    const point = speedPoints[selectedIndex];
    for (const side of ['in', 'out']) {
      const handle = getHandle(speedPoints, selectedIndex, side); if (!handle) continue;
      const x = graphX(handle.at), y = graphY(handle.value);
      curveLayer.append(svg('line', { x1: graphX(point.at), y1: graphY(point.value), x2: x, y2: y, class: 'handle-arm', 'pointer-events': 'none' }));
      curveLayer.append(svg('ellipse', { cx: x, cy: y, rx: 12 * pixelX, ry: 12 * pixelY, fill: 'transparent', class: 'handle-hit', 'data-track': 'speed', 'data-index': selectedIndex, 'data-handle': side }));
      curveLayer.append(svg('rect', { x: x - 4 * pixelX, y: y - 4 * pixelY, width: 8 * pixelX, height: 8 * pixelY, rx: pixelX, class: 'curve-handle', 'data-track': 'speed', 'data-index': selectedIndex, 'data-handle': side }));
    }
  }
  const shownAnchors = new Set(visibleKeyframes(speedPoints, visibleTime(), graphWidth, selectedIndex).indices);
  speedPoints.forEach((point, index) => {
    if (!shownAnchors.has(index)) return;
    if (point.at < visibleTime().start || point.at > visibleTime().start + visibleTime().span) return;
    const selected = inspectorKind === 'point' && selectedTrack === 'speed' && selectedIndex === index;
    curveLayer.append(svg('ellipse', { cx: graphX(point.at), cy: graphY(point.value), rx: 12 * pixelX, ry: 12 * pixelY, fill: 'transparent', class: 'point', 'data-track': 'speed', 'data-index': index }));
    curveLayer.append(svg('ellipse', { cx: graphX(point.at), cy: graphY(point.value), rx: (selected ? 5.5 : 4) * pixelX, ry: (selected ? 5.5 : 4) * pixelY, class: selected ? 'point selected-anchor' : 'point curve-anchor', 'data-track': 'speed', 'data-index': index }));
  });
  curveLayer.append(svg('line', { id: 'playhead', x1: left, x2: left, y1: GRAPH.top, y2: 340, class: 'cursor' }));
  root.querySelectorAll('text').forEach(el => {
    el.style.fontSize = `${12 * pixelY}px`;
    const x = el.getAttribute('x'), y = el.getAttribute('y');
    el.setAttribute('transform', `translate(${x} ${y}) scale(${pixelX / pixelY} 1) translate(${-x} ${-y})`);
  });
  $('point-count').textContent = `${TRACKS.reduce((n, t) => n + pattern.tracks[t].length, 0)} points · ${(pattern.duration / 1000).toFixed(1)}s`;
  $('dirty').textContent = dirty ? 'Unsaved' : 'Saved';
  if (refreshInspector) {
    $('pattern-duration').value = +(pattern.duration / 1000).toFixed(3);
    renderPointEditor();
  }
  valveEditor?.render(pattern, engine.stopping, visibleTime(), refreshInspector);
  renderLive();
}
function renderPointEditor() {
  for (const option of $('point-track').options) {
    option.hidden = option.disabled = option.value !== 'speed' && valveEditor?.mode === 'combined';
  }
  $('point-track').value = selectedTrack;
  const points = pattern.tracks[selectedTrack]; selectedIndex = clamp(selectedIndex, 0, points.length - 1);
  $('point-index').max = points.length;
  $('point-index').value = String(selectedIndex + 1);
  const point = points[selectedIndex];
  $('point-time').value = point.at / 1000; $('point-time').max = pattern.duration / 1000;
  $('point-time').disabled = selectedIndex === 0;
  $('point-value').hidden = selectedTrack !== 'speed'; $('point-valve').hidden = selectedTrack === 'speed';
  $('speed-point-label').hidden = selectedTrack !== 'speed'; $('valve-point-label').hidden = selectedTrack === 'speed';
  $('point-value').value = selectedTrack === 'speed' ? point.value : 0; $('point-valve').value = String(point.value);
  $('delete-point').disabled = selectedIndex === 0;
  $('curve-tools').hidden = selectedTrack !== 'speed';
  const bezier = selectedTrack === 'speed' && pattern.interpolation === 'bezier';
  $('handle-editor').hidden = !bezier;
  $('link-handles').checked = point.tangent !== 'corner';
  for (const side of ['in', 'out']) {
    const handle = bezier ? getHandle(pattern.tracks.speed, selectedIndex, side) : null;
    $(`handle-${side}-time`).disabled = !handle; $(`handle-${side}-value`).disabled = !handle;
    $(`handle-${side}-time`).value = handle ? +(handle.at / 1000).toFixed(3) : '';
    $(`handle-${side}-value`).value = handle ? +handle.value.toFixed(2) : '';
    $(`apply-${side}-handle`).disabled = !handle;
  }
  $('undo-curve').disabled = !undoStack.length;
  $('redo-curve').disabled = !redoStack.length;
}
function canEdit(structural = false) {
  if (engine.stopping) throw Error('Wait for Stop to complete.');
  if (structural && !otherPlayback() && (engine.playing || engine.recording)) throw Error('Stop playback and recording before changing script or duration.');
}
function historyAvailable(stack) {
  return !!stack.length && (otherPlayback() || !(engine.playing || engine.recording) || compatibleLiveEdit(pattern, stack.at(-1).pattern));
}
function beginEditGesture() {
  editGesture = { snapshot: editorSnapshot(), remembered: false };
  if (scriptTimeline) scriptTimeline.editing = true;
}
function endEditGesture() { editGesture = null; if (scriptTimeline) scriptTimeline.editing = false; }
function cancelEditingGestures() {
  drag = null; scriptTimeline?.cancelGesture(); valveEditor?.cancelGesture(); endEditGesture();
  const root = $('timeline');
  if (graphPointer !== null && root.hasPointerCapture(graphPointer)) root.releasePointerCapture(graphPointer);
  graphPointer = null;
}
let graphPointer = null;
function otherPlayback() { return isSequence(engine.pattern) || (!!engine.pattern?.experimental || !!engine.pattern?.funscriptImport) && engine.pattern.id !== pattern.id; }
function loadPlayback() { if (!otherPlayback()) engine.load(pattern); }
function playDocument(source, at = 0) {
  const next = source === 'sequence' ? sequenceStudio.sequence : pattern;
  if ((engine.playing || engine.recording) && engine.pattern?.id !== next.id) throw Error('Stop playback and recording before switching playback sources.');
  if (engine.pattern?.id !== next.id) engine.load(next);
  else if (!engine.playing && !engine.recording) { if (isSequence(next)) engine.updateSequence(next); else engine.load(next); }
  if (source === 'script' && next.funscriptImport?.video.linked) return funscriptImporter.run(() => funscriptImporter.playSaved(next, at));
  engine.start(at);
}
function markChanged() {
  normalizeHandles(pattern.tracks.speed);
  try {
    const next = validatePattern(pattern);
    if (!otherPlayback()) { if (engine.playing || engine.recording) engine.updatePattern(next); else engine.load(next); }
    pattern = next; funscriptImporter?.attachScript(pattern);
  } catch (error) { if (!otherPlayback()) pattern = clone(engine.pattern); renderTimeline(); throw error; }
  dirty = true; $('pattern-name').value = pattern.name; $('interpolation').value = pattern.interpolation; renderTimeline();
}
function replacePattern(next, prompt = true, standalone = false) {
  canEdit(true); cancelEditingGestures();
  if (prompt && dirty && !confirm('Replace the unsaved script? Saved library scripts remain unchanged.')) return false;
  showInspector('general'); setGeneratorOpen(false); setFunscriptOpen(false);
  pattern = validatePattern(clone(next)); dirty = !library.some(p => p.id === pattern.id && JSON.stringify(p) === JSON.stringify(pattern));
  funscriptImporter?.attachScript(pattern);
  undoStack.length = 0; redoStack.length = 0;
  scriptTimeline?.reset();
  selectedTrack = 'speed'; selectedIndex = Math.min(1, pattern.tracks.speed.length - 1);
loadPlayback(); $('pattern-name').value = pattern.name; $('interpolation').value = pattern.interpolation; renderTimeline(); return true;
}
function editorSnapshot() { return { pattern: clone(pattern), track: selectedTrack, index: selectedIndex, inspectorKind, valveSelection: valveEditor ? { ...valveEditor.selected } : null }; }
function rememberEdit() {
  if (editGesture?.remembered) return;
  const snapshot = editGesture?.snapshot || editorSnapshot();
  if (editGesture) editGesture.remembered = true;
  undoStack.push(snapshot); if (undoStack.length > 50) undoStack.shift(); redoStack.length = 0; }
function restoreEdit(from, to) {
  canEdit(); if (!from.length) return;
  if (!historyAvailable(from)) throw Error('Stop playback and recording to undo or redo this duration or script change.');
  validatePattern(from.at(-1).pattern);
  cancelEditingGestures(); to.push(editorSnapshot()); const previous = from.pop();
  pattern = previous.pattern; selectedTrack = previous.track;
  showInspector(previous.inspectorKind || 'general');
  if (previous.valveSelection) valveEditor.selected = previous.valveSelection;
  selectedIndex = Math.min(previous.index, pattern.tracks[selectedTrack].length - 1); markChanged();
}
bind('undo-curve', 'click', () => restoreEdit(undoStack, redoStack));
bind('redo-curve', 'click', () => restoreEdit(redoStack, undoStack));
bind('apply-duration', 'click', () => {
  canEdit(true); const next = changeScriptDuration(pattern, Number($('pattern-duration').value) * 1000, $('duration-mode').value === 'scale');
  if (next.duration === pattern.duration) return;
  rememberEdit(); pattern = next; markChanged(); toast('Script duration updated.');
});
bind('link-handles', 'change', () => {
  canEdit(); rememberEdit(); const points = pattern.tracks.speed, point = points[selectedIndex];
  point.tangent = $('link-handles').checked ? 'smooth' : 'corner';
  if (point.tangent === 'smooth') {
    const side = getHandle(points, selectedIndex, 'out') ? 'out' : 'in', handle = getHandle(points, selectedIndex, side);
    if (handle) moveHandle(points, selectedIndex, side, handle.at, handle.value, true);
  }
  markChanged();
});
for (const [id, flat] of [['smooth-point', false], ['flat-point', true]]) bind(id, 'click', () => {
  canEdit(); rememberEdit(); pattern.interpolation = 'bezier'; resetTangents(pattern.tracks.speed, selectedIndex, flat); markChanged();
});
for (const side of ['in', 'out']) bind(`apply-${side}-handle`, 'click', () => {
  canEdit(); const at = Number($(`handle-${side}-time`).value) * 1000, value = Number($(`handle-${side}-value`).value);
  if (![at, value].every(Number.isFinite) || value < 0 || value > 100) throw Error('Handle speed must be between 0 and 100%.');
  rememberEdit(); moveHandle(pattern.tracks.speed, selectedIndex, side, at, value, $('link-handles').checked); markChanged();
});
bind('point-track', 'change', () => { selectedTrack = $('point-track').value; selectedIndex = 0; showInspector('point'); renderTimeline(); });
bind('point-index', 'change', () => { const n = Number($('point-index').value); if (!Number.isInteger(n) || n < 1 || n > pattern.tracks[selectedTrack].length) throw Error('Choose a keyframe number within this track.'); selectedIndex = n - 1; renderTimeline(); });
bind('update-point', 'click', () => {
  canEdit(); const next = clone(pattern), points = next.tracks[selectedTrack];
  const at = selectedIndex === 0 ? 0 : Number($('point-time').value) * 1000;
  const value = selectedTrack === 'speed' ? Number($('point-value').value) : $('point-valve').value === 'true';
  if (selectedIndex > 0 && (at <= points[selectedIndex - 1].at || at >= (points[selectedIndex + 1]?.at ?? pattern.duration + 1))) throw Error('Keep the point time between its neighboring points.');
  if (selectedTrack === 'speed') moveAnchor(points, selectedIndex, at, value); else points[selectedIndex] = { at, value };
  points.sort((a, b) => a.at - b.at); normalizeHandles(next.tracks.speed);
  const valid = validatePattern(next); rememberEdit(); selectedIndex = points.findIndex(p => p.at === at); pattern = valid; markChanged();
});
bind('add-point', 'click', () => {
  canEdit(); const next = clone(pattern), points = next.tracks[selectedTrack];
  let at = Number($('point-time').value) * 1000;
  if (points.some(p => p.at === at)) at = Math.min(pattern.duration, at + 250);
  if (points.some(p => p.at === at)) throw Error('Choose a time with no existing point.');
  const value = selectedTrack === 'speed' ? Number($('point-value').value) : $('point-valve').value === 'true';
  points.push({ at, value }); points.sort((a, b) => a.at - b.at);
  normalizeHandles(next.tracks.speed);
  const valid = validatePattern(next); rememberEdit(); selectedIndex = points.findIndex(p => p.at === at); pattern = valid; markChanged();
});
bind('delete-point', 'click', () => { canEdit(); if (!selectedIndex) return; rememberEdit(); pattern.tracks[selectedTrack].splice(selectedIndex, 1); selectedIndex--; markChanged(); });
function timelineCoordinates(event) {
  return new DOMPoint(event.clientX, event.clientY).matrixTransform($('timeline').getScreenCTM().inverse());
}
bind('timeline', 'pointerdown', event => {
  if (event.button !== 0) return; canEdit();
  const target = event.target, track = target.dataset.track;
  if (!track) return;
  event.preventDefault(); selectedTrack = track; showInspector('point');
  if (target.dataset.index !== undefined) {
    selectedIndex = Number(target.dataset.index);
    if (track === 'speed') { beginEditGesture(); graphPointer = event.pointerId; drag = { pointerId: event.pointerId, handle: target.dataset.handle || null, remembered: false, base: clone(pattern), index: selectedIndex }; $('timeline').setPointerCapture(event.pointerId); }
    renderTimeline(); return;
  }
  const { x, y } = timelineCoordinates(event);
  const at = clamp(Math.round(clamp(graphTime(x), 0, pattern.duration) / 50) * 50, 0, pattern.duration);
  const value = track === 'speed' ? Math.round(clamp(100 * (1 - (y - GRAPH.top) / GRAPH.height), 0, 100)) : y < GRAPH[track] + GRAPH.valveHeight / 2;
  const existing = pattern.tracks[track].findIndex(p => p.at === at);
  if (existing >= 0) selectedIndex = existing;
  else { rememberEdit(); pattern.tracks[track].push({ at, value }); pattern.tracks[track].sort((a, b) => a.at - b.at); selectedIndex = pattern.tracks[track].findIndex(p => p.at === at); markChanged(); }
  renderTimeline();
});
bind('timeline', 'pointermove', event => {
  if (!drag || event.pointerId !== drag.pointerId) return;
  if (!(event.buttons & 1)) { cancelEditingGestures(); return; }
  canEdit();
  if (!drag.remembered) { rememberEdit(); drag.remembered = true; }
  const { x, y } = timelineCoordinates(event);
  pattern = clone(drag.base); selectedIndex = drag.index; const points = pattern.tracks.speed;
  const value = clamp(100 * (1 - (y - GRAPH.top) / GRAPH.height), 0, 100);
  const rawTime = clamp(graphTime(x), 0, pattern.duration);
  if (drag.handle) moveHandle(points, selectedIndex, drag.handle, rawTime, value, points[selectedIndex].tangent !== 'corner');
  else {
    const at = selectedIndex === 0 ? 0 : clamp(Math.round(rawTime / 50) * 50, points[selectedIndex - 1].at + 1, (points[selectedIndex + 1]?.at ?? pattern.duration + 1) - 1);
    moveAnchor(points, selectedIndex, at, Math.round(value));
  }
  markChanged();
});
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) $('timeline').addEventListener(event, () => { drag = null; graphPointer = null; endEditGesture(); });
bind('pattern-name', 'change', () => { canEdit(); const next = clone(pattern); next.name = $('pattern-name').value; const valid = validatePattern(next); rememberEdit(); pattern = valid; markChanged(); });
bind('interpolation', 'change', () => { canEdit(); rememberEdit(); pattern.interpolation = $('interpolation').value; markChanged(); });
function setGeneratorOpen(open, layoutApproved = false) {
  if (open && funscriptOpen) setFunscriptOpen(false);
  if (panelLayout?.editing && !layoutApproved) { panelLayout.guard(() => setGeneratorOpen(open, true)); return; }
  generatorOpen = open;
  if (view === 'scripts') panelLayout?.setWorkspace(funscriptOpen ? 'funscript' : open ? 'generator' : 'scripts');
  $('generator').hidden = !open; $('editor-split').hidden = open || funscriptOpen; $('script-media-panel').hidden = open || funscriptOpen || !pattern.funscriptImport;
  $('pattern-editor').classList.toggle('generator-active', open);
  $('generate-toggle').setAttribute('aria-expanded', String(open));
  if (open) renderGeneratorPreview($('generator-preview'), generatedPattern);
}
function canImport() { if (engine.playing || engine.recording || engine.stopping || engine.transport?.starting) throw Error('Stop playback and recording before changing imports or linked video.'); }
function setFunscriptOpen(open, approved = false) {
  if (panelLayout?.editing && !approved) { panelLayout.guard(() => setFunscriptOpen(open, true)); return; }
  funscriptOpen = open;
  if (open) setGeneratorOpen(false, true);
  $('funscript-importer').hidden = !open; $('editor-split').hidden = open || generatorOpen;
  $('script-media-panel').hidden = open || generatorOpen || !pattern.funscriptImport;
  $('pattern-editor').classList.toggle('import-active', open);
  $('funscript-toggle').setAttribute('aria-expanded', String(open));
  if (view === 'scripts') panelLayout?.setWorkspace(open ? 'funscript' : generatorOpen ? 'generator' : 'scripts');
  if (open && funscriptImporter) { funscriptImporter.attached = null; funscriptImporter.el('video-home').append(funscriptImporter.videoDock); funscriptImporter.syncVideo(); funscriptImporter.draw(); }
  else if (!open) funscriptImporter?.attachScript(pattern);
}
bind('funscript-toggle', 'click', () => setFunscriptOpen(!funscriptOpen));
bind('reopen-funscript', 'click', async () => { canImport(); setFunscriptOpen(true); await funscriptImporter.reopen(pattern); });
bind('generate-toggle', 'click', () => setGeneratorOpen(!generatorOpen));
bind('generator-back', 'click', () => { setGeneratorOpen(false); $('generate-toggle').focus(); });
new ResizeObserver(() => { if (generatorOpen) renderGeneratorPreview($('generator-preview'), generatedPattern); }).observe($('generator-preview'));
const generatorFields = { low: 'gen-low', high: 'gen-high', primary: 'gen-primary', secondary: 'gen-secondary', pause: 'gen-pause', cooldown: 'gen-cooldown', period: 'gen-period', transitionTime: 'gen-transition-time', peakHold: 'gen-peak-hold', waveDuration: 'gen-wave-duration', asymmetry: 'gen-asymmetry', peakBreadth: 'gen-peak-breadth', envelopeStrength: 'gen-envelope-strength', envelopePeriod: 'gen-envelope-period', peakVariation: 'gen-peak-variation', valleyVariation: 'gen-valley-variation', durationVariation: 'gen-duration-variation', riseFallVariation: 'gen-rise-fall-variation' };
const recipeFields = { ...generatorFields, mode: 'gen-mode', shape: 'gen-type', count: 'gen-count', shortIntensity: 'gen-short-intensity', pauseLow: 'gen-pause-low', pauseHigh: 'gen-pause-high', pauseMode: 'gen-pause-mode', cooldownLow: 'gen-cooldown-low', cooldownHigh: 'gen-cooldown-high', cooldownMode: 'gen-cooldown-mode', smoothness: 'gen-smoothness', smoothLoop: 'gen-smooth-loop', finishCooldown: 'gen-finish-cooldown', timingVariation: 'gen-timing-variation', speedVariation: 'gen-speed-variation', shapeMix: 'gen-shape-mix', generalVariance: 'gen-general-variance', slowEnvelope: 'gen-slow-envelope' };
function renderGeneratorMode() {
  const flowing = $('gen-mode').value === 'flowing';
  $('gen-flow-fields').hidden = !flowing;
  document.querySelectorAll('[data-flow-setting]').forEach(element => { element.hidden = !flowing; });
  document.querySelectorAll('[data-interval-setting]').forEach(element => { element.hidden = flowing; });
  $('gen-asymmetry-value').value = `${$('gen-asymmetry').value}% rise · ${100 - $('gen-asymmetry').valueAsNumber}% fall`;
  $('gen-smoothing-help').textContent = flowing ? 'Rounds the shoulders of each wave. Peaks and valleys stay continuous, with no flat holds.' : 'Rounds transitions while preserving your minimum transition and peak hold times.';
  $('gen-shape-mix-label').textContent = flowing ? 'Curve variation (%)' : 'Shape mixing (%)';
  $('gen-shape-mix-help').textContent = flowing ? 'Varies rise/fall proportions and roundness without inserting fast pulses. Zero keeps these consistent. Moving the main dial replaces advanced values.' : 'Shape mixing is the chance of selecting another shape each cycle. Zero keeps your selected shape. Moving the main dial replaces these values.';
  $('gen-valves-label').textContent = flowing ? 'Base valve rhythm' : 'Base valves during bursts';
  $('gen-valves-help').textContent = flowing ? 'Generate valve changes at wave peaks and valleys. Turn off to retain existing valve timings.' : 'Off: retain current valve timings, trimming events beyond the new script end. On: synchronize valves with the generated rhythm and rests.';
}
renderGeneratorMode();
function renderVariance() {
  const value = $('gen-general-variance').value;
  $('gen-variance-value').value = value;
  $('gen-variance-dial').style.setProperty('--variance', value);
}
function setGeneralVariance() {
  const values = { ...variationSettings($('gen-general-variance').valueAsNumber), ...flowVariationSettings($('gen-general-variance').valueAsNumber) };
  for (const [key, value] of Object.entries(values)) $(recipeFields[key]).value = value;
  $('gen-variance-status').textContent = 'Linked variation settings'; renderVariance();
}
function customRecipe() { $('gen-profile').value = 'custom'; $('gen-preset-description').textContent = 'Custom generator settings.'; }
function applyGeneratorPreset() {
  const preset = GENERATOR_PRESETS[$('gen-profile').value]; if (!preset) return;
  for (const [key, id] of Object.entries(recipeFields)) {
    if ($(id).type === 'checkbox') $(id).checked = preset[key];
    else $(id).value = ['primary', 'secondary', 'pause', 'cooldown', 'period', 'transitionTime', 'peakHold', 'waveDuration', 'envelopePeriod'].includes(key) ? preset[key] / 1000 : preset[key];
  }
  $('gen-smoothness-value').value = `${preset.smoothness}%`;
  renderGeneratorMode();
  $('gen-variance-status').textContent = 'Linked variation settings'; renderVariance();
  $('gen-preset-description').textContent = preset.description ?? `${preset.label}: editable speed and recovery settings.`;
  renderExtraValves();
}
bind('gen-profile', 'change', applyGeneratorPreset);
$('gen-profile').value = 'flowing-waves'; applyGeneratorPreset();
for (const id of Object.values(recipeFields)) bind(id, 'change', customRecipe);
bind('gen-mode', 'change', renderGeneratorMode);
bind('gen-asymmetry', 'input', () => { renderGeneratorMode(); customRecipe(); });
for (const id of ['gen-timing-variation', 'gen-speed-variation', 'gen-shape-mix', 'gen-peak-variation', 'gen-valley-variation', 'gen-duration-variation', 'gen-rise-fall-variation']) bind(id, 'input', () => { $('gen-variance-status').textContent = 'Custom variation'; customRecipe(); });
bind('gen-general-variance', 'input', () => { setGeneralVariance(); customRecipe(); });
// Native range semantics supply keyboard/accessibility; pointer dragging behaves
// like a rotary knob instead of a horizontal track hidden under its face.
let varianceDrag = null;
bind('gen-general-variance', 'pointerdown', event => {
  if (event.button !== 0 || event.currentTarget.matches(':disabled')) return;
  event.preventDefault(); event.currentTarget.focus();
  varianceDrag = { id: event.pointerId, y: event.clientY, value: $('gen-general-variance').valueAsNumber };
  event.currentTarget.setPointerCapture(event.pointerId);
});
bind('gen-general-variance', 'pointermove', event => {
  if (!varianceDrag || event.pointerId !== varianceDrag.id) return;
  if (event.currentTarget.matches(':disabled')) { varianceDrag = null; return; }
  $('gen-general-variance').value = clamp(Math.round(varianceDrag.value + (varianceDrag.y - event.clientY) / 1.5), 1, 100);
  setGeneralVariance(); customRecipe();
  if (generatedPattern) $('generator-preview-note').textContent = 'Settings changed. Generate again to update the preview.';
});
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) bind('gen-general-variance', event, () => { varianceDrag = null; });
window.addEventListener('blur', () => { varianceDrag = null; });
bind('gen-new-seed', 'click', () => { $('gen-seed').value = uid().slice(0, 8); });
bind('gen-smoothness', 'input', () => { $('gen-smoothness-value').value = `${$('gen-smoothness').value}%`; });
function renderExtraValves() {
  const enabled = $('gen-generate-valves').checked;
  $('extra-valve-options').hidden = $('extra-valve-options').disabled = !enabled || !$('gen-extra-valves').checked;
  $('gen-extra-valves').disabled = !enabled;
  for (const id of ['gen-valves', 'gen-rest-valves']) $(id).disabled = !enabled;
  document.querySelectorAll('[data-extra-gap]').forEach(el => { el.hidden = el.dataset.extraGap !== $('gen-extra-timing').value; });
  document.querySelectorAll('[data-extra-duration]').forEach(el => { el.hidden = el.dataset.extraDuration !== $('gen-extra-duration-mode').value; });
  $('gen-envelope-options').hidden = $('gen-envelope-options').disabled = !$('gen-slow-envelope').checked;
}
for (const id of ['gen-generate-valves', 'gen-extra-valves', 'gen-extra-timing', 'gen-extra-duration-mode', 'gen-slow-envelope']) bind(id, 'change', renderExtraValves);
renderExtraValves();
function extraValveOptions() {
  const fields = { extraValveGap: 'gap', extraValveGapMin: 'gap-min', extraValveGapMax: 'gap-max', extraValveDuration: 'duration', extraValveDurationMin: 'duration-min', extraValveDurationMax: 'duration-max' };
  return { ...Object.fromEntries(Object.entries(fields).map(([key, suffix]) => [key, $('gen-extra-' + suffix).valueAsNumber * 1000])),
    extraValveActions: $('gen-extra-valves').checked, extraValveTiming: $('gen-extra-timing').value, extraValveDurationMode: $('gen-extra-duration-mode').value,
    extraValveStates: [...document.querySelectorAll('[data-extra-state]:checked')].map(el => el.dataset.extraState), extraValvePlacement: $('gen-extra-placement').value };
}
bind('generator-fields', 'input', () => { if (generatedPattern) $('generator-preview-note').textContent = 'Settings changed. Generate again to update the preview; Open in editor still uses the displayed result.'; });
bind('generate', 'click', () => {
  canEdit(true);
  $('generator-error').hidden = true;
  try {
    const numbers = Object.fromEntries(Object.entries(generatorFields).map(([key, id]) => [key, $(id).valueAsNumber * (['primary', 'secondary', 'pause', 'cooldown', 'period', 'transitionTime', 'peakHold', 'waveDuration', 'envelopePeriod'].includes(key) ? 1000 : 1)]));
    const seed = $('gen-lock-seed').checked ? $('gen-seed').value : uid().slice(0, 8);
    const { pattern: next, summary } = generateProgram({ ...numbers, ...extraValveOptions(), slowEnvelope: $('gen-slow-envelope').checked, profile: $('gen-profile').value, mode: $('gen-mode').value, shape: $('gen-type').value, duration: $('gen-duration').valueAsNumber * 1000, count: $('gen-count').valueAsNumber, shortIntensity: $('gen-short-intensity').valueAsNumber, pauseLow: $('gen-pause-low').valueAsNumber, pauseHigh: $('gen-pause-high').valueAsNumber, pauseMode: $('gen-pause-mode').value, cooldownLow: $('gen-cooldown-low').valueAsNumber, cooldownHigh: $('gen-cooldown-high').valueAsNumber, cooldownMode: $('gen-cooldown-mode').value, smoothness: $('gen-smoothness').valueAsNumber, smoothLoop: $('gen-smooth-loop').checked, finishCooldown: $('gen-finish-cooldown').checked, timingVariation: $('gen-timing-variation').valueAsNumber, speedVariation: $('gen-speed-variation').valueAsNumber, shapeMix: $('gen-shape-mix').valueAsNumber, seed, generateValves: $('gen-generate-valves').checked, valves: $('gen-valves').value, restValves: $('gen-rest-valves').value }, pattern);
    generatedPattern = next; $('gen-seed').value = seed;
    renderGeneratorPreview($('generator-preview'), next);
    $('generator-open').disabled = false;
    $('generator-summary').textContent = summary.mode === 'flowing'
      ? `${summary.waves} flowing waves · ${summary.low.toFixed(0)}–${summary.peak.toFixed(0)}% speed · seed ${summary.seed}. Valves ${summary.generatedValves ? 'generated' : 'retained'}.`
      : `${summary.bursts} bursts · ${summary.cycles} complete cycles · peak ${summary.peak.toFixed(0)}% · ${summary.restPercent.toFixed(0)}% low/recovery time · seed ${summary.seed}. Valves ${summary.generatedValves ? 'generated' : 'retained'}.${summary.extendedCycles || summary.extendedBursts || summary.extendedRecovery ? ` Lengthened to fit: ${summary.extendedCycles} cycles, ${summary.extendedBursts} bursts, ${summary.extendedRecovery} recovery sections.` : ''}`;
    if (summary.extraValveActions !== undefined) $('generator-summary').textContent += ` ${summary.extraValveActions} extra valve actions.`;
    $('generator-preview-note').textContent = 'Preview only. Valve lanes: bright = open, dim = closed. Open in editor to adjust, save, or play this result.';
  } catch (error) {
    $('generator-error').textContent = error.message + (generatedPattern ? ' Previous preview kept.' : '');
    $('generator-error').hidden = false;
  }
});
bind('generator-open', 'click', () => {
  if (generatedPattern && replacePattern(generatedPattern)) { $('generate-toggle').focus(); toast('Generated script opened. Review it before playback.'); }
});
bind('new-pattern', 'click', () => {
  const next = { version: 1, id: uid(), name: 'Untitled script', duration: pattern.duration, interpolation: 'bezier', tracks: { speed: [{ at: 0, value: 0 }], plus: [{ at: 0, value: false }], minus: [{ at: 0, value: false }] } };
  replacePattern(next);
});

async function persistLibrary(next) {
  const base = library, openId = pattern.id;
  if (!libraryHealthy) throw Error('Saved library could not be read. Export its raw backup and reset it from the library screen first.');
  try { library = await lockLibrary(() => writeLibrary(mergeLibrary(base, next, readLibrary(), openId))); } catch (error) { if (error.name === 'QuotaExceededError') throw Error('The local script library is full. Existing scripts and settings are unchanged. Export the converted script or remove older copies before saving.'); throw error; } renderLibrary();
}
function download(name, data) {
  const blob = new Blob([typeof data === 'string' ? data : JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
bind('save-pattern', 'click', async () => {
  canEdit(); const next = validatePattern({ ...pattern, name: $('pattern-name').value });
  const list = clone(library), index = list.findIndex(p => p.id === next.id);
  if (index >= 0) list[index] = next; else list.push(next);
  const original = JSON.stringify(pattern);
  await persistLibrary(list);
  if (original !== JSON.stringify(pattern) || $('pattern-name').value.trim() !== next.name) return;
  pattern = next; dirty = false; renderTimeline(); toast('Script saved on this computer.');
});
function renderLibrary() {
  $('library-count').textContent = library.length;
  const container = $('library-grid'); container.replaceChildren();
  if (!libraryHealthy) {
    const card = document.createElement('article'); card.className = 'card empty-state';
    const h = document.createElement('h3'); h.textContent = 'Saved library needs recovery';
    const p = document.createElement('p'); p.textContent = 'Existing data is unchanged. Download the raw backup before resetting local storage.';
    const backup = document.createElement('button'); backup.className = 'secondary'; backup.textContent = 'Export raw backup'; backup.onclick = () => download('vacumate-recovery.json', localStorage.getItem('vacuglide-studio.library.v1') || 'null');
    const reset = document.createElement('button'); reset.className = 'secondary'; reset.textContent = 'Reset library'; reset.onclick = () => { if (!confirm('Reset the saved library? Download a raw backup first.')) return; try { library = writeLibrary([]); libraryHealthy = true; renderLibrary(); } catch (e) { toast(e.message, true); } };
    card.append(h, p, backup, reset); container.append(card); return;
  }
  if (!library.length) {
    const card = document.createElement('article'); card.className = 'card empty-state';
    const h = document.createElement('h3'); h.textContent = 'Your script library';
    const p = document.createElement('p'); p.textContent = 'Save a script to add it here, or import a script library.';
    const button = document.createElement('button'); button.className = 'primary'; button.textContent = 'Close library'; button.onclick = () => setLibraryOpen(false); card.append(h, p, button); container.append(card);
  }
  for (const saved of library) {
    const card = document.createElement('article'); card.className = 'card pattern-card'; card.dataset.scriptId = saved.id;
    const h = document.createElement('h3'); h.textContent = saved.name;
    const p = document.createElement('p'); p.textContent = `${(saved.duration / 1000).toFixed(1)} seconds · 3 tracks · ${{ linear: 'Linear curve', step: 'Steps', bezier: 'Bézier curve' }[saved.interpolation]}`;
    const preview = document.createElement('div'); preview.className = 'mini-preview';
    const pic = svg('svg', { viewBox: '0 0 250 65', 'aria-hidden': 'true', preserveAspectRatio: 'none' });
    pic.append(svg('path', { d: pathFor('speed', saved.tracks.speed, 250, 0, 50, 5, saved), stroke: colors.speed, fill: 'none', 'stroke-width': 1.5 })); preview.append(pic);
    const row = document.createElement('div'); row.className = 'button-row';
    const open = document.createElement('button'); open.className = 'primary'; open.textContent = 'Open'; open.onclick = () => { try { if (replacePattern(saved, true, true)) { setView('scripts'); setLibraryOpen(false); } } catch (e) { toast(e.message, true); } };
    if (saved.experimental) { const lab = document.createElement('button'); lab.className = 'secondary'; lab.textContent = 'Open experiment'; lab.onclick = () => { try { compileExperiment(saved.experimental.recipe, saved.experimental.profile); openExperimental(saved); setView('experimental'); } catch(e) { toast(e.message,true); } }; row.append(lab); }
    const exp = document.createElement('button'); exp.className = 'secondary'; exp.textContent = 'Export'; exp.onclick = () => download(`pattern-${saved.id}.json`, saved);
    const rename = document.createElement('button'); rename.className = 'secondary'; rename.textContent = 'Rename'; rename.dataset.action = 'rename';
    rename.onclick = () => {
      row.hidden = true;
      const form = document.createElement('form'); form.className = 'library-rename';
      const label = document.createElement('label'); label.textContent = 'Script name';
      const input = document.createElement('input'); input.type = 'text'; input.value = saved.name; input.maxLength = 100; input.required = true; label.append(input);
      const actions = document.createElement('div'); actions.className = 'button-row';
      const save = document.createElement('button'); save.type = 'submit'; save.className = 'primary'; save.textContent = 'Save name';
      const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'secondary'; cancel.textContent = 'Cancel';
      const error = document.createElement('p'); error.className = 'danger-text'; error.setAttribute('role', 'alert');
      cancel.onclick = () => { form.remove(); row.hidden = false; rename.focus(); };
      form.onsubmit = async event => {
        event.preventDefault();
        try {
          const renamed = validatePattern({ ...saved, name: input.value });
          await persistLibrary(library.map(item => item.id === saved.id ? renamed : item));
          if (pattern.id === saved.id && pattern.name === saved.name) {
            pattern = { ...pattern, name: renamed.name };
            if ($('pattern-name').value === saved.name) $('pattern-name').value = renamed.name;
          }
          [...$('library-grid').querySelectorAll('.pattern-card')].find(item => item.dataset.scriptId === saved.id)?.querySelector('[data-action="rename"]')?.focus();
          toast('Script renamed. Playback is unchanged.');
        } catch (e) { error.textContent = e.message; }
      };
      actions.append(save, cancel); form.append(label, actions, error); card.append(form); input.focus(); input.select();
    };
    const del = document.createElement('button'); del.className = 'text-button danger-text'; del.textContent = 'Delete'; del.onclick = async () => { if (confirm(`Delete “${saved.name}” from this browser?`)) { try { await persistLibrary(library.filter(p => p.id !== saved.id)); } catch (e) { toast(e.message, true); } } };
    row.append(open, rename, exp, del); card.append(h, p, preview, row); container.append(card);
  }
}
bind('export-library', 'click', () => { if (!libraryHealthy) throw Error('Use Export raw backup before resetting the library.'); download('vacumate-library.json', { kind: 'vacuglide-library', version: 1, patterns: library }); });
bind('import-library', 'click', () => $('file-import').click());
bind('file-import', 'change', async () => {
  const file = $('file-import').files[0]; $('file-import').value = ''; if (!file) return;
  if (file.size > 50_000_000) throw Error('Library import limit: 50 MB.');
  const text = (await file.text()).replace(/^\uFEFF/, '');
  if (Array.isArray(JSON.parse(text)?.actions)) { canImport(); setView('scripts'); setFunscriptOpen(true); await funscriptImporter.loadText(text, file.name); return; }
  const imported = parseLibrary(text).map(p => ({ ...p, id: uid() }));
  await persistLibrary([...library, ...imported]); toast(`Imported ${imported.length} script(s). Playback is unchanged.`);
});

function toggleRecord() {
  if (engine.recording) { engine.finishRecording(); return; }
  if (engine.recorded && !confirm('Replace the unsaved recorded take?')) return;
  engine.beginRecording();
}
function releaseValveGesture(id = null) {
  const ids = typeof id === 'string' ? [id] : [...valveGestures.keys()];
  for (const key of ids) {
    const gesture = valveGestures.get(key); if (!gesture) continue;
    valveGestures.delete(key); engine.endValveHold(gesture.hold);
    if (typeof gesture.source === 'number' && gesture.button.hasPointerCapture(gesture.source)) gesture.button.releasePointerCapture(gesture.source);
  }
  renderLive();
}
for (const button of document.querySelectorAll('[data-valve-hold]')) {
  const id = button.id, track = button.dataset.valveHold;
  const begin = source => {
    if (valveGestures.has(id)) return;
    const hold = engine.beginValveHold(true, [track]); if (!hold) return;
    valveGestures.set(id, { button, hold, source }); renderLive();
  };
  button.addEventListener('pointerdown', event => {
    if (event.button !== 0 || valveGestures.has(id)) return;
    event.preventDefault(); if (event.pointerType !== 'touch') button.focus();
    begin(event.pointerId);
    if (valveGestures.has(id)) button.setPointerCapture(event.pointerId);
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(name, event => {
    if (valveGestures.get(id)?.source === event.pointerId) releaseValveGesture(id);
  });
  button.addEventListener('keydown', event => {
    if (![' ', 'Enter'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation(); if (!event.repeat) begin(event.key);
  });
  button.addEventListener('keyup', event => {
    if (![' ', 'Enter'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    if (valveGestures.get(id)?.source === event.key) releaseValveGesture(id);
  });
  button.addEventListener('blur', () => releaseValveGesture(id));
  button.addEventListener('click', event => event.preventDefault());
}
window.addEventListener('blur', releaseValveGesture);
window.addEventListener('pagehide', releaseValveGesture);
document.addEventListener('visibilitychange', () => { if (document.hidden) releaseValveGesture(); });
bind('speed', 'input', () => engine.setValue('speed', Number($('speed').value)));
document.querySelectorAll('[data-return]').forEach(button => button.onclick = () => engine.returnToPattern(button.dataset.return));
bind('play', 'click', () => view === 'scripts' && funscriptOpen ? funscriptImporter.test() : view === 'experimental' ? experimentalStudio.button('test').click() : view === 'sequencer' ? playDocument('sequence') : view === 'scripts' ? playDocument('script') : engine.start());
$('quick-set-speed').value = settings.quickSetSpeed;
$('quick-set-speed-2').value = settings.quickSetSpeed2;
function quickSetValue(slot = 1) {
  const value = $(slot === 1 ? 'quick-set-speed' : 'quick-set-speed-2').valueAsNumber;
  if (!Number.isInteger(value) || value < 0 || value > 100) throw Error('Quick set speed must be a whole percentage from 0 to 100.');
  return value;
}
bind('level-offset', 'input', () => engine.setLevelOffset(Number($('level-offset').value)));
bind('reset-level-offset', 'click', () => engine.setLevelOffset(0));
window.addEventListener('blur', cancelEditingGestures);
function selectQuickSet(slot) { engine.selectQuickSet(slot, engine.quickSetSlot === slot ? undefined : quickSetValue(slot)); }
for (const slot of [1, 2]) {
  const button = slot === 1 ? 'quick-set' : 'quick-set-2', field = slot === 1 ? 'quick-set-speed' : 'quick-set-speed-2', key = slot === 1 ? 'quickSetSpeed' : 'quickSetSpeed2';
  bind(button, 'click', () => selectQuickSet(slot));
  bind(field, 'input', () => {
    const value = $(field).valueAsNumber;
    if (engine.quickSetSlot === slot && Number.isInteger(value) && value >= 0 && value <= 100) engine.updateQuickSet(value);
  });
  bind(field, 'change', () => {
    const value = quickSetValue(slot); writeSettings({ ...settings, [key]: value }); settings[key] = value;
    if (engine.quickSetSlot === slot) engine.updateQuickSet(value);
  });
}
bind('stop', 'click', () => engine.stop(false));
bind('release', 'click', () => engine.stop(true));
bind('record', 'click', toggleRecord);
bind('open-take', 'click', () => { if (engine.recorded && replacePattern(engine.recorded)) { engine.recorded = null; dirty = true; renderLive(); setView('scripts'); } });
bind('loop', 'change', () => { engine.loop = $('loop').checked; });
bind('rate', 'change', () => { engine.rate = Number($('rate').value); });
for (let i = 0; i < 30; i++) $('builtin-select').append(new Option(`Device script ${String(i + 1).padStart(2, '0')}`, i));
bind('play-builtin', 'click', () => engine.playBuiltin(Number($('builtin-select').value),
  limit => confirm(`This built-in script can exceed your ${limit}% speed limit. Play it anyway?`)));

function openConnection() {
  $('quick-connect').scrollIntoView({ behavior: 'smooth', block: 'center' });
  $('device-mode').focus();
}

let savedConnectionCodes = [];
function renderConnectionCodes(selected = '') {
  const select = $('saved-connection-codes');
  select.replaceChildren(new Option(savedConnectionCodes.length ? 'New / saved code' : 'No saved codes', ''));
  savedConnectionCodes.forEach((code, index) => select.append(new Option(connectionCodeLabel(code, index), String(index))));
  const index = savedConnectionCodes.indexOf(selected);
  select.value = index < 0 ? '' : String(index);
  select.disabled = !savedConnectionCodes.length;
  $('forget-connection-code').disabled = index < 0;
}
try { savedConnectionCodes = readConnectionCodes(); }
catch { log('Saved connection codes are unavailable. You can still enter a code manually.', 'error'); }
renderConnectionCodes();
function connectionCode() {
  const index = $('saved-connection-codes').value;
  return $('device-token').value.trim() || (index === '' ? '' : savedConnectionCodes[Number(index)] || '');
}
bind('saved-connection-codes', 'change', () => {
  const index = $('saved-connection-codes').value;
  $('device-token').value = index === '' ? '' : savedConnectionCodes[Number(index)];
  $('forget-connection-code').disabled = index === '';
  $('connection-error').textContent = '';
  if (index === '') $('device-token').focus();
});
bind('device-token', 'input', () => {
  $('saved-connection-codes').value = ''; $('forget-connection-code').disabled = true;
});
bind('forget-connection-code', 'click', () => {
  const index = $('saved-connection-codes').value;
  if (index === '') return;
  try { savedConnectionCodes = forgetConnectionCode(savedConnectionCodes[Number(index)]); }
  catch { throw Error('Could not forget the saved code. Browser storage may be unavailable.'); }
  $('device-token').value = '';
  renderConnectionCodes(); toast('Connection code removed from this browser.');
});
bind('device-mode', 'change', () => {
  const live = $('device-mode').value === 'live';
  $('live-fields').hidden = !live;
  $('token-help').hidden = !live;
  $('connection-error').textContent = '';
});
bind('connection-form', 'submit', async event => {
  event.preventDefault(); $('connection-error').textContent = '';
  if (Date.now() < cooldownUntil) throw Error(`Wait ${Math.ceil((cooldownUntil - Date.now()) / 1000)} seconds after the rate limit before reconnecting.`);
  const live = $('device-mode').value === 'live';
  if (live && !connectionCode()) throw Error('Enter or select a connection code first.');
  if (engine.playing || engine.builtin !== null || engine.desired.speed > 0) throw Error('Use a Stop action before changing the connection.');
  $('submit-connection').disabled = true;
  $('submit-connection').textContent = 'Connecting…';
  $('device-mode').disabled = true;
  $('reconnect').disabled = true;
  for (const id of ['device-token', 'saved-connection-codes', 'forget-connection-code']) $(id).disabled = true;
  const code = connectionCode();
  const device = live ? new LocalDevice(code, localSession, { onMetric: metric => { lastLatency = metric.elapsed; metrics.push({ ...metric, at: new Date().toISOString() }); if (metrics.length > 500) metrics.shift(); } }) : new SimulatedDevice();
  try {
    await engine.attach(device);
    const requested = $('remember-token').checked;
    let remembered = savedConnectionCodes.includes(code);
    if (live && requested) {
      remembered = true;
      try { savedConnectionCodes = rememberConnectionCode(code); renderConnectionCodes(code); }
      catch { remembered = false; }
    }
    $('remember-token').checked = false;
    $('device-token').value = ''; $('token-help').hidden = true; toast(live ? remembered ? 'Live device connected. Code remembered on this computer.' : !requested ? 'Live device connected for this session.' : 'Live device connected, but the code could not be saved in this browser.' : 'Simulator connected.'); log(live ? `Using the local device gateway. Connection code ${remembered ? 'remembered locally' : 'kept in memory only'}.` : 'Using the simulator.');
  } catch (error) { $('connection-error').textContent = error.message; }
  finally { $('submit-connection').disabled = false; $('submit-connection').textContent = 'Connect'; $('device-mode').disabled = false; $('reconnect').disabled = false; $('device-token').disabled = false; $('saved-connection-codes').disabled = !savedConnectionCodes.length; $('forget-connection-code').disabled = $('saved-connection-codes').value === ''; }
});
bind('simulate-loss', 'click', () => { if (engine.device?.kind === 'simulator') { engine.device.online = false; engine.connectionLost(Error('Simulated connection loss. Reconnect and explicitly restart playback.')); } });
bind('reconnect', 'click', async () => {
  if (!engine.device) return openConnection();
  if (Date.now() < cooldownUntil) throw Error('Rate-limit cooldown is still active. Wait before reconnecting.');
  if (engine.playing || engine.builtin !== null) throw Error('Stop playback before reconnecting.');
  await engine.attach(engine.device); toast('Connection restored. Playback waits for you to press Play.');
});

let mappingSelection = { action: 'speed', type: 'midi', index: null }, pendingMapping = null, pendingOptions = false;
const scopeInputs = document.createElement('span'); scopeInputs.className = 'binding-scope-options';
for (const [tab, label] of Object.entries(INPUT_TABS)) {
  const wrapper = document.createElement('label'); wrapper.className = 'inline-label';
  const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.dataset.bindingTab = tab;
  checkbox.addEventListener('change', () => { if (checkbox.checked) $('mapping-all-tabs').checked = false; });
  wrapper.append(checkbox, document.createTextNode(label));
  if (tab === 'settings' || tab === 'diagnostics') { wrapper.dataset.retainedGlobal = tab; wrapper.hidden = true; checkbox.disabled = true; wrapper.title = 'Retained from an All tabs binding after a partial Move.'; }
  scopeInputs.append(wrapper);
}
$('mapping-tabs').append(scopeInputs);
function setScopeOptions(mapping = {}) {
  $('mapping-all-tabs').checked = mapping.tabs === undefined || mapping.tabs === 'all';
  for (const el of scopeInputs.querySelectorAll('input')) {
    el.checked = !$('mapping-all-tabs').checked && bindingTabs(mapping).includes(el.dataset.bindingTab);
    if (el.closest('[data-retained-global]')) el.closest('label').hidden = !el.checked;
  }
}
bind('mapping-all-tabs', 'change', () => { if ($('mapping-all-tabs').checked) for (const el of scopeInputs.querySelectorAll('input')) { el.checked = false; if (el.closest('[data-retained-global]')) el.closest('label').hidden = true; } });
function saveMappings(mappings) {
  const next = { ...settings, mappings }; writeSettings(next); settings = next; inputs.setMappings(settings.mappings); renderMappings();
}
function mappingOptions() {
  const { action, type, index } = mappingSelection, m = settings.mappings[index];
  const speed = !!ANALOG_ACTIONS[action], axis = type === 'gamepad' && (!m || m.control.startsWith('axis:'));
  const knob = action === 'speed' && type === 'midi';
  const relative = knob && $('knob-mode').value === 'relative';
  for (const el of document.querySelectorAll('[data-map-option]')) el.hidden = !({ knob, relative, valve: ['plus', 'minus'].includes(action), speed, axis, step: Object.hasOwn(STEP_ACTIONS, action), analog: !relative && speed && type !== 'keyboard' || axis }[el.dataset.mapOption]);
  const bounds = ANALOG_ACTIONS[action] || ANALOG_ACTIONS.speed, offset = action === 'levelOffset';
  for (const [id, label] of [['mapping-min', offset ? 'Min offset (pp)' : 'Min speed (%)'], ['mapping-max', offset ? 'Max offset (pp)' : 'Max speed (%)']]) { const input = $(id); input.min = bounds.min; input.max = bounds.max; input.closest('label').firstChild.textContent = label; input.dataset.tooltip = offset ? 'Playback-only offset in percentage points, from −50 to +50. A centered axis gives 0 with the default range; stopped sections stay stopped.' : 'Motor speed range produced by this analog binding.'; }
  $('mapping-selection').textContent = `${ACTIONS[action]} · ${type.toUpperCase()}${m ? ' · ' + m.label : ' · New binding'}`;
  $('mapping-type').value = type; $('mapping-action').value = action;
  $('test-knob').hidden = !relative;
  $('calibrate').hidden = !m || !speed || relative || !!m.encoder;
  $('save-mapping-options').hidden = !m;
}
function chooseMapping(action, type, index = null, learn = false) {
  if (inputs.learning || inputs.gate || pendingOptions) { toast('Finish or cancel learning first.'); return; }
  mappingSelection = { action, type, index }; relearnIndex = index;
  const m = settings.mappings[index];
  $('mapping-mode').value = m?.mode || 'toggle'; $('mapping-min').value = m?.min ?? (ANALOG_ACTIONS[action]?.min ?? 0); $('mapping-max').value = m?.max ?? (ANALOG_ACTIONS[action]?.max ?? 100);
  $('knob-mode').value = m?.encoder ? 'relative' : 'absolute';
  $('knob-step').value = m?.encoder ? m.step : 2;
  $('mapping-step').value = m ? (bindingStep(m) ?? 5) : (STEP_ACTIONS[action] ?? 5);
  $('mapping-deadzone').value = m?.deadzone ?? .08; $('mapping-invert').checked = m?.invert ?? false;
  setScopeOptions(m); mappingOptions(); renderMappings(); if (learn) { try { startLearn(); } catch (error) { toast(error.message, true); } }
}
function renderMappings() {
  const container = $('mappings-list'); container.replaceChildren();
  const table = document.createElement('table'); table.className = 'bindings-table'; table.setAttribute('aria-label', 'Actions and input bindings');
  table.innerHTML = '<thead><tr><th>Action</th><th>Keyboard</th><th>MIDI</th><th>Gamepad</th></tr></thead>';
  const body = document.createElement('tbody');
  for (const [action, label] of Object.entries(ACTIONS)) {
    const row = document.createElement('tr'), name = document.createElement('th'), select = document.createElement('button');
    select.className = 'text-button'; select.textContent = label; select.setAttribute('aria-pressed', String(action === mappingSelection.action));
    select.onclick = () => chooseMapping(action, ANALOG_ACTIONS[action] ? 'midi' : mappingSelection.type); name.append(select); row.append(name);
    for (const type of ['keyboard', 'midi', 'gamepad']) {
      const cell = document.createElement('td'), group = document.createElement('div'); group.className = 'binding-cell';
      settings.mappings.forEach((m, index) => {
        if (m.action !== action || m.type !== type) return;
        const item = document.createElement('span'); item.className = 'binding-item';
        const button = document.createElement('button'); button.className = 'secondary binding'; button.textContent = `${m.label} · ${scopeLabel(m)}`; button.dataset.tooltip = `${m.device} · ${m.control}. Click to select options and learn a replacement.`;
        button.setAttribute('aria-label', `${label}: ${m.label}, ${type}`); button.onclick = () => chooseMapping(action, type, index, true);
        const options = document.createElement('button'); options.className = 'text-button'; options.textContent = '⋯'; options.setAttribute('aria-label', `Options for ${m.label}`); options.onclick = () => chooseMapping(action, type, index);
        const clear = document.createElement('button'); clear.className = 'text-button'; clear.textContent = '×'; clear.setAttribute('aria-label', `Remove ${m.label} from ${label}`); clear.onclick = () => { if (inputs.learning || inputs.gate || pendingOptions) return; saveMappings(settings.mappings.filter((_, i) => i !== index)); mappingSelection.index = null; mappingOptions(); };
        item.append(button);
        if (Object.hasOwn(STEP_ACTIONS, action)) {
          const stepLabel = document.createElement('label'); stepLabel.className = 'binding-step';
          const step = document.createElement('input'); step.type = 'number'; step.min = -100; step.max = 100; step.step = 1; step.value = bindingStep(m);
          step.setAttribute('aria-label', `Step for ${label}: ${m.label}, ${type}`);
          step.dataset.tooltip = 'Signed change in percentage points per press. For example, −5 subtracts five and +5 adds five. Saved automatically.';
          step.addEventListener('change', () => {
            if (inputs.learning || inputs.gate || pendingOptions) { step.value = bindingStep(m); return; }
            const value = step.valueAsNumber;
            if (!validStep(value)) { step.value = bindingStep(m); toast('Choose a whole step from −100 to +100, excluding zero.', true); return; }
            try {
              const next = settings.mappings.map((saved, i) => i === index ? { ...saved, step: value } : saved);
              saveMappings(next); if (mappingSelection.index === index) $('mapping-step').value = value;
            } catch (error) { step.value = bindingStep(m); toast(error.message, true); }
          });
          stepLabel.append(document.createTextNode('Step '), step); item.append(stepLabel);
        }
        item.append(options, clear); group.append(item);
      });
      const add = document.createElement('button'); add.className = 'text-button'; add.textContent = '+'; add.setAttribute('aria-label', `Add ${type} binding for ${label}`); add.disabled = type === 'keyboard' && !!ANALOG_ACTIONS[action]; add.dataset.tooltip = add.disabled ? `${label} needs an analog MIDI or gamepad control.` : `Learn another ${type} input for ${label}.`; add.onclick = () => chooseMapping(action, type, null, !(type === 'midi' && action === 'speed')); group.append(add); cell.append(group); row.append(cell);
    }
    body.append(row);
  }
  table.append(body); container.append(table); mappingOptions();
}
function readMappingOptions() {
  const { action, type, index } = mappingSelection, m = settings.mappings[index];
  const bounds = ANALOG_ACTIONS[action] || ANALOG_ACTIONS.speed;
  const min = ANALOG_ACTIONS[action] ? $('mapping-min').valueAsNumber : 0, max = ANALOG_ACTIONS[action] ? $('mapping-max').valueAsNumber : 100;
  const axis = type === 'gamepad' && (!m || m.control.startsWith('axis:'));
  const deadzone = axis ? Number($('mapping-deadzone').value) : .08;
  if (![min, max, deadzone].every(Number.isFinite) || min < bounds.min || max > bounds.max || min > max || deadzone < 0 || deadzone > .4) throw Error('Check the analog range and dead zone.');
  const tabs = $('mapping-all-tabs').checked ? 'all' : [...document.querySelectorAll('[data-binding-tab]:checked')].map(el => el.dataset.bindingTab);
  if (tabs !== 'all' && !tabs.length) throw Error('Choose at least one active tab.');
  const step = Object.hasOwn(STEP_ACTIONS, action) ? $('mapping-step').valueAsNumber : undefined;
  if (Object.hasOwn(STEP_ACTIONS, action) && !validStep(step)) throw Error('Choose a whole step from −100 to +100, excluding zero.');
  const relative = action === 'speed' && type === 'midi' && $('knob-mode').value === 'relative';
  const size = $('knob-step').valueAsNumber;
  if (relative && (!validStep(size) || size < 1 || !Number.isInteger(min) || !Number.isInteger(max) || max <= min)) throw Error('Choose a positive whole step and a whole speed range with a higher maximum.');
  return { encoder: relative ? m?.encoder || {} : undefined, ...(relative ? { step: size } : {}), ...(step !== undefined ? { step } : {}), tabs, action, min, max, deadzone, mode: HOLD_ACTIONS[action] ? 'hold' : ['plus', 'minus'].includes(action) ? $('mapping-mode').value : 'toggle', invert: !$('mapping-invert').closest('label').hidden && $('mapping-invert').checked };
}
function setLearningControls(active) {
  inputs.releaseHeld(); inputs.suspended = active;
  $('test-knob').disabled = active;
  $('calibrate').disabled = active;
  $('finish-calibration').hidden = !inputs.learning?.calibrate;
  engine.knobSetup = active && !!(inputs.learning?.calibrate || inputs.learning?.encoder || pendingMapping?.encoder);
  $('learn').disabled = active; $('save-mapping-options').disabled = active;
  for (const control of document.querySelectorAll('[data-map-option] input, [data-map-option] select, #mapping-tabs input, .binding-step input')) control.disabled = active || !!control.closest('[data-retained-global]');
}
function startLearn() {
  if (inputs.learning || inputs.gate || pendingOptions) return;
  const { type, action } = mappingSelection;
  if (type === 'midi' && !inputs.midi) throw Error('Enable MIDI access before learning.');
  if (type === 'keyboard' && !!ANALOG_ACTIONS[action]) throw Error('This action requires an analog MIDI or gamepad control.');
  const options = readMappingOptions();
  if (options.encoder) { requireIdle(); options.encoder = {}; }
  inputs.learn(type, options); pendingMapping = null; setLearningControls(true);
  $('learn-status').textContent = options.encoder ? 'Turn the knob clockwise slowly, two clicks. Escape cancels.' : `Listening for ${type} input… Escape cancels.`; $('learn-status').classList.add('active'); $('cancel-learn').hidden = false;
}
function capturedMapping(mapping) {
  pendingMapping = mapping;
  const conflicts = bindingConflicts(settings.mappings, mapping, relearnIndex);
  if (conflicts.length) { $('mapping-conflict').hidden = false; $('mapping-conflict-text').textContent = `${mapping.label}: ${conflicts.map(m => `${ACTIONS[m.action]} (${overlappingTabs(m, mapping).map(t => INPUT_TABS[t]).join(', ')})`).join('; ')}. Move only these tabs to ${ACTIONS[mapping.action]}? Other tab assignments will remain.`; $('learn-status').textContent = 'Resolve the conflicting assignment.'; }
  else commitLearnedMapping();
}
function commitLearnedMapping() {
  if (!pendingMapping) return;
  $('mapping-conflict').hidden = true; $('learn-status').textContent = `Captured ${pendingMapping.label}. Release the control or stop moving it to finish learning.`;
  if (pendingOptions) {
    const next = assignBinding(settings.mappings, pendingMapping, mappingSelection.index);
    mappingSelection.index = next.length - 1; saveMappings(next); pendingMapping = null; pendingOptions = false;
    relearnIndex = null; setLearningControls(false); $('cancel-learn').hidden = true; $('learn-status').textContent = 'Binding options saved.';
  } else inputs.resolveLearn();
}
function finishLearningUI(reason) {
  let message = 'Learning cancelled. Existing assignments are unchanged.';
  if (reason === 'complete' && pendingMapping) {
    try {
      const mapping = pendingMapping;
      const next = assignBinding(settings.mappings, mapping, relearnIndex);
      if (next.length > 100) throw Error('Mapping limit: 100. Remove a binding first.');
      mappingSelection.index = next.length - 1; saveMappings(next); mappingOptions(); message = 'Binding saved. Inputs are live again.';
    } catch (error) { message = error.message; toast(message, true); }
  }
  pendingMapping = null; pendingOptions = false; relearnIndex = null; setLearningControls(false); $('mapping-conflict').hidden = true;
  $('learn-status').textContent = message; $('learn-status').classList.remove('active'); $('cancel-learn').hidden = true;
}
bind('calibrate', 'click', () => {
  requireIdle();
  const mapping = settings.mappings[mappingSelection.index];
  inputs.learn(mapping.type, { ...mapping, calibrate: true, low: 1, high: 0 });
  setLearningControls(true);
  $('cancel-learn').hidden = false;
  $('learn-status').textContent = 'Move the selected control from minimum to maximum. Motor output is disabled.';
});
bind('finish-calibration', 'click', () => {
  const c = inputs.learning;
  if (!c?.calibrate || c.high - c.low < .1) throw Error('Move the selected control farther before saving.');
  const next = [...settings.mappings], index = mappingSelection.index;
  next[index] = { ...next[index], range: { low: c.low, high: c.high } };
  saveMappings(next);
  inputs.cancelLearn(true);
  $('learn-status').textContent = 'Range saved. Inputs are live again.';
});
installKnobPreview({
  $, bind, inputs, engine, requireIdle,
  getMapping: () => ({ ...settings.mappings[mappingSelection.index], ...readMappingOptions() }),
  saveSignals: encoder => {
    const index = mappingSelection.index;
    const next = [...settings.mappings];
    if (!next[index]?.encoder) throw Error('Learn this knob first.');
    next[index] = { ...next[index], encoder };
    saveMappings(next);
  }
});
bind('knob-mode', 'change', mappingOptions);
bind('learn', 'click', startLearn);
bind('save-mapping-options', 'click', () => {
  const index = mappingSelection.index; if (index === null || inputs.learning || inputs.gate || pendingOptions) return;
  const updated = { ...settings.mappings[index], ...readMappingOptions() };
  if (!!updated.encoder !== !!settings.mappings[index].encoder) return startLearn();
  pendingOptions = true; relearnIndex = index; capturedMapping(updated);
  if (pendingMapping) { inputs.releaseHeld(); setLearningControls(true); }
});
bind('move-binding', 'click', commitLearnedMapping);
function cancelMappingEdit() { if (pendingOptions) finishLearningUI('cancelled'); else inputs.cancelLearn(); }
bind('cancel-conflict', 'click', cancelMappingEdit);
bind('cancel-learn', 'click', cancelMappingEdit);
document.addEventListener('keydown', event => { if (pendingOptions && event.code === 'Escape') { event.preventDefault(); cancelMappingEdit(); } });
bind('enable-midi', 'click', () => inputs.enableMidi());
bind('midi-device', 'change', () => { inputs.releaseHeld(); inputs.midiDevice = $('midi-device').value; });
bind('gamepad-device', 'change', () => { inputs.releaseHeld(); inputs.padDevice = $('gamepad-device').value; });
$('command-interval').value = settings.commandInterval;
bind('save-pacing', 'click', () => {
  const interval = Number($('command-interval').value);
  if (!Number.isFinite(interval) || interval < 100 || interval > 2000) throw Error('Choose an interval between 100 and 2,000 ms.');
  const next = { ...settings, commandInterval: interval }; writeSettings(next); settings = next; engine.queue.interval = interval; toast('Command pacing saved. Actual API limits remain unverified.');
});
function renderLogs() {
  for (const [id, limit] of [['recent-log', 3], ['diagnostics-log', 200]]) {
    const container = $(id); if (!container) continue; container.replaceChildren();
    for (const entry of logs.slice(0, limit)) {
      const row = document.createElement('div'); row.className = `log-row ${entry.level}`;
      const time = document.createElement('time'); time.textContent = new Date(entry.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const message = document.createElement('span'); message.textContent = entry.message; row.append(time, message); container.append(row);
    }
  }
}
bind('export-diagnostics', 'click', () => download('vacumate-session-report.json', { appName: 'VacuMate', appVersion: APP_VERSION, userAgent: navigator.userAgent, exportedAt: new Date().toISOString(), mode: engine.device?.kind, commandInterval: settings.commandInterval, maxTickGap: engine.maxGap, commandHistory: engine.history.entries, metrics, visibility, logs, verification: { physicalDevice: 'unverified', valveRelease: 'unverified', operatingSystems: 'not certified' } }));
document.addEventListener('visibilitychange', () => {
  visibility.push({ at: new Date().toISOString(), state: document.visibilityState }); if (visibility.length > 200) visibility.shift();
  log(`Page is ${document.visibilityState}. Playback ${engine.playing ? 'remains active while timing permits' : 'is idle'}.`);
});
let timelineResize;
const graphObserver = new ResizeObserver(() => { clearTimeout(timelineResize); timelineResize = setTimeout(() => { if (view === 'scripts') renderTimeline(false); }, 40); });
graphObserver.observe($('timeline-container'));
window.addEventListener('beforeunload', event => { if (dirty || funscriptImporter?.dirty || sequenceStudio?.dirty || experimentalStudio?.dirty || engine.playing || engine.builtin !== null || engine.recording || engine.recorded || engine.desired.speed > 0) { event.preventDefault(); event.returnValue = ''; } });

try { library = readLibrary(); } catch (error) { libraryHealthy = false; log(`Cannot read saved library: ${error.message}`, 'error'); }
valveEditor = new ValveEditor({ root: $('valve-editor'), inspectorRoot: $('inspector-valve'), getCursor: () => scriptTimeline?.cursor ?? 0, onSelect: () => showInspector('valve'), onModeChange: () => renderTimeline(), onGestureStart: beginEditGesture, onGestureEnd: endEditGesture, onEdit: next => { canEdit(); rememberEdit(); pattern = next; markChanged(); }, onError: error => toast(error.message, true) });
scriptTimeline = new ScriptTimeline({ root: $('script-navigation'), panRoot: $('timeline-container').parentElement, onView: () => renderTimeline(false), canEdit, onGestureStart: beginEditGesture, onGestureEnd: endEditGesture,
  onSelect: (track, index) => { selectedTrack = track; selectedIndex = index; if (track === 'speed') showInspector('point'); else { valveEditor.select(track, pattern.tracks[track][index].at); showInspector('valve'); } renderTimeline(); },
  onEdit: (next, track, index) => { canEdit(); rememberEdit(); pattern = next; selectedTrack = track; selectedIndex = index; if (track === 'speed') showInspector('point'); else { valveEditor.select(track, pattern.tracks[track][index].at); showInspector('valve'); } markChanged(); },
  onPlay: at => playDocument('script', at), onError: error => toast(error.message, true),
});
sequenceStudio = new SequenceStudio({ root: $('sequence-studio'), getPatterns: () => library, canEdit: () => { if (engine.stopping) throw Error('Wait for Stop to complete.'); }, canReplace: () => { if (engine.playing || engine.recording || engine.stopping) throw Error('Stop playback and recording before loading another sequence.'); }, onChange: next => { if (engine.pattern?.id === next.id && otherPlayback()) engine.updateSequence(next); }, onPlay: at => playDocument('sequence', at), onOffset: value => { if (engine.pattern?.id !== sequenceStudio.sequence.id) throw Error('Press Play sequence to use this sequence first.'); engine.setLevelOffset(value); }, onError: error => toast(error.message, true), download });
function openExperimental(initialPattern = null) {
if (initialPattern && (engine.playing || engine.recording || engine.stopping || engine.transport?.starting)) throw Error('Stop playback before opening another experiment.');
experimentalStudio?.dispose();
experimentalStudio = new ExperimentalStudio({ root: $('experimental-studio'), engine, initialPattern, getPatterns: () => library,
  onError: error => toast(error.message, true), download,
  onImportFunscript: () => { canImport(); setView('scripts'); setFunscriptOpen(true); funscriptImporter.el('file').click(); },
  onTest: next => { if (engine.playing || engine.recording || engine.stopping) throw Error('Stop playback and recording before starting a new test.'); engine.load(next); engine.start(); },
  onSave: async next => { if (!libraryHealthy) throw Error('Recover the script library before saving.'); next.id = uid(); const valid = validatePattern(next); await persistLibrary([...library, valid]); sequenceStudio.render(); toast('Experimental script saved to library.'); },
});
if (panelLayout) installExperimentalPanels(panelLayout, $('experimental-studio'));
}
funscriptImporter = new FunscriptImporter({ root: $('funscript-importer'), engine, onError: error => toast(error.message, true), download, guard: canImport, onClose: () => setFunscriptOpen(false), scriptSlot: $('script-media-slot'), scriptPanel: $('script-media-panel'), onVideoChange: () => markChanged(), onSave: async next => {
  canEdit(true); if (dirty && !confirm('Open the converted copy in place of the unsaved editor draft? Existing library scripts stay unchanged.')) return false;
  const original = JSON.stringify(pattern);
  await persistLibrary([...library, next]);
  if (original !== JSON.stringify(pattern)) { toast('Saved the import in your library. New editor changes were preserved.'); return true; }
  replacePattern(next, false); setView('scripts'); setLibraryOpen(false); sequenceStudio.render(); toast('Imported a new editable script. Earlier copies and their hand edits are unchanged.'); return true;
} });
openExperimental();
panelLayout = new PanelLayout({ toolbar: $('panel-layout-toolbar'), onError: error => toast(error.message, true) });
installWorkspacePanels(panelLayout, $);
installGeneratorPreferences($('generator-fields'), { onError: error => toast(error.message, true), onRestore: () => { renderGeneratorMode(); renderVariance(); renderExtraValves(); $('gen-smoothness-value').value = `${$('gen-smoothness').value}%`; const preset = GENERATOR_PRESETS[$('gen-profile').value]; $('gen-preset-description').textContent = preset?.description || 'Custom generator settings.'; } });
installExperimentalPanels(panelLayout, $('experimental-studio'));
loadPlayback(); $('pattern-name').value = pattern.name; $('interpolation').value = pattern.interpolation; renderTimeline(); renderLibrary(); renderMappings(); setView(location.hash.slice(1) || 'live');
installRecovery({
  getDraft: () => dirty && JSON.stringify(pattern) !== pristineDraft ? pattern : null,
  open: next => { if (replacePattern(next)) setView('scripts'); },
  onError: error => toast(error.message, true)
});
const localSession = new LocalSession({ onDisconnect: error => { if (engine.device?.kind === 'live') engine.connectionLost(error); } });
window.addEventListener('pagehide', () => localSession.close());
window.addEventListener('pageshow', () => { localSession.leaving = false; void localSession.open().catch(error => engine.onLog(error.message, 'error')); });
void localSession.open().catch(error => engine.onLog(error.message, 'error'));
await engine.attach(new SimulatedDevice());
let worker;
function tick() { engine.tick(); inputs.pollGamepads(); renderLive(); }
try {
  worker = new Worker(new URL('./clock-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = tick;
  worker.onerror = () => { worker.terminate(); setInterval(tick, 50); log('Worker unavailable; using a main-thread clock. Background timing must be checked.', 'error'); };
} catch { setInterval(tick, 50); log('Using a main-thread clock. Background timing must be checked.', 'error'); }
setInterval(() => { if (engine.connected && !engine.queue.busy && !engine.queue.pending.length) void engine.refresh(); }, 5000);
log('Browser edition ready. Start in the simulator, then connect a device when you are ready.');

installTooltips({ enabled: settings.showTooltips, onChange: value => { try { const next = { ...settings, showTooltips: value }; writeSettings(next); settings = next; } catch (error) { toast('Could not save tooltip preference.', true); throw error; } } });
