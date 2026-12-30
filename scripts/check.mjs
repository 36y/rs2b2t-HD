import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
for(const dir of ['src','sandbox','test','scripts']) {
  for(const file of readdirSync(new URL('../'+dir+'/', import.meta.url))) {
    if(!file.endsWith('.mjs')) continue;
    const r=spawnSync(process.execPath,['--check',`${dir}/${file}`],{stdio:'inherit'});
    if(r.status!==0) process.exit(r.status??1);
  }
}
console.log('JavaScript syntax checks passed.');
