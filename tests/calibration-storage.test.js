import test from 'node:test';
import assert from 'node:assert/strict';
import { CALIBRATION_LIMIT, validateCalibrationProfiles, serializeCalibrationProfiles, parseCalibrationProfiles } from '../src/calibration-storage.js';
import { ExperimentalStudio } from '../src/experimental-studio.js';

const profile = (id = 'setup') => ({ id, name: 'Test setup Ä', samples: [{ speed: 20, cpm: 30, elapsed: 6000, cycles: 3, variation: 0, observedAt: '2026-12-11T12:00:00Z' }] });

test('exported calibration text round-trips complete observed profiles without sharing objects', () => {
  const original = [profile()], text = serializeCalibrationProfiles(original), restored = parseCalibrationProfiles(text);
  assert.deepEqual(restored, original);
  restored[0].samples[0].speed = 50;
  assert.equal(original[0].samples[0].speed, 20);
  assert.equal(JSON.parse(text).version, 1);
});

test('export limit measures the actual formatted file, including multibyte names', () => {
  const profiles = Array.from({ length: 100 }, (_, i) => ({ id: `setup-${i}`, name: 'Setup', samples: Array.from({ length: 100 }, () => ({ speed: 20, cpm: 30, variation: 0, cycles: 3, elapsed: 1000 })) }));
  assert.ok(new Blob([JSON.stringify({ version: 1, profiles })]).size < CALIBRATION_LIMIT);
  assert.ok(new Blob([JSON.stringify({ version: 1, profiles }, null, 2)]).size > CALIBRATION_LIMIT);
  assert.throws(() => serializeCalibrationProfiles(profiles), /1 MB/);
  const multibyte = JSON.stringify({ version: 1, profiles: [], padding: 'é'.repeat(500001) });
  assert.ok(multibyte.length < CALIBRATION_LIMIT);
  assert.throws(() => parseCalibrationProfiles(multibyte), /1 MB/);
});

test('profile validation rejects ambiguous identities and malformed observations', () => {
  for (const value of [null, [null], [profile(), profile()], [{ ...profile(), id: '' }], [{ ...profile(), samples: [null] }], [{ ...profile(), samples: [{ speed: 20, cpm: 0 }] }]]) {
    assert.throws(() => validateCalibrationProfiles(value));
  }
  assert.throws(() => parseCalibrationProfiles('{'));
  assert.throws(() => parseCalibrationProfiles('{"version":2,"profiles":[]}'), /Unsupported/);
});

test('quota failures leave both persisted and in-memory profile libraries unchanged', () => {
  const storage = globalThis.localStorage, studio = Object.create(ExperimentalStudio.prototype), old = [profile('old')];
  studio.profiles = old;
  globalThis.localStorage = { setItem() { throw Error('quota exceeded'); } };
  try {
    assert.throws(() => studio.persist([profile('new')]), /quota/);
    assert.equal(studio.profiles, old);
  } finally { if (storage === undefined) delete globalThis.localStorage; else globalThis.localStorage = storage; }
});

test('unreadable storage and invalid imports cannot replace saved profile data', () => {
  const storage = globalThis.localStorage, studio = Object.create(ExperimentalStudio.prototype); let writes = 0;
  globalThis.localStorage = { setItem() { writes++; } };
  studio.profiles = [profile('old')]; studio.storageError = true;
  try {
    assert.throws(() => studio.persist([profile('new')]), /could not be read/);
    studio.storageError = false;
    assert.throws(() => studio.persist([profile(), profile()]), /Invalid/);
    assert.equal(writes, 0); assert.equal(studio.profiles[0].id, 'old');
  } finally { if (storage === undefined) delete globalThis.localStorage; else globalThis.localStorage = storage; }
});

test('persisted profile libraries can be exported into an accepted import file', () => {
  const storage = globalThis.localStorage, studio = Object.create(ExperimentalStudio.prototype); let stored;
  globalThis.localStorage = { setItem(key, text) { stored = { key, text }; } };
  try {
    studio.persist([profile()]);
    assert.equal(stored.key, 'vacumate.calibration.v1');
    assert.deepEqual(parseCalibrationProfiles(serializeCalibrationProfiles(JSON.parse(stored.text))), studio.profiles);
  } finally { if (storage === undefined) delete globalThis.localStorage; else globalThis.localStorage = storage; }
});
