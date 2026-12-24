import { commandPlan, isExperimental } from './experimental.js';
import { TRACKS, clamp, clone, recordPoint, uid, validatePattern } from './patterns.js';
import { isSequence, validatePlayable, playableValueAt } from './sequences.js';
import { CommandHistory } from './command-history.js';
import { CommandQueue } from './queue.js';

export const offsetSpeed = (base, offset) => base === 0 ? 0 : clamp(base + offset, 0, 100);
export const compatibleLiveEdit = (current, next) => !!current && current.id === next.id && current.duration === next.duration;

export class PlaybackEngine {
  constructor({ onChange = () => {}, onLog = () => {}, now = () => performance.now(), interval = 500 } = {}) {
    this.onChange = onChange; this.onLog = onLog; this.now = now;
    this.speedLimit = 100;
    this.sessionMinutes = 0;
    this.deadline = null;
    this.device = null; this.connected = false; this.confirmed = null;
    this.desired = { speed: 0, plus: false, minus: false };
    this.owners = { speed: 'manual', plus: 'manual', minus: 'manual' };
    this.lastSent = {}; this.pattern = null; this.playing = false; this.recording = null; this.recorded = null;
    this.position = 0; this.rate = 1; this.loop = true; this.lastTick = null; this.maxGap = 0; this.stopping = false; this.builtin = null;
    this.valveHolds = new Set(); this.generation = 0; this.levelOffset = 0; this.speedBlend = null;
    this.valveHold = null; this.quickSetSpeed = null; this.quickSetSlot = null; this.sequenceBaseline = { plus: false, minus: false };
    this.controlRevision = { speed: 0, plus: 0, minus: 0 };
    this.valveRequests = { plus: new Map(), minus: new Map() };
    this.commandMetrics = []; this.lastCommandLatency = 0; this.timingPlan = null;
    this.history = new CommandHistory();
    this.queue = new CommandQueue({ interval, onError: error => this.connectionLost(error) });
  }
  notify() { this.onChange(this); }
  clearValveRequests() { for (const requests of Object.values(this.valveRequests)) requests.clear(); }
  beginValveRequest(track, value) {
    if (!this.valveRequests[track]) return null;
    const request = { value };
    this.valveRequests[track].set(request, request);
    return request;
  }
  endValveRequest(track, request) {
    if (request && this.valveRequests[track].delete(request)) this.notify();
  }
  pendingValve(track) { return [...this.valveRequests[track].values()].at(-1) ?? null; }
  armTimer() {
    if (this.sessionMinutes && this.deadline === null) this.deadline = this.now() + this.sessionMinutes * 60000;
  }
  async attach(device) {
    if (this.knobSetup) throw Error('Finish controller setup first.');
    if (this.playing || this.stopping || this.queue.busy || this.queue.pending.length || this.recording) throw Error('Stop playback and wait for pending commands before changing connections.');
    this.transport?.stopped();
    this.deadline = null;
    this.history.clear();
    this.queue.halt(); this.connected = false; this.generation++; this.clearValveRequests(); this.notify();
    const old = this.device; if (old && old !== device) old.forget(); this.device = device;
    try {
      const state = await device.connect(); this.connected = true; this.queue.resume(); this.lastSent = {};
      this.acceptState(state); this.desired = { speed: state.targetSpeed ?? 0, plus: !!state.strokePlusValve, minus: !!state.strokeMinusValve };
      this.builtin = state.operationalMode === 'LOCAL_SCRIPT_PLAYING' ? state.localScript : null;
      this.onLog(device.kind === 'live' ? 'Connected to live device. No movement command was sent.' : 'Simulator connected. No device requests are made.'); this.notify();
    } catch (error) { this.connectionLost(error); throw error; }
  }
  acceptState(state) {
    this.confirmed = state;
    const mode = state?.operationalMode;
    if (typeof mode !== 'string' || /^(ERROR|SETUP|LOADING_|FIRMWARE_)/.test(mode)) throw Error(`Device is not ready for control (${mode || 'unknown mode'}). Reconnect after resolving its status.`);
    this.notify();
  }
  connectionLost(error) {
    this.deadline = null;
    this.transport?.stopped();
    this.valveHolds.clear(); this.valveHold = null; this.quickSetSpeed = null; this.quickSetSlot = null; this.speedBlend = null;
    this.clearValveRequests();
    this.connected = false; this.playing = false; this.builtin = null; this.lastTick = null; this.queue.halt(); this.lastSent = {}; this.generation++;
    this.finishRecording(); this.owners = { speed: 'manual', plus: 'manual', minus: 'manual' };
    this.onLog(error.message, 'error'); this.notify();
  }
  async refresh() {
    if (!this.connected || this.stopping) return;
    return this.queue.enqueue('read-state', async () => { const state = await this.device.state(); this.acceptState(state); return state; }).catch(() => {});
  }
  load(pattern) {
    if (this.transport?.starting) throw Error('Wait for linked media or press Stop before changing documents.');
    if (this.playing || this.stopping || this.recording) throw Error('Stop playback and recording before loading a pattern.');
    const next = validatePlayable(clone(pattern));
    if (this.pattern?.id !== next.id) this.levelOffset = 0;
    this.pattern = next; this.position = 0; this.speedBlend = null; this.notify();
  }
  updatePattern(pattern) {
    if (this.stopping) throw Error('Wait for Stop to complete.');
    const next = validatePlayable(clone(pattern));
    if (!compatibleLiveEdit(this.pattern, next)) throw Error('Stop playback and recording before changing script or duration.');
    const before = this.playing ? this.automatedSpeed() : 0;
    const oldTarget = this.playing ? this.speedTarget() : 0;
    if (this.playing) { this.timingPlan = this.checkTiming(next); for (const track of TRACKS) if (this.owners[track] === 'pattern') this.resetControl(track); }
    this.pattern = next;
    if (this.playing && this.owners.speed === 'pattern' && oldTarget !== this.speedTarget()) this.blendSpeed(before);
    if (this.playing) this.applyPattern();
    this.notify();
  }
  updateSequence(sequence) {
    if (this.stopping) throw Error('Wait for Stop to complete.');
    const next = validatePlayable(clone(sequence));
    if (!isSequence(next) || !isSequence(this.pattern) || next.id !== this.pattern.id) throw Error('Stop before changing playback documents.');
    if (this.playing) this.tick(this.now());
    const before = this.desired.speed, oldTarget = this.playing ? this.speedTarget() : 0;
    if (this.playing) { this.timingPlan = this.checkTiming(next); for (const track of TRACKS) if (this.owners[track] === 'pattern') this.resetControl(track); }
    this.pattern = next;
    if (!next.duration || this.position >= next.duration) {
      if (!next.duration || !this.loop) {
        this.position = next.duration;
        if (this.playing || this.recording) { void this.stop(false); return; }
      } else {
        for (const track of ['plus', 'minus']) this.sequenceBaseline[track] = playableValueAt(next, track, next.duration, this.sequenceBaseline);
        this.position %= next.duration;
      }
    }
    if (this.playing) {
      if (this.owners.speed === 'pattern' && oldTarget !== this.speedTarget()) this.blendSpeed(before);
      this.applyPattern();
    }
    this.notify();
  }
  async suspendExternalOutput() {
    if (!this.playing || this.stopping || !this.connected) return;
    const generation = ++this.generation;
    this.queue.clear(); this.clearValveRequests(); this.lastSent = {}; this.desired.speed = 0;
    this.notify();
    return this.queue.enqueue('MEDIA-PAUSE', async () => {
      const state = await this.device.stop();
      if (generation === this.generation) this.acceptState(state);
      return state;
    }, true);
  }
  updateExperiment(pattern) {
    if (this.stopping) throw Error('Wait for Stop to complete.');
    const next = validatePattern(clone(pattern));
    if (!isExperimental(next) || !isExperimental(this.pattern) || next.id !== this.pattern.id) throw Error('Apply only to the same experiment. Stop before changing documents.');
    const timing = this.checkTiming(next);
    if (this.playing) this.tick(this.now());
    const before = this.desired.speed, oldTarget = this.playing ? this.speedTarget() : null;
    this.pattern = next; this.timingPlan = timing;
    for (const track of TRACKS) if (this.owners[track] === 'pattern') this.resetControl(track);
    if (this.position >= next.duration) {
      if (!this.loop) { this.position = next.duration; if (this.playing) void this.stop(false); this.notify(); return; }
      this.position %= next.duration;
    }
    if (this.playing) { if (this.owners.speed === 'pattern' && oldTarget !== this.speedTarget()) this.blendSpeed(before); this.applyPattern(); }
    this.notify();
  }
  resetControl(track) {
    this.controlRevision[track]++;
    delete this.lastSent[track];
    const keep = [];
    for (const item of this.queue.pending) { if (item.key === track || item.key.startsWith(`${track}:`)) item.resolve({ skipped: true }); else keep.push(item); }
    this.queue.pending = keep;
  }
  checkTiming(pattern = this.pattern, options = {}) {
    if (!isExperimental(pattern)) return null;
    const plan = commandPlan(pattern, { interval: this.queue.interval, rate: this.rate, offset: this.levelOffset, loop: this.loop, latency: this.lastCommandLatency, ...options });
    if (!plan.feasible) throw Error(`Experimental timing exceeds current pacing (${Math.round(plan.worst)} ms estimated delay). Open Experimental to compare adjusted patterns.`);
    return plan;
  }
  speedTarget() { return offsetSpeed(playableValueAt(this.pattern, 'speed', this.position, this.sequenceBaseline), this.levelOffset); }
  blendSpeed(from) {
    const now = this.now(), end = this.speedBlend?.end > now ? this.speedBlend.end : now + 1000;
    this.speedBlend = { from, start: now, end };
  }
  automatedSpeed() {
    const base = playableValueAt(this.pattern, 'speed', this.position, this.sequenceBaseline);
    if (base === 0) { this.speedBlend = null; return 0; }
    const target = offsetSpeed(base, this.levelOffset), blend = this.speedBlend;
    if (!blend) return target;
    const fraction = clamp((this.now() - blend.start) / (blend.end - blend.start), 0, 1);
    if (fraction >= 1) { this.speedBlend = null; return target; }
    return clamp(blend.from + (target - blend.from) * fraction, 0, 100);
  }
  setLevelOffset(value) {
    if (!Number.isFinite(value) || value < -50 || value > 50) throw Error('Level offset must be between −50 and +50 percentage points.');
    if (this.stopping) return;
    const before = this.playing ? this.automatedSpeed() : 0;
    const oldTarget = this.playing ? this.speedTarget() : 0;
    if (this.playing) this.timingPlan = this.checkTiming(this.pattern, { offset: value });
    this.levelOffset = value;
    if (this.playing && this.owners.speed === 'pattern') {
      if (oldTarget !== this.speedTarget()) this.blendSpeed(before);
      this.setValue('speed', this.automatedSpeed(), false);
    }
    this.notify();
  }
  start(at = 0) {
    if (this.knobSetup) throw Error('Finish knob setup first.');
    if (this.transport?.starting) throw Error('Wait for linked media or press Stop first.');
    if (this.recording) throw Error('Finish recording before restarting playback.');
    if (!this.connected) throw Error('Connect before pressing Play.');
    if (this.stopping) throw Error('Wait for Stop to complete.');
    if (!this.pattern) throw Error('Load or create a pattern first.');
    if (!this.pattern.duration) throw Error('Add a clip before playing this sequence.');
    if (this.playing && arguments.length === 0) return;
    if (!Number.isFinite(at) || at < 0 || at >= this.pattern.duration) throw Error('Choose a playback time inside the sequence.');
    this.timingPlan = this.checkTiming(); this.timingSettings = `${this.rate}/${this.loop}/${this.queue.interval}`;
    this.commandMetrics = []; this.playbackSession = (this.playbackSession || 0) + 1; this.startedAt = this.now();
    this.sequenceBaseline = { plus: this.desired.plus, minus: this.desired.minus };
    this.valveHolds.clear(); this.valveHold = null; this.quickSetSpeed = null; this.quickSetSlot = null; this.speedBlend = null;
    this.queue.clear(); this.builtin = null; this.position = at; this.playing = true; this.lastTick = this.now(); this.maxGap = 0;
    this.lastSent = {}; this.owners = { speed: 'pattern', plus: 'pattern', minus: 'pattern' }; this.applyPattern();
    this.onLog('Pattern started.'); this.notify();
  }
  tick(time = this.now()) {
    if (this.deadline !== null && time >= this.deadline) {
      this.onLog('Session timer expired. Requesting Stop.');
      void this.stop(false);
      return;
    }
    if (this.recording && time - this.recording.start >= 3_600_000) this.finishRecording();
    if (!this.playing || this.lastTick === null) return;
    if (isExperimental(this.pattern) && this.timingSettings !== `${this.rate}/${this.loop}/${this.queue.interval}`) {
      try { this.timingPlan = this.checkTiming(); this.timingSettings = `${this.rate}/${this.loop}/${this.queue.interval}`; }
      catch (error) { this.onLog(error.message, 'error'); void this.stop(false); return; }
    }
    const gap = Math.max(0, time - this.lastTick); this.maxGap = Math.max(this.maxGap, gap); this.lastTick = time;
    if (gap > 1500) {
      this.onLog(`Playback timing interrupted (${Math.round(gap)} ms gap). Press Play to restart.`, 'error');
      void this.stop(false); return;
    }
    if (this.quickSetSpeed !== null) { this.notify(); return; }
    if (this.externalClock) { const position = this.externalClock(); if (position === null) { this.notify(); return; } this.position = Math.max(0, position); }
    else this.position += gap * this.rate;
    if (this.position >= this.pattern.duration) {
      if (this.loop) {
        if (isSequence(this.pattern)) {
          for (const track of ['plus', 'minus']) this.sequenceBaseline[track] = playableValueAt(this.pattern, track, this.pattern.duration, this.sequenceBaseline);
        }
        this.position %= this.pattern.duration;
      }
      else {
        this.position = this.pattern.duration;
        // Endpoint events restore temporary generated actions when a single pass ends.
        const finalValves = Object.fromEntries(['plus', 'minus'].filter(track => this.owners[track] === 'pattern' && (isSequence(this.pattern) || this.pattern.tracks[track].some(p => p.at === this.pattern.duration))).map(track => [track, playableValueAt(this.pattern, track, this.position, this.sequenceBaseline)]));
        void this.stop(false, finalValves); return;
      }
    }
    this.applyPattern(); this.notify();
  }
  applyPattern() {
    if (this.quickSetSpeed !== null) return;
    for (const track of TRACKS) if (this.owners[track] === 'pattern') this.setValue(track, track === 'speed' ? this.automatedSpeed() : playableValueAt(this.pattern, track, this.position, this.sequenceBaseline), false);
  }
  adjustSpeed(step) {
    if (!this.connected || this.stopping || this.knobSetup || !Number.isInteger(step)) return;
    const next = clamp(this.desired.speed + step, 0, this.speedLimit);
    if (next !== this.desired.speed) this.setValue('speed', next);
  }
  setValue(track, value, manual = true) {
    if (this.knobSetup && track === 'speed') return;
    if (!TRACKS.includes(track)) throw Error('Unknown control.');
    if (!this.connected || this.stopping) return;
    if (!manual && this.playing && this.transport?.suspended && this.quickSetSpeed === null) return;
    value = track === 'speed' ? Math.round(clamp(Number(value), 0, this.speedLimit)) : !!value;
    if (track === 'speed' && !Number.isFinite(value)) return;
    if (manual) {
      if (this.transport?.starting) this.transport.stopped();
      this.resetControl(track);
      if (track === 'speed') { if (this.quickSetSpeed !== null) { this.lastTick = this.now(); this.transport?.quickEnd(); } this.quickSetSpeed = null; this.quickSetSlot = null; this.speedBlend = null; }
      for (const hold of this.valveHolds) { delete hold.tracks[track]; if (!Object.keys(hold.tracks).length) this.valveHolds.delete(hold); }
      this.valveHold = this.valveHolds.values().next().value ?? null;
      this.owners[track] = 'manual';
      if (track === 'speed' && this.builtin !== null) { this.builtin = null; this.onLog('Manual speed replaces the built-in script with constant-speed mode.'); }
    }
    if (track === 'speed' && (value > 0 || this.playing)) this.armTimer();
    this.recordRequest(track, value);
    this.desired[track] = value;
    if (this.lastSent[track] !== value) {
      this.lastSent[track] = value;
      const generation = this.generation;
      const timed = this.playing && isExperimental(this.pattern) && this.owners[track] === 'pattern' && this.quickSetSpeed === null;
      const revision = this.controlRevision[track];
      const intended = this.now(), position = this.position, budget = (this.timingPlan?.tolerance || 1000) + (intended - (this.startedAt ?? -Infinity) < this.queue.interval * 3 ? this.queue.interval * 2 : 0);
      const key = timed && track !== 'speed' ? `${track}:${intended}:${value}` : track;
      const automated = this.playing && this.owners[track] === 'pattern';
      const source = automated ? (isSequence(this.pattern) ? 'Sequence' : isExperimental(this.pattern) ? 'Experiment' : 'Script')
        : track === 'speed' && this.quickSetSpeed !== null ? 'Quick set' : 'Manual';
      const request = this.history.request(track, value, source, automated ? position : null, intended);
      const valveRequest = this.beginValveRequest(track, value);
      void this.queue.enqueue(key, async () => {
        if (generation !== this.generation) return { skipped: true };
        if (revision !== this.controlRevision[track]) return { skipped: true };
        if (timed && (!this.playing || this.owners[track] !== 'pattern' || this.quickSetSpeed !== null)) return { skipped: true };
        const dispatch = this.now();
        if (timed && dispatch - intended > budget) { this.onLog('Experimental timing interrupted: command dispatch exceeded the accepted budget. Restart after adjusting timing.', 'error'); void this.stop(false); return { skipped: true }; }
        request.sent(dispatch);
        const wallStart = performance.now();
        const state = track === 'speed' ? await this.device.speed(value) : await this.device.valve(track, value);
        this.lastCommandLatency = performance.now() - wallStart;
        if (timed) { this.commandMetrics.push({ track, value, position, intended, dispatch, response: this.now(), queueDelay: dispatch - intended, roundTrip: this.lastCommandLatency }); if (this.commandMetrics.length > 200) this.commandMetrics.shift(); }
        if (generation === this.generation) this.acceptState(state);
        request.reply(state, this.lastCommandLatency);
        return state;
      }).then(result => { if (result?.skipped) request.skipped(); }, request.failed)
        .finally(() => this.endValveRequest(track, valveRequest));
    }
    this.notify();
  }
  recordRequest(track, value) {
    if (this.recording) {
      const points = this.recording.tracks[track];
      const total = TRACKS.reduce((n, t) => n + this.recording.tracks[t].length, 0);
      if (points.length >= 9999 || total >= 14999) { this.finishRecording(); this.onLog('Recording reached its point limit.', 'error'); }
      else recordPoint(points, Math.min(3_600_000, this.now() - this.recording.start), value);
    }
  }
  returnToPattern(track) {
    if (!this.playing) return;
    this.resetControl(track);
    if (track === 'speed') { if (this.quickSetSpeed !== null) { this.lastTick = this.now(); this.transport?.quickEnd(); } this.quickSetSpeed = null; this.quickSetSlot = null; this.speedBlend = null; }
    for (const hold of this.valveHolds) { delete hold.tracks[track]; if (!Object.keys(hold.tracks).length) this.valveHolds.delete(hold); }
    this.valveHold = this.valveHolds.values().next().value ?? null;
    if (track === 'speed') this.blendSpeed(this.desired.speed);
    this.owners[track] = 'pattern'; this.setValue(track, track === 'speed' ? this.automatedSpeed() : playableValueAt(this.pattern, track, this.position, this.sequenceBaseline), false); this.notify();
  }
  selectQuickSet(slot, value) {
    if (![1, 2].includes(slot)) throw Error('Choose Quick set 1 or 2.');
    if (!this.connected || this.stopping || !this.playing) return;
    if (this.quickSetSpeed !== null && this.quickSetSlot === slot) { this.returnToPattern('speed'); return; }
    if (!Number.isInteger(value) || value < 0 || value > 100) throw Error('Quick set speed must be a whole percentage from 0 to 100.');
    const activate = this.quickSetSpeed === null;
    this.quickSetSlot = slot; this.updateQuickSet(value, activate);
    if (this.quickSetSpeed === null) this.quickSetSlot = null;
  }
  toggleQuickSet(value) {
    if (!this.connected || this.stopping || !this.playing) return;
    if (this.quickSetSpeed !== null) { this.returnToPattern('speed'); return; }
    this.updateQuickSet(value, true);
  }
  updateQuickSet(value, activate = false) {
    if (!Number.isInteger(value) || value < 0 || value > 100) throw Error('Quick set speed must be a whole percentage from 0 to 100.');
    if (!this.connected || this.stopping || !this.playing || (!activate && this.quickSetSpeed === null)) return;
    activate = activate && this.quickSetSpeed === null;
    if (activate) this.quickSetSlot ??= 1;
    if (activate) { this.tick(this.now()); if (!this.playing || this.stopping) return; }
    if (activate) for (const track of TRACKS) this.resetControl(track);
    this.speedBlend = null; this.quickSetSpeed = value; this.owners.speed = 'manual';
    if (activate) this.transport?.quickStart();
    if (activate) for (const track of ['plus','minus']) this.setValue(track, this.desired[track], false);
    this.setValue('speed', value, false);
  }
  beginValveHold(open, tracks = ['plus', 'minus']) {
    if (!tracks.length || tracks.some(track => !['plus', 'minus'].includes(track))) throw Error('Choose a valve to hold.');
    if (!this.connected || this.stopping) return null;
    if ([...this.valveHolds].some(hold => hold.open !== !!open && tracks.some(track => Object.hasOwn(hold.tracks, track)))) return null;
    const hold = { open: !!open, tracks: Object.fromEntries(tracks.map(track => [track, [...this.valveHolds].find(h => h.tracks[track])?.tracks[track] ?? { owner: this.owners[track], value: this.desired[track] }])) };
    this.valveHolds.add(hold); this.valveHold = this.valveHolds.values().next().value;
    for (const track of tracks) {
      this.resetControl(track);
      this.owners[track] = 'manual'; this.setValue(track, !!open, false);
    }
    return hold;
  }
  endValveHold(hold) {
    if (!hold || !this.valveHolds.has(hold)) return;
    this.valveHolds.delete(hold); this.valveHold = this.valveHolds.values().next().value ?? null;
    if (!this.connected || this.stopping) return;
    for (const [track, previous] of Object.entries(hold.tracks)) {
      if ([...this.valveHolds].some(h => h.tracks[track])) continue;
      this.resetControl(track);
      const owner = previous.owner === 'pattern' && this.playing ? 'pattern' : 'manual';
      this.owners[track] = owner;
      this.setValue(track, owner === 'pattern' ? playableValueAt(this.pattern, track, this.position, this.sequenceBaseline) : previous.value, false);
    }
    this.notify();
  }
  async playBuiltin(index, approve = () => false) {
    if (this.speedLimit < 100 && approve(this.speedLimit) !== true) return;
    if (this.knobSetup) throw Error('Finish knob setup first.');
    this.transport?.stopped();
    if (!this.connected || this.stopping) throw Error('Connect and wait for pending Stop before playing a script.');
    this.valveHolds.clear(); this.valveHold = null; this.quickSetSpeed = null; this.quickSetSlot = null; this.speedBlend = null;
    this.playing = false; this.lastTick = null; this.finishRecording(); this.queue.clear(); this.lastSent = {}; this.generation++;
    this.clearValveRequests();
    this.owners = { speed: 'manual', plus: 'manual', minus: 'manual' }; this.builtin = index; this.armTimer();
    try {
      await this.queue.enqueue('script', async () => {
        const state = await this.device.script(index); this.acceptState(state);
        this.desired = { speed: state.targetSpeed, plus: !!state.strokePlusValve, minus: !!state.strokeMinusValve }; this.notify();
      });
      this.onLog(`Built-in script ${index + 1} started. The device closes both valves when selecting a script.`);
    } catch { /* Queue reports the error and halts playback. */ }
  }
  async stop(release = false, finalValves = {}) {
    this.deadline = null;
    this.transport?.stopped();
    this.valveHolds.clear(); this.valveHold = null; this.quickSetSpeed = null; this.quickSetSlot = null; this.speedBlend = null;
    if (this.stopping) {
      const operation = this.stopOperation;
      if (release && operation && !operation.release) {
        operation.release = true;
        for (const track of ['plus', 'minus']) {
          this.endValveRequest(track, operation.requests[track]);
          operation.requests[track] = this.beginValveRequest(track, true);
        }
        this.notify();
      }
      return operation?.done;
    }
    this.playing = false; this.builtin = null; this.lastTick = null; this.generation++; this.lastSent = {};
    for (const [track, value] of Object.entries(finalValves)) { this.recordRequest(track, value); this.desired[track] = value; }
    this.finishRecording(); this.owners = { speed: 'manual', plus: 'manual', minus: 'manual' }; this.desired.speed = 0;
    this.clearValveRequests();
    const valveTargets = release ? { plus: true, minus: true } : finalValves;
    const requests = Object.fromEntries(Object.entries(valveTargets).map(([track, value]) => [track, this.beginValveRequest(track, value)]));
    let complete;
    const operation = this.stopOperation = { release, requests, done: new Promise(resolve => { complete = resolve; }) };
    this.stopping = true; this.notify();
    try {
      if (!this.device) return;
      // Serialized after any in-flight request. Do not retry motion automatically.
      const state = await this.queue.enqueue('STOP', async () => {
        let current = await this.device.stop(); this.acceptState(current);
        for (const [track, value] of Object.entries(finalValves)) {
          if (operation.release) break;
          if (current[track === 'plus' ? 'strokePlusValve' : 'strokeMinusValve'] !== value) { current = await this.device.valve(track, value); this.acceptState(current); }
          if (!operation.release) this.endValveRequest(track, requests[track]);
        }
        if (operation.release) {
          current = await this.device.valve('plus', true); this.acceptState(current); this.endValveRequest('plus', requests.plus);
          current = await this.device.valve('minus', true); this.acceptState(current); this.endValveRequest('minus', requests.minus);
        }
        return current;
      }, true);
      if (!state?.skipped) {
        this.desired = { speed: 0, plus: !!state.strokePlusValve, minus: !!state.strokeMinusValve };
        this.onLog(operation.release ? 'Motor stop and both valve-open commands acknowledged. Physical vacuum release is unverified.' : Object.keys(finalValves).length ? 'Motor stop and final script valve state acknowledged.' : 'Motor stop acknowledged; valves unchanged.');
      }
    } catch { /* Keep unknown/offline status on failure. */ }
    finally { for (const [track, request] of Object.entries(requests)) this.endValveRequest(track, request); this.stopping = false; this.stopOperation = null; complete(); this.notify(); }
  }
  beginRecording() {
    if (!this.connected || this.stopping) throw Error('Connect before recording.');
    if (this.recording) return;
    this.recorded = null;
    this.recording = { start: this.now(), tracks: Object.fromEntries(TRACKS.map(t => [t, [{ at: 0, value: this.desired[t] }]])) };
    this.onLog('Recording manual control intent into a new take.'); this.notify();
  }
  finishRecording() {
    if (!this.recording) return null;
    const duration = clamp(Math.round(this.now() - this.recording.start), 250, 3_600_000);
    this.recorded = validatePattern({ version: 1, id: uid(), name: 'Recorded take', duration, interpolation: 'step', tracks: this.recording.tracks });
    this.recording = null; this.onLog('Recording ready. Open the take in the editor to keep it.'); this.notify(); return this.recorded;
  }
}
