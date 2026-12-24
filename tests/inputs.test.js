import test from 'node:test';
import assert from 'node:assert/strict';
import { InputManager, midiMessage, normalizeAxis } from '../src/inputs.js';
function manager(mappings) {
  const events = []; const input = Object.create(InputManager.prototype);
  Object.assign(input, { mappings, last: new Map(), learning: null, onAction: (...args) => events.push(args), onStatus() {}, onLearn(mapping) { events.push(['learn', mapping]); } });
  return { input, events };
}
const mapping = { type: 'midi', device: 'knobs', control: 'cc:1:10', action: 'speed', min: 20, max: 80, invert: false, deadzone: 0.08, mode: 'toggle' };
test('MIDI handles channels, note-off, and ignores system messages', () => {
  assert.equal(midiMessage([0xb1, 10, 127]).control, 'cc:2:10');
  assert.equal(midiMessage([0x90, 60, 0]).value, 0); assert.equal(midiMessage([0x80, 60, 70]).value, 0);
  assert.equal(midiMessage([0x90, 60, 1]).value, 1);
  assert.equal(midiMessage([0xf8]), null); assert.equal(midiMessage([0xe0, 0, 80]), null);
});
test('mapped speed range and inversion are applied', () => {
  const { input, events } = manager([mapping]);
  input.receive({ ...mapping, value: 1 }); assert.deepEqual(events.pop(), ['speed', 80]);
  input.mappings[0] = { ...mapping, invert: true }; input.receive({ ...mapping, value: 1 }); assert.deepEqual(events.pop(), ['speed', 20]);
});
test('button toggles trigger only on a rising edge; hold mode includes release', () => {
  const m = { ...mapping, action: 'plus' }; const { input, events } = manager([m]);
  for (const value of [1, 1, 0, 1]) input.receive({ ...m, value }); assert.equal(events.length, 2);
  input.mappings = [{ ...m, mode: 'hold' }]; input.last.clear(); events.length = 0;
  for (const value of [1, 1, 0]) input.receive({ ...m, value }); assert.deepEqual(events, [['plus', true, 'midi:knobs:cc:1:10'], ['plus', false, 'midi:knobs:cc:1:10']]);
});
test('dedicated valve-open actions always hold and release for keyboard, MIDI and gamepad', () => {
  for (const type of ['keyboard', 'midi', 'gamepad']) for (const action of ['holdMinusOpen', 'holdPlusOpen']) {
    const m = { ...mapping, type, action, mode: 'toggle' };
    const { input, events } = manager([m]);
    for (const value of [1, 1, 0, 0]) input.receive({ ...m, value });
    assert.deepEqual(events, [[action, true, `${type}:knobs:cc:1:10`], [action, false, `${type}:knobs:cc:1:10`]]);
    input.receive({ ...m, value: 1 }); input.releaseHeld();
    assert.equal(events.at(-1)[1], false);
    assert.equal(input.holds.size, 0);
  }
});
test('global valve-open shortcuts work in every workspace and scoped holds release on departure', () => {
  const m = { ...mapping, action: 'holdPlusOpen' };
  const { input, events } = manager([m]);
  for (const tab of ['live', 'scripts', 'sequencer', 'experimental', 'settings', 'diagnostics']) {
    input.setContext(tab);
    input.receive({ ...m, value: 1 }); input.receive({ ...m, value: 0 });
    assert.deepEqual(events.at(-2).slice(0, 2), ['holdPlusOpen', true]);
    assert.deepEqual(events.at(-1).slice(0, 2), ['holdPlusOpen', false]);
  }
  input.mappings = [{ ...m, tabs: ['scripts'] }]; input.setContext('scripts');
  input.receive({ ...m, value: 1 }); input.setContext('live');
  assert.deepEqual(events.at(-1).slice(0, 2), ['holdPlusOpen', false]);
});
test('learn captures input without executing assigned actions', () => {
  const { input, events } = manager([mapping]); input.learning = { type: 'midi', action: 'speed' };
  input.receive({ ...mapping, value: 0.9, analog: true }); assert.equal(events[0][0], 'learn'); assert.equal(events.length, 1); assert.equal(input.learning, null);
});
test('gamepad axis dead zone removes center noise', () => {
  assert.equal(normalizeAxis(0.03), 0); assert.equal(normalizeAxis(-0.04), 0); assert.equal(normalizeAxis(1), 1); assert.equal(normalizeAxis(-1), -1);
});
test('slow gamepad movements accumulate instead of being lost below the per-poll threshold', () => {
  const { input, events } = manager([{ ...mapping, type: 'gamepad', device: 'pad', control: 'axis:0' }]);
  input.padValues = new Map(); const pad = { index: 0, id: 'pad' };
  for (const value of [0, 0.004, 0.008, 0.012]) input.gamepadValue(pad, 'axis:0', value, true, 'Axis 1');
  assert.equal(events.length, 1);
});
test('typing in text fields does not activate a keyboard shortcut', () => {
  const { input, events } = manager([{ ...mapping, type: 'keyboard', device: '*', control: 'KeyK', action: 'speedUp' }]);
  input.keyboard({ repeat: false, code: 'KeyK', type: 'keydown', target: { closest: () => ({}) }, preventDefault() { throw Error('should not prevent typing'); } });
  assert.equal(events.length, 0);
});

