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

function speedChangeSource() {
 const actions=[{at:0,pos:0}];let at=0,pos=0;
 for(const halfStrokeMs of [1000,500,250])for(let i=0;i<10000/halfStrokeMs;i++){at+=halfStrokeMs;pos=100-pos;actions.push({at,pos});}
 return parseImportSource(JSON.stringify({actions}),'speed-changes.funscript');
}
test('adaptive movement preserves slow, medium and fast Handy sections that legacy clips flat',()=>{
 const p=createImport(speedChangeSource());p.settings.smoothing=0;
 const sourceBefore=JSON.stringify(p.source),legacy=compileImport({...p,settings:{...p.settings,mapping:'legacy',mode:'movement'}}).pattern;
 const result=compileImport(autoImport(p));
 assert.ok([5000,15000,25000].every(t=>Math.abs(valueAt(legacy,'speed',t)-60)<.000001));
 const speeds=[5000,15000,25000].map(t=>valueAt(result.pattern,'speed',t));
 assert.ok(speeds[0]>0&&speeds[1]>speeds[0]*1.8&&speeds[2]>speeds[1]*1.8,JSON.stringify(speeds));
 assert.ok(speeds[2]<=60);assert.equal(result.pattern.duration,p.source.duration);assert.equal(JSON.stringify(p.source),sourceBefore);
 assert.equal(result.pattern.funscriptImport.settings.mode,'movement');assert.equal(result.pattern.funscriptImport.settings.mapping,'adaptive');
});
test('Auto follows changes in distance at a constant stroke rhythm',()=>{
 const actions=[{at:0,pos:0}];let at=0;
 for(const amplitude of [20,40,80])for(let i=0;i<20;i++){at+=500;actions.push({at,pos:i%2?0:amplitude});}
 const p=autoImport(createImport(parseImportSource(JSON.stringify({actions}))));
 const pattern=compileImport(p).pattern;
 const speeds=[5000,15000,25000].map(t=>valueAt(pattern,'speed',t));
 assert.ok(speeds[0]<speeds[1]&&speeds[1]<speeds[2],JSON.stringify(speeds));
});
test('adaptive maximum scales the curve instead of flattening different source speeds',()=>{
 const p=createImport(speedChangeSource());p.settings.smoothing=0;
 const high=compileImport(p).pattern;p.settings.maxSpeed=30;const low=compileImport(p).pattern;
 for(const t of [5000,15000,25000])assert.ok(Math.abs(valueAt(low,'speed',t)-valueAt(high,'speed',t)/2)<.01);
 p.settings.maxSpeed=0;assert.ok(compileImport(p).pattern.tracks.speed.every(k=>k.value===0));
});
test('old recipes retain legacy output until explicitly switched or Auto is requested',()=>{
 const p=createImport(speedChangeSource());delete p.settings.mapping;p.settings.mode='movement';
 const before=JSON.stringify(p),legacy=compileImport(p);
 assert.equal(legacy.pattern.funscriptImport.settings.mapping,'legacy');assert.ok(Math.abs(valueAt(legacy.pattern,'speed',5000)-60)<.000001);
 const explicit=compileImport({...p,settings:{...p.settings,mapping:'legacy'}});
 assert.deepEqual(legacy.pattern.tracks,explicit.pattern.tracks);assert.equal(JSON.stringify(p),before);
 const upgraded=autoImport(p);assert.equal(upgraded.settings.mapping,'adaptive');assert.equal(p.settings.mapping,undefined);
 assert.deepEqual(compileImport(compileImport(upgraded).pattern.funscriptImport).pattern.tracks,compileImport(upgraded).pattern.tracks);
 p.settings.mapping='unknown';assert.throws(()=>compileImport(p),/Unknown interpretation/);
});
test('a brief extreme stroke does not suppress the rest of an adaptive conversion',()=>{
 const actions=[{at:0,pos:0}];let at=0,pos=0;
 for(let i=0;i<80;i++){at+=i===40?1:500;pos=100-pos;actions.push({at,pos});}
 const p=autoImport(createImport(parseImportSource(JSON.stringify({actions}))));const {pattern,summary}=compileImport(p);
 assert.ok(valueAt(pattern,'speed',5000)>40);
 assert.ok(pattern.tracks.speed.every(k=>k.value>=0&&k.value<=p.settings.maxSpeed));assert.ok(Number.isFinite(summary.reference.velocity));
});

