import test from 'node:test';
import assert from 'node:assert/strict';
import { createSequence, patternClip, validateSequence, clipRanges, sequenceValueAt, parseSequences } from '../src/sequences.js';
import { generatePattern, clone, valueAt } from '../src/patterns.js';

const script=()=>generatePattern({type:'ramp',duration:12000,period:12000});
test('position pins preserve starts, create gaps and reject overruns',()=>{
  const s=createSequence(script());s.clips.push({...patternClip(script()),pinnedStart:30000});
  const valid=validateSequence(s), ranges=clipRanges(valid);
  assert.equal(valid.duration,42000);assert.equal(ranges[1].start,30000);assert.equal(ranges[1].gapStart,12000);
  assert.equal(sequenceValueAt(valid,'speed',20000),0);
  assert.equal(sequenceValueAt(valid,'plus',20000),valueAt(valid.clips[0].pattern,'plus',12000));
  s.clips[0].duration=31000;assert.throws(()=>validateSequence(s),/overlap/);assert.equal(valid.clips[0].duration,12000);
});
test('smooth joins consume gap space and cannot overrun pinned starts',()=>{
  const s=createSequence(script());s.clips.push({...patternClip(script()),pinnedStart:15000,transition:{duration:2000}});
  const valid=validateSequence(s), range=clipRanges(valid)[1];assert.equal(range.transitionStart,13000);assert.equal(range.gapEnd,13000);
  assert.equal(sequenceValueAt(valid,'speed',12900),0);assert.equal(sequenceValueAt(valid,'speed',13000),0);
  s.clips[1].transition.duration=4000;assert.throws(()=>validateSequence(s),/overlap/);
});
test('Stretch maps speed and valve time once, Repeat preserves source timing',()=>{
  const p=script();p.tracks.plus=[{at:0,value:false},{at:4000,value:true},{at:9000,value:false}];
  const s=createSequence(p);s.clips[0].duration=24000;
  const repeated=validateSequence(s);assert.equal(sequenceValueAt(repeated,'plus',5000),true);assert.equal(sequenceValueAt(repeated,'plus',10000),false);
  s.clips[0].mode='stretch';const stretched=validateSequence(s);
  assert.equal(sequenceValueAt(stretched,'plus',7999),false);assert.equal(sequenceValueAt(stretched,'plus',8000),true);assert.equal(sequenceValueAt(stretched,'plus',18000),false);
  assert.equal(sequenceValueAt(stretched,'speed',6000),valueAt(p,'speed',3000));
  assert.equal(sequenceValueAt(stretched,'speed',24000),valueAt(p,'speed',12000));
});
test('pins and fit modes survive self-contained round trip; old files remain Repeat',()=>{
  const s=createSequence(script());Object.assign(s.clips[0],{pinTime:true,pinnedStart:5000,mode:'stretch'});
  const valid=validateSequence(s),copy=parseSequences(JSON.stringify(valid))[0];
  assert.equal(copy.clips[0].pinTime,true);assert.equal(copy.clips[0].pinnedStart,5000);assert.equal(copy.clips[0].mode,'stretch');
  assert.equal(sequenceValueAt(copy,'speed',2000),0);
  const old=clone(s);delete old.clips[0].pinTime;delete old.clips[0].pinnedStart;delete old.clips[0].mode;
  assert.equal(validateSequence(old).duration,12000);
});
