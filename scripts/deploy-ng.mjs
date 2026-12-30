// Deploys the stable HD renderer into an existing rs2b0t-ng client.
// Usage: node scripts/deploy-ng.mjs <path-to-rs2b0t-ng> [--rollback <backup-dir>]
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const ngArg = args.find((a) => !a.startsWith('--'));
const rollbackIdx = args.indexOf('--rollback');
if (!ngArg) {
  console.error('Usage: node scripts/deploy-ng.mjs <path-to-rs2b0t-ng> [--rollback <backup-dir>]');
  process.exit(1);
}
const ng = resolve(ngArg);
const pkgPath = join(ng, 'package.json');
const clientTs = join(ng, 'src/client/shell/Client.ts');
const worldTs = join(ng, 'src/client/dash3d/World.ts');
if (!existsSync(pkgPath) || !existsSync(clientTs) || !existsSync(worldTs)) {
  console.error(`Not an rs2b0t-ng client checkout: ${ng}`);
  process.exit(1);
}
let pkg;
try { pkg = JSON.parse(readFileSync(pkgPath, 'utf8')); } catch { pkg = null; }
if (pkg?.name !== 'rs2b0t') {
  console.error(`Refusing to deploy: ${ng} package name is ${pkg?.name ?? 'unknown'}, expected rs2b0t`);
  process.exit(1);
}
if (resolve(ng) === resolve(repo)) {
  console.error('Refusing to deploy into the renderer development repository itself');
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupRoot = join(dirname(ng), `${basename(ng)}-hd-backups`);

function copyIfExists(from, to) {
  if (!existsSync(from)) return false;
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true, force: true });
  return true;
}
function removeIfExists(path) { if (existsSync(path)) rmSync(path, { recursive: true, force: true }); }

function run(cmd, cmdArgs, options = {}) {
  const result = spawnSync(cmd, cmdArgs, { stdio: 'inherit', ...options });
  return result.status === 0;
}

function restore(backupDir, manifest) {
  removeIfExists(join(ng, 'src/hd'));
  if (manifest.files.hd) cpSync(join(backupDir, 'src/hd'), join(ng, 'src/hd'), { recursive: true, force: true });
  if (manifest.files.clientTs) cpSync(join(backupDir, 'src/client/shell/Client.ts'), clientTs, { force: true });
  if (manifest.files.worldTs) cpSync(join(backupDir, 'src/client/dash3d/World.ts'), worldTs, { force: true });
  if (manifest.files.out && existsSync(join(backupDir, 'out'))) {
    removeIfExists(join(ng, 'out'));
    cpSync(join(backupDir, 'out'), join(ng, 'out'), { recursive: true, force: true });
  }
}

if (rollbackIdx >= 0) {
  const backupDir = resolve(args[rollbackIdx + 1] ?? '');
  const manifestPath = join(backupDir, 'manifest.json');
  if (!backupDir || !existsSync(manifestPath)) {
    console.error('Rollback usage: node scripts/deploy-ng.mjs <path-to-rs2b0t-ng> --rollback <backup-dir>');
    process.exit(1);
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (resolve(manifest.ng) !== resolve(ng)) {
    console.error(`Backup belongs to ${manifest.ng}, not ${ng}`);
    process.exit(1);
  }
  restore(backupDir, manifest);
  console.log(`Rolled back ${ng} from ${backupDir}`);
  process.exit(0);
}

mkdirSync(backupRoot, { recursive: true });
const backupDir = join(backupRoot, stamp);
mkdirSync(backupDir, { recursive: true });
const manifest = { ng, createdAt: new Date().toISOString(), files: {} };
for (const [key, rel] of [['clientTs', 'src/client/shell/Client.ts'], ['worldTs', 'src/client/dash3d/World.ts'], ['hd', 'src/hd'], ['out', 'out']]) {
  const src = join(ng, rel);
  if (!existsSync(src)) continue;
  mkdirSync(dirname(join(backupDir, rel)), { recursive: true });
  if (key === 'out') {
    cpSync(src, join(backupDir, 'out'), { recursive: true, force: true, preserveTimestamps: true });
  } else {
    cpSync(src, join(backupDir, rel), { recursive: true, force: true });
  }
  manifest.files[key] = true;
}
writeFileSync(join(backupDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

let target = 'proxy';
try { target = JSON.parse(readFileSync(join(ng, 'out/target.json'), 'utf8')).target ?? target; } catch {}
console.log(`Backup: ${backupDir}`);
console.log(`Installing HD sources into ${ng} ...`);
if (!run(process.execPath, [join(repo, 'scripts/install-rs2b0t.mjs'), ng])) {
  restore(backupDir, manifest);
  console.error('Installer failed; original NG files restored.');
  process.exit(1);
}
console.log(`Building NG client (TARGET=${target}) ...`);
const built = run('bun', ['run', 'build:bot'], { cwd: ng, env: { ...process.env, TARGET: target } });
if (!built) {
  restore(backupDir, manifest);
  console.error('Build failed; original NG client restored.');
  console.error(`Backup retained at ${backupDir}`);
  process.exit(1);
}
console.log('Deployment complete.');
console.log(`Rollback: node scripts/deploy-ng.mjs "${ng}" --rollback "${backupDir}"`);
