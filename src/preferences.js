import { sharedScript, backup, restore } from './recovery.js';
import { lockLibrary, readLibrary, writeSettings } from './storage.js';

export function installPreferences({ $, bind, engine, isLearning, getSettings, getLibrary,
  getPattern, download, toast, onSettings, onRestore, render }) {
  function applyLimits() {
    engine.speedLimit = getSettings().speedLimit;
    engine.sessionMinutes = getSettings().sessionMinutes;
    $('speed-limit').value = getSettings().speedLimit;
    $('session-minutes').value = getSettings().sessionMinutes;
  }
  applyLimits();
  function requireIdle() {
    if (engine.playing || engine.recording || engine.stopping || engine.desired.speed || engine.builtin !== null ||
        engine.transport?.starting || engine.queue.busy || engine.queue.pending.length || engine.deadline !== null ||
        isLearning()) throw Error('Finish setup and press Stop before changing these settings.');
  }
  bind('save-limits', 'click', () => {
    requireIdle();
    const speedLimit = $('speed-limit').valueAsNumber, sessionMinutes = $('session-minutes').valueAsNumber;
    if (!Number.isInteger(speedLimit) || speedLimit < 1 || speedLimit > 100 ||
        !Number.isInteger(sessionMinutes) || sessionMinutes < 0 || sessionMinutes > 1440) throw Error('Use whole percentages from 1 to 100 and minutes from 0 to 1440.');
    const next = { ...getSettings(), speedLimit, sessionMinutes };
    writeSettings(next); onSettings(next); applyLimits(); render(); toast('Motor limits saved.');
  });
  bind('backup', 'click', () => download('vacumate-backup.json', backup()));
  bind('share-script', 'click', () => download('shared-script.json', sharedScript(getPattern())));
  bind('restore', 'click', () => $('restore-file').click());
  bind('restore-file', 'change', async () => {
    const file = $('restore-file').files[0]; $('restore-file').value = '';
    if (!file) return;
    if (file.size > 50000000) throw Error('Backup exceeds 50 MB.');
    const data = JSON.parse(await file.text());
    requireIdle();
    if (!confirm('Merge saved scripts and sequences and replace controller settings, speed limits and preferences? Only restore a trusted backup.')) return;
    const result = await lockLibrary(() => {
      requireIdle();
      if (JSON.stringify(readLibrary()) !== JSON.stringify(getLibrary())) throw Error('Library changed in another tab. Export your work and reload first.');
      return restore(data);
    });
    onRestore(result);
    applyLimits(); render();
    toast('Backup restored. Reload to refresh tooltip preferences.');
  });
  return requireIdle;
}
