import test from 'node:test';
import assert from 'node:assert/strict';
import { CONNECTIONS_KEY, readConnectionCodes, rememberConnectionCode, forgetConnectionCode, connectionCodeLabel } from '../src/connections.js';
function memory() { const data=new Map(); return { data, getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key) }; }
test('connection history persists separately and deduplicates most recently used codes',()=>{
 const store=memory();assert.deepEqual(readConnectionCodes(store),[]);
 rememberConnectionCode('first-code-1234',store);rememberConnectionCode('second-code-5678',store);
 assert.deepEqual(readConnectionCodes(store),['second-code-5678','first-code-1234']);
 rememberConnectionCode(' first-code-1234 ',store);
 assert.deepEqual(readConnectionCodes(store),['first-code-1234','second-code-5678']);
 assert.deepEqual([...store.data.keys()],[CONNECTIONS_KEY]);
});
test('history is capped at twenty unique codes',()=>{
 const store=memory();for(let i=0;i<25;i++)rememberConnectionCode(`test-code-${i}`,store);
 assert.equal(readConnectionCodes(store).length,20);assert.equal(readConnectionCodes(store)[0],'test-code-24');assert.equal(readConnectionCodes(store).at(-1),'test-code-5');
});
test('forget removes only the chosen saved copy and removes the storage key when empty',()=>{
 const store=memory();rememberConnectionCode('first-code',store);rememberConnectionCode('second-code',store);
 assert.deepEqual(forgetConnectionCode('first-code',store),['second-code']);assert.deepEqual(readConnectionCodes(store),['second-code']);
 forgetConnectionCode('second-code',store);assert.equal(store.data.has(CONNECTIONS_KEY),false);
});
test('malformed history is preserved and invalid input cannot be saved',()=>{
 const store=memory();store.setItem(CONNECTIONS_KEY,'{"invalid":true}');
 assert.throws(()=>readConnectionCodes(store));assert.throws(()=>rememberConnectionCode('valid-code',store));assert.equal(store.getItem(CONNECTIONS_KEY),'{"invalid":true}');
 store.removeItem(CONNECTIONS_KEY);
 for(const value of ['', 'with space', 'line\nbreak', 'quote"', 'quote\'', 'a'.repeat(2049)])assert.throws(()=>rememberConnectionCode(value,store));
 assert.deepEqual(readConnectionCodes(store),[]);
});
test('storage failures propagate without pretending a code was persisted',()=>{
 const store=memory();store.setItem=()=>{throw Error('Storage unavailable');};
 assert.throws(()=>rememberConnectionCode('example-code',store),/unavailable/);assert.deepEqual(readConnectionCodes(store),[]);
});
test('dropdown labels mask full codes, including short ones',()=>{
 assert.equal(connectionCodeLabel('example-code-abcd',0),'Code 1 · …abcd');
 assert.ok(!connectionCodeLabel('abcd',1).includes('abcd'));assert.ok(!connectionCodeLabel('long-unique-code',2).includes('long-unique-code'));
});
