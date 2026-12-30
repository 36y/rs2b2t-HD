import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

function* javascriptFiles(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) yield* javascriptFiles(path);
    else if (entry.name.endsWith('.mjs')) yield path;
  }
}

for (const dir of ['src', 'sandbox', 'test', 'scripts']) {
  for (const file of javascriptFiles(dir)) {
    const r = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
    if (r.status !== 0) process.exit(r.status ?? 1);
  }
}
console.log('JavaScript syntax checks passed.');
