import test from 'node:test';
import assert from 'node:assert/strict';
import { ScriptTimeline, timeWindow } from '../src/script-timeline.js';

// Small event surfaces exercise the gesture lifecycle without a browser or device.
function eventSurface() {
  const handlers = new Map(), classes = new Set(), captures = new Set();
  return {
    classes, captures, classList: { add: value => classes.add(value), remove: value => classes.delete(value) },
    closest: () => ({}),
    addEventListener(name, handler) { if (!handlers.has(name)) handlers.set(name, []); handlers.get(name).push(handler); },
    setPointerCapture(id) { captures.add(id); }, hasPointerCapture: id => captures.has(id), releasePointerCapture: id => captures.delete(id),
    emit(name, properties = {}) {
      const event = { button: 1, buttons: 4, pointerId: 7, clientX: 500, target: this, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...properties };
      for (const handler of handlers.get(name) || []) handler(event);
      return event;
    },
  };
}
function harness(run) {
  const priorWindow = globalThis.window, priorDocument = globalThis.document;
  const surface = eventSurface(), windowEvents = eventSurface(), documentEvents = eventSurface();
  globalThis.window = windowEvents; globalThis.document = documentEvents;
  const follow = { checked: true }, viewport = { start: 20000, span: 10000 };
  const state = { pattern: { duration: 60000 }, cursor: 12000, follow: true, locked: true,
    window: () => ({ ...viewport }), part: () => ({ getBoundingClientRect: () => ({ width: 1000 }) }), field: () => follow,
    view(start, span) { Object.assign(viewport, timeWindow(60000, start, span)); },
  };
  try { ScriptTimeline.prototype.bindMiddlePan.call(state, surface); run({ surface, state, follow, viewport, windowEvents, documentEvents }); }
  finally { if (priorWindow === undefined) delete globalThis.window; else globalThis.window = priorWindow; if (priorDocument === undefined) delete globalThis.document; else globalThis.document = priorDocument; }
}

test('middle drag pans while editing is locked, preserving cursor and script data', () => harness(({ surface, state, follow, viewport }) => {
  const before = JSON.stringify(state.pattern);
  assert.equal(surface.emit('pointerdown').prevented, true);
  assert.equal(surface.captures.has(7), true); assert.equal(surface.classes.has('is-panning'), true);
  surface.emit('pointermove', { clientX: 300 });
  assert.deepEqual(viewport, { start: 22000, span: 10000 });
  assert.equal(state.follow, false); assert.equal(follow.checked, false);
  assert.equal(state.cursor, 12000); assert.equal(JSON.stringify(state.pattern), before);
  surface.emit('pointerup');
  assert.equal(surface.captures.size, 0); assert.equal(surface.classes.size, 0);
}));
test('left clicks and middle clicks on controls do not start a pan', () => harness(({ surface, follow, viewport }) => {
  assert.equal(surface.emit('pointerdown', { button: 0 }).prevented, undefined);
  assert.equal(surface.emit('pointerdown', { target: { closest: () => null } }).prevented, undefined);
  surface.emit('pointermove', { clientX: 300 });
  assert.deepEqual(viewport, { start: 20000, span: 10000 }); assert.equal(follow.checked, true);
}));
test('secondary button presses during panning cannot begin an edit or release the pan early', () => harness(({ surface, viewport }) => {
  surface.emit('pointerdown');
  assert.equal(surface.emit('pointerdown', { button: 0 }).stopped, true);
  surface.emit('pointerup', { button: 0 });
  surface.emit('pointermove', { clientX: 300 });
  assert.equal(viewport.start, 22000); assert.equal(surface.captures.has(7), true);
  surface.emit('pointerup'); assert.equal(surface.captures.size, 0);
}));
test('blur, cancellation, capture loss, hiding, Escape, and a missed release clean up the gesture', () => {
  for (const exit of ['blur', 'pointercancel', 'lostpointercapture', 'hidden', 'Escape', 'missed']) harness(({ surface, windowEvents, documentEvents, viewport }) => {
    surface.emit('pointerdown');
    if (exit === 'blur') windowEvents.emit('blur');
    else if (exit === 'hidden') { documentEvents.hidden = true; documentEvents.emit('visibilitychange'); }
    else if (exit === 'Escape') surface.emit('keydown', { key: 'Escape' });
    else if (exit === 'missed') surface.emit('pointermove', { buttons: 0 });
    else surface.emit(exit);
    assert.equal(surface.captures.size, 0, exit); assert.equal(surface.classes.size, 0, exit);
    surface.emit('pointermove', { clientX: 100 }); assert.equal(viewport.start, 20000, exit);
  });
});
test('middle auxiliary clicks on the timeline are consumed but field pasting is left alone', () => harness(({ surface }) => {
  assert.equal(surface.emit('auxclick').prevented, true);
  assert.equal(surface.emit('auxclick', { target: { closest: () => null } }).prevented, undefined);
}));
