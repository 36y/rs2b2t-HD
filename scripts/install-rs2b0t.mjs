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
const modelTs = join(clientDir, 'src/client/dash3d/Model.ts');
const pix3dTs = join(clientDir, 'src/client/dash3d/Pix3D.ts');
if (!existsSync(clientTs) || !existsSync(worldTs) || !existsSync(modelTs) || !existsSync(pix3dTs)) {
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
  const crlf = original.includes('\r\n');
  const normalized = crlf ? original.replace(/\r\n/g, '\n') : original;
  let updated = patch(normalized);
  if (crlf) updated = updated.replace(/\n/g, '\r\n');
  if (updated !== original) {
    writeFileSync(file, updated);
    console.log(`patched ${file}`);
  }
  if (updated === original || normalized === original) {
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
  const renderAnchor = /([ \t]*)this\.world\?\.renderAll\(this\.camX, this\.camY, this\.camZ, level, this\.camYaw, this\.camPitch\);(\r?\n)/;
  if (!out.includes('beforeWorldRender(')) {
    if (!renderAnchor.test(out)) throw new Error('Client.ts render hook anchor not found (upstream source changed?)');
    out = out.replace(renderAnchor, '$1attachHdAdapter(this)?.beforeWorldRender(this.world);$2$1this.world?.renderAll(this.camX, this.camY, this.camZ, level, this.camYaw, this.camPitch);$2');
  }
  out = out.replace('afterWorldRender(this.world, this.areaGame, level, Pix3D);', 'afterWorldRender(this.world, this.areaGame, level, Pix3D, HdLocType);');
  if (!out.includes('attachHdAdapter(this)?.afterWorldRender')) {
    const afterAnchor = /([ \t]*this\.world\?\.renderAll\(this\.camX, this\.camY, this\.camZ, level, this\.camYaw, this\.camPitch\);)(\r?\n)/;
    if (!afterAnchor.test(out)) throw new Error('Client.ts hook anchor not found (upstream source changed?)');
    out = out.replace(afterAnchor, '$1$2        Pix3D.hdSkipRaster = false;$2        Model.hdSkipRaster = false;$2        attachHdAdapter(this)?.afterWorldRender(this.world, this.areaGame, level, Pix3D, HdLocType);$2');
  } else {
    if (!out.includes('Pix3D.hdSkipRaster = false;')) {
      out = out.replace(/([ \t]*)attachHdAdapter\(this\)\?\.afterWorldRender\(this\.world, this\.areaGame, level, Pix3D, HdLocType\);/, '$1Pix3D.hdSkipRaster = false;\n$1attachHdAdapter(this)?.afterWorldRender(this.world, this.areaGame, level, Pix3D, HdLocType);');
    }
    if (!out.includes('Model.hdSkipRaster = false;')) {
      out = out.replace(/([ \t]*)Pix3D\.hdSkipRaster = false;/, '$1Pix3D.hdSkipRaster = false;\n$1Model.hdSkipRaster = false;');
    }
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
  if (!out.includes('static hdSkipRaster')) {
    if (!out.includes(field)) throw new Error('World.ts skip-raster anchor not found');
    out = out.replace(field, field + '\n    static hdSkipRaster: boolean = false;');
  }
  if (!out.includes('hdChunkRevisions')) {
    const anchor = '    revision: number = 0;';
    out = out.replace(anchor, anchor + '\n    hdChunkRevisions: number[][][] | null = null;\n    hdLayoutEpoch: number = 0;\n    hdTerrainRevision: number = 0;');
  }
  const helperMarker = '    constructor(levelHeightmaps: Int32Array[][], maxTileZ: number, maxLevel: number, maxTileX: number) {';
  if (!out.includes('hdTouchChunk(')) {
    if (!out.includes(helperMarker)) throw new Error('World.ts constructor anchor not found');
    const helpers = `    hdResetChunks(): void {
        this.hdLayoutEpoch++;
        this.hdChunkRevisions = null;
    }

    hdTouchChunk(level: number, x: number, z: number): void {
        const tx = Math.max(0, Math.min(this.maxTileX - 1, x | 0));
        const tz = Math.max(0, Math.min(this.maxTileZ - 1, z | 0));
        const chunkCountX = Math.ceil(this.maxTileX / 26);
        const chunkCountZ = Math.ceil(this.maxTileZ / 26);
        if (!this.hdChunkRevisions) {
            this.hdChunkRevisions = [];
            for (let l = 0; l < this.maxTileLevel; l++) {
                const levelRevs: number[][] = [];
                for (let cx = 0; cx < chunkCountX; cx++) levelRevs.push(new Array(chunkCountZ).fill(0));
                this.hdChunkRevisions.push(levelRevs);
            }
        }
        const l0 = level < 0 ? 0 : Math.max(0, Math.min(this.maxTileLevel - 1, level));
        const l1 = level < 0 ? this.maxTileLevel - 1 : l0;
        const cx = (tx / 26) | 0, cz = (tz / 26) | 0;
        for (let l = l0; l <= l1; l++) {
            const levelRevs = this.hdChunkRevisions[l];
            if (!levelRevs) continue;
            for (let dx = -1; dx <= 1; dx++) {
                const nx = cx + dx;
                if (nx < 0 || nx >= chunkCountX) continue;
                for (let dz = -1; dz <= 1; dz++) {
                    const nz = cz + dz;
                    if (nz < 0 || nz >= chunkCountZ) continue;
                    levelRevs[nx][nz]++;
                }
            }
        }
    }

`;
    out = out.replace(helperMarker, helpers + helperMarker);
  }
  if (!out.includes('Model.hdSkipRaster = World.hdSkipRaster;')) {
    const renderMarker = '\n    renderAll(';
    const start = out.indexOf(renderMarker);
    if (start === -1) throw new Error('World.ts renderAll not found');
    const brace = out.indexOf('{', start + renderMarker.length);
    if (brace === -1) throw new Error('World.ts renderAll body not found');
    out = out.slice(0, brace + 1) + '\n        Model.hdSkipRaster = World.hdSkipRaster;\n        Pix3D.hdSkipRaster = World.hdSkipRaster;' + out.slice(brace + 1);
  } else if (!out.includes('Pix3D.hdSkipRaster = World.hdSkipRaster;')) {
    out = out.replace('Model.hdSkipRaster = World.hdSkipRaster;', 'Model.hdSkipRaster = World.hdSkipRaster;\n        Pix3D.hdSkipRaster = World.hdSkipRaster;');
  }
  const touches = {
    resetMap: 'this.hdResetChunks();',
    setGround: 'this.hdTouchChunk(level, x, z); this.hdTerrainRevision++;',
    setGroundDecor: 'this.hdTouchChunk(tileLevel, tileX, tileZ);',
    delGroundDecor: 'this.hdTouchChunk(level, x, z);',
    setObj: 'this.hdTouchChunk(level, stx, stz);',
    delObj: 'this.hdTouchChunk(level, x, z);',
    setWall: 'this.hdTouchChunk(level, tileX, tileZ);',
    delWall: 'this.hdTouchChunk(level, x, z);',
    setDecor: 'this.hdTouchChunk(level, tileX, tileZ);',
    delDecor: 'this.hdTouchChunk(level, x, z);',
    moveDecor: 'this.hdTouchChunk(level, x, z);',
    addScenery: 'this.hdTouchChunk(level, tileX, tileZ);',
    delLoc: 'this.hdTouchChunk(level, x, z);',
    pushDown: 'this.hdTouchChunk(-1, stx, stz);',
  };
  for (const [name, touch] of Object.entries(touches)) {
    const marker = `\n    ${name}(`;
    const start = out.indexOf(marker);
    if (start === -1) throw new Error(`World.ts method not found: ${name}`);
    const brace = out.indexOf('{', start + marker.length);
    if (brace === -1) throw new Error(`World.ts method body not found: ${name}`);
    let revAt = out.indexOf('this.revision++;', brace);
    if (revAt === -1 || revAt > brace + 200) {
      out = out.slice(0, brace + 1) + '\n        this.revision++;' + out.slice(brace + 1);
      revAt = out.indexOf('this.revision++;', brace);
    }
    const afterRev = revAt + 'this.revision++;'.length;
    const nearby = out.slice(afterRev, afterRev + 120);
    if (afterRev > brace && revAt < brace + 220 && !nearby.includes(touch.split(';')[0])) {
      out = out.slice(0, afterRev) + '\n        ' + touch + out.slice(afterRev);
    }
  }
  return out;
});

patchFile(modelTs, (src) => {
  let out = src;
  if (!out.includes('static hdSkipRaster')) {
    const anchor = '    static mouseCheck: boolean = false;';
    if (!out.includes(anchor)) throw new Error('Model.ts skip-raster anchor not found');
    out = out.replace(anchor, anchor + '\n    static hdSkipRaster: boolean = false;');
  }
  const pickReturn = `        if (Model.hdSkipRaster && !picking && typecode !== Model.trackTypecode) {
            return;
        }

`;
  if (!out.includes('Model.hdSkipRaster && !picking')) {
    const anchor = '        const centerX: number = Pix3D.originX;';
    if (!out.includes(anchor)) throw new Error('Model.ts worldRender anchor not found');
    out = out.replace(anchor, pickReturn + anchor);
  }
  if (!out.includes('Model.hdSkipRaster) {\n                if')) {
    const anchor = `            const zA: number = Model.vertexScreenZ[a];
            const zB: number = Model.vertexScreenZ[b];
            const zC: number = Model.vertexScreenZ[c];

`;
    if (!out.includes(anchor)) throw new Error('Model.ts render2 face anchor not found');
    out = out.replace(anchor, anchor + `            if (Model.hdSkipRaster) {
                if (!(clipped && (xA === -5000 || xB === -5000 || xC === -5000)) && picking && this.isMouseRoughlyInsideTriangle(Model.mouseX, Model.mouseY, yA, yB, yC, xA, xB, xC)) {
                    Model.pickedEntityTypecode[Model.pickedCount++] = typecode;
                    picking = false;
                }
                continue;
            }

`);
  }
  if (!out.includes('Model.hdSkipRaster) return;')) {
    const anchor = `        if (!this.facePriority) {`;
    if (!out.includes(anchor)) throw new Error('Model.ts render2 priority anchor not found');
    out = out.replace(anchor, '        if (Model.hdSkipRaster) return;\n\n' + anchor);
  }
  return out;
});

patchFile(pix3dTs, (src) => {
  let out = src;
  if (!out.includes('static hdSkipRaster')) {
    const anchor = '    static hclip: boolean = false;';
    if (!out.includes(anchor)) throw new Error('Pix3D.ts skip-raster anchor not found');
    out = out.replace(anchor, anchor + '\n    static hdSkipRaster: boolean = false;');
  }
  for (const name of ['gouraudTriangle', 'flatTriangle', 'textureTriangle']) {
    const marker = `static ${name}(`;
    const start = out.indexOf(marker);
    if (start === -1) throw new Error(`Pix3D.ts ${name} not found`);
    const brace = out.indexOf('{', start + marker.length);
    const after = out.slice(brace + 1, brace + 35);
    if (brace === -1) throw new Error(`Pix3D.ts ${name} body not found`);
    if (!after.includes('this.hdSkipRaster')) {
      out = out.slice(0, brace + 1) + '\n        if (this.hdSkipRaster) {\n            return;\n        }' + out.slice(brace + 1);
    }
  }
  return out;
});
console.log('rs2b0t HD integration patched.');
