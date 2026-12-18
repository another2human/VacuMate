import { clamp } from './patterns.js';

export class ApiError extends Error {
  constructor(message, status = 0, retryAfter = 0) { super(message); this.status = status; this.retryAfter = retryAfter; }
}

const allowedClusters = new Set(['us-east-1', 'us-east-2', 'us-west-1', 'us-west-2', 'ca-central-1', 'ap-southeast-2', 'eu-west-2', 'eu-central-1'].map(x => `${x}.autoblowapi.com`));
export class LiveDevice {
  constructor(token, { fetchFn = globalThis.fetch, onMetric = () => {} } = {}) {
    // Native browser fetch requires its Window/Worker receiver. Calling an
    // unbound fetch as this.fetchFn() instead supplies the LiveDevice instance
    // and fails with "Illegal invocation" before making a network request.
    this.token = token; this.fetchFn = fetchFn.bind(globalThis); this.onMetric = onMetric; this.base = null; this.kind = 'live';
  }
  async request(path, method = 'GET', body, base = this.base) {
    if (!base) throw new ApiError('Connect to your device first.');
    if (!this.token || !/^[\x21-\x7e]+$/.test(this.token) || /["']/.test(this.token)) throw new ApiError('Enter the device token without spaces, line breaks, or quotation marks.');
    const start = performance.now();
    const headers = { 'x-device-token': this.token };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let response;
    try {
      response = await this.fetchFn(`${base}/vacuglide/${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(8000), cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    } catch (error) {
      const elapsed = Math.round(performance.now() - start);
      const timeout = error.name === 'TimeoutError' || error.name === 'AbortError';
      this.onMetric({ path, elapsed, status: 0, failure: timeout ? 'timeout' : 'browser-network' });
      throw new ApiError(`${timeout ? 'Request timed out' : 'Browser request failed'} during ${path === 'connected' ? 'device discovery' : path} at ${new URL(base).hostname}. ${timeout ? 'Check internet access and try again.' : 'Check network access or browser restrictions.'} Device state is unknown.`);
    }
    const elapsed = Math.round(performance.now() - start);
    this.onMetric({ path, elapsed, status: response.status });
    if (!response.ok) {
      const hint = response.status === 429 ? 'Rate limit reached. Playback halted; wait before reconnecting.' : response.status === 502 ? 'Device is offline. Reconnect, then press Play yourself.' : response.status === 401 || response.status === 403 ? 'Device token was rejected.' : response.status === 400 && path === 'connected' ? 'Device discovery was rejected (HTTP 400). Check that you entered the device token itself, not a URL or another account credential.' : `API request failed during ${path} (HTTP ${response.status}). Device state is unknown.`;
      const raw = response.headers.get('Retry-After');
      const retryAfter = raw ? Math.max(0, Number.isFinite(Number(raw)) ? Number(raw) * 1000 : Date.parse(raw) - Date.now()) : 5000;
      throw new ApiError(hint, response.status, retryAfter);
    }
    try { return await response.json(); } catch { throw new ApiError('The API returned an unreadable response. Device state is unknown.'); }
  }
  async connect() {
    const result = await this.request('connected', 'GET', undefined, 'https://latency.autoblowapi.com');
    if (!result.connected) throw new ApiError('Device is offline. Enable online mode and reconnect.', 502);
    if (result.deviceType && result.deviceType !== 'vacuglide') throw new ApiError('This token belongs to a different device type.');
    if (!allowedClusters.has(result.cluster)) throw new ApiError('The API returned an unsupported cluster. Update the app before using it.');
    this.base = `https://${result.cluster}`;
    const state = await this.state();
    return state;
  }
  state() { return this.request('state'); }
  speed(value) {
    if (!Number.isFinite(value) || value < 0 || value > 100) throw new ApiError('Speed must be between 0 and 100.');
    return this.request('target-speed', 'PUT', { targetSpeed: Math.round(value) });
  }
  valve(track, open) {
    if (!['plus', 'minus'].includes(track) || typeof open !== 'boolean') throw new ApiError('Invalid valve command.');
    return this.request(`valve/stroke-${track}`, 'PUT', { valveState: open });
  }
  script(index) {
    if (!Number.isInteger(index) || index < 0 || index > 29) throw new ApiError('Script index must be 0–29.');
    return this.request('local-script', 'PUT', { localScriptIndex: index });
  }
  stop() { return this.request('target-speed/stop', 'PUT'); }
  forget() { this.token = ''; this.base = null; }
}

export class SimulatedDevice {
  constructor({ delay = 40 } = {}) {
    this.kind = 'simulator'; this.delay = delay; this.online = true;
    this.data = { operationalMode: 'TARGET_SPEED_PAUSED', targetSpeed: 0, strokePlusValve: false, strokeMinusValve: false, localScript: 0 };
  }
  async response() {
    await new Promise(resolve => setTimeout(resolve, this.delay));
    if (!this.online) throw new ApiError('Simulated device disconnected.', 502);
    return { ...this.data };
  }
  connect() { this.online = true; return this.response(); }
  state() { return this.response(); }
  speed(value) { this.data.targetSpeed = clamp(Math.round(value), 0, 100); this.data.operationalMode = 'TARGET_SPEED_PLAYING'; return this.response(); }
  valve(track, value) { this.data[track === 'plus' ? 'strokePlusValve' : 'strokeMinusValve'] = value; return this.response(); }
  script(index) { Object.assign(this.data, { localScript: index, targetSpeed: 35, strokePlusValve: false, strokeMinusValve: false, operationalMode: 'LOCAL_SCRIPT_PLAYING' }); return this.response(); }
  stop() { this.data.targetSpeed = 0; this.data.operationalMode = 'TARGET_SPEED_PAUSED'; return this.response(); }
  forget() {}
}
