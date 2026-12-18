import test from 'node:test';
import assert from 'node:assert/strict';
import { generatePattern, clone } from '../src/patterns.js';
import { validateSequence, patternClip, clipRanges, locateClip, sequenceValueAt, parseSequences } from '../src/sequences.js';
import { PlaybackEngine } from '../src/engine.js';
import { SimulatedDevice } from '../src/api.js';
import { SequenceStudio } from '../src/sequence-studio.js';
const source = (speed, plus = false, endPlus = plus) => ({ ...generatePattern({ duration: 2000, period: 2000 }), interpolation: 'step', tracks: { speed: [{ at: 0, value: speed }], plus: [{ at: 0, value: plus }, { at: 2000, value: endPlus }], minus: [{ at: 0, value: false }] } });
const sequence = clips => validateSequence({ kind: 'vacuglide-sequence', version: 1, name: 'Session', clips });
async function setup(s) { let time = 0; const engine = new PlaybackEngine({ now: () => time, interval: 0 }); await engine.attach(new SimulatedDevice({ delay: 0 })); engine.load(s); return { engine, advance: n => { time += n; engine.tick(); }, now: n => { time += n; } }; }
test('smooth joins add time and preserve complete clips, valves, and internal repeats', () => {
 const a = patternClip(source(80, true, false), 4000), b = { ...patternClip(source(20, true)), transition: { duration: 1000 } }, s = sequence([a,b]);
 assert.equal(s.duration, 7000); assert.equal(clipRanges(s)[1].start, 5000); assert.equal(locateClip(s,4500).transition,true);
 assert.equal(sequenceValueAt(s,'speed',2000),80); assert.equal(sequenceValueAt(s,'speed',4000),80); assert.equal(sequenceValueAt(s,'speed',4500),50); assert.equal(sequenceValueAt(s,'speed',5000),20);
 assert.equal(sequenceValueAt(s,'plus',4500),false); assert.equal(sequenceValueAt(s,'plus',5000),true);
 const [copy]=parseSequences(JSON.stringify(s)); assert.deepEqual(copy.clips,s.clips);
});
test('initial pauses retain captured live valves and terminal restoration carries through later pauses', async () => {
 const p=source(30,true,false), s=sequence([{type:'pause',duration:500},patternClip(p),{type:'pause',duration:1000}]);
 const {engine}=await setup(s); engine.setValue('plus',true); engine.start(); assert.equal(engine.desired.plus,true);
 assert.equal(sequenceValueAt(s,'plus',2600),false); await engine.stop();
});
test('live reorder keeps overall time, blends speed, and preserves control and recording state', async () => {
 const s=sequence([patternClip(source(20)),patternClip(source(80,true))]); const {engine,advance,now}=await setup(s);
 engine.start(2500); engine.setLevelOffset(5); advance(1000); engine.beginRecording(); const start=engine.recording.start;
 const hold=engine.beginValveHold(true,['minus']); engine.setValue('plus',false); const changed=clone(s); changed.clips.reverse();
 now(100); engine.updateSequence(changed); assert.equal(engine.position,3600); assert.equal(engine.levelOffset,5); assert.equal(engine.recording.start,start); assert.ok(engine.valveHolds.has(hold)); assert.equal(engine.desired.plus,false); assert.equal(engine.desired.speed,85);
 advance(200); assert.ok(engine.desired.speed<85 && engine.desired.speed>25); engine.endValveHold(hold); await engine.stop();
});
test('shortened timeline follows Loop including exact end, zero stays stopped, empty stops', async () => {
 const s=sequence([patternClip(source(70),6000)]); const {engine,advance}=await setup(s); engine.start(4000);
 const short=clone(s); short.clips[0].duration=2000; engine.updateSequence(short); assert.equal(engine.position,0); assert.equal(engine.playing,true);
 const zero=clone(short); zero.clips[0].pattern=source(0); engine.updateSequence(zero); assert.equal(engine.desired.speed,0);
 const empty={...zero,clips:[]}; engine.updateSequence(empty); assert.equal(engine.playing,false); assert.equal(engine.position,0); await engine.stop();
});
test('Loop off finishes before sending edited output and does not resume on Undo-like update', async () => {
 const s=sequence([patternClip(source(60),6000)]); const {engine}=await setup(s); engine.loop=false; engine.start(4000);
 const short=clone(s); short.clips[0].duration=1000; short.clips[0].pattern=source(99,true); engine.updateSequence(short);
 assert.equal(engine.playing,false); assert.equal(engine.desired.speed,0); assert.equal(engine.desired.plus,false); while (engine.stopping) await new Promise(resolve=>setTimeout(resolve,5));
 engine.updateSequence(s); assert.equal(engine.playing,false); assert.equal(engine.position,1000);
});
test('current transitions and resizing re-evaluate at the same timestamp; invalid edits are atomic', async () => {
 const a=patternClip(source(80)), b={...patternClip(source(20)),transition:{duration:2000}}, s=sequence([a,b]); const {engine}=await setup(s); engine.start(2500);
 const next=clone(s); next.clips[1].transition.duration=500; engine.updateSequence(next); assert.equal(engine.position,2500); assert.equal(locateClip(engine.pattern,2500).transition,false);
 const before=JSON.stringify(engine.pattern); assert.throws(()=>engine.updateSequence({...next,clips:[{type:'pause',duration:-10}]})); assert.equal(JSON.stringify(engine.pattern),before); await engine.stop();
});
test('Quick set remains exact through live edits and source mismatch is rejected', async () => {
 const s=sequence([patternClip(source(30),6000)]), {engine}=await setup(s); engine.start(); engine.toggleQuickSet(11);
 const next=clone(s); next.clips[0].pattern=source(90); engine.updateSequence(next); assert.equal(engine.desired.speed,11); assert.equal(engine.quickSetSpeed,11);
 assert.throws(()=>engine.updateSequence({...next,id:'different'})); await engine.stop();
});
test('sequence edit and Undo validate before committing history, preserving failures', () => {
 const s=sequence([patternClip(source(20))]); let reject=false; const studio=Object.create(SequenceStudio.prototype);
 Object.assign(studio,{sequence:s,selected:s.clips[0].id,undo:[],redo:[],cursor:0,canEdit(){},onChange(){if(reject)throw Error('rejected');},render(){}});
 assert.throws(()=>studio.change(next=>{next.clips[0].duration=-1;})); assert.equal(studio.undo.length,0); assert.equal(studio.sequence.duration,2000);
 studio.change(next=>{next.clips[0].duration=4000;}); assert.equal(studio.undo.length,1);
 reject=true; assert.throws(()=>studio.restore(studio.undo,studio.redo)); assert.equal(studio.undo.length,1); assert.equal(studio.redo.length,0);
 reject=false; studio.restore(studio.undo,studio.redo); assert.equal(studio.sequence.duration,2000); assert.equal(studio.redo.length,1);
});
