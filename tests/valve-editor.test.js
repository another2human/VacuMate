import test from 'node:test';
import assert from 'node:assert/strict';
import { generatePattern, valueAt, validatePattern } from '../src/patterns.js';
import { editValveEvent, insertValveKeyframe, valveClickTime, valveTimes } from '../src/valve-editor.js';

const pattern = () => generatePattern({ type: 'ramp', duration: 12000, period: 12000 });

test('adding a combined valve keyframe preserves existing states and event timing', () => {
  const p = validatePattern({ ...pattern(), tracks: { ...pattern().tracks, minus: [{ at: 0, value: true }, { at: 4200, value: false }, { at: 8000, value: true }] } });
  const before = JSON.stringify(p), next = insertValveKeyframe(p, ['plus', 'minus'], 3000);
  assert.deepEqual(valveTimes(next, ['plus', 'minus']), [0, 3000, 4200, 6000, 8000]);
  for (const track of ['plus', 'minus']) {
    assert.ok(next.tracks[track].some(point => point.at === 3000));
    for (const at of [0, 2999, 3000, 4200, 5999, 6000, 8000, 11999]) assert.equal(valueAt(next, track, at), valueAt(p, track, at));
  }
  assert.deepEqual(next.tracks.speed, p.tracks.speed);
  assert.equal(JSON.stringify(p), before);
});

test('adding in a separate lane changes only that valve track', () => {
  const p = pattern(), next = insertValveKeyframe(p, ['plus'], 2500);
  assert.equal(next.tracks.plus.find(point => point.at === 2500).value, valueAt(p, 'plus', 2500));
  assert.deepEqual(next.tracks.minus, p.tracks.minus);
  assert.deepEqual(next.tracks.speed, p.tracks.speed);
  assert.equal(next.tracks.plus.length, p.tracks.plus.length + 1);
});

test('existing times are reused and invalid times cannot create valve events', () => {
  const p = pattern();
  assert.deepEqual(insertValveKeyframe(p, ['plus', 'minus'], 6000), p);
  for (const at of [-1, 12000, Infinity, NaN]) assert.throws(() => insertValveKeyframe(p, ['plus'], at), /inside the script/);
});

test('pointer timing follows zoom and pan and snaps to the speed graph time grid', () => {
  assert.equal(valveClickTime(120000, { start: 30000, span: 20000 }, .5), 40000);
  assert.equal(valveClickTime(12000, { start: 5000, span: 4000 }, .333), 6350);
  assert.equal(valveClickTime(12000, { start: 0, span: 12000 }, 0), 0);
  assert.equal(valveClickTime(12000, { start: 0, span: 12000 }, 1), 11950);
  assert.throws(() => valveClickTime(12000, { start: 0, span: 0 }, .5), /Invalid/);
});

test('combined section edits and splits preserve explicit terminal valve restores', () => {
 const p=pattern();p.tracks.plus.push({at:p.duration,value:true});p.tracks.minus.push({at:p.duration,value:false});
 const split=insertValveKeyframe(p,['plus','minus'],3000);
 const changed=editValveEvent(split,['plus','minus'],3000,3500,{plus:false,minus:true});
 for(const t of ['plus','minus']) assert.deepEqual(changed.tracks[t].at(-1),p.tracks[t].at(-1));
});
