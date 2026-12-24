import { clamp } from './patterns.js';

export const ANALOG_ACTIONS = { speed: { min: 0, max: 100 }, levelOffset: { min: -50, max: 50 } };
export const HOLD_ACTIONS = { holdPlusOpen: 'plus', holdMinusOpen: 'minus' };

export const STEP_ACTIONS = { speedUp: 5, speedDown: -5, levelOffsetUp: 5, levelOffsetDown: -5 };
export const validStep = value => Number.isInteger(value) && value !== 0 && value >= -100 && value <= 100;
export const bindingStep = mapping => validStep(mapping.step) ? mapping.step : STEP_ACTIONS[mapping.action];
export function steppedValue(action, current, step) {
  const offset = action === 'levelOffsetUp' || action === 'levelOffsetDown';
  return clamp(current + step, offset ? -50 : 0, offset ? 50 : 100);
}

export const ACTIONS = {
  speed: 'Motor speed (analog)', levelOffset: 'Level offset (analog)', speedUp: 'Speed step +', speedDown: 'Speed step −',
  levelOffsetUp: 'Level shift step +', levelOffsetDown: 'Level shift step −',
  quickSet1: 'Quick set 1', quickSet2: 'Quick set 2',
  plus: 'Valve +', minus: 'Valve −', play: 'Play script',
  holdMinusOpen: 'Hold − open', holdPlusOpen: 'Hold + open',
  stop: 'Stop, keep valves', release: 'Stop and open valves', record: 'Record / finish take',
  returnSpeed: 'Return speed to script', returnPlus: 'Return valve + to script', returnMinus: 'Return valve − to script',
};

export const INPUT_TABS = { live: 'Live', scripts: 'Scripts', sequencer: 'Sequencer', experimental: 'Experimental', settings: 'Settings', diagnostics: 'Diagnostics' };
export const bindingTabs = m => m.tabs === undefined || m.tabs === 'all' ? Object.keys(INPUT_TABS) : m.tabs;
export const scopeLabel = m => m.tabs === undefined || m.tabs === 'all' ? 'All tabs' : m.tabs.includes('settings') && m.tabs.includes('diagnostics') ? `All tabs except ${Object.keys(INPUT_TABS).filter(t => !m.tabs.includes(t)).map(t => INPUT_TABS[t]).join(', ')}` : bindingTabs(m).map(t => INPUT_TABS[t]).join(', ');
export const sameInput = (a, b) => a.type === b.type && a.device === b.device && a.control === b.control;
export const overlappingTabs = (a, b) => bindingTabs(a).filter(t => bindingTabs(b).includes(t));
export const bindingConflicts = (mappings, mapping, index = null) => mappings.filter((m, i) => i !== index && sameInput(m, mapping) && overlappingTabs(m, mapping).length);
export function assignBinding(mappings, mapping, index = null) {
  const next = mappings.flatMap((m, i) => {
    if (i === index) return [];
    if (!sameInput(m, mapping) || !overlappingTabs(m, mapping).length) return [m];
    const tabs = bindingTabs(m).filter(t => !bindingTabs(mapping).includes(t));
    return tabs.length ? [{ ...m, tabs }] : [];
  });
  next.push(mapping); return next;
}

export function normalizeAxis(value, deadzone = 0.08) {
  if (Math.abs(value) <= deadzone) return 0;
  return Math.sign(value) * (Math.abs(value) - deadzone) / (1 - deadzone);
}
export function midiMessage(data) {
  if (!data || data.length < 3) return null;
  const command = data[0] & 0xf0, channel = (data[0] & 0x0f) + 1;
  if (command === 0xb0) return { control: `cc:${channel}:${data[1]}`, value: data[2] / 127, analog: true, description: `CH ${channel} · CC ${data[1]}` };
  if (command === 0x90 || command === 0x80) return { control: `note:${channel}:${data[1]}`, value: command === 0x80 || data[2] === 0 ? 0 : 1, analog: false, description: `CH ${channel} · Note ${data[1]}` };
  return null;
}

