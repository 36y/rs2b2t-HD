import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createFixture, FIXTURE_CAMERA } from '../src/fixture.mjs';
import { validateScene, validateCamera } from '../src/contract.mjs';
function digest(scene){const h=createHash('sha256');for(const mesh of scene.meshes){h.update(mesh.id);for(const a of [mesh.positions,mesh.normals,mesh.colors,mesh.indices])h.update(Buffer.from(a.buffer,a.byteOffset,a.byteLength));}return h.digest('hex');}
test('offline scene is valid, bounded and repeatable',()=>{
  const a=createFixture(12345),b=createFixture(12345),c=createFixture(9876);
  assert.equal(validateScene(a),a);validateCamera(FIXTURE_CAMERA);
  assert.equal(digest(a),digest(b));assert.notEqual(digest(a),digest(c));
  const materials=new Set(a.meshes.map(m=>m.material));
  for(const kind of ['terrain','stone','wood','foliage','water'])assert.ok(materials.has(kind),kind);
  const triangles=a.meshes.reduce((total,m)=>total+m.indices.length/3,0);
  assert.ok(triangles>1000&&triangles<150000,`triangles ${triangles}`);
});
