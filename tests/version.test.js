import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { APP_VERSION } from '../src/version.js';
test('visible app version agrees with the release manifest and cache URL',async()=>{
 const {version}=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
 assert.equal(APP_VERSION,version);
 assert.ok((await readFile(new URL('../index.html',import.meta.url),'utf8')).includes(`/src/app.js?v=${version}`));
});
