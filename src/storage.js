import { validSignals } from './fast-turns.js';
import { ANALOG_ACTIONS, INPUT_TABS, STEP_ACTIONS, validStep } from './inputs.js';
import { clone, validatePattern } from './patterns.js';
const LIBRARY_KEY = 'vacuglide-studio.library.v1';
const SETTINGS_KEY = 'vacuglide-studio.settings.v1';
export function readLibrary(storage = localStorage) {
  const raw = storage.getItem(LIBRARY_KEY);
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length > 100) throw Error('Saved library is invalid. Existing storage has been left unchanged.');
  return parsed.map(validatePattern);
}
export function writeLibrary(patterns, storage = localStorage) {
  if (patterns.length > 100) throw Error('Library limit: 100 patterns. Export a backup before removing any.');
  const valid = patterns.map(validatePattern);
  storage.setItem(LIBRARY_KEY, JSON.stringify(valid));
  return clone(valid);
}
function limits(data) {
  const integer = (n, min, max, fallback) => Number.isInteger(n) && n >= min && n <= max ? n : fallback;
  return { speedLimit: integer(data.speedLimit, 1, 100, 100), sessionMinutes: integer(data.sessionMinutes, 0, 1440, 0) };
}
function normalizeSettings(data = {}) {
  const percent = (n, fallback) => Number.isInteger(n) && n >= 0 && n <= 100 ? n : fallback;
  return {
    ...limits(data),
    quickSetSpeed: percent(data.quickSetSpeed, 11),
    quickSetSpeed2: percent(data.quickSetSpeed2, 25),
    showTooltips: data.showTooltips !== false,
    mappings: Array.isArray(data.mappings) ? data.mappings.filter(validMapping).slice(0, 100) : [],
    commandInterval: Number.isFinite(data.commandInterval) ? Math.min(2000, Math.max(100, data.commandInterval)) : 500
  };
}
export function readSettings(storage = localStorage) {
  try { return normalizeSettings(JSON.parse(storage.getItem(SETTINGS_KEY)) ?? {}); }
  catch { return normalizeSettings(); }
}
export function writeSettings(settings, storage = localStorage) {
  storage.setItem(SETTINGS_KEY, JSON.stringify(normalizeSettings(settings)));
}
export function validMapping(m) {
  if (m?.range && (m.encoder || !Object.hasOwn(ANALOG_ACTIONS, m.action) ||
      !Number.isFinite(m.range.low) || !Number.isFinite(m.range.high) ||
      m.range.low < 0 || m.range.high > 1 || m.range.high - m.range.low < .1)) return false;
  if (m?.encoder && (m.type !== 'midi' || m.action !== 'speed' || !m.control?.startsWith?.('cc:') ||
      !validStep(m.step) || m.step < 1 || !validSignals(m.encoder))) return false;
  if (Object.hasOwn(STEP_ACTIONS, m?.action) && m.step !== undefined && !validStep(m.step)) return false;
  const bounds = ANALOG_ACTIONS[m?.action] || { min: 0, max: 100 };
  if (m?.tabs !== undefined && m.tabs !== 'all' && (!Array.isArray(m.tabs) || !m.tabs.length || new Set(m.tabs).size !== m.tabs.length || !m.tabs.every(t => Object.hasOwn(INPUT_TABS, t)))) return false;
  if (m?.action === 'levelOffset' && m.type === 'keyboard') return false;
  return m && ['midi', 'keyboard', 'gamepad'].includes(m.type) && typeof m.action === 'string' && typeof m.control === 'string' && m.control.length < 200 && typeof m.device === 'string' && m.device.length < 300 && typeof m.label === 'string' && m.label.length < 400 && Number.isFinite(m.min) && Number.isFinite(m.max) && m.min >= bounds.min && m.max <= bounds.max && m.min <= m.max && Number.isFinite(m.deadzone) && m.deadzone >= 0 && m.deadzone <= 0.4 && typeof m.invert === 'boolean';
}

// Apply only this tab's changes under an origin-wide lock.
export function mergeLibrary(base, next, current, openId) {
  const before = new Map(base.map(p => [p.id, p]));
  const updated = new Map(next.map(p => [p.id, p]));
  const merged = new Map(current.map(p => [p.id, p]));
  if (before.size !== base.length || updated.size !== next.length || merged.size !== current.length) {
    throw Error('Duplicate script IDs found. Export the library before making changes.');
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const id of new Set([...before.keys(), ...updated.keys(), openId])) {
    const changed = !same(before.get(id), updated.get(id));
    if (!changed && id !== openId) continue;
    if (!same(before.get(id), merged.get(id)) && !same(updated.get(id), merged.get(id))) {
      throw Error('Another tab changed this script. Export your draft before reloading. Nothing was overwritten.');
    }
    if (changed) {
      if (updated.has(id)) merged.set(id, updated.get(id));
      else merged.delete(id);
    }
  }
  return [...merged.values()];
}
export function lockLibrary(save) {
  if (!navigator.locks) throw Error('Saving requires a browser with Web Locks on localhost or HTTPS. Export your draft instead.');
  return navigator.locks.request(LIBRARY_KEY, save);
}
