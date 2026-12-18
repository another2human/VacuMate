// One in-flight command. Stop cancels queued work and runs immediately afterwards.
// It cannot undo a request already received by the remote service.
export class CommandQueue {
  constructor({ interval = 500, onError = () => {} } = {}) {
    this.interval = interval; this.onError = onError; this.pending = []; this.busy = false; this.lastStart = -Infinity; this.timer = null; this.closed = false;
  }
  enqueue(key, run, priority = false) {
    if (this.closed && !priority) return Promise.resolve({ skipped: true });
    if (priority) this.clear();
    return new Promise((resolve, reject) => {
      const old = this.pending.findIndex(x => x.key === key);
      if (old >= 0) this.pending.splice(old, 1)[0].resolve({ skipped: true });
      this.pending.push({ key, run, resolve, reject, priority });
      this.drain();
    });
  }
  clear(preservePriority = false) {
    clearTimeout(this.timer); this.timer = null;
    const keep = [];
    for (const item of this.pending.splice(0)) {
      if (preservePriority && item.priority) keep.push(item); else item.resolve({ skipped: true });
    }
    this.pending = keep;
  }
  halt() { this.closed = true; this.clear(true); }
  resume() { this.closed = false; }
  drain() {
    if (this.busy || !this.pending.length) return;
    clearTimeout(this.timer);
    const wait = this.pending[0].priority ? 0 : Math.max(0, this.interval - (performance.now() - this.lastStart));
    if (wait > 0) { this.timer = setTimeout(() => this.drain(), wait); return; }
    const item = this.pending.shift(); this.busy = true; this.lastStart = performance.now();
    Promise.resolve().then(item.run).then(item.resolve).catch(error => {
      this.halt(); this.onError(error); item.reject(error);
    }).finally(() => { this.busy = false; this.drain(); });
  }
}