function inputPosition(mapping, value) {
  return mapping.type === 'gamepad' && mapping.control.startsWith('axis:')
    ? (normalizeAxis(value, mapping.deadzone) + 1) / 2 : value;
}

export function knobDirection(encoder, raw) {
  if (raw === encoder.up || encoder.fastUp?.includes(raw)) return 1;
  if (raw === encoder.down || encoder.fastDown?.includes(raw)) return -1;
  return 0;
}

export function knobSpeed(mapping, current, direction) {
  if (!direction || !Number.isFinite(current) || (direction < 0 && current <= mapping.min)) return null;
  const next = current ? current + direction * mapping.step : mapping.min || mapping.step;
  return clamp(next, mapping.min, mapping.max);
}

export class InputManager {
  constructor({ mappings = [], onAction, onLearn, onStatus, onLearningEnd = () => {}, getValue, onPickup = () => {} }) {
    this.getValue = getValue; this.onPickup = onPickup; this.context = 'live'; this.pickup = new Map(); this.physical = new Map(); this.blocked = new Set();
    this.onLearningEnd = onLearningEnd; this.gate = null; this.holds = new Map(); this.mappings = mappings; this.onAction = onAction; this.onLearn = onLearn; this.onStatus = onStatus;
    this.learning = null; this.last = new Map(); this.midi = null; this.pads = new Map(); this.padValues = new Map();
    this.midiDevice = '*'; this.padDevice = '*';
    this.keyHandler = event => this.keyboard(event);
    window.addEventListener('keydown', this.keyHandler);
    window.addEventListener('keyup', this.keyHandler);
    window.addEventListener('blur', () => { this.releaseHeld(); this.cancelLearn(true); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.releaseHeld(); this.cancelLearn(true); } });
  }
  isDown(m, value) {
    if (m.type === 'gamepad' && m.control.startsWith('axis:')) value = (normalizeAxis(value, m.deadzone) + 1) / 2;
    if (m.invert) value = 1 - value;
    return value > (m.control.startsWith('axis:') ? .75 : .5);
  }
  active(m) { return bindingTabs(m).includes(this.context || 'live'); }
  stateMaps() { this.physical ??= new Map(); this.blocked ??= new Set(); this.pickup ??= new Map(); }
  setContext(context) {
    this.stateMaps(); if (this.context === context) return;
    const previous = this.context || 'live';
    this.context = context;
    for (const [index, m] of this.mappings.entries()) {
      if (bindingTabs(m).includes(previous) === this.active(m)) continue;
      const source = `${m.type}:${m.device}:${m.control}`;
      if (this.holds?.has(source)) { this.onAction(this.holds.get(source), false, source); this.holds.delete(source); }
      const event = this.physical.get(source);
      if (event && !ANALOG_ACTIONS[m.action] && this.isDown(m, event.value)) this.blocked.add(m);
      this.last.delete(index); this.pickup.delete(m);
    }
    this.onPickup?.();
  }
  setMappings(mappings) { this.releaseHeld(); this.mappings = mappings; this.blocked.clear(); this.releaseHeld(); }
  rearm(action) {
    this.stateMaps();
    for (const m of this.mappings) if (!action || m.action === action) this.pickup.delete(m);
    this.onPickup?.();
  }
  pickupStatus() {
    return this.mappings.filter(m => this.active(m) && !m.encoder && ANALOG_ACTIONS[m.action] && !this.pickup?.get(m)?.ready)
      .map(m => `${ACTIONS[m.action]}: ${this.getValue?.(m.action) ?? '—'}`);
  }
  learn(type, options) {
    this.cancelLearn(); this.releaseHeld(); this.learning = { type, ...options };
    // Baselines prevent a resting stick from being mistaken for a deliberate move.
    this.baselines = new Map();
    for (const pad of navigator.getGamepads?.() || []) if (pad) pad.axes.forEach((value, i) => this.baselines.set(`${pad.index}:${i}`, value));
  }
  releaseHeld() {
    for (const [source, action] of this.holds || []) this.onAction(action, false, source);
    this.holds?.clear(); this.last.clear(); this.stateMaps();
    for (const m of this.mappings) { const event = this.physical.get(`${m.type}:${m.device}:${m.control}`); if (event && !ANALOG_ACTIONS[m.action] && this.isDown(m, event.value)) this.blocked.add(m); }
    this.rearm();
  }
  cancelLearn(force = false) {
    const active = this.learning || this.gate;
    this.learning = null;
    if (this.gate) { this.gate.cancelled = true; this.gate.resolved = true; this.finishCapture(); }
    if (force) { clearTimeout(this.captureTimer); this.gate = null; }
    if (active) this.onLearningEnd?.('cancelled');
  }
  resolveLearn() { if (this.gate) { this.gate.resolved = true; this.finishCapture(); } }
  finishCapture() {
    if (!this.gate?.resolved || !this.gate.ended) return;
    clearTimeout(this.captureTimer); const cancelled = this.gate.cancelled; this.gate = null; this.onLearningEnd?.(cancelled ? 'cancelled' : 'complete');
  }
  consumeGesture(event) {
    const gate = this.gate;
    if (event.type !== gate.type || event.control !== gate.control || event.device !== gate.device) return;
    if (event.type === 'midi' && event.control.startsWith('cc:')) {
      gate.ended = false; clearTimeout(this.captureTimer);
      this.captureTimer = setTimeout(() => { if (this.gate === gate) { gate.ended = true; this.finishCapture(); } }, 500);
    } else gate.ended = event.control.startsWith('axis:') ? Math.abs(event.value - (gate.neutral ?? 0)) <= .15 : event.value <= .1;
    this.finishCapture();
  }
  async enableMidi() {
    if (!navigator.requestMIDIAccess) throw Error('Web MIDI is unavailable. Use Chrome/Chromium on HTTPS or localhost.');
    this.midi = await navigator.requestMIDIAccess({ sysex: false });
    const refresh = () => {
      const inputs = [...this.midi.inputs.values()];
      for (const input of inputs) input.onmidimessage = event => {
        const parsed = midiMessage(event.data); if (!parsed) return;
        const device = `${input.manufacturer || ''} ${input.name || input.id}`.trim();
        if (this.midiDevice !== '*' && device !== this.midiDevice) return;
        this.receive({ type: 'midi', device, label: `${input.name || 'MIDI'} · ${parsed.description}`, ...parsed });
      };
      this.releaseHeld(); this.cancelLearn(true);
      this.onStatus('midi', inputs.map(input => ({ id: `${input.manufacturer || ''} ${input.name || input.id}`.trim(), label: input.name || input.id })));
    };
    this.midi.onstatechange = refresh; refresh();
  }
  keyboard(event) {
    if (event.repeat || event.isComposing || (event.type !== 'keyup' && (event.ctrlKey || event.altKey || event.metaKey))) return;
    if ((this.learning || this.gate) && event.code === 'Escape') { event.preventDefault(); this.cancelLearn(); return; }
    const learning = this.learning?.type === 'keyboard' || this.gate?.type === 'keyboard';
    this.stateMaps(); this.physical.set(`keyboard:*:${event.code}`, { value: event.type === 'keydown' ? 1 : 0 });
    if (!learning && event.type !== 'keyup' && (event.target.closest?.('input, textarea, select, [contenteditable="true"]') || (event.code === 'Space' && event.target.closest?.('button')))) return;
    if (!learning && !this.mappings.some(m => m.type === 'keyboard' && m.control === event.code && this.active(m)) && event.type !== 'keyup') return;
    if (event.key === 'Tab' || ['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
    if (learning || this.mappings.some(m => m.type === 'keyboard' && m.control === event.code && this.active(m))) event.preventDefault();
    this.receive({ type: 'keyboard', device: '*', control: event.code, value: event.type === 'keydown' ? 1 : 0, analog: false, label: event.code });
  }
  pollGamepads() {
    const pads = [...(navigator.getGamepads?.() || [])].filter(Boolean);
    const summary = new Map(pads.map(p => [p.index, p.id]));
    if (JSON.stringify([...summary]) !== JSON.stringify([...this.pads])) {
      this.pads = summary; this.padValues.clear(); this.releaseHeld(); this.cancelLearn(true);
      this.onStatus('gamepad', pads.map(p => ({ id: p.id, label: p.id })));
    }
    for (const pad of pads) {
      if (this.padDevice !== '*' && pad.id !== this.padDevice) continue;
      pad.buttons.forEach((button, i) => this.gamepadValue(pad, `button:${i}`, button.value, true, `Button ${i + 1}`));
      pad.axes.forEach((axis, i) => this.gamepadValue(pad, `axis:${i}`, axis, true, `Axis ${i + 1}`));
    }
  }
  gamepadValue(pad, control, value, analog, description) {
    const key = `${pad.index}:${control}`;
    const previous = this.padValues.get(key);
    if (this.gate?.type === 'gamepad') {
      this.receive({ type: 'gamepad', device: pad.id, control, value, analog, label: `${pad.id} · ${description}` });
      this.padValues.set(key, value); return;
    }
    if (this.learning?.type === 'gamepad' && !this.learning.calibrate) {
      const base = control.startsWith('axis') ? this.baselines?.get(`${pad.index}:${control.split(':')[1]}`) ?? 0 : 0;
      if (Math.abs(value - base) < 0.35) return;
    } else if (previous === undefined) { this.padValues.set(key, value); this.stateMaps(); this.physical.set(`gamepad:${pad.id}:${control}`, { value }); for (const m of this.mappings) if (sameInput(m, { type: 'gamepad', device: pad.id, control }) && !ANALOG_ACTIONS[m.action] && this.isDown(m, value)) this.blocked.add(m); return; }
    else if (Math.abs(value - previous) < 0.01) return;
    this.padValues.set(key, value);
    this.receive({ type: 'gamepad', device: pad.id, control, value, analog, neutral: this.baselines?.get(`${pad.index}:${control.split(':')[1]}`) ?? 0, label: `${pad.id} · ${description}` });
  }
  receive(event) {
    this.stateMaps(); const source = `${event.type}:${event.device}:${event.control}`;
    this.physical.set(source, event);
    for (const m of this.mappings) if (sameInput(m, event) && !ANALOG_ACTIONS[m.action] && !this.isDown(m, event.value)) this.blocked.delete(m);

    if (this.previewInput) { this.previewInput(event); return; }
    if (this.gate) { this.consumeGesture(event); return; }
    if (this.learning) {
      if (this.learning.calibrate) {
        const c = this.learning;
        if (!sameInput(c, event)) return;
        const value = inputPosition(c, event.value);
        c.low = Math.min(c.low, value);
        c.high = Math.max(c.high, value);
        this.onStatus('guide', `Measured ${Math.round(c.low * 100)}–${Math.round(c.high * 100)}%. Move through the full range, then save.`);
        return;
      }
      if (this.learning.encoder) {
        const mapping = learnTurn(this.learning, event, this.onStatus);
        if (!mapping) return;
        this.learning = null;
        this.gate = { ...event, ended: false, resolved: false };
        this.consumeGesture(event);
        this.onLearn(mapping);
        return;
      }
      if (event.type !== this.learning.type || (event.value === 0 && !event.control.startsWith('axis:'))) return;
      const learning = this.learning;
      if (ANALOG_ACTIONS[learning.action] && !event.analog) { this.onStatus('error', learning.action === 'levelOffset' ? 'Use an analog MIDI control or gamepad axis/trigger for Level offset.' : 'Use an analog control for motor speed, or choose Speed +5% / −5%.'); return; }
      const mapping = { ...learning, type: event.type, control: event.control, device: event.device, label: event.label };
      this.learning = null; this.last.clear(); this.gate = { ...event, ended: false, resolved: false }; this.consumeGesture(event); this.onLearn(mapping); return;
    }
    if (this.suspended) return;
    for (const [index, m] of this.mappings.entries()) {
      if (m.type !== event.type || m.control !== event.control || m.device !== event.device || !ACTIONS[m.action] || !this.active(m)) continue;
      if (m.action === 'speed' && this.speedBlocked?.()) continue;
      if (m.encoder) {
        const raw = Math.round(event.value * 127);
        const next = knobSpeed(m, this.getValue('speed'), knobDirection(m.encoder, raw));
        if (next !== null) this.onAction('speed', next);
        continue;
      }
      let value = inputPosition(m, event.value);
      if (m.range) value = clamp((value - m.range.low) / (m.range.high - m.range.low), 0, 1);
      if (m.invert) value = 1 - value;
      if (ANALOG_ACTIONS[m.action]) {
        const bounds = ANALOG_ACTIONS[m.action];
        const mapped = clamp(m.min + clamp(value, 0, 1) * (m.max - m.min), bounds.min, bounds.max);
        if (this.getValue) {
          const target = this.getValue(m.action), state = this.pickup.get(m) || { ready: false };
          const tolerance = Math.max(.6, Math.abs(m.max - m.min) / 127);
          if (!Number.isFinite(target)) continue;
          // Reaching the low end after Stop arms the fader without starting the motor.
          if (m.action === 'speed' && target === 0 && !state.ready) {
            if (value <= .005) {
              this.pickup.set(m, { ready: true });
              this.onPickup?.();
            }
            continue;
          }
          if (!state.ready) state.ready = Math.abs(mapped - target) <= tolerance || (state.previous !== undefined && (state.previous - target) * (mapped - target) <= 0);
          state.previous = mapped; this.pickup.set(m, state); this.onPickup?.();
          if (!state.ready) continue;
        }
        this.onAction(m.action, Math.round(mapped)); continue;
      }
      const down = value > (m.control.startsWith('axis:') ? 0.75 : 0.5);
      if (this.blocked.has(m)) continue;
      const wasDown = this.last.get(index) || false;
      this.last.set(index, down);
      if (HOLD_ACTIONS[m.action] || ((m.action === 'plus' || m.action === 'minus') && m.mode === 'hold')) {
        if (down !== wasDown) {
          const source = `${m.type}:${m.device}:${m.control}`;
          this.holds ??= new Map(); if (down) this.holds.set(source, m.action); else this.holds.delete(source);
          this.onAction(m.action, down, source);
        }
      } else if (down && !wasDown) {
        if (Object.hasOwn(STEP_ACTIONS, m.action)) this.onAction(m.action, bindingStep(m));
        else this.onAction(m.action);
      }
    }
  }
}

// Repeated values in each direction distinguish relative CC pulses from positions.
export function learnTurn(options, event, status) {
  if (event.type !== 'midi' || !event.control.startsWith('cc:')) return;
  const state = options.encoder;
  const raw = Math.round(event.value * 127);
  if (!state.control) Object.assign(state, { device: event.device, control: event.control, up: raw, count: 1 });
  else if (state.device !== event.device || state.control !== event.control ||
           (state.count === 1 && raw !== state.up) || (state.count === 3 && raw !== state.down)) {
    options.encoder = {};
    status('guide', 'Unclear signal. Try again with two slow clockwise clicks on one knob.');
  } else if (state.count === 1) {
    state.count = 2;
    status('guide', 'Now turn the same knob counterclockwise two clicks.');
  } else if (state.count === 2) {
    if (raw !== state.up) { state.down = raw; state.count = 3; }
  } else {
    return { ...options, control: event.control, device: event.device, label: event.label,
      encoder: { up: state.up, down: state.down } };
  }
}
