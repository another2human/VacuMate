import test from 'node:test';
import assert from 'node:assert/strict';
import {parseImportSource,createImport,validateImportProject,IMPORT_DEFAULTS,importVideoWindow} from '../src/funscript-project.js';
import {autoImport,compileImport,importHeatmap} from '../src/funscript-convert.js';
import {validatePattern,valueAt,parseLibrary,clone} from '../src/patterns.js';
const source=()=>parseImportSource(JSON.stringify({actions:[{at:0,pos:0},{at:1000,pos:100},{at:2000,pos:0},{at:3000,pos:0},{at:4000,pos:20},{at:5000,pos:0},{at:6000,pos:100},{at:7000,pos:0}]}),'fixture.funscript');
test('source positions remain unchanged, including a nonzero first timestamp',()=>{
 const s=parseImportSource(JSON.stringify({actions:[{at:700,pos:30},{at:1000,pos:90},{at:4000,pos:20}]}));const p=createImport(s),before=JSON.stringify(s);compileImport(p);assert.equal(JSON.stringify(s),before);assert.equal(p.source.actions[0][0],700);
 for(const actions of [[{at:0,pos:0},{at:0,pos:100},{at:500,pos:0}],[{at:0,pos:0},{at:500,pos:101},{at:1000,pos:0}],[{at:0,pos:0},{at:500.2,pos:10},{at:1000,pos:0}]])assert.throws(()=>parseImportSource(JSON.stringify({actions})));
});
test('Auto preserves cap, valves, video offset and passages; reset retains source/video and is a distinct project',()=>{
 const p=createImport(source());p.settings.maxSpeed=31;p.settings.valves=true;p.settings.plus='low';p.video={name:'local.webm',offset:250,linked:true};p.passages=[{start:1000,end:2000,fade:100,settings:{strength:50}}];const before=clone(p),next=autoImport(p);
 assert.equal(next.settings.maxSpeed,31);assert.equal(next.settings.plus,'low');assert.deepEqual(next.video,p.video);assert.deepEqual(next.passages,p.passages);assert.deepEqual(p,before);
 const reset=autoImport(p,true);assert.equal(reset.settings.maxSpeed,IMPORT_DEFAULTS.maxSpeed);assert.deepEqual(reset.video,p.video);assert.deepEqual(reset.source,p.source);assert.deepEqual(reset.passages,[]);
});
test('movement, rhythm and blend are distinct, bounded conversions and holds remain stopped',()=>{
 const p=createImport(source());p.settings.smoothing=0;p.settings.maxSpeed=43;const patterns=[];
 for(const mode of ['movement','rhythm','blend']){p.settings.mode=mode;const {pattern}=compileImport(p);patterns.push(pattern);assert.ok(pattern.tracks.speed.every(k=>k.value<=43&&k.value>=0));assert.equal(valueAt(pattern,'speed',2250),0);assert.equal(valueAt(pattern,'speed',2750),0);}
 assert.notDeepEqual(patterns[0].tracks.speed,patterns[1].tracks.speed);assert.notDeepEqual(patterns[1].tracks.speed,patterns[2].tracks.speed);
});
test('section imports start at zero and retain original source/video timing',()=>{
 const p=createImport(source());p.range={start:1500,end:5000};p.video={name:'ref.webm',linked:true,offset:-300};const result=compileImport(p);assert.equal(result.pattern.duration,3500);assert.equal(result.pattern.tracks.speed[0].at,0);assert.equal(result.pattern.funscriptImport.range.start,1500);assert.equal(result.pattern.funscriptImport.video.offset,-300);assert.equal(result.pattern.funscriptImport.source.actions.at(-1)[0],7000);
 const reloaded=parseLibrary(JSON.stringify(result.pattern))[0];assert.deepEqual(reloaded,result.pattern);assert.deepEqual(importHeatmap(p,result.pattern).output.slice(0,100),Array(100).fill(null));
});
test('passages reject overlap, inherit global settings, and reconversion leaves edited copies alone',()=>{
 const p=createImport(source()),base=compileImport(p).pattern;p.passages=[{start:3500,end:5000,fade:100,settings:{strength:15}}];const next=compileImport(p).pattern;
 assert.equal(valueAt(base,'speed',500),valueAt(next,'speed',500));assert.equal(valueAt(base,'speed',6500),valueAt(next,'speed',6500));assert.ok(valueAt(next,'speed',4000)<valueAt(base,'speed',4000));
 p.passages.push({start:4000,end:6000,fade:100,settings:{}});assert.throws(()=>compileImport(p),/overlap/);
 const saved=clone(base);saved.tracks.speed[0].value=12;const before=clone(saved);const copy=compileImport(saved.funscriptImport).pattern;assert.notEqual(copy.id,saved.id);assert.deepEqual(saved,before);
});
test('valves are optional, independently configured and explicitly sampled for command pacing',()=>{
 const p=createImport(source());const off=compileImport(p).pattern;assert.deepEqual(off.tracks.plus,[{at:0,value:true}]);assert.deepEqual(off.tracks.minus,[{at:0,value:true}]);
 p.settings.valves=true;p.settings.plus='open';p.settings.minus='closed';p.settings.minusDelay=200;const on=compileImport(p);assert.ok(on.pattern.tracks.plus.every(k=>k.value===true));assert.equal(valueAt(on.pattern,'minus',0),true);assert.equal(valueAt(on.pattern,'minus',200),false);assert.ok(on.summary.valveStep>=2000);
});
test('metadata validation rejects unsupported recipes and never retains video bytes or unknown range fields',()=>{
 const p=createImport(source());p.range.extra='not preserved';p.video.bytes='not preserved';const checked=validateImportProject(p);assert.equal(checked.range.extra,undefined);assert.equal(checked.video.bytes,undefined);p.settings.maxSpeed=120;assert.throws(()=>validateImportProject(p));
 const pattern=compileImport(createImport(source())).pattern;pattern.funscriptImport.source.actions[1][1]=200;assert.throws(()=>validatePattern(pattern));
});
test('two-hour / 100,000-action benchmark retains every source timestamp with bounded editable output',()=>{
 const actions=Array.from({length:100000},(_,i)=>({at:Math.round(i*7200000/99999),pos:i%2?Number((.1+(Math.floor(i/2)%100)/20).toFixed(2)):0}));const start=performance.now();const p=autoImport(createImport(parseImportSource(JSON.stringify({actions}),'long.funscript')));const parsed=performance.now();const result=compileImport(p);const converted=performance.now();const map=importHeatmap(p,result.pattern);const end=performance.now();
 assert.equal(result.pattern.duration,7200000);assert.equal(result.pattern.funscriptImport.source.actions.length,100000);assert.equal(result.pattern.funscriptImport.source.actions.at(-1)[0],7200000);assert.ok(result.pattern.tracks.speed.length<=10000);assert.ok(Object.values(result.pattern.tracks).reduce((n,t)=>n+t.length,0)<=15000);assert.equal(map.source.length,600);assert.equal(result.summary.actions,100000);assert.ok(result.summary.step>500);
 console.log(JSON.stringify({benchmark:'100k actions / 2 hours',parseAutoMs:Math.round(parsed-start),convertMs:Math.round(converted-parsed),heatmapsMs:Math.round(end-converted),outputKeys:result.summary.speedPoints,outputIntervalMs:result.summary.step,serializedBytes:Buffer.byteLength(JSON.stringify(result.pattern))}));
 assert.throws(()=>parseImportSource(JSON.stringify({actions:[...actions,{at:7200001,pos:0}]})),/100,000/);
});

