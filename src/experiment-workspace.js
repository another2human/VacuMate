import { clamp, clone, uid, validatePattern, valueAt } from './patterns.js';
import { bezierValueAt, normalizeHandles } from './curves.js';
import { DEFAULT_EXPERIMENT, compileExperiment, cycleRanges, commandPlan } from './experimental.js';

export const WORKSPACE_KEY = 'vacumate.experiment-workspace.v1';
export const freshSeed = () => uid();
const number = (v, min, max, label) => { if (!Number.isFinite(v) || v < min || v > max) throw Error(`${label}: choose ${min}–${max}.`); return v; };
const choice = (v, choices, label) => { if (!choices.includes(v)) throw Error(`Invalid ${label}.`); return v; };
export function seeded(seed) { let h = 2166136261; for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h += 0x6D2B79F5; let t = Math.imul(h ^ h >>> 15, 1 | h); t ^= t + Math.imul(t ^ t >>> 7, 61 | t); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export function defaultTools() {
  const source = high => ({ type: 'recipe', fit: 'repeat', shape: 'wave', low: 15, high, period: 6000, pattern: null });
  return { version: 1, morph: { enabled: false, a: source(45), b: { ...source(60), period: 3000 }, start: 0, duration: 30000 }, phase: { enabled: false, units: 'ms', linked: true, plus: 0, minus: 0 }, tap: { mode: 'cycle' }, random: { enabled: false, seed: freshSeed(), lock: false, speed: 0, timing: 0, shape: 0, valves: 0, skip: 0, low: 5, high: 20, valveDuration: 1000 }, envelope: { enabled: false, points: [{ at: 0, value: 50 }, { at: 1, value: 50 }] }, ab: { window: 20000, recovery: 5000, low: 5, high: 20, repeats: 1, fitA: 'repeat', fitB: 'repeat', a: null, b: null }, media: { linked: false, start: 0, end: 30, offset: 0 } };
}
export function validateTools(input) {
  const t = clone(input); if (t?.version !== 1) throw Error('Unsupported experiment workspace.');
  for (const key of ['morph','phase','random','envelope']) if (typeof t[key]?.enabled !== 'boolean') throw Error(`Invalid ${key} switch.`);
  for (const s of [t.morph.a, t.morph.b]) {
    choice(s?.type, ['recipe','script'], 'Morph source'); choice(s.fit, ['repeat','stretch'], 'source fit');
    if (s.type === 'script') { if (s.pattern) s.pattern = sourceSnapshot(s.pattern); else if (t.morph.enabled) throw Error('Choose both Morph source scripts.'); }
    choice(s.shape, ['wave','pulse','triangle'], 'rhythm shape'); number(s.low, 0, 100, 'Source minimum'); number(s.high, s.low, 100, 'Source maximum'); number(s.period, 500, Number.MAX_SAFE_INTEGER, 'Source period');
  }
  number(t.morph.start, 0, Number.MAX_SAFE_INTEGER, 'Blend start'); number(t.morph.duration, 1, Number.MAX_SAFE_INTEGER, 'Blend duration');
  for (const [object,key] of [[t.phase,'linked'],[t.random,'lock'],[t.media,'linked']]) if(typeof object?.[key]!=='boolean')throw Error('Invalid experiment switch.');
  choice(t.phase.units, ['ms','degrees'], 'phase units'); for (const key of ['plus','minus']) number(t.phase[key], -3600000, 3600000, 'Valve phase');
  choice(t.tap.mode, ['cycle','turn'], 'tap interpretation');
  if (typeof t.random.seed !== 'string' || t.random.seed.length > 100 || !t.random.seed) throw Error('Enter a seed of 1–100 characters.');
  for (const key of ['speed','timing','shape','valves','skip']) number(t.random[key], 0, 100, 'Variation');
  number(t.random.low, 0, 100, 'Recovery minimum'); number(t.random.high, t.random.low, 100, 'Recovery maximum'); number(t.random.valveDuration, 50, 3600000, 'Valve action duration');
  if (!Array.isArray(t.envelope.points) || t.envelope.points.length < 2 || t.envelope.points.length > 200) throw Error('Use 2–200 envelope points.');
  let last = -1;
  for (const p of t.envelope.points) { number(p.at, 0, 1, 'Envelope time'); number(p.value, 0, 100, 'Envelope strength'); if (p.at <= last) throw Error('Envelope times must increase.'); last = p.at; for (const side of ['in','out']) if (p[side]) { number(p[side].at, 0, 1, 'Envelope handle time'); number(p[side].value, 0, 100, 'Envelope handle strength'); } }
  if (t.envelope.points[0].at !== 0 || last !== 1) throw Error('Envelope endpoints must span the experiment.'); normalizeHandles(t.envelope.points);
  number(t.ab.window, 250, Number.MAX_SAFE_INTEGER, 'A/B window'); number(t.ab.recovery, 0, Number.MAX_SAFE_INTEGER, 'A/B recovery'); number(t.ab.low, 0, 100, 'A/B recovery minimum'); number(t.ab.high, t.ab.low, 100, 'A/B recovery maximum'); number(t.ab.repeats, 1, 100, 'A/B repetitions'); if (!Number.isInteger(t.ab.repeats)) throw Error('Use a whole repeat count.');
  for(const key of ['fitA','fitB']) {t.ab[key]??='repeat';choice(t.ab[key],['repeat','stretch'],'A/B fit');}
  for (const k of ['a','b']) if (t.ab[k]) { if (!t.ab[k].pattern) throw Error('Invalid A/B snapshot.'); t.ab[k].pattern = validatePattern(t.ab[k].pattern); }
  number(t.media.start, 0, Number.MAX_SAFE_INTEGER, 'Video start'); number(t.media.end, t.media.start + .25, Number.MAX_SAFE_INTEGER, 'Video end'); number(t.media.offset, -3600000, 3600000, 'Sync offset');
  return t;
}
export function sourceSnapshot(pattern) { const p = validatePattern(pattern); return { version: 1, id: p.id, name: p.name, duration: p.duration, interpolation: p.interpolation, tracks: clone(p.tracks) }; }
export function envelopeStrength(points, fraction) { const t = clamp(fraction, 0, 1); let i = 0; while (i < points.length - 2 && points[i+1].at <= t) i++; return bezierValueAt(points, i, t) * 2; }
export function tapTempo(marks, mode = 'cycle') {
  choice(mode, ['cycle','turn'], 'tap mode'); if (marks.length < 3) return null;
  const intervals = marks.slice(-9).slice(1).map((v,i)=>v-marks.slice(-9)[i]).filter(v=>v>=100&&v<=30000).sort((a,b)=>a-b);
  if (intervals.length < 2) return null; const median = intervals[Math.floor(intervals.length/2)], valid = intervals.filter(v=>Math.abs(v-median)<=median*.35);
  const cycle = valid.reduce((a,b)=>a+b,0)/valid.length * (mode==='turn'?2:1); return { cycle: Math.max(500,cycle), cpm: 60000/Math.max(500,cycle), count: valid.length };
}
function referenceActions(recipe) {
  if (recipe.source === 'funscript') return clone(recipe.actions);
  if (recipe.duration / recipe.cycle > 2000) throw Error('Use fewer than 2,000 cycles.');
  const a=[{at:0,pos:0}]; for(let at=recipe.cycle/2;at<recipe.duration;at+=recipe.cycle/2) a.push({at,pos:Math.round(at/(recipe.cycle/2))%2?100:0});
  const f=recipe.duration%recipe.cycle/recipe.cycle; a.push({at:recipe.duration,pos:f<.5?f*200:(1-f)*200}); return a;
}
function warpActions(actions, amount, random) {
  const weights=actions.slice(1).map((p,i)=>(p.at-actions[i].at)*(1+(random()*2-1)*amount/100*.9)); const total=weights.reduce((a,b)=>a+b,0); let at=0;
  return actions.map((p,i)=>{if(i)at+=weights[i-1]/total*actions.at(-1).at;return {...p,at:i===actions.length-1?actions.at(-1).at:at};});
}
function mappedTime(at, actions, original) { let i=0; while(i<actions.length-2&&actions[i+1].at<=at)i++; const a=actions[i],b=actions[i+1];return original[i].at+(original[i+1].at-original[i].at)*clamp((at-a.at)/(b.at-a.at||1),0,1); }
export function sourceValue(source, at, duration) {
  if(source.type==='script') { const p=source.pattern; if(!p)throw Error('Choose a Morph script.'); const t=source.fit==='stretch'?at/duration*p.duration:at===duration&&at%p.duration===0?p.duration:at%p.duration;return valueAt(p,'speed',t); }
  const period=source.fit==='stretch'?duration:source.period,f=(at%period)/period; let wave=source.shape==='pulse'?(f<.5?1:0):source.shape==='triangle'?1-Math.abs(2*f-1):(1-Math.cos(f*Math.PI*2))/2;return source.low+(source.high-source.low)*wave;
}
function valveSchedule(base, track, phase, cycles, duration) {
  if(!phase.enabled)return clone(base.tracks[track]);
  const events=base.tracks[track].filter(p=>p.at<duration).map(p=>{const c=cycles.find(c=>p.at>=c.start&&p.at<c.end)||cycles.at(-1);const shift=phase[track]*(phase.units==='degrees'?(c.end-c.start)/360:1);return {at:((p.at+shift)%duration+duration)%duration,value:p.value};}).sort((a,b)=>a.at-b.at);
  const out=[{at:0,value:events.at(-1).value}];for(const e of events){if(e.at===out.at(-1).at)out[out.length-1]=e;else if(e.value!==out.at(-1).value)out.push(e);}return out;
}
function trackAt(points, at) { let i=0;while(i<points.length-1&&points[i+1].at<=at)i++;return points[i].value; }
function compress(points, tolerance=.12, forced=new Set()) {
  if(points.length<3)return points;const keep=new Set([0,points.length-1]);for(let i=1;i<points.length-1;i++)if(forced.has(points[i].at)||(points[i].value===0&&(points[i-1].value!==0||points[i+1].value!==0)))keep.add(i);const anchors=[...keep].sort((a,b)=>a-b),stack=anchors.slice(1).map((b,i)=>[anchors[i],b]);
  while(stack.length){const [a,b]=stack.pop();let worst=tolerance,index=-1;for(let i=a+1;i<b;i++){const f=(points[i].at-points[a].at)/(points[b].at-points[a].at);const d=Math.abs(points[i].value-(points[a].value+(points[b].value-points[a].value)*f));if(d>worst){worst=d;index=i;}}if(index>=0){keep.add(index);stack.push([a,index],[index,b]);}}
  return [...keep].sort((a,b)=>a-b).map(i=>points[i]);
}
export function compileWorkspace(recipeInput, toolsInput, profile=null, {preview=true,id=uid()}={}) {
  const tools=validateTools(toolsInput), recipe=clone(recipeInput), linked=tools.media.linked;
  if(linked) {
    if(recipe.source!=='funscript')throw Error('Import a funscript rhythm before linking video.');
    const start=tools.media.start*1000,end=tools.media.end*1000,all=recipe.actions;
    if(!all?.length||end>all.at(-1).at+.01)throw Error('The imported funscript must cover the selected video interval.');
    const pos=time=>{let i=0;while(i<all.length-2&&all[i+1].at<=time)i++;const a=all[i],b=all[i+1];return a.pos+(b.pos-a.pos)*clamp((time-a.at)/(b.at-a.at||1),0,1);};
    recipe.actions=[{at:0,pos:pos(start)},...all.filter(p=>p.at>start&&p.at<end).map(p=>({...p,at:p.at-start})),{at:end-start,pos:pos(end)}];
    recipe.duration=end-start;
    if(recipe.actions.length<3)recipe.actions.splice(1,0,{at:recipe.duration/2,pos:pos((start+end)/2)});
  }
  const original=referenceActions(recipe);if(!original?.length)throw Error('Choose a rhythm reference.');
  const actions=tools.random.enabled&&!linked&&tools.random.timing?warpActions(original,tools.random.timing,seeded(tools.random.seed+':time')):original;
  const warped=actions!==original;
  if(warped){recipe.source='funscript';recipe.actions=actions;}
  const base=compileExperiment(recipe,profile,{preview}),duration=base.duration,cycles=cycleRanges(actions);
  if(!cycles.length)cycles.push({start:0,end:duration});
  const rnd=seeded(tools.random.seed+':speed'),vr=seeded(tools.random.seed+':valves');
  const variation=cycles.map(()=>({gain:1+(rnd()*2-1)*tools.random.speed/100,exponent:1+(rnd()*2-1)*tools.random.shape/100*.8,skip:rnd()<tools.random.skip/100,recovery:tools.random.low+rnd()*(tools.random.high-tools.random.low)}));
  const edges=new Set([0,duration,...base.tracks.speed.map(p=>p.at),...tools.envelope.points.map(p=>p.at*duration)]);
  const forced=new Set();
  if(tools.morph.enabled){for(const at of [tools.morph.start,tools.morph.start+tools.morph.duration])if(at<=duration){edges.add(at);forced.add(at);}
    for(const source of [tools.morph.a,tools.morph.b]){
      const period=source.type==='script'?source.pattern.duration:source.period;
      const sourceEdges=source.type==='script'?source.pattern.tracks.speed.map(p=>p.at):[0,period/4,period/2,period*3/4,period];
      for(let base=0;base<duration;base+=source.fit==='stretch'?duration:period)for(const edge of sourceEdges){const at=base+edge*(source.fit==='stretch'?duration/period:1);if(at<=duration){edges.add(at);forced.add(at);if(at>0&&(source.type==='script'&&source.pattern.interpolation==='step'||source.type==='recipe'&&source.shape==='pulse')){edges.add(Math.max(0,at-.001));forced.add(Math.max(0,at-.001));}}if(edges.size>9000)throw Error('Morph has too many source events. Use a longer cycle or shorter section.');}
    }
  }
  const step=Math.max(50,duration/4000);for(let t=0;t<duration;t+=step)edges.add(t);
  for(const a of actions)edges.add(a.at);
  // Preserve actual step boundaries, including zero sections, while sampling curves.
  for(const p of base.tracks.speed)if(p.at>0)edges.add(Math.max(0,p.at-.001));
  let speed=[...edges].sort((a,b)=>a-b).map(at=>{
    const sourceTime=warped?mappedTime(at,actions,original):at;let v=valueAt(base,'speed',at);
    if(tools.morph.enabled){const m=tools.morph,f=clamp((at-m.start)/m.duration,0,1),blend=f*f*(3-2*f);v=sourceValue(m.a,sourceTime,duration)*(1-blend)+sourceValue(m.b,sourceTime,duration)*blend;}
    const ci=Math.max(0,cycles.findIndex(c=>at>=c.start&&at<c.end)),c=cycles[ci]||cycles.at(-1),r=variation[ci];
    if(tools.random.enabled){if(r.skip&&!linked)v=r.recovery;else if(v!==0){v=clamp(v*r.gain,0,100);if(tools.random.shape)v=100*(v/100)**r.exponent;}}
    if(tools.envelope.enabled)v*=envelopeStrength(tools.envelope.points,at/duration)/100;
    return {at,value:clamp(v,0,recipe.maxSpeed)};
  });
  speed=compress(speed,.12,forced); // Straight cubic handles keep the sampled curve bounded and editable.
  for(let i=0;i<speed.length;i++){const p=speed[i];for(const [side,j]of [['in',i-1],['out',i+1]])if(speed[j])p[side]={at:p.at+(speed[j].at-p.at)/3,value:p.value+(speed[j].value-p.value)/3};}
  const tracks={speed};
  const extra=[];if(tools.random.enabled&&tools.random.valves)for(const c of cycles)if(vr()<tools.random.valves/100){const start=c.start+vr()*(c.end-c.start)*.5;extra.push({start,end:Math.min(duration,start+tools.random.valveDuration),track:vr()<.5?'plus':'minus',value:vr()<.5});}
  for(const track of ['plus','minus']){
    const underlying=valveSchedule(base,track,tools.phase,cycles,duration),times=new Set([0,duration,...underlying.map(p=>p.at)]);for(const e of extra)if(e.track===track){times.add(e.start);times.add(e.end);}
    const out=[];for(const at of [...times].sort((a,b)=>a-b)){const action=extra.findLast(e=>e.track===track&&at>=e.start&&at<e.end),value=action?action.value:trackAt(underlying,at);if(!out.length||out.at(-1).value!==value||at===duration)out.push({at,value});}tracks[track]=out;
  }
  const metadata={...base.experimental,recipe:clone(recipeInput),workspace:{version:1,tools,referenceActions:actions},profile:profile?clone(profile):null};
  if(recipe.mode==='calibrated'&&profile?.samples?.length){const samples=profile.samples.map(s=>s.speed),low=Math.min(...samples),high=Math.max(...samples);if(speed.some(p=>p.value!==0&&(p.value<low||p.value>high)))metadata.coverageErrors=[...(metadata.coverageErrors||[]),'Final speed shaping exceeds the calibration profile. Add observations or select another motor mode.'];}
  return validatePattern({version:1,id,name:recipe.name||'Experiment',duration,interpolation:'bezier',tracks,experimental:metadata});
}
export function captureComparison(pattern) { const p=validatePattern(clone(pattern));if(p.experimental?.comparison)throw Error('Capture an individual experiment, not a nested A/B comparison.');if(p.experimental?.workspace?.tools?.ab){p.experimental.workspace.tools.ab.a=null;p.experimental.workspace.tools.ab.b=null;}return {pattern:p,capturedAt:new Date().toISOString()}; }
export function compileComparison(a,b,settings,{id=uid()}={}) {
  if(!a?.pattern||!b?.pattern)throw Error('Capture both A and B first.');
  const t=validateTools({...defaultTools(),ab:clone(settings)}),o=t.ab,A=validatePattern(a.pattern),B=validatePattern(b.pattern);const tracks={speed:[],plus:[],minus:[]},intervals=[];let at=0;
  const append=(p,length,label,fit='repeat')=>{const start=at;intervals.push({start,end:start+length,label});for(const track of ['speed','plus','minus']){const events=new Set([0,length]);for(let base=0;base<length;base+=fit==='stretch'?length:p.duration){for(const point of p.tracks[track]){const event=base+point.at*(fit==='stretch'?length/p.duration:1);if(event<length)events.add(event);}if(events.size>10000)throw Error('A/B test is too detailed.');}if(track==='speed')for(let t=0;t<length;t+=Math.max(100,length/1500))events.add(t);for(const time of [...events].sort((a,b)=>a-b)){const local=fit==='stretch'?time/length*p.duration:time===length&&time%p.duration===0?p.duration:time%p.duration;const point={at:start+time,value:valueAt(p,track,local)};if(tracks[track].at(-1)?.at===point.at)tracks[track][tracks[track].length-1]=point;else tracks[track].push(point);if(tracks[track].length>10000)throw Error('A/B has too many points. Use fewer repetitions or shorter windows.');}}at+=length;};
  const recovery=()=>{if(!o.recovery)return;const plus=tracks.plus.at(-1).value,minus=tracks.minus.at(-1).value;const p={version:1,id:uid(),name:'Recovery',duration:o.recovery,interpolation:'linear',tracks:{speed:[{at:0,value:(o.low+o.high)/2},{at:o.recovery,value:(o.low+o.high)/2}],plus:[{at:0,value:plus}],minus:[{at:0,value:minus}]}};append(p,o.recovery,'Recovery');};
  for(let n=0;n<o.repeats;n++){if(n)recovery();append(A,o.window,'A',o.fitA);recovery();append(B,o.window,'B',o.fitB);}
  const errors=[...(A.experimental?.coverageErrors||[]),...(B.experimental?.coverageErrors||[])];
  return validatePattern({version:1,id,name:'A/B comparison',duration:at,interpolation:'linear',tracks,experimental:{version:1,recipe:clone(A.experimental?.recipe||DEFAULT_EXPERIMENT),profile:clone(A.experimental?.profile||null),comparison:{version:1,a:clone(a),b:clone(b),settings:{...clone(settings),a:null,b:null},intervals},...(errors.length?{coverageErrors:errors}:{})}});
}
export function workspaceCandidates(pattern, options, linked=false) {
  const candidates=[];
  for(const kind of ['slower','reduced'])for(const factor of [1.5,2,3,4,6,8,12,16,24,32]){
    const p=clone(pattern);let rate=options.rate;
    if(kind==='slower'){
      if(linked){rate=options.rate/factor;if(rate<.25)continue;}
      else {p.duration*=factor;for(const points of Object.values(p.tracks))for(const point of points){point.at*=factor;for(const side of ['in','out'])if(point[side])point[side].at*=factor;}}
    }else{
      for(const track of ['plus','minus']){let last=-Infinity;p.tracks[track]=p.tracks[track].filter((point,i)=>{if(!i||point.at===p.duration||point.at-last>=options.interval*factor){last=point.at;return true;}return false;});}
      // Coarser rounded speed targets reduce traffic without dropping their timestamps silently.
      for(const point of p.tracks.speed){point.value=clamp(Math.round(point.value/factor)*factor,0,p.experimental.recipe.maxSpeed??100);for(const side of ['in','out'])delete point[side];}
      p.tracks.speed=p.tracks.speed.filter((point,i,all)=>!i||point.value!==all[i-1].value||point.at===p.duration);p.interpolation='step';
    }
    p.experimental.adjustment={kind,factor,originalDuration:pattern.duration,rate};
    const valid=validatePattern(p),plan=commandPlan(valid,{...options,rate});if(plan.feasible){candidates.push({kind,factor,pattern:valid,plan,rate});break;}
  }
  return candidates;
}
