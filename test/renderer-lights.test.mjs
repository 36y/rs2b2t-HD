import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HdRenderer } from '../src/renderer.mjs';
// Minimal WebGL spy for point-light validation and uniform upload.
function spy(){
  let next=1;
  const constants=new Map();
  const gl=new Proxy({}, {get(_t,name){
    if(name==='NO_ERROR')return 0;
    if(typeof name==='string'&&/^[A-Z0-9_]+$/.test(name)){
      if(!constants.has(name))constants.set(name,next++);
      return constants.get(name);
    }
    return (...args)=>{
      if(name==='isContextLost')return false;
      if(name==='getError')return 0;
      if(name==='getParameter')return args[0]===gl.MAX_VIEWPORT_DIMS?[4096,4096]:4096;
      if(name==='checkFramebufferStatus')return gl.FRAMEBUFFER_COMPLETE;
      if(name==='getShaderParameter'||name==='getProgramParameter')return true;
      if(name.startsWith('create')||name==='getUniformLocation')return {id:next++};
    };
  }});
  return {canvas:{width:64,height:64,getContext:()=>gl,addEventListener(){},removeEventListener(){}}};
}
test('renderer validates and accepts point lights', () => {
  const r=new HdRenderer(spy().canvas,{quality:'low'});
  assert.equal(r.setPointLights([]),0);
  const light={position:[1,2,3],color:[1,.5,.2],radius:5,intensity:.8};
  assert.equal(r.setPointLights([light]),1);
  assert.throws(()=>r.setPointLights(Array(9).fill(light)),/at most 8/);
  assert.throws(()=>r.setPointLights([{...light,radius:0}]),/valid point light values/);
  assert.throws(()=>r.setPointLights([{...light,position:[0,NaN,0]}]),/values/);
  r.setMaterialLibrary({size:1,layers:1,albedo:new Uint8Array(4),normal:new Uint8Array(4),avgLuma:new Float32Array([1])});
  r.render({position:[0,2,4],target:[0,0,0],fov:1,near:.1,far:20},0);
  r.destroy();
});

