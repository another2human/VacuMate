import { createImport, validateImportProject } from './funscript-project.js';
import { clamp, uid, validatePattern, valueAt } from './patterns.js';

export function analyzeSource(source) {
  const a=source.actions, distance=new Float64Array(a.length), turns=[];
  let direction=0;
  for(let i=1;i<a.length;i++){distance[i]=distance[i-1]+Math.abs(a[i][1]-a[i-1][1]);const d=Math.sign(a[i][1]-a[i-1][1]);if(d&&direction&&d!==direction)turns.push(a[i-1][0]);if(d)direction=d;}
  const index=(time,list=a)=>{let l=0,h=list.length-1;while(l<h){const m=Math.ceil((l+h)/2),t=list===a?list[m][0]:list[m];if(t<=time)l=m;else h=m-1;}return l;};
  const position=time=>{if(time<=a[0][0])return a[0][1];const i=index(time),p=a[i],q=a[i+1];return q?p[1]+(q[1]-p[1])*clamp((time-p[0])/(q[0]-p[0]),0,1):p[1];};
  const travelled=time=>{if(time<=a[0][0])return 0;const i=index(time);return distance[i]+Math.abs(position(time)-a[i][1]);};
  const sample=(start,end)=>{
    const i=index((start+end)/2),p=a[i],q=a[i+1]||p;
    const velocity=(travelled(end)-travelled(start))*1000/Math.max(1,end-start);
    const ti=turns.length?index((start+end)/2,turns):0;
    const period=turns.length>1 ? (turns[Math.min(ti+1,turns.length-1)]-turns[Math.max(0,ti-1)])/(ti>0&&ti<turns.length-1?2:1) : Math.max(250,q[0]-p[0]);
    return { velocity,cpm:period?30000/period:0,pos:position((start+end)/2),direction:Math.sign(q[1]-p[1]) };
  };
  const moving=time=>{if(time<a[0][0]||time>=a.at(-1)[0])return false;const i=index(time);return a[i+1][1]!==a[i][1];};
  return { sample, position, turns, moving };
}
export function autoImport(input, reset=false) {
  const p=validateImportProject(input), next=reset?createImport(p.source):p;
  if(reset){next.video={...p.video};next.range={...p.range};next.pacing=p.pacing;}
  const amplitudes=[],durations=[];
  for(let i=1;i<p.source.actions.length;i++){const a=p.source.actions[i-1],b=p.source.actions[i];if(b[0]<p.range.start||a[0]>p.range.end||a[1]===b[1])continue;amplitudes.push(Math.abs(b[1]-a[1]));durations.push(b[0]-a[0]);}
  const cv=values=>{const mean=values.reduce((n,x)=>n+x,0)/(values.length||1);return mean?Math.sqrt(values.reduce((n,x)=>n+(x-mean)**2,0)/(values.length||1))/mean:0;};
  const mode=cv(amplitudes)<.25?'rhythm':cv(durations)<.3?'movement':'blend';
  next.settings={...next.settings,mode,blend:50,strength:100,smoothing:Math.min(2500,Math.max(150,durations.reduce((n,x)=>n+x,0)/(durations.length||1)*.35))};
  next.autoReason=mode==='rhythm'?'Similar movement spans: use cycle rhythm as the starting point.':mode==='movement'?'Movement spans vary at similar timing: use movement intensity as the starting point.':'Mixed movement spans and timing: start with an even blend.';
  return next;
}
function speedFor(m,s){if(m.velocity<.000001)return 0;const rhythm=100*(1-Math.exp(-m.cpm/45)),movement=100*(1-Math.exp(-m.velocity/100));return clamp((s.mode==='rhythm'?rhythm:s.mode==='movement'?movement:rhythm*(1-s.blend/100)+movement*s.blend/100)*s.strength/100,0,s.maxSpeed);}
// Split the curve exactly so passage changes cannot alter adjacent segments.
function splitAt(points, at) {
  let lo=0,hi=points.length-1;
  while(lo<hi){const m=Math.ceil((lo+hi)/2);if(points[m].at<=at)lo=m;else hi=m-1;}
  if(points[lo].at===at)return lo;
  const a=points[lo],b=points[lo+1],u=(at-a.at)/(b.at-a.at),lerp=(p,q)=>({at:p.at+(q.at-p.at)*u,value:p.value+(q.value-p.value)*u});
  const e=lerp(a,a.out),f=lerp(a.out,b.in),g=lerp(b.in,b),h=lerp(e,f),i=lerp(f,g),j=lerp(h,i);
  a.out=e;b.in=g;points.splice(lo+1,0,{at,value:j.value,in:h,out:i,tangent:'corner'});return lo+1;
}
export function compileImport(input,{id=uid(),interval=input.pacing??500}={}) {
  const project=validateImportProject({...input,pacing:interval}), {source,range,settings,passages}=project, duration=range.end-range.start, analysis=analyzeSource(source);
  let step=Math.max(100,interval,Math.ceil(duration/6800));
  const critical=new Set([0,duration]), zeroBoundaries=new Set();
  const localActions=source.actions.filter(a=>a[0]>=range.start&&a[0]<=range.end);
  if(localActions.length<=1800)for(const a of localActions)critical.add(a[0]-range.start);
  let holdStart=null;
  for(let i=1;i<source.actions.length;i++){const a=source.actions[i-1],b=source.actions[i];if(a[1]===b[1]&&holdStart===null)holdStart=a[0];if(holdStart!==null&&(a[1]!==b[1]||i===source.actions.length-1)){const holdEnd=a[1]===b[1]?b[0]:a[0];for(const at of [holdStart,holdEnd])if(at>=range.start&&at<=range.end){critical.add(at-range.start);zeroBoundaries.add(at-range.start);}holdStart=null;}}
  if(source.actions[0][0]>range.start&&source.actions[0][0]<=range.end){critical.add(source.actions[0][0]-range.start);zeroBoundaries.add(source.actions[0][0]-range.start);}
  if(critical.size>8500)throw Error('Too many short stops or passage boundaries for one editable script. Select a shorter range; source actions have not been truncated.');
  step=Math.max(step,Math.ceil(duration/Math.max(500,8990-critical.size)));for(let t=0;t<duration;t+=step)critical.add(t);
  const times=[...critical].sort((a,b)=>a-b), values=[];
  const atSettings=t=>{const p=passages.find(p=>t>=p.start&&t<p.end);return p?{s:{...settings,...p.settings},p}:{s:settings,p:null};};
  const smoothed=(t,s)=>{const a=Math.min(t,range.end-1),b=Math.min(range.end,t+Math.max(1,step)),m=analysis.sample(a,b);if(m.velocity<.000001)return 0;const window=Math.max(step,s.smoothing);return speedFor(analysis.sample(Math.max(range.start,t-window/2),Math.min(range.end,Math.max(a+1,t+window/2))),s);};
  for(const t of times){const sourceTime=range.start+t;values.push(zeroBoundaries.has(t)||!analysis.moving(sourceTime)?0:smoothed(sourceTime,settings));}
  const tracks={speed:times.map((at,i)=>({at,value:Math.round(values[i]*1000)/1000,tangent:'corner'})),plus:[],minus:[]};
  tracks.speed=tracks.speed.filter((p,i,a)=>i===0||i===a.length-1||p.value!==a[i-1].value||p.value!==a[i+1].value);
  // Flat handles bound every segment by its endpoints and make stops exact.
  for(let i=0;i<tracks.speed.length;i++){const p=tracks.speed[i];if(i)p.in={at:p.at-(p.at-tracks.speed[i-1].at)/3,value:p.value};if(i+1<tracks.speed.length)p.out={at:p.at+(tracks.speed[i+1].at-p.at)/3,value:p.value};}
  const baseline={duration,interpolation:'bezier',tracks:{speed:tracks.speed.map(p=>({...p}))}};
  for(const passage of passages){
    if(!['mode','blend','strength','maxSpeed','smoothing'].some(k=>passage.settings[k]!==undefined&&passage.settings[k]!==settings[k]))continue;
    const left=Math.max(0,passage.start-range.start),right=Math.min(duration,passage.end-range.start);if(right<=left)continue;
    const fade=Math.max(.001,passage.fade),s={...settings,...passage.settings};splitAt(tracks.speed,left);splitAt(tracks.speed,right);
    for(const t of [passage.start+fade-range.start,passage.end-fade-range.start])if(t>left&&t<right)splitAt(tracks.speed,t);
    const start=tracks.speed.findIndex(p=>p.at===left),end=tracks.speed.findIndex(p=>p.at===right);
    for(let i=start;i<=end;i++){const point=tracks.speed[i],t=range.start+point.at,f=clamp(Math.min(t-passage.start,passage.end-t)/fade,0,1),base=valueAt(baseline,'speed',point.at);point.value=zeroBoundaries.has(point.at)||!analysis.moving(t)?0:base*(1-f)+smoothed(t,s)*f;}
    for(let i=start;i<end;i++){const a=tracks.speed[i],b=tracks.speed[i+1];a.out={at:a.at+(b.at-a.at)/3,value:a.value};b.in={at:b.at-(b.at-a.at)/3,value:b.value};}
  }
  const valveStep=Math.max(100,interval*4,settings.valveInterval,Math.ceil(duration/1800));
  const valveState=(rule,m)=>rule==='open'||(rule==='rise'&&m.direction>0)||(rule==='fall'&&m.direction<0)||(rule==='high'&&m.pos>=70)||(rule==='low'&&m.pos<=30);
  const valveTimes=new Set([0]);for(let t=0;t<duration;t+=valveStep)valveTimes.add(t);for(const p of passages)for(const at of [p.start,p.end])if(at>range.start&&at<range.end)valveTimes.add(at-range.start);
  for(const track of ['plus','minus']){
    const events=new Map();for(const t of [...valveTimes].sort((a,b)=>a-b)){const {s}=atSettings(range.start+t),m=analysis.sample(range.start+t,Math.min(range.end,range.start+t+1));const at=clamp(t+s[track+'Delay'],0,duration);events.set(at,s.valves?valveState(s[track],m):true);}
    if(!events.has(0))events.set(0,true);
    for(const [at,value]of [...events].sort((a,b)=>a[0]-b[0]))if(!tracks[track].length||tracks[track].at(-1).value!==value)tracks[track].push({at,value});
  }
  const pattern=validatePattern({version:1,id,name:source.name,duration,interpolation:'bezier',tracks,funscriptImport:project});
  return {pattern,summary:{actions:source.actions.length,speedPoints:tracks.speed.length,step,valveStep,estimated:true,sourceStart:range.start,sourceEnd:range.end}};
}
export function importHeatmap(project,pattern,bins=600){const analysis=analyzeSource(project.source),source=[],rhythm=[],output=[];for(let i=0;i<bins;i++){const t=project.source.duration*i/bins,end=project.source.duration*(i+1)/bins;const motion=analysis.sample(t,end);source.push(clamp(motion.velocity/200,0,1));rhythm.push(motion.velocity?clamp(motion.cpm/120,0,1):0);output.push(t<project.range.start||t>project.range.end?null:valueAt(pattern,'speed',t-project.range.start)/100);}return {source,rhythm,output};}
