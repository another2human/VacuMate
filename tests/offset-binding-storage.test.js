import test from 'node:test';
import assert from 'node:assert/strict';
import { readSettings, writeSettings, validMapping } from '../src/storage.js';
const mapping = { type: 'midi', device: 'fader', control: 'cc:1:7', label: 'Offset fader', action: 'levelOffset', min: -50, max: 50, deadzone: .08, invert: false, mode: 'toggle' };
test('signed offset bindings survive settings persistence without widening motor speed bounds', () => {
  let raw; const storage = { getItem: () => raw, setItem: (key, value) => { raw = value; } };
  writeSettings({ mappings: [mapping], commandInterval: 500, quickSetSpeed: 11 }, storage);
  assert.deepEqual(readSettings(storage).mappings, [mapping]);
  for (const m of [{ ...mapping, min: -51 }, { ...mapping, max: 51 }, { ...mapping, type: 'keyboard' }, { ...mapping, action: 'speed' }]) assert.equal(validMapping(m), false);
});
test('scopes persist and invalid scope data is rejected without changing legacy bindings', () => {
  let raw; const storage = { getItem: () => raw, setItem: (key, value) => { raw = value; } };
  const scoped = { ...mapping, tabs: ['scripts', 'experimental'] };
  writeSettings({ mappings: [mapping, scoped], commandInterval: 500 }, storage);
  assert.deepEqual(readSettings(storage).mappings, [mapping, scoped]);
  for (const tabs of [[], ['missing'], ['live', 'live'], null, {}, 'scripts']) assert.equal(validMapping({ ...mapping, tabs }), false);
});
test('signed per-binding steps survive saving; malformed steps cannot replace a binding', () => {
  let raw; const storage = { getItem: () => raw, setItem: (key, value) => { raw = value; } };
  for (const action of ['speedUp', 'speedDown', 'levelOffsetUp', 'levelOffsetDown']) {
    const m = { ...mapping, action, type: 'keyboard', min: 0, max: 100, step: -7, tabs: ['scripts'] };
    assert.equal(validMapping(m), true);
    writeSettings({ mappings: [m], commandInterval: 500 }, storage);
    assert.deepEqual(readSettings(storage).mappings, [m]);
    assert.equal(validMapping({ ...m, step: undefined }), true);
    for (const step of [0, -101, 101, 1.5, '5', null, NaN, Infinity]) assert.equal(validMapping({ ...m, step }), false);
  }
});
test('Quick set migration keeps the original value and independently saves the second preset',()=>{
 let raw=JSON.stringify({quickSetSpeed:17,mappings:[]});const storage={getItem:()=>raw,setItem:(key,value)=>{raw=value;}};
 const legacy=readSettings(storage);assert.equal(legacy.quickSetSpeed,17);assert.equal(legacy.quickSetSpeed2,25);
 writeSettings({...legacy,quickSetSpeed2:39},storage);assert.equal(readSettings(storage).quickSetSpeed,17);assert.equal(readSettings(storage).quickSetSpeed2,39);
 raw=JSON.stringify({quickSetSpeed2:101});assert.equal(readSettings(storage).quickSetSpeed2,25);
});