test('captured button release is consumed before live inputs resume', () => {
  const m = { ...mapping, control: 'note:1:60', action: 'plus', mode: 'hold' };
  const { input, events } = manager([m]); input.learning = { type: 'midi', action: 'plus' }; input.onLearningEnd = reason => events.push(['end', reason]);
  input.receive({ ...m, value: 1, analog: false }); input.resolveLearn();
  input.receive({ ...m, value: 1 }); assert.equal(events.length, 1);
  input.receive({ ...m, value: 0 }); assert.deepEqual(events.at(-1), ['end', 'complete']); assert.equal(input.gate, null);
  input.receive({ ...m, value: 1 }); assert.equal(events.at(-1)[0], 'plus');
});
test('conflict resolution keeps actions suspended even after release', () => {
  const { input, events } = manager([mapping]); input.learning = { type: 'keyboard', action: 'play' };
  input.receive({ type: 'keyboard', device: '*', control: 'KeyP', value: 1 });
  input.receive({ type: 'keyboard', device: '*', control: 'KeyP', value: 0 });
  input.receive({ ...mapping, value: 1 }); assert.equal(events.length, 1); assert.ok(input.gate);
  input.resolveLearn(); assert.equal(input.gate, null);
});
test('MIDI learning waits for idle and never replays the captured value', async () => {
  const { input, events } = manager([mapping]); input.learning = { type: 'midi', action: 'speed' }; input.onLearningEnd = reason => events.push(['end', reason]);
  input.receive({ ...mapping, analog: true, value: .4 }); input.resolveLearn();
  input.receive({ ...mapping, value: .8 }); assert.equal(events.length, 1);
  await new Promise(resolve => setTimeout(resolve, 520)); assert.equal(input.gate, null); assert.equal(events.length, 2);
  input.receive({ ...mapping, value: .9 }); assert.deepEqual(events.at(-1), ['speed', 74]);
});
test('Escape cancels learning instead of capturing or executing its legacy binding', () => {
  const { input, events } = manager([]); input.learning = { type: 'keyboard', action: 'play' }; input.onLearningEnd = reason => events.push(['end', reason]);
  input.keyboard({ code: 'Escape', key: 'Escape', type: 'keydown', preventDefault() {} });
  assert.equal(input.learning, null); assert.deepEqual(events, [['end', 'cancelled']]);
});
test('cleanup releases each physical hold, and keyup still works after focus enters a field', () => {
  const m = { ...mapping, type: 'keyboard', device: '*', control: 'KeyK', action: 'plus', mode: 'hold' };
  const { input, events } = manager([m]);
  input.receive({ ...m, value: 1 });
  input.keyboard({ code: 'KeyK', key: 'k', ctrlKey: true, type: 'keyup', target: { closest: () => ({}) }, preventDefault() {} });
  assert.equal(events.at(-1)[1], false);
  input.receive({ ...m, value: 1 }); input.releaseHeld(); assert.equal(events.at(-1)[1], false); assert.equal(input.holds.size, 0);
});

