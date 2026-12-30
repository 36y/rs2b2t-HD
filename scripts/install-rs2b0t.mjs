// Installs the HD renderer, adapter and minimal client hooks into an rs2b0t checkout.
// Usage: node scripts/install-rs2b0t.mjs <path-to-rs2b0t> [--patch-only]
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = process.argv[2];
if (!target) {
  console.error('Usage: node scripts/install-rs2b0t.mjs <path-to-rs2b0t> [--patch-only]');
  process.exit(1);
}
const clientDir = resolve(target);
const patchOnly = process.argv.includes('--patch-only');
const clientTs = join(clientDir, 'src/client/shell/Client.ts');
const worldTs = join(clientDir, 'src/client/dash3d/World.ts');
if (!existsSync(clientTs) || !existsSync(worldTs)) {
  console.error(`Not an rs2b0t checkout: ${clientDir}`);
  process.exit(1);
}

if (!patchOnly) {
  const hdDir = join(clientDir, 'src/hd');
  rmSync(hdDir, { recursive: true, force: true });
  cpSync(join(root, 'src'), hdDir, { recursive: true });
  console.log(`installed renderer and adapter -> ${hdDir}`);
}

function patchFile(file, patch) {
  const original = readFileSync(file, 'utf8');
  const updated = patch(original);
  if (updated !== original) {
    writeFileSync(file, updated);
    console.log(`patched ${file}`);
  } else {
    console.log(`already patched ${file}`);
  }
}

patchFile(clientTs, (src) => {
  let out = src;
  const attachImport = "import { attachHdAdapter } from '#/hd/rs2b0t/bridge.mjs';\n";
  const locImport = "import HdLocType from '#/client/config/LocType.js';\n";
  if (!out.includes(attachImport)) out = attachImport + out;
  out = out.replace("import { LocType as HdLocType } from '#/client/config/LocType.js';\n", "");
  if (!out.includes(locImport)) out = locImport + out;
  const anchor = /([ \t]*this\.world\?\.renderAll\(this\.camX, this\.camY, this\.camZ, level, this\.camYaw, this\.camPitch\);)(\r?\n)/;
  const hook = '$1$2        attachHdAdapter(this)?.afterWorldRender(this.world, this.areaGame, level, Pix3D, HdLocType);$2';
  out = out.replace('afterWorldRender(this.world, this.areaGame, level, Pix3D);', 'afterWorldRender(this.world, this.areaGame, level, Pix3D, HdLocType);');
  if (!out.includes('attachHdAdapter(this)?.afterWorldRender')) {
    if (!anchor.test(out)) throw new Error('Client.ts hook anchor not found (upstream source changed?)');
    out = out.replace(anchor, hook);
  }
  const overlaysAnchor = /([ \t]*this\.otherOverlays\(\);)(\r?\n)([ \t]*this\.areaGame\?\.draw\(4, 4\);)/;
  if (!out.includes('afterGameOverlays')) {
    if (!overlaysAnchor.test(out)) throw new Error('Client.ts overlay hook anchor not found');
    out = out.replace(overlaysAnchor, '$1$2        attachHdAdapter(this)?.afterGameOverlays(this.areaGame);$2$3');
  }
  const frameAnchor = /([ \t]*if \(!this\.ingame\) \{\r?\n[ \t]*await this\.titleScreenDraw\(\);\r?\n[ \t]*\} else \{\r?\n[ \t]*this\.gameDraw\(\);\r?\n[ \t]*\})(\r?\n)/;
  if (!out.includes('afterClientFrame')) {
    if (!frameAnchor.test(out)) throw new Error('Client.ts frame hook anchor not found');
    out = out.replace(frameAnchor, '$1$2        attachHdAdapter(this)?.afterClientFrame(this.ingame, this.sceneState);$2');
  }
  return out;
});

patchFile(worldTs, (src) => {
  let out = src;
  const field = '    static maxLevel: number = 0;';
  if (!out.includes('    revision: number = 0;')) {
    if (!out.includes(field)) throw new Error('World.ts revision field anchor not found');
    out = out.replace(field, field + '\n    revision: number = 0;');
  }
  const methods = [
    'resetMap', 'setGround', 'setGroundDecor', 'delGroundDecor', 'setObj', 'delObj',
    'setWall', 'delWall', 'setDecor', 'delDecor', 'moveDecor', 'addScenery', 'delLoc',
  ];
  for (const name of methods) {
    const marker = `\n    ${name}(`;
    const start = out.indexOf(marker);
    if (start === -1) throw new Error(`World.ts method not found: ${name}`);
    const brace = out.indexOf('{', start + marker.length);
    if (brace === -1) throw new Error(`World.ts method body not found: ${name}`);
    const after = out.slice(brace + 1, brace + 30);
    if (after.includes('this.revision++')) continue;
    out = out.slice(0, brace + 1) + '\n        this.revision++;' + out.slice(brace + 1);
  }
  return out;
});
console.log('rs2b0t HD integration patched.');
