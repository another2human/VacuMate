import test from 'node:test';
import assert from 'node:assert/strict';
import { EditGesture } from '../src/edit-gesture.js';
function surface() {
  const handlers = {}, captures = new Set();
  return {
    addEventListener(name, fn) { (handlers[name] ||= []).push(fn); },
    setPointerCapture(id) { captures.add(id); }, hasPointerCapture: id => captures.has(id), releasePointerCapture(id) { captures.delete(id); },
    emit(name, overrides = {}) { const event = { pointerId: 1, buttons: 1, preventDefault() {}, stopPropagation() {}, ...overrides }; for (const fn of handlers[name] || []) fn(event); return event; }
  };
}
function run(callback) {
  const previous = { window: globalThis.window, document: globalThis.document };
  const root = surface(), win = surface(), doc = surface(); globalThis.window = win; globalThis.document = doc;
  let starts = 0, ends = 0, moves = 0, errors = 0;
  const gesture = new EditGesture(root, { onStart: () => starts++, onEnd: () => ends++, onError: () => errors++ });
  try { callback({ root, win, doc, gesture, counts: () => ({ starts, ends, moves, errors }), begin: (move = () => moves++) => gesture.begin(root.emit('pointerdown'), move) }); }
  finally { for (const key of ['window', 'document']) { if (previous[key] === undefined) delete globalThis[key]; else globalThis[key] = previous[key]; } }
}
test('stable parent keeps receiving edits after disposable key redraws', () => run(({ root, begin, counts }) => {
  begin(); assert.equal(root.hasPointerCapture(1), true);
  root.emit('pointermove'); root.emit('pointermove'); root.emit('pointermove', { pointerId: 2 });
  root.emit('pointerup'); root.emit('pointermove');
  assert.deepEqual(counts(), { starts: 1, ends: 1, moves: 2, errors: 0 }); assert.equal(root.hasPointerCapture(1), false);
}));
test('cancellation and late events never resume an old gesture', () => {
  for (const exit of ['pointercancel', 'lostpointercapture', 'blur', 'hidden', 'missed-release', 'explicit']) run(({ root, win, doc, gesture, begin, counts }) => {
    begin();
    if (exit === 'blur') win.emit('blur');
    else if (exit === 'hidden') { doc.hidden = true; doc.emit('visibilitychange'); }
    else if (exit === 'missed-release') root.emit('pointermove', { buttons: 0 });
    else if (exit === 'explicit') gesture.finish();
    else root.emit(exit);
    root.emit('pointermove'); root.emit('pointerup'); gesture.finish();
    assert.deepEqual(counts(), { starts: 1, ends: 1, moves: 0, errors: 0 });
  });
});
test('invalid move reports failure and ends the gesture at the last accepted edit', () => run(({ root, begin, counts }) => {
  begin(() => { throw Error('Invalid candidate'); }); root.emit('pointermove'); root.emit('pointermove');
  assert.deepEqual(counts(), { starts: 1, ends: 1, moves: 0, errors: 1 });
}));