test('Speed variation controls contrast independently of the maximum and strength',()=>{
 const p=createImport(speedChangeSource());p.settings.smoothing=0;
 const compile=variation=>compileImport({...p,settings:{...p.settings,variation}}).pattern;
 const steady=compile(0),proportional=compile(100),strong=compile(200);
 for(const t of [5000,15000,25000])assert.ok(Math.abs(valueAt(steady,'speed',t)-60)<.001);
 assert.ok(Math.abs(valueAt(proportional,'speed',5000)-15)<.001);
 assert.ok(Math.abs(valueAt(strong,'speed',5000)-3.75)<.001);
 assert.ok(Math.abs(valueAt(strong,'speed',25000)-60)<.001);
 assert.ok(valueAt(strong,'speed',15000)<valueAt(proportional,'speed',15000));
 assert.equal(strong.duration,proportional.duration);assert.deepEqual(strong.funscriptImport.source,proportional.funscriptImport.source);
});
test('variation retains stops, speed limits and recipe persistence through Auto and resets',()=>{
 const p=createImport(source());p.settings.variation=250;p.settings.maxSpeed=31;
 for(const variation of [0,50,100,300]){
  const pattern=compileImport({...p,settings:{...p.settings,variation}}).pattern;
  assert.equal(valueAt(pattern,'speed',2500),0);assert.ok(pattern.tracks.speed.every(k=>k.value>=0&&k.value<=31));
  const reloaded=parseLibrary(JSON.stringify(pattern))[0];assert.equal(reloaded.funscriptImport.settings.variation,variation);
  assert.deepEqual(compileImport(reloaded.funscriptImport).pattern.tracks,pattern.tracks);
 }
 assert.equal(autoImport(p).settings.variation,250);assert.equal(autoImport(p,true).settings.variation,100);
 for(const variation of [-1,301,Infinity,NaN])assert.throws(()=>compileImport({...p,settings:{...p.settings,variation}}),/variation/);
 const old=clone(p);delete old.settings.variation;assert.equal(validateImportProject(old).settings.variation,100);
});

