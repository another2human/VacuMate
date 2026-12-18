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
export function readSettings(storage = localStorage) {
  const defaults = { mappings: [], commandInterval: 500, quickSetSpeed: 11, quickSetSpeed2: 25, showTooltips: true };
  try {
    const data = JSON.parse(storage.getItem(SETTINGS_KEY) || 'null');
    if (!data) return defaults;
    return { quickSetSpeed2: Number.isInteger(data.quickSetSpeed2) && data.quickSetSpeed2 >= 0 && data.quickSetSpeed2 <= 100 ? data.quickSetSpeed2 : 25, showTooltips: data.showTooltips !== false, quickSetSpeed: Number.isInteger(data.quickSetSpeed) && data.quickSetSpeed >= 0 && data.quickSetSpeed <= 100 ? data.quickSetSpeed : 11, mappings: Array.isArray(data.mappings) ? data.mappings.filter(validMapping).slice(0, 100) : [], commandInterval: Number.isFinite(data.commandInterval) ? Math.min(2000, Math.max(100, data.commandInterval)) : 500 };
  } catch { return defaults; }
}
export function validMapping(m) {
  if (Object.hasOwn(STEP_ACTIONS, m?.action) && m.step !== undefined && !validStep(m.step)) return false;
  const bounds = ANALOG_ACTIONS[m?.action] || { min: 0, max: 100 };
  if (m?.tabs !== undefined && m.tabs !== 'all' && (!Array.isArray(m.tabs) || !m.tabs.length || new Set(m.tabs).size !== m.tabs.length || !m.tabs.every(t => Object.hasOwn(INPUT_TABS, t)))) return false;
  if (m?.action === 'levelOffset' && m.type === 'keyboard') return false;
  return m && ['midi', 'keyboard', 'gamepad'].includes(m.type) && typeof m.action === 'string' && typeof m.control === 'string' && m.control.length < 200 && typeof m.device === 'string' && m.device.length < 300 && typeof m.label === 'string' && m.label.length < 400 && Number.isFinite(m.min) && Number.isFinite(m.max) && m.min >= bounds.min && m.max <= bounds.max && m.min <= m.max && Number.isFinite(m.deadzone) && m.deadzone >= 0 && m.deadzone <= 0.4 && typeof m.invert === 'boolean';
}
export function writeSettings(settings, storage = localStorage) {
  storage.setItem(SETTINGS_KEY, JSON.stringify({ quickSetSpeed2: Number.isInteger(settings.quickSetSpeed2) && settings.quickSetSpeed2 >= 0 && settings.quickSetSpeed2 <= 100 ? settings.quickSetSpeed2 : 25, showTooltips: settings.showTooltips !== false, mappings: settings.mappings.filter(validMapping), commandInterval: settings.commandInterval, quickSetSpeed: Number.isInteger(settings.quickSetSpeed) && settings.quickSetSpeed >= 0 && settings.quickSetSpeed <= 100 ? settings.quickSetSpeed : 11 }));
}