test('analog level offset spans the signed range and supports inversion', () => {
  const m = { ...mapping, action: 'levelOffset', min: -50, max: 50 };
  const { input, events } = manager([m]);
  for (const value of [0, .5, 1]) input.receive({ ...m, value, analog: true });
  assert.deepEqual(events, [['levelOffset', -50], ['levelOffset', 0], ['levelOffset', 50]]);
  input.mappings[0] = { ...m, min: -20, max: 30, invert: true };
  input.receive({ ...m, value: 1, analog: true }); assert.deepEqual(events.at(-1), ['levelOffset', -20]);
});
test('a centered gamepad axis gives neutral level offset, including its dead zone', () => {
  const m = { ...mapping, type: 'gamepad', control: 'axis:0', action: 'levelOffset', min: -50, max: 50 };
  const { input, events } = manager([m]);
  for (const value of [-1, -.03, 0, .04, 1]) input.receive({ ...m, value, analog: true });
  assert.deepEqual(events.map(e => e[1]), [-50, 0, 0, 0, 50]);
});
test('level offset learning rejects a digital gesture and remains ready to learn analog input', () => {
  const { input, events } = manager([]); const status = [];
  input.onStatus = (...args) => status.push(args); input.learning = { type: 'midi', action: 'levelOffset', min: -50, max: 50 };
  input.receive({ type: 'midi', device: 'keys', control: 'note:1:10', value: 1, analog: false });
  assert.equal(events.length, 0); assert.ok(input.learning); assert.match(status[0][1], /analog/);
  input.receive({ type: 'midi', device: 'keys', control: 'cc:1:10', value: .4, analog: true });
  assert.equal(events[0][0], 'learn'); assert.equal(events[0][1].action, 'levelOffset'); input.cancelLearn(true);
});

