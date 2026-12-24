import { readdir, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
const files = ['server.mjs', ...(await readdir('backend')).filter(f => f.endsWith('.mjs')).map(f => `backend/${f}`), ...(await readdir('src')).filter(f => f.endsWith('.js')).map(f => `src/${f}`)];
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) { process.stderr.write(result.stderr); process.exit(1); }
}
const html = await readFile('index.html', 'utf8'), app = (await Promise.all(files.map(file => readFile(file, 'utf8')))).join('\n');
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
if (new Set(ids).size !== ids.length) throw Error('Duplicate HTML IDs.');
for (const match of app.matchAll(/\$\('([^']+)'\)/g)) {
  if (!ids.includes(match[1]) && match[1] !== 'playhead') throw Error(`Missing HTML element: ${match[1]}`);
}
console.log(`Checked ${files.length} JavaScript modules and HTML control references.`);