test('turn presets follow actual source turns without aliasing fast regular strokes',()=>{
 const p=createImport(speedChangeSource());p.settings.valves=true;p.settings.valvePreset='alternating';
 const alternating=compileImport(p);assert.ok(alternating.pattern.tracks.plus.length>5);
 for(const track of ['plus','minus'])for(let i=1;i<alternating.pattern.tracks[track].length;i++)assert.ok(alternating.pattern.tracks[track][i].at-alternating.pattern.tracks[track][i-1].at>=2000);
 for(const t of [0,2000,4000,16000,22000])assert.notEqual(valueAt(alternating.pattern,'plus',t),valueAt(alternating.pattern,'minus',t));
 p.settings.valvePreset='together';const together=compileImport(p).pattern;
 assert.deepEqual(together.tracks.plus,together.tracks.minus);assert.notDeepEqual(together.tracks.plus,alternating.pattern.tracks.plus);
 const slow=createImport(parseImportSource(JSON.stringify({actions:[{at:0,pos:0},{at:3000,pos:100},{at:6000,pos:0},{at:9000,pos:100}]})));slow.settings={...slow.settings,valves:true,valvePreset:'alternating'};
 assert.equal(compileImport(slow).pattern.tracks.plus[1].at,3000);
});
test('presets keep source pauses open and use slower versus faster movement',()=>{
 for(const valvePreset of ['alternating','together','directional','pauses','slow']){
  const p=createImport(source());p.settings={...p.settings,valves:true,valvePreset};const pattern=compileImport(p).pattern;
  assert.equal(valueAt(pattern,'plus',2500),true,valvePreset);assert.equal(valueAt(pattern,'minus',2500),true,valvePreset);
 }
 const p=createImport(speedChangeSource());p.settings={...p.settings,valves:true,valvePreset:'slow',smoothing:0};const pattern=compileImport(p).pattern;
 assert.equal(valueAt(pattern,'plus',5000),true);assert.equal(valueAt(pattern,'plus',25000),false);assert.deepEqual(pattern.tracks.plus,pattern.tracks.minus);
 p.settings.valvePreset='pauses';const pauses=compileImport(p).pattern;assert.equal(valueAt(pauses,'plus',5000),false);
});
test('valve presets preserve motor output, passage inheritance, delays and saved recipes',()=>{
 const p=createImport(source()),baseline=compileImport(p).pattern;p.settings.valves=true;p.settings.valvePreset='alternating';
 const result=compileImport(p);assert.deepEqual(result.pattern.tracks.speed,baseline.tracks.speed);
 assert.equal(autoImport(p).settings.valvePreset,'alternating');assert.equal(autoImport(p).settings.valves,true);
 const reloaded=parseLibrary(JSON.stringify(result.pattern))[0];assert.deepEqual(compileImport(reloaded.funscriptImport).pattern.tracks,result.pattern.tracks);
 p.passages=[{start:4500,end:5500,fade:0,settings:{valves:false}}];const passage=compileImport(p).pattern;
 assert.equal(valueAt(passage,'plus',4500),true);assert.equal(valueAt(passage,'minus',4500),true);
 p.settings.valvePreset='not-a-preset';assert.throws(()=>compileImport(p),/Unknown valve preset/);
});
test('old recipes retain custom valve rules and long source-driven presets stay bounded',()=>{
 const p=createImport(source());p.settings.valves=true;delete p.settings.valvePreset;
 const old=compileImport(p);assert.equal(old.pattern.funscriptImport.settings.valvePreset,'custom');
 assert.deepEqual(compileImport({...p,settings:{...p.settings,valvePreset:'custom'}}).pattern.tracks,old.pattern.tracks);
 const actions=Array.from({length:100000},(_,i)=>({at:Math.round(i*7200000/99999),pos:i%2?100:0}));
 const long=createImport(parseImportSource(JSON.stringify({actions})));long.settings={...long.settings,valves:true,valvePreset:'alternating'};
 const result=compileImport(long);assert.ok(Object.values(result.pattern.tracks).reduce((n,t)=>n+t.length,0)<=15000);assert.equal(result.pattern.funscriptImport.source.actions.length,100000);
});

test('weighted valve sections follow relative weights and are reproducible',()=>{
 const actions=Array.from({length:801},(_,i)=>({at:i*500,pos:i%2?100:0}));
 const p=createImport(parseImportSource(JSON.stringify({actions})));p.settings={...p.settings,valves:true,valvePreset:'weighted'};
 const result=compileImport(p);assert.deepEqual(compileImport(p).pattern.tracks,result.pattern.tracks);
 for(const [i,target]of [20,35,35,10].entries())assert.ok(Math.abs(result.summary.valveDistribution[i]-target)<=1,JSON.stringify(result.summary.valveDistribution));
 const changed={...p,settings:{...p.settings,weightClosed:75,weightPlus:25,weightMinus:0,weightOpen:0}};
 const weighted=compileImport(changed);assert.ok(Math.abs(weighted.summary.valveDistribution[0]-75)<=1);assert.ok(Math.abs(weighted.summary.valveDistribution[1]-25)<=1);
 assert.equal(weighted.summary.valveDistribution[2],0);assert.equal(weighted.summary.valveDistribution[3],0);
 assert.deepEqual(result.pattern.tracks.speed,weighted.pattern.tracks.speed);
});
test('zero weight excludes both-open even during source pauses; one-state mixes remain possible',()=>{
 const p=createImport(source());p.settings={...p.settings,valves:true,valvePreset:'weighted',weightClosed:0,weightPlus:100,weightMinus:0,weightOpen:0};
 const result=compileImport(p);assert.deepEqual(result.pattern.tracks.plus,[{at:0,value:true}]);assert.deepEqual(result.pattern.tracks.minus,[{at:0,value:false}]);
 assert.deepEqual(result.summary.valveDistribution,[0,100,0,0]);assert.equal(valueAt(result.pattern,'minus',2500),false);
 p.settings.weightPlus=0;p.settings.weightOpen=100;const both=compileImport(p);assert.deepEqual(both.summary.valveDistribution,[0,0,0,100]);
});
test('weighted settings persist, normalize relative values and reject empty or delayed mixes',()=>{
 const p=createImport(speedChangeSource());p.settings={...p.settings,valves:true,valvePreset:'weighted',weightClosed:2,weightPlus:3,weightMinus:4,weightOpen:1};
 const result=compileImport(p),restored=parseLibrary(JSON.stringify(result.pattern))[0];assert.deepEqual(restored.funscriptImport.settings,p.settings);
 const auto=autoImport(p);for(const key of ['weightClosed','weightPlus','weightMinus','weightOpen'])assert.equal(auto.settings[key],p.settings[key]);
 assert.deepEqual(compileImport(restored.funscriptImport).pattern.tracks,result.pattern.tracks);
 const scaled=compileImport({...p,settings:{...p.settings,weightClosed:20,weightPlus:30,weightMinus:40,weightOpen:10}});assert.deepEqual(scaled.pattern.tracks,result.pattern.tracks);
 const empty={...p,settings:{...p.settings,weightClosed:0,weightPlus:0,weightMinus:0,weightOpen:0}};assert.throws(()=>compileImport(empty),/at least one valve state/);
 assert.throws(()=>compileImport({...p,settings:{...p.settings,weightOpen:-1}}),/weightOpen/);
 assert.throws(()=>compileImport({...p,settings:{...p.settings,plusDelay:200}}),/delays at zero/);
 p.passages=[{start:1000,end:5000,fade:0,settings:{weightClosed:0,weightPlus:0,weightMinus:0,weightOpen:0}}];assert.throws(()=>compileImport(p),/at least one valve state/);
});

