import { ApiError } from './api.js';

export class LocalSession {
  constructor({ onDisconnect = () => {} } = {}) {
    this.onDisconnect = onDisconnect; this.pending = new Map(); this.serial = 0;
  }
  async open() {
    if (this.ws?.readyState === 1 && this.ready) return;
    if (this.opening) return this.opening;
    this.opening = this.establish().finally(() => { this.opening = null; });
    return this.opening;
  }
  async establish() {
    try {
      const response = await fetch('/__vacumate/session', { cache: 'no-store', signal: AbortSignal.timeout(3000) });
      const info = await response.json();
      if (this.leaving || !response.ok || info.protocol !== 1 || typeof info.key !== 'string') throw Error();
      await new Promise((resolve, reject) => {
        const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/__vacumate/socket`);
        this.ws = ws; this.ready = false;
        const timer = setTimeout(() => { ws.close(); reject(Error()); }, 3000);
        ws.onopen = () => ws.send(JSON.stringify({ key: info.key }));
        ws.onmessage = event => {
          let msg; try { msg = JSON.parse(event.data); } catch { ws.close(); reject(Error()); return; }
          if (msg.type === 'ready' && msg.protocol === 1) { clearTimeout(timer); this.ready = true; resolve(); return; }
          const waiter = this.pending.get(msg.id);
          if (!waiter) return;
          this.pending.delete(msg.id); clearTimeout(waiter.timer);
          if (msg.error) waiter.reject(new ApiError(msg.error, msg.status, msg.retryAfter)); else waiter.resolve(msg.result);
        };
        ws.onerror = () => reject(Error());
        ws.onclose = () => {
          clearTimeout(timer); reject(Error());
          if (this.ws !== ws) return;
          const wasReady = this.ready; this.ready = false;
          const error = new ApiError('VacuMate server connection closed. Relaunch if needed, reconnect, then press Play yourself.');
          for (const waiter of this.pending.values()) { clearTimeout(waiter.timer); waiter.reject(error); }
          this.pending.clear(); if (wasReady) this.onDisconnect(error);
          if (!this.leaving) setTimeout(() => this.open().catch(() => {}), 250);
        };
      });
    } catch { throw new ApiError('Local control gateway unavailable. Start the latest VacuMate launcher, then reconnect.'); }
  }
  async call(method, ...args) {
    await this.open();
    return new Promise((resolve, reject) => {
      const id = ++this.serial;
      const timer = setTimeout(() => { this.pending.delete(id); this.ws.close(); reject(new ApiError('Local command timed out. Reconnect before restarting.')); }, 20000);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, args }));
    });
  }
  close() { this.leaving = true; this.ws?.close(); }
}

export class LocalDevice {
  constructor(token, session, { onMetric = () => {} } = {}) { this.token = token; this.session = session; this.kind = 'live'; this.onMetric = onMetric; }
  async request(method, ...args) {
    const start = performance.now();
    try { const result = await this.session.call(method, ...args); this.onMetric({ path: method, elapsed: Math.round(performance.now() - start), status: 200 }); return result; }
    catch (error) { this.onMetric({ path: method, elapsed: Math.round(performance.now() - start), status: error.status || 0 }); throw error; }
  }
  connect() { return this.request('connect', this.token); }
  state() { return this.request('state'); }
  speed(value) { return this.request('speed', value); }
  valve(track, open) { return this.request('valve', track, open); }
  script(index) { return this.request('script', index); }
  stop() { return this.request('stop'); }
  forget() { this.token = ''; void this.request('forget').catch(() => {}); }
}