test('linked section windows preserve source origin and signed video offsets',()=>{
 const p=createImport(source());p.range={start:1500,end:5000};p.video.offset=500;assert.deepEqual(importVideoWindow(p,10),{start:1,end:4.5,offset:0});
 p.video.offset=-500;assert.deepEqual(importVideoWindow(p,10),{start:2,end:5.5,offset:0});
 p.range={start:0,end:5000};p.video.offset=500;assert.deepEqual(importVideoWindow(p,10),{start:0,end:4.5,offset:500});assert.throws(()=>importVideoWindow(p,2),/outside/);
});

test('converted copies record the pacing needed to reproduce their preview',()=>{
 const result=compileImport(createImport(source()),{interval:900});assert.equal(result.pattern.funscriptImport.pacing,900);assert.deepEqual(compileImport(result.pattern.funscriptImport).pattern.tracks,result.pattern.tracks);
});

test('long stationary sources merge stop boundaries without discarding source actions',()=>{
 const actions=Array.from({length:20000},(_,i)=>({at:i*100,pos:50})),p=createImport(parseImportSource('\uFEFF'+JSON.stringify({actions})));const result=compileImport(p);assert.equal(result.pattern.tracks.speed.length,2);assert.ok(result.pattern.tracks.speed.every(k=>k.value===0));assert.equal(result.pattern.funscriptImport.source.actions.length,20000);
});

test('Bézier passage splits leave the complete outside curve unchanged and preserve short valve overrides',()=>{
 const p=createImport(source());p.settings.maxSpeed=90;p.settings.mode='movement';p.settings.smoothing=200;const baseline=compileImport(p).pattern;
 p.passages=[{start:3500.25,end:5199.75,fade:120,settings:{strength:15}}];const changed=compileImport(p).pattern;for(let t=0;t<7000;t+=37)if(t<3500.25||t>5199.75)assert.ok(Math.abs(valueAt(baseline,'speed',t)-valueAt(changed,'speed',t))<.0001,`outside ${t}`);
 p.passages=[{start:4500,end:5500,fade:0,settings:{valves:true,plus:'closed',minus:'open'}}];const valves=compileImport(p).pattern;assert.equal(valueAt(valves,'plus',4499),true);assert.equal(valueAt(valves,'plus',4500),false);assert.equal(valueAt(valves,'plus',5500),true);
});
