import test from 'node:test';
import assert from 'node:assert/strict';
import { FastTurns, validSignals } from '../src/fast-turns.js';
import { knobDirection, knobSpeed } from '../src/inputs.js';
import { readSettings, writeSettings } from '../src/storage.js';

const base = { up:1, down:127 };
test('fast turns require repeated, distinct values and do not infer direction from magnitude', () => {
  const capture = new FastTurns(base);
  for (const n of [1,1,2,2,3,4,4,64,64,0,0]) capture.record(n);
  assert.equal(capture.advance(),null);
  for (const n of [127,126,126,125,4]) capture.record(n);
  const encoder = capture.advance();
  assert.deepEqual(encoder,{...base,fastUp:[2],fastDown:[126]});
  assert.equal(knobDirection(encoder,4),0);
  assert.equal(knobDirection(encoder,126),-1);
  assert.equal(knobDirection(encoder,2),1);
  assert.equal(knobSpeed({min:0,max:50,step:3},0,knobDirection(encoder,2)),3);
  assert.equal(knobSpeed({min:0,max:50,step:3},0,knobDirection(encoder,126)),null);
});
test('wrong direction, missing base clicks and ambiguous capture cannot replace a binding', () => {
  const capture = new FastTurns(base);
  assert.throws(()=>capture.advance(),/slow click/);
  capture.record(1); capture.record(127);
  assert.throws(()=>capture.advance(),/Both directions/);
  const same = new FastTurns(base);
  same.record(1); same.advance(); same.record(127);
  assert.throws(()=>same.advance(),/No distinct/);
  assert.deepEqual(base,{up:1,down:127});
});
test('old and extended settings round trip and invalid codes are rejected', () => {
  const store = {getItem:()=>store.value,setItem:(key,value)=>{store.value=value;}};
  for (const encoder of [base,{...base,fastUp:[2,3],fastDown:[126]}]) {
    const mapping = {type:'midi',action:'speed',device:'test',control:'cc:1:4',label:'knob',
      min:0,max:90,step:2,deadzone:.08,invert:false,encoder};
    writeSettings({mappings:[mapping]},store);
    assert.deepEqual(readSettings(store).mappings,[mapping]);
  }
  for (const fastUp of [null, '2',[1],[127],[128],[64],[0],[-1],[2,2],[2.5],[126]]) {
    assert.equal(validSignals({...base,fastUp,fastDown:[126]}),false);
  }
  assert.equal(validSignals({up:0,down:64}),true);
});
