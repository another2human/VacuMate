import test from 'node:test';
import assert from 'node:assert/strict';
import { installGeneratorPreferences } from '../src/generator-preferences.js';
function fixture(raw) {
 const controls=[{id:'gen-high',type:'number',tagName:'INPUT',min:'0',max:'100',value:'50',dataset:{}},{id:'gen-profile',type:'select-one',tagName:'SELECT',value:'flowing-waves',options:[{value:'flowing-waves'},{value:'custom'}],dataset:{}},{id:'gen-generate-valves',type:'checkbox',tagName:'INPUT',checked:true,dataset:{}}];
 const events={};return {controls,events,root:{querySelectorAll:()=>controls,addEventListener:(name,fn)=>events[name]=fn},storage:{getItem:()=>raw,setItem:(key,value)=>{raw=value;}},read:()=>JSON.parse(raw)};
}
test('generator controls reload independently of keybinding settings and invalid values are ignored',()=>{
 const f=fixture(JSON.stringify({version:1,fields:{'gen-high':'73','gen-profile':'custom','gen-generate-valves':false}}));let restored=false;
 installGeneratorPreferences(f.root,{storage:f.storage,onRestore:()=>restored=true});assert.equal(restored,true);assert.equal(f.controls[0].value,'73');assert.equal(f.controls[2].checked,false);
 f.controls[0].value='150';f.events.input();assert.equal(f.read().fields['gen-high'],'73');
 const second=fixture(JSON.stringify({version:1,fields:{'gen-high':'NaN','gen-profile':'missing','gen-generate-valves':'yes'}}));installGeneratorPreferences(second.root,{storage:second.storage});assert.equal(second.controls[0].value,'50');assert.equal(second.controls[1].value,'flowing-waves');assert.equal(second.controls[2].checked,true);
});
test('editing a generator recipe saves it and storage failures are reported without clearing settings',()=>{
 const f=fixture(null);const errors=[];const prefs=installGeneratorPreferences(f.root,{storage:f.storage,onError:e=>errors.push(e.message)});
 f.controls[0].value='65';prefs.save();assert.equal(f.read().fields['gen-high'],'65');
 f.storage.setItem=()=>{throw Error('quota');};prefs.save();prefs.save();assert.equal(errors.length,1);
});
