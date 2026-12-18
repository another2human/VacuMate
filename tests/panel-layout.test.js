import test from 'node:test';
import assert from 'node:assert/strict';
import { validateLayouts, readLayouts, saveLayouts, reconcilePanels, PanelLayout } from '../src/panel-layout.js';
const defaults = [{id:'speed',span:1,height:300},{id:'valves',span:1,height:200}];
test('layout storage round-trips workspace preferences and rejects malformed dimensions', () => {
 let raw; const storage={getItem:()=>raw,setItem:(key,value)=>{raw=value;}};
 const data={version:1,workspaces:{live:defaults}};saveLayouts(data,storage);assert.deepEqual(readLayouts(storage),data);
 for(const panel of [{...defaults[0],height:20},{...defaults[0],span:4},{...defaults[0],height:Infinity},{...defaults[0],id:'<script>'}]) assert.throws(()=>validateLayouts({version:1,workspaces:{live:[panel]}}));
 assert.throws(()=>validateLayouts({version:1,workspaces:{live:[defaults[0],defaults[0]]}}));
});
test('new panels get defaults without reviving removed panels or altering existing preferences',()=>{
 const saved=[{id:'old-panel',span:1,height:300},{id:'valves',span:2,height:500}];
 const result=reconcilePanels(saved,defaults);assert.deepEqual(result,[saved[1],defaults[0]]);result[0].height=1000;assert.equal(saved[1].height,500);
});
test('failed layout save keeps the editing draft and saved layout intact',()=>{
 const layout=Object.create(PanelLayout.prototype);Object.assign(layout,{editing:true,current:'live',draft:defaults,saved:{version:1,workspaces:{}},endGesture(){}});
 const previous=globalThis.localStorage;globalThis.localStorage={setItem(){throw Error('quota');}};
 try{assert.throws(()=>layout.save(),/quota/);assert.equal(layout.editing,true);assert.deepEqual(layout.saved.workspaces,{});}finally{globalThis.localStorage=previous;}
});
test('saving Reset removes only this workspace override so responsive defaults follow future updates',()=>{
 let raw;const previous=globalThis.localStorage;globalThis.localStorage={setItem(key,value){raw=value;}};
 const layout=Object.create(PanelLayout.prototype);Object.assign(layout,{editing:true,current:'live',draftDefault:true,draft:defaults,saved:{version:1,workspaces:{live:defaults,scripts:defaults}},endGesture(){},apply(){},status(){}});
 try{layout.save();assert.deepEqual(JSON.parse(raw).workspaces,{scripts:defaults});assert.equal(layout.editing,false);}finally{globalThis.localStorage=previous;}
});
