import test from 'node:test';
import assert from 'node:assert/strict';
import { generateProgram, generatorOptions, flowVariationSettings } from '../src/generator.js';
import { valueAt } from '../src/patterns.js';
const base={profile:'flowing-waves',duration:240000,seed:'six-controls',peakVariation:0,valleyVariation:0,durationVariation:0,riseFallVariation:0,smoothLoop:false};
test('Flowing Waves is the complete default and General variance links all four controls',()=>{
 const o=generatorOptions(); assert.equal(o.profile,'flowing-waves');assert.equal(o.mode,'flowing');assert.equal(o.low,20);assert.equal(o.high,50);assert.equal(o.waveDuration,30000);assert.equal(o.smoothness,200);
 const linked=generatorOptions({generalVariance:73});for(const [key,value]of Object.entries(flowVariationSettings(73)))assert.equal(linked[key],value);
 assert.equal(generatorOptions({generalVariance:73,peakVariation:0}).peakVariation,0);
});
test('each variation control affects its dimension independently',()=>{
 const original=generateProgram(base);
 for(const field of ['peakVariation','valleyVariation','durationVariation','riseFallVariation']){
  const changed=generateProgram({...base,[field]:100});assert.notDeepEqual(changed.pattern.tracks.speed,original.pattern.tracks.speed,field);
  const a=original.sections[0].cycles,b=changed.sections[0].cycles;
  if(field==='peakVariation') {assert.deepEqual(a.map(c=>c.peakAt),b.map(c=>c.peakAt));assert.deepEqual(a.map(c=>c.valley),b.map(c=>c.valley));}
  if(field==='valleyVariation') assert.deepEqual(a.map(c=>c.peak),b.map(c=>c.peak));
 }
});
test('breadth changes curve shoulders without changing extrema or duration',()=>{
 const a=generateProgram({...base,peakBreadth:0}).pattern,b=generateProgram({...base,peakBreadth:100}).pattern;
 assert.deepEqual(a.tracks.speed.map(p=>[p.at,p.value]),b.tracks.speed.map(p=>[p.at,p.value]));
 assert.ok(valueAt(b,'speed',14000)>valueAt(a,'speed',14000));
});
test('slow build/recede is optional, bounded and joins cleanly with Smooth loop',()=>{
 const fixed=generateProgram({...base,slowEnvelope:false}),a=generateProgram({...base,slowEnvelope:true,envelopeStrength:80,envelopePeriod:120000,smoothLoop:true});
 assert.notDeepEqual(a.pattern.tracks.speed,fixed.pattern.tracks.speed);
 assert.deepEqual(generateProgram({...base,slowEnvelope:true,envelopeStrength:0}).pattern.tracks.speed,fixed.pattern.tracks.speed);
 const points=a.pattern.tracks.speed;assert.equal(points[0].value,points.at(-1).value);assert.equal(points[0].out.value,points[0].value);assert.equal(points.at(-1).in.value,points[0].value);
 for(let t=0;t<=a.pattern.duration;t+=100)assert.ok(valueAt(a.pattern,'speed',t)>=20 && valueAt(a.pattern,'speed',t)<=50);
});
test('extreme variation fits exact length and never inverts peaks or overshoots',()=>{
 for(const seed of ['a','b','c']){
  const r=generateProgram({...base,seed,peakVariation:100,valleyVariation:100,durationVariation:100,riseFallVariation:100,slowEnvelope:true,envelopeStrength:100,smoothLoop:true});
  const ps=r.pattern.tracks.speed;assert.equal(ps.at(-1).at,base.duration);
  for(let i=1;i<ps.length;i+=2){assert.ok(ps[i].value>ps[i-1].value);assert.ok(ps[i].value>ps[i+1].value);}
  for(const p of ps)for(const h of [p,p.in,p.out].filter(Boolean))assert.ok(h.value>=20 && h.value<=50);
 }
 for(const field of ['peakVariation','valleyVariation','durationVariation','riseFallVariation','peakBreadth','envelopeStrength'])assert.throws(()=>generatorOptions({...base,slowEnvelope:true,[field]:101}));
});

test('disabled slow envelope ignores its unused numeric fields',()=>{
 assert.deepEqual(generateProgram({...base,slowEnvelope:false,envelopePeriod:NaN,envelopeStrength:NaN}).pattern.tracks.speed,generateProgram(base).pattern.tracks.speed);
});
