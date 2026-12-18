// Persist recipe controls, never generated output or live motor/valve state.
const KEY = 'vacumate.generator-settings.v1';
export function installGeneratorPreferences(root, { storage = localStorage, onRestore = () => {}, onError = () => {} } = {}) {
  const controls = [...root.querySelectorAll('input, select')].filter(el => el.id.startsWith('gen-') || el.dataset.extraState);
  const keyOf = el => el.id || `extra-state:${el.dataset.extraState}`;
  const valid = (el, value) => {
    if (el.type === 'checkbox') return typeof value === 'boolean';
    if (typeof value !== 'string' || value.length > 200) return false;
    if (el.tagName === 'SELECT') return [...el.options].some(option => option.value === value);
    if (el.type === 'number' || el.type === 'range') return value.trim() !== '' && Number.isFinite(Number(value)) && (el.min === '' || Number(value) >= Number(el.min)) && (el.max === '' || Number(value) <= Number(el.max));
    return true;
  };
  let saved = {}, warned = false;
  const warn = () => { if (!warned) { warned = true; onError(Error('Could not save generator preferences. Existing settings were left intact.')); } };
  try {
    const raw = storage.getItem(KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data.version !== 1 || !data.fields || typeof data.fields !== 'object' || Array.isArray(data.fields)) throw Error();
      for (const el of controls) {
        const value = data.fields[keyOf(el)];
        if (valid(el, value)) { saved[keyOf(el)] = value; if (el.type === 'checkbox') el.checked = value; else el.value = value; }
      }
      onRestore();
    }
  } catch { onError(Error('Could not read generator preferences. Defaults are shown; existing storage was preserved.')); }
  const save = () => {
    for (const el of controls) { const value = el.type === 'checkbox' ? el.checked : el.value; if (valid(el, value)) saved[keyOf(el)] = value; }
    try { storage.setItem(KEY, JSON.stringify({ version: 1, fields: saved })); } catch { warn(); }
  };
  for (const event of ['input', 'change', 'pointerup', 'click']) root.addEventListener(event, save);
  return { save };
}