test('tab scopes reuse one control and Move preserves nonoverlapping assignments', async () => {
  const { assignBinding, bindingConflicts, bindingTabs } = await import('../src/inputs.js');
  const live = { ...mapping, tabs: ['live'] }, offset = { ...mapping, action: 'levelOffset', min: -50, max: 50, tabs: ['scripts'] };
  assert.equal(bindingConflicts([live], offset).length, 0);
  assert.equal(assignBinding([live], offset).length, 2);
  const moved = assignBinding([mapping], offset);
  assert.ok(bindingTabs(moved[0]).includes('live')); assert.ok(bindingTabs(moved[0]).includes('settings'));
  assert.ok(!bindingTabs(moved[0]).includes('scripts'));
  const { input, events } = manager([live, offset]);
  input.receive({ ...mapping, value: 1 }); assert.equal(events.at(-1)[0], 'speed');
  input.setContext('scripts'); input.receive({ ...mapping, value: .5 }); assert.equal(events.at(-1)[0], 'levelOffset');
  input.setContext('settings'); const length = events.length; input.receive({ ...mapping, value: 1 }); assert.equal(events.length, length);
});
test('pickup waits for crossing, retains active bindings and rearms a changed source', () => {
  const m = { ...mapping, action: 'levelOffset', min: -50, max: 50, tabs: ['scripts', 'sequencer'] };
  const { input, events } = manager([m]); input.getValue = () => 10;
  input.setContext('scripts');
  input.receive({ ...m, value: 0 }); input.receive({ ...m, value: .4 }); assert.equal(events.length, 0);
  input.receive({ ...m, value: .7 }); assert.deepEqual(events.at(-1), ['levelOffset', 20]);
  input.setContext('sequencer'); input.receive({ ...m, value: .8 }); assert.deepEqual(events.at(-1), ['levelOffset', 30]);
  input.rearm('levelOffset'); input.receive({ ...m, value: 1 }); assert.equal(events.length, 2);
  input.receive({ ...m, value: .6 }); assert.deepEqual(events.at(-1), ['levelOffset', 10]);
});
test('pickup applies inversion and range before comparing to target', () => {
  const m = { ...mapping, min: 20, max: 80, invert: true };
  const { input, events } = manager([m]); input.getValue = () => 50;
  input.receive({ ...m, value: 0 }); assert.equal(events.length, 0);
  input.receive({ ...m, value: 1 }); assert.deepEqual(events.at(-1), ['speed', 20]);
});
test('tab switch releases inactive holds once and requires fresh press', () => {
  const a = { ...mapping, action: 'plus', mode: 'hold', tabs: ['live'] };
  const b = { ...a, action: 'minus', tabs: ['scripts'] };
  const { input, events } = manager([a, b]);
  input.receive({ ...a, value: 1 }); input.setContext('scripts');
  assert.deepEqual(events.map(e => e.slice(0, 2)), [['plus', true], ['plus', false]]);
  input.receive({ ...a, value: 1 }); assert.equal(events.length, 2);
  input.receive({ ...a, value: 0 }); input.receive({ ...a, value: 1 }); assert.equal(events.at(-1)[0], 'minus');
});
test('a held global binding stays held across tabs', () => {
  const m = { ...mapping, action: 'plus', mode: 'hold' }; const { input, events } = manager([m]);
  input.receive({ ...m, value: 1 }); input.setContext('scripts'); input.receive({ ...m, value: 1 }); assert.equal(events.length, 1);
  input.receive({ ...m, value: 0 }); assert.equal(events.at(-1)[1], false);
});
test('press begun without an active binding does not trigger on entering its tab', () => {
  const m = { ...mapping, action: 'play', tabs: ['scripts'] }; const { input, events } = manager([m]);
  input.receive({ ...m, value: 1 }); input.setContext('scripts'); input.receive({ ...m, value: 1 }); assert.equal(events.length, 0);
  input.receive({ ...m, value: 0 }); input.receive({ ...m, value: 1 }); assert.deepEqual(events, [['play']]);
});
test('inactive keyboard mapping leaves normal keydown behavior alone', () => {
  const { input } = manager([{ ...mapping, type: 'keyboard', device: '*', control: 'KeyP', action: 'play', tabs: ['scripts'] }]);
  input.keyboard({ code: 'KeyP', key: 'p', type: 'keydown', target: {}, preventDefault() { throw Error('inactive shortcut intercepted'); } });
});
test('release while inactive clears suppression, including inverted buttons', () => {
  for (const invert of [false, true]) {
    const m = { ...mapping, action: 'play', tabs: ['scripts'], invert };
    const { input, events } = manager([m]); const down = invert ? 0 : 1, up = invert ? 1 : 0;
    input.receive({ ...m, value: down }); input.setContext('scripts'); input.setContext('live');
    input.receive({ ...m, value: up }); input.setContext('scripts'); input.receive({ ...m, value: down });
    assert.deepEqual(events, [['play']]);
  }
});
test('mapping edits suspend actions while preserving learning and require release afterward', () => {
  const m = { ...mapping, action: 'play' }; const { input, events } = manager([m]);
  input.suspended = true; input.receive({ ...m, value: 1 }); assert.equal(events.length, 0);
  input.setMappings([{ ...m }]); input.suspended = false; input.receive({ ...m, value: 1 }); assert.equal(events.length, 0);
  input.receive({ ...m, value: 0 }); input.receive({ ...m, value: 1 }); assert.deepEqual(events, [['play']]);
});

