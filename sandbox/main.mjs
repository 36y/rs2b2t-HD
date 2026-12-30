import { HdRenderer } from '../src/renderer.mjs';
import { createFixture, FIXTURE_CAMERA } from '../src/fixture.mjs';
import { QUALITY_PRESETS } from '../src/contract.mjs';
const $=id=>document.getElementById(id);
const canvas=$('view'), viewport=canvas.parentElement;
const status=$('status');
const presetDescriptions={low:'Lower rendering cost for modest hardware and multiple clients.',medium:'A lighter balance of detail, shadows and glow.',high:'Detailed surfaces, cascaded soft shadows, SSAO, bloom and atmospheric shading.',ultra:'Highest available shadow detail with three shadow cascades and full post-processing. More GPU memory and time.'};
let renderer, camera, paused=false,lastFrame=-Infinity,lastStats=performance.now(),frames=0,cpuTotal=0,lastUploadCount=0;
let scale=1, frameLimit=60;
let drag=null;
let target=[...FIXTURE_CAMERA.target], radius=1, yaw=0,pitch=0;
function resetCamera(){
  target=[...FIXTURE_CAMERA.target];
  const [x,y,z]=FIXTURE_CAMERA.position.map((v,i)=>v-target[i]);
  radius=Math.hypot(x,y,z); yaw=Math.atan2(x,z); pitch=Math.asin(y/radius);
  camera={...FIXTURE_CAMERA,position:[...FIXTURE_CAMERA.position],target:[...target]};
}
function updateCamera(){const flat=radius*Math.cos(pitch);camera.position=[target[0]+Math.sin(yaw)*flat,target[1]+Math.sin(pitch)*radius,target[2]+Math.cos(yaw)*flat];camera.target=target;}
function fail(error){status.textContent='Renderer unavailable';status.style.color='#eab29a';$('error').hidden=false;$('error-text').textContent=String(error?.message??error);console.error(error);}
function resize(){if(!renderer)return;const dpr=Math.min(devicePixelRatio||1,2);renderer.resize(Math.max(1,Math.round(canvas.clientWidth*dpr)),Math.max(1,Math.round(canvas.clientHeight*dpr)));}
function applyControls(){
  if(!renderer)return;
  renderer.configure({quality:$('quality').value,shadows:$('shadows').checked,fog:$('fog').checked,materials:$('materials').checked,water:$('water').checked,bloom:$('bloom').checked,ssao:$('ssao').checked,renderScale:scale});
  resize();
}
function choosePreset(){
  const quality=$('quality').value, preset=QUALITY_PRESETS[quality];
  frameLimit=preset.fpsLimit;$('fps').value=String(frameLimit);
  for(const key of ['shadows','fog','materials','water','bloom','ssao'])$(''+key).checked=Boolean(preset[key]);
  scale=preset.renderScale??1;$('scale').value=Math.round(scale*100);$('scale-value').textContent=`${Math.round(scale*100)}%`;
  $('preset-description').textContent=presetDescriptions[quality];applyControls();
}
function suspendState(){if(!renderer)return;if(paused||document.hidden)renderer.suspend();else{renderer.resume();lastFrame=-Infinity;lastStats=performance.now();frames=cpuTotal=0;}}
function frame(now){
  requestAnimationFrame(frame);
  if(!renderer||paused||document.hidden)return;
  const interval=frameLimit?1000/frameLimit:0;
  if(frameLimit&&now-lastFrame<interval-1)return;
  lastFrame=now;
  if(renderer.status==='lost'){status.textContent='Recovering graphics context';return;}
  if(renderer.status==='error'){fail('Graphics context recovery failed. Reload the preview.');return;}
  if(renderer.status!=='ready')return;
  try{
    const start=performance.now();renderer.render(camera,now/1000);const elapsed=performance.now()-start;
    frames++;cpuTotal+=elapsed;
    if(now-lastStats>=500){
      const s=renderer.stats;
      status.textContent='WebGL 2 · active';
      $('stat-fps').textContent=(frames*1000/(now-lastStats)).toFixed(0);
      $('stat-frame').textContent=(cpuTotal/frames).toFixed(2);
      $('stat-draws').textContent=String(s.drawCalls??'—');
      $('stat-tris').textContent=Number.isFinite(s.triangles)?Math.round(s.triangles).toLocaleString():'—';
      $('stat-memory').textContent=Number.isFinite(s.gpuBytes)?(s.gpuBytes/(1024*1024)).toFixed(1):'—';
      $('stat-upload').textContent=String(s.uploads??s.meshUploads??lastUploadCount??'—');
      lastStats=now;frames=0;cpuTotal=0;
    }
  }catch(err){paused=true;fail(err);}
}
try{
  resetCamera();renderer=new HdRenderer(canvas,{quality:'high'});const scene=createFixture();renderer.setScene(scene);lastUploadCount=scene.meshes.length;
  choosePreset();resize();renderer.render(camera,0);
  status.textContent='WebGL 2 · active';
  // Explicit test interface; not part of the public renderer API.
  window.__hdLab={renderer,scene,get camera(){return camera;},get paused(){return paused;},renderOnce:(time=0)=>renderer.render(camera,time)};
  new ResizeObserver(resize).observe(viewport);
  canvas.addEventListener('webglcontextlost',()=>{status.textContent='Graphics context lost';});
  canvas.addEventListener('webglcontextrestored',()=>{status.textContent='Graphics context restored';resize();suspendState();});
  $('quality').addEventListener('change',choosePreset);
  for(const key of ['shadows','fog','materials','water','bloom','ssao'])$(key).addEventListener('change',()=>renderer.configure({[key]:$(key).checked}));
  $('fps').addEventListener('change',()=>{frameLimit=Number($('fps').value);lastFrame=-Infinity;});
  $('scale').addEventListener('input',()=>{scale=Number($('scale').value)/100;$('scale-value').textContent=`${Math.round(scale*100)}%`;renderer.configure({renderScale:scale});resize();});
  $('reset').addEventListener('click',resetCamera);
  $('pause').addEventListener('click',()=>{paused=!paused;$('pause').textContent=paused?'Resume rendering':'Pause rendering';status.textContent=paused?'Rendering paused':'WebGL 2 · active';suspendState();});
  $('fullscreen').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await viewport.requestFullscreen();}catch(err){status.textContent='Fullscreen unavailable';}});
  canvas.addEventListener('pointerdown',e=>{drag={x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId);});
  canvas.addEventListener('pointermove',e=>{if(!drag)return; yaw-=(e.clientX-drag.x)*.008;pitch=Math.min(1.35,Math.max(.08,pitch+(e.clientY-drag.y)*.008));drag={x:e.clientX,y:e.clientY};updateCamera();});
  for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,()=>{drag=null;});
  canvas.addEventListener('wheel',e=>{e.preventDefault();radius=Math.min(180,Math.max(8,radius*Math.exp(e.deltaY*.001)));updateCamera();},{passive:false});
  canvas.addEventListener('keydown',e=>{if(e.key==='ArrowLeft')yaw+=.1;else if(e.key==='ArrowRight')yaw-=.1;else if(e.key==='ArrowUp')pitch=Math.min(1.35,pitch+.08);else if(e.key==='ArrowDown')pitch=Math.max(.08,pitch-.08);else return;e.preventDefault();updateCamera();});
  document.addEventListener('visibilitychange',suspendState);
  window.addEventListener('pagehide',e=>{if(!e.persisted)renderer.destroy();else renderer.suspend();});
  window.addEventListener('pageshow',e=>{if(e.persisted)suspendState();});
  requestAnimationFrame(frame);
}catch(error){fail(error);}
