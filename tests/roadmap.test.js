import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeLibrary } from '../src/storage.js';
test('concurrent additions survive and conflicting edits or deletes are refused', () => {
  const a = {id:'a'}, b = {id:'b'};
  assert.deepEqual(mergeLibrary([], [a], [b]), [b,a]);
  for (const next of [[],[{...a,name:'local'}]])
    assert.throws(() => mergeLibrary([a],next,[{...a,name:'remote'}]), /Another tab/);
});
import { PlaybackEngine } from '../src/engine.js';
import { SimulatedDevice } from '../src/api.js';
import { generatePattern } from '../src/patterns.js';
import { backup, restore, sharedScript } from '../src/recovery.js';
import { writeLibrary } from '../src/storage.js';
import { rememberConnectionCode } from '../src/connections.js';

test('cap covers manual and automated speed, timer expires, built-in consent is per play', async () => {
  let now = 0;
  const engine = new PlaybackEngine({now:()=>now,interval:1});
  await engine.attach(new SimulatedDevice({delay:0}));
  engine.speedLimit = 20; engine.sessionMinutes = 1;
  engine.setValue('speed',70);
  assert.equal(engine.desired.speed,20);
  engine.load(generatePattern({low:60,high:80})); engine.start();
  assert.equal(engine.desired.speed,20);
  now = 60001; engine.tick();
  assert.equal(engine.desired.speed,0);
  await engine.stop();
  await engine.playBuiltin(1, () => false);
  assert.equal(engine.builtin,null);
  await engine.playBuiltin(1, limit => limit === 20);
  assert.equal(engine.builtin,1);
  await engine.stop();
  await engine.playBuiltin(1);
  assert.equal(engine.builtin,null);
});
test('backup round trip excludes credentials and sharing drops private metadata', () => {
  const create = () => {
    const map = new Map();
    return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  };
  const src = create(), dst = create(), item = generatePattern();
  item.name = 'private.mov'; item.experimental = {version:1,recipe:{file:'private.mov'}};
  writeLibrary([item],src); rememberConnectionCode('secret123',src);
  const data = backup(src);
  assert.ok(!JSON.stringify(data).includes('secret123'));
  assert.ok(!JSON.stringify(sharedScript(item)).includes('private.mov'));
  assert.deepEqual(restore(data,dst).patterns,data.patterns);
  assert.deepEqual(restore(data,dst).patterns,data.patterns);
  assert.throws(()=>restore({...data,sequences:[{}]},dst));
  assert.deepEqual(backup(dst).patterns,data.patterns);
});
import { pacedPath } from '../src/pacing-preview.js';
test('command preview samples at the selected rate, respects cap and starts on a held value', () => {
  const pattern = generatePattern({duration:4000});
  pattern.interpolation = 'linear';
  pattern.tracks.speed = [{at:0,value:0},{at:4000,value:100}];
  const d = pacedPath(pattern,{start:500,span:3000},{interval:500,rate:2,limit:45,offset:5},n=>n,n=>n);
  assert.equal(d,'M 500 0 H 1000 V 30 H 2000 V 45 H 3500');
});
test('partially failed restore rolls back writes and leaves credentials untouched', () => {
  const values = new Map(), item = generatePattern();
  const storage = {
    getItem:key=>values.get(key)??null,
    setItem(key,value) {
      if (key.includes('sequences')) throw Error('out of space');
      values.set(key,value);
    },
    removeItem:key=>values.delete(key)
  };
  rememberConnectionCode('preserve-me',storage);
  const original = [...values];
  assert.throws(()=>restore({...backup(storage),patterns:[item]},storage),/out of space/);
  assert.deepEqual([...values],original);
});
