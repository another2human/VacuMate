import { readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
// Run each file directly so test details remain visible in embedded Node hosts.
let failed = false;
for (const file of (await readdir('tests')).filter(f => f.endsWith('.test.js')).sort()) {
  console.log(`\n${file}`);
  const result = spawnSync(process.execPath, [`tests/${file}`], { stdio: 'inherit' });
  if (result.status !== 0) failed = true;
}
process.exitCode = failed ? 1 : 0;
