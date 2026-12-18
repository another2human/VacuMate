import { clone } from './patterns.js';

export const CALIBRATION_LIMIT = 1_000_000;

export function validateCalibrationProfiles(value) {
  if (!Array.isArray(value) || value.length > 100) throw Error('Use up to 100 profiles.');
  const ids = new Set();
  return value.map(profile => {
    if (!profile || typeof profile.id !== 'string' || !profile.id || profile.id.length > 100 || ids.has(profile.id) || typeof profile.name !== 'string' || !profile.name.trim() || profile.name.length > 100 || !Array.isArray(profile.samples) || profile.samples.length > 100) throw Error('Invalid calibration profile.');
    ids.add(profile.id);
    for (const sample of profile.samples) {
      if (!sample || !Number.isFinite(sample.speed) || sample.speed < 0 || sample.speed > 100 || !Number.isFinite(sample.cpm) || sample.cpm <= 0) throw Error('Invalid calibration sample.');
    }
    return clone(profile);
  });
}

export function serializeCalibrationProfiles(profiles) {
  const text = JSON.stringify({ version: 1, profiles: validateCalibrationProfiles(profiles) }, null, 2);
  if (new Blob([text]).size > CALIBRATION_LIMIT) throw Error('Calibration library exceeds the 1 MB export/import limit.');
  return text;
}

export function parseCalibrationProfiles(text) {
  if (new Blob([text]).size > CALIBRATION_LIMIT) throw Error('Profile import limit: 1 MB.');
  const data = JSON.parse(text);
  if (data?.version !== 1) throw Error('Unsupported profile library.');
  return validateCalibrationProfiles(data.profiles);
}
