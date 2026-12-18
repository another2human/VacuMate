import { clone, clamp } from './patterns.js';
import { getHandle, bezierValueAt, moveAnchor, moveHandle, resetTangents } from './curves.js';
export class EnvelopeEditor {
  constructor(root,{points,duration,onChange}) {
    Object.assign(this,{root,points,duration,onChange});this.selected=0;this.undo=[];this.redo=[];
    root.innerHTML='<div class="envelope-toolbar button-row"><button type="button" data-envelope="undo">Undo</button><button type="button" data-envelope="redo">Redo</button><button type="button" data-envelope="delete">Delete key</button><button type="button" data-envelope="flat">Flat handles</button></div><svg class="envelope-graph" viewBox="0 0 640 200" role="group" aria-label="Intensity envelope: click to add points, drag points or handles, arrow keys move the selected key"></svg><div class="form-grid"><label>Time (s)<input data-envelope="time" type="number" min="0" step="0.1"></label><label>Strength (%)<input data-envelope="strength" type="number" min="0" max="200" step="1"></label></div>';
    this.svg=root.querySelector('svg');const button=k=>root.querySelector(`[data-envelope="${k}"]`);
    this.controls={time:button('time'),strength:button('strength')};
    const commit=fn=>{this.remember();fn();this.changed();};
    button('delete').onclick=()=>{if(this.selected>0&&this.selected<this.points.length-1)commit(()=>{this.points.splice(this.selected,1);this.selected--;});};
    button('flat').onclick=()=>commit(()=>resetTangents(this.points,this.selected,true));
    button('undo').onclick=()=>this.restore(this.undo,this.redo);button('redo').onclick=()=>this.restore(this.redo,this.undo);
    this.controls.time.oninput=()=>{if(this.controls.time.value===''||!Number.isFinite(Number(this.controls.time.value)))return;commit(()=>{const i=this.selected,p=this.points[i];if(i&&i<this.points.length-1)moveAnchor(this.points,i,clamp(Number(this.controls.time.value)*1000/this.duration,this.points[i-1].at+.00001,this.points[i+1].at-.00001),p.value);});};
    this.controls.strength.oninput=()=>{if(this.controls.strength.value===''||!Number.isFinite(Number(this.controls.strength.value)))return;commit(()=>moveAnchor(this.points,this.selected,this.points[this.selected].at,clamp(Number(this.controls.strength.value)/2,0,100)));};
    this.svg.onpointerdown=e=>{
      if(e.button!==0)return;e.preventDefault();this.remember();const loc=this.location(e),key=e.target.closest('[data-key]'),handle=e.target.closest('[data-handle]');
      if(handle){this.selected=Number(handle.dataset.key);this.drag={side:handle.dataset.handle};}
      else if(key){this.selected=Number(key.dataset.key);this.drag={};}
      else {if(this.points.length>=200)return;const at=clamp(loc.at,.00001,.99999);if(this.points.some(p=>Math.abs(p.at-at)<.00001))return;this.points.push({at,value:loc.value});this.points.sort((a,b)=>a.at-b.at);this.selected=this.points.findIndex(p=>p.at===at);this.drag={};}
      this.svg.setPointerCapture(e.pointerId);this.changed();
    };
    this.svg.onpointermove=e=>{if(!this.drag)return;const p=this.location(e),i=this.selected;if(this.drag.side)moveHandle(this.points,i,this.drag.side,p.at,p.value,!e.altKey);else moveAnchor(this.points,i,i===0?0:i===this.points.length-1?1:clamp(p.at,this.points[i-1].at+.00001,this.points[i+1].at-.00001),p.value);this.changed();};
    this.svg.onpointerup=this.svg.onpointercancel=()=>{this.drag=null;};
    this.svg.onkeydown=e=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Delete'].includes(e.key))return;e.preventDefault();e.stopPropagation();if(e.key==='Delete'){button('delete').click();return;}this.remember();const i=Number(e.target.dataset.key??this.selected);this.selected=i;const p=this.points[i],at=(e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0)*.001*(e.shiftKey?10:1),v=(e.key==='ArrowUp'?1:e.key==='ArrowDown'?-1:0)*(e.shiftKey?5:.5);moveAnchor(this.points,i,i===0?0:i===this.points.length-1?1:clamp(p.at+at,this.points[i-1].at+.00001,this.points[i+1].at-.00001),clamp(p.value+v,0,100));this.changed();this.svg.querySelector(`.envelope-key[data-key="${this.selected}"]`)?.focus();};
    this.render();
  }
  location(e){const r=this.svg.getBoundingClientRect();return {at:clamp((e.clientX-r.left)/r.width,0,1),value:clamp(100-(e.clientY-r.top)/r.height*100,0,100)};}
  remember(){this.undo.push(clone(this.points));if(this.undo.length>50)this.undo.shift();this.redo=[];}
  restore(from,to){if(!from.length)return;to.push(clone(this.points));this.points.splice(0,this.points.length,...from.pop());this.selected=Math.min(this.selected,this.points.length-1);this.changed();}
  changed(){this.render();this.onChange(this.points);}
  render(){const p=this.points[this.selected],coords=p=>`${p.at*640},${200-p.value*2}`;let d='';for(let i=0;i<200;i++){const t=i/199;let n=0;while(n<this.points.length-2&&this.points[n+1].at<=t)n++;d+=`${i?'L':'M'}${t*640},${200-bezierValueAt(this.points,n,t)*2}`;}
    this.svg.innerHTML=`<line x1="0" y1="100" x2="640" y2="100" class="envelope-handle-line"/><text x="4" y="95" class="envelope-axis">100%</text><path d="${d}" class="envelope-path"/>`;
    for(const side of ['in','out']){const h=getHandle(this.points,this.selected,side);if(h)this.svg.insertAdjacentHTML('beforeend',`<line x1="${p.at*640}" y1="${200-p.value*2}" x2="${h.at*640}" y2="${200-h.value*2}" class="envelope-handle-line"/><circle cx="${h.at*640}" cy="${200-h.value*2}" r="5" data-key="${this.selected}" data-handle="${side}" class="envelope-handle"/>`);}
    this.points.forEach((p,i)=>this.svg.insertAdjacentHTML('beforeend',`<circle cx="${p.at*640}" cy="${200-p.value*2}" r="6" data-key="${i}" tabindex="0" role="button" aria-label="Envelope key ${i+1}, ${(p.at*this.duration/1000).toFixed(2)} seconds, ${(p.value*2).toFixed(0)} percent" class="envelope-key${i===this.selected?' selected':''}"/>`));
    this.controls.time.value=(p.at*this.duration/1000).toFixed(2);this.controls.time.disabled=this.selected===0||this.selected===this.points.length-1;this.controls.strength.value=(p.value*2).toFixed(1);
    for(const kind of ['undo','redo'])this.root.querySelector(`[data-envelope="${kind}"]`).disabled=!this[kind].length;
  }
}