test('speed and level shift steps use configurable signed values on each new press', () => {
  for (const [action, step] of [['speedUp', 12], ['speedDown', -3], ['levelOffsetUp', 7], ['levelOffsetDown', -2]]) {
    const m = { ...mapping, type: 'keyboard', control: 'KeyJ', device: '*', action, step, tabs: ['scripts'] };
    const { input, events } = manager([m]); input.setContext('scripts');
    for (const value of [1, 1, 0, 1]) input.receive({ ...m, value });
    assert.deepEqual(events, [[action, step], [action, step]]);
    input.setContext('live'); input.receive({ ...m, value: 0 }); input.receive({ ...m, value: 1 }); assert.equal(events.length, 2);
  }
});
test('legacy speed steps retain five-point increments and step outputs clamp at their own bounds', async () => {
  const { steppedValue, STEP_ACTIONS } = await import('../src/inputs.js');
  for (const [action, step] of Object.entries(STEP_ACTIONS)) {
    const m = { ...mapping, action }; const { input, events } = manager([m]);
    input.receive({ ...m, value: 1 }); assert.deepEqual(events, [[action, step]]);
  }
  assert.equal(steppedValue('speedUp', 98, 5), 100);
  assert.equal(steppedValue('speedDown', 2, -5), 0);
  assert.equal(steppedValue('levelOffsetUp', 49, 5), 50);
  assert.equal(steppedValue('levelOffsetDown', -49, -5), -50);
  assert.equal(steppedValue('levelOffsetUp', 0, -7), -7);
});
test('digital MIDI and gamepad controls can step level shift without analog pickup', () => {
  for (const type of ['midi', 'gamepad']) {
    const m = { ...mapping, type, action: 'levelOffsetUp', step: 9 };
    const { input, events } = manager([m]); input.getValue = () => -20;
    input.receive({ ...m, value: 1 }); assert.deepEqual(events, [['levelOffsetUp', 9]]);
  }
});
test('Quick set bindings latch on fresh presses and keep the existing tab scope rules',()=>{
 for(const action of ['quickSet1','quickSet2']){
  const m={...mapping,action,tabs:['scripts']};const {input,events}=manager([m]);input.setContext('scripts');
  for(const value of [1,1,0])input.receive({...m,value});assert.deepEqual(events,[[action]]);
  input.setContext('live');input.receive({...m,value:1});assert.equal(events.length,1);
 }
});
test('endless knob learns both directions silently and resumes by one step', () => {
  const {input, events} = manager([]);
  input.learning = {...mapping, encoder:{}, step:2, min:0};
  const turn = raw => input.receive({...mapping, analog:true, value:raw/127});
  [1,1,127,127].forEach(turn);
  const learned = events.shift()[1];
  assert.deepEqual(learned.encoder,{up:1,down:127});
  clearTimeout(input.captureTimer);
  input.gate = null;
  input.mappings = [learned];
  input.getValue = () => 0;
  input.speedBlocked = () => true;
  turn(1);
  input.speedBlocked = () => false;
  turn(127); turn(1);
  learned.min = 12; turn(1);
  input.getValue = () => 79; turn(1);
  assert.deepEqual(events,[['speed',2],['speed',12],['speed',80]]);
});
test('range calibration observes input without dispatch, then scales to output bounds', () => {
  const {input,events} = manager([mapping]);
  input.learning = {...mapping,calibrate:true,low:1,high:0};
  for (const value of [.2,.8]) input.receive({...mapping,value});
  assert.equal(events.length,0);
  const {low,high} = input.learning;
  input.learning = null;
  input.mappings = [{...mapping,range:{low,high}}];
  for (const value of [.2,.5,.8]) input.receive({...mapping,value});
  assert.deepEqual(events,[['speed',20],['speed',50],['speed',80]]);
});
test('after Stop a fader must reach minimum before it can raise speed', () => {
  for (const type of ['midi','gamepad']) {
    const m = {...mapping,type};
    const {input,events} = manager([m]);
    let speed = 80;
    input.getValue = () => speed;
    input.receive({...m,value:1});
    speed = 0;
    input.rearm('speed');
    input.receive({...m,value:.99});
    input.receive({...m,value:0});
    assert.equal(events.length,1);
    input.receive({...m,value:.1});
    assert.deepEqual(events.at(-1),['speed',26]);
  }
});
