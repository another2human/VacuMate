import { uid, validatePattern } from './patterns.js';
import { readSettings, writeSettings, readLibrary, writeLibrary, validMapping } from './storage.js';
import { readSequences, writeSequences } from './sequences.js';

export function sharedScript(pattern) {
  const { duration, interpolation, tracks } = validatePattern(pattern);
  return validatePattern({ version: 1, id: uid(), name: 'Shared script', duration, interpolation, tracks });
}

export function backup(storage = localStorage) {
  return { kind: 'vacumate-backup', version: 1, patterns: readLibrary(storage),
    sequences: readSequences(storage), settings: readSettings(storage) };
}

// Stage all writes before touching the browser's saved data. Never read token storage.
export function restore(data, storage = localStorage) {
  if (data?.kind !== 'vacumate-backup' || data.version !== 1 ||
      !Array.isArray(data.patterns) || !Array.isArray(data.sequences) ||
      !Array.isArray(data.settings?.mappings) || data.settings.mappings.length > 100 ||
      !data.settings.mappings.every(validMapping)) throw Error('Invalid VacuMate backup.');
  const staged = new Map();
  const target = { setItem: (key, value) => staged.set(key, value), getItem: key => staged.get(key) };
  function append(existing, incoming) {
    const ids = new Map(existing.map(item => [item.id, item]));
    if (ids.size !== existing.length) throw Error('Duplicate library IDs. Export the current library before restoring.');
    for (const item of incoming) {
      if (JSON.stringify(ids.get(item.id)) === JSON.stringify(item)) continue;
      if (ids.has(item.id)) item.id = uid();
      ids.set(item.id, item);
    }
    return [...ids.values()];
  }
  writeLibrary(append(readLibrary(storage), data.patterns.map(validatePattern)), target);
  const sequences = writeSequences(data.sequences, target);
  writeSequences(append(readSequences(storage), sequences), target);
  writeSettings(data.settings, target);
  const settings = readSettings(target);
  writeSettings(settings, target);
  const previous = new Map();
  try {
    for (const [key, value] of staged) {
      const old = storage.getItem(key);
      storage.setItem(key, value);
      previous.set(key, old);
    }
  } catch (error) {
    for (const [key, value] of [...previous].reverse()) {
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, value);
    }
    throw error;
  }
  return backup(storage);
}

const prefix = 'vacumate.draft.';
export function installRecovery({ getDraft, open, onError }) {
  const key = prefix + uid();
  const select = document.getElementById('drafts');
  let last, failed = false;
  function refresh() {
    try {
      select.replaceChildren();
      for (const name of Object.keys(localStorage).filter(k => k.startsWith(prefix))) {
        const draft = JSON.parse(localStorage.getItem(name));
        select.add(new Option(draft.pattern.name + ' · ' + new Date(draft.at).toLocaleString(), name));
      }
      if (!select.length) select.add(new Option('No saved drafts', ''));
    } catch (error) { onError(error); }
  }
  function save() {
    try {
      const pattern = getDraft();
      const json = pattern && JSON.stringify(pattern);
      if (last === json) return;
      if (pattern) localStorage.setItem(key, JSON.stringify({ at: Date.now(), pattern }));
      else localStorage.removeItem(key);
      last = json;
      failed = false;
      refresh();
    } catch (error) {
      if (!failed) onError(Error('Could not save recovery draft. Export your work before leaving.'));
      failed = true;
    }
  }
  document.getElementById('recover').onclick = () => {
    if (!select.value) return;
    try {
      const { pattern } = JSON.parse(localStorage.getItem(select.value));
      open(validatePattern({ ...pattern, id: uid() }));
    } catch (error) { onError(error); }
  };
  document.getElementById('discard-draft').onclick = () => {
    if (select.value && confirm('Delete this recovery snapshot?')) {
      localStorage.removeItem(select.value);
      refresh();
    }
  };
  window.addEventListener('storage', e => { if (e.key?.startsWith(prefix)) refresh(); });
  window.addEventListener('pagehide', save);
  setInterval(save, 3000);
  refresh();
}
