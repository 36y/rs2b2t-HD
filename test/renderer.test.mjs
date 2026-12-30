import test from 'node:test';
import assert from 'node:assert/strict';
import { HdRenderer } from '../src/renderer.mjs';

// A spy backend verifies JS-side ownership/lifecycle only, not WebGL correctness.
function fakeCanvas(){
  const listeners=new Map(),calls=new Map(),constants=new Map();let lost=false,next=1;
  const gl=new Proxy({}, {get(_target,name){
    if(name==='NO_ERROR')return 0;
    if(typeof name==='string'&&/^[A-Z0-9_]+$/.test(name)){
      if(!constants.has(name))constants.set(name,next++);return constants.get(name);
    }
    return (...args)=>{
      calls.set(name,(calls.get(name)??0)+1);
      if(name==='isContextLost')return lost;
      if(name==='getError')return 0;
      if(name==='getParameter')return args[0]===gl.MAX_VIEWPORT_DIMS?[4096,4096]:4096;
      if(name==='checkFramebufferStatus')return gl.FRAMEBUFFER_COMPLETE;
      if(name==='getShaderParameter'||name==='getProgramParameter')return true;
      if(name.startsWith('create')||name==='getUniformLocation')return {id:next++};
      return undefined;
    };
  }});
  const canvas={width:640,height:480,getContext:type=>type==='webgl2'?gl:null,addEventListener:(type,cb)=>listeners.set(type,cb),removeEventListener:type=>listeners.delete(type)};
  return {canvas,calls,listeners,lose(){lost=true;listeners.get('webglcontextlost')({preventDefault(){}});},restore(){lost=false;listeners.get('webglcontextrestored')();}};
}
const mesh=revision=>({id:'test',revision,positions:new Float32Array([0,0,0,1,0,0,0,0,1]),normals:new Float32Array([0,1,0,0,1,0,0,1,0]),colors:new Float32Array([.4,.4,.4,.5,.5,.5,.6,.6,.6]),indices:new Uint32Array([0,2,1]),material:'terrain'});
const camera={position:[0,2,4],target:[0,0,0],fov:1,near:.1,far:20};
test('retained revisions, removal, pause, context restore and disposal',()=>{
  const mock=fakeCanvas();const r=new HdRenderer(mock.canvas,{quality:'low'});
  r.setScene({meshes:[mesh(0)]});assert.equal(r.stats.meshUploads,1);const bytes=r.stats.uploadedBytes;
  r.setScene({meshes:[mesh(0)]});assert.equal(r.stats.uploadedBytes,bytes);
  r.setScene({meshes:[mesh(1)]});assert.equal(r.stats.meshUploads,2);assert.equal(r.stats.meshCount,1);
  r.render(camera,0);assert.equal(r.stats.drawCalls,1);assert.equal(r.stats.triangles,1);assert.equal(r.stats.shadowDrawCalls,0);
  r.suspend();const frames=r.stats.frames;r.render(camera,1);assert.equal(r.stats.frames,frames);r.resume();
  mock.lose();assert.equal(r.status,'lost');assert.equal(r.stats.gpuBytes,0);mock.restore();assert.equal(r.status,'ready');assert.equal(r.stats.meshUploads,3);
  r.setScene({meshes:[]});assert.equal(r.stats.meshCount,0);
  r.destroy();assert.equal(r.status,'destroyed');assert.equal(r.stats.gpuBytes,0);assert.equal(mock.listeners.size,0);assert.throws(()=>r.render(camera,2),/destroyed/);r.destroy();
});
test('dynamic meshes retain resources and layer over static geometry',()=>{
  const mock=fakeCanvas();const r=new HdRenderer(mock.canvas,{quality:'low'});
  const staticMesh=mesh(0), dynamicMesh={...mesh(0),id:'dynamic'};
  r.setScene({meshes:[staticMesh]});
  r.setDynamic([dynamicMesh]);
  assert.equal(r.stats.meshCount,2);assert.equal(r.stats.meshUploads,2);
  r.render(camera,0);assert.equal(r.stats.drawCalls,2);
  r.setDynamic([dynamicMesh]);assert.equal(r.stats.meshUploads,2);
  r.setDynamic([{...dynamicMesh,revision:1}]);assert.equal(r.stats.meshUploads,3);
  r.setDynamic([]);assert.equal(r.stats.meshCount,1);assert.equal(r.stats.meshUploads,3);
  r.render(camera,0);assert.equal(r.stats.drawCalls,1);
  r.destroy();assert.equal(r.stats.gpuBytes,0);
});
test('unsupported context fails clearly',()=>assert.throws(()=>new HdRenderer({getContext:()=>null}),/WebGL 2 is unavailable/));