test('Random valve preset is reproducible with a seed and changes with a new seed',()=>{
 const p=createImport(speedChangeSource());const motor=compileImport(p).pattern.tracks.speed;
 p.settings={...p.settings,valves:true,valvePreset:'random',valveSeed:1234};
 const result=compileImport(p);assert.deepEqual(compileImport(p).pattern.tracks,result.pattern.tracks);
 assert.deepEqual(result.pattern.tracks.speed,motor);
 const restored=parseLibrary(JSON.stringify(result.pattern))[0];assert.equal(restored.funscriptImport.settings.valveSeed,1234);assert.deepEqual(compileImport(restored.funscriptImport).pattern.tracks,result.pattern.tracks);
 assert.equal(autoImport(p).settings.valveSeed,1234);
 const other=compileImport({...p,settings:{...p.settings,valveSeed:1235}});assert.notDeepEqual(other.pattern.tracks.plus,result.pattern.tracks.plus);
 for(const track of ['plus','minus'])for(let i=1;i<result.pattern.tracks[track].length;i++)assert.ok(result.pattern.tracks[track][i].at-result.pattern.tracks[track][i-1].at>=2000);
});
test('Random valve choices honor weights, zero exclusions and pauses',()=>{
 const p=createImport(source());p.settings={...p.settings,valves:true,valvePreset:'random',valveSeed:55,weightClosed:0,weightPlus:100,weightMinus:0,weightOpen:0};
 const onlyPlus=compileImport(p);assert.deepEqual(onlyPlus.summary.valveDistribution,[0,100,0,0]);assert.equal(valueAt(onlyPlus.pattern,'minus',2500),false);
 const actions=Array.from({length:4001},(_,i)=>({at:i*500,pos:i%2?100:0}));const long=createImport(parseImportSource(JSON.stringify({actions})));long.settings={...long.settings,valves:true,valvePreset:'random',valveSeed:1};
 const result=compileImport(long);for(const [i,target]of [20,35,35,10].entries())assert.ok(Math.abs(result.summary.valveDistribution[i]-target)<6,JSON.stringify(result.summary.valveDistribution));
});
test('Random seed validation and empty mixtures are explicit',()=>{
 const p=createImport(source());p.settings={...p.settings,valves:true,valvePreset:'random'};
 for(const valveSeed of [-1,.5,4294967296,NaN])assert.throws(()=>compileImport({...p,settings:{...p.settings,valveSeed}}),/seed/i);
 for(const valveSeed of [0,4294967295])assert.doesNotThrow(()=>compileImport({...p,settings:{...p.settings,valveSeed}}));
 assert.throws(()=>compileImport({...p,settings:{...p.settings,weightClosed:0,weightPlus:0,weightMinus:0,weightOpen:0}}),/at least one valve state/);
});
