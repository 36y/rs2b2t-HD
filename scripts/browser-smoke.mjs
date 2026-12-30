// Optional integration test. Run in an environment with a real Chromium build.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
let browser,server;
const port=process.env.SMOKE_PORT??'4174';
try {
  const {chromium}=await import('playwright');
  server=spawn(process.execPath,['scripts/serve.mjs'],{env:{...process.env,PORT:port},stdio:['ignore','pipe','inherit']});
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Sandbox server timeout')),5000);server.stdout.once('data',()=>{clearTimeout(timer);resolve();});server.once('exit',code=>{clearTimeout(timer);reject(Error(`Sandbox server exited: ${code}`));});});
  browser=await chromium.launch({headless:true,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:1280,height:800}});const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${port}`);await page.waitForFunction(()=>window.__hdLab?.renderer.stats.frames>1,{timeout:15000});
  const result=await page.evaluate(()=>{
    const {renderer,scene,renderOnce}=window.__hdLab,gl=renderer.gl;
    const first={...renderer.stats};renderer.setScene(scene);const cached={...renderer.stats};
    renderer.configure({quality:'low'});renderOnce(0);const low={...renderer.stats};
    const rgba=new Uint8Array(4);gl.readPixels(renderer.stats.width>>1,renderer.stats.height>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
    renderer.configure({quality:'high'});renderOnce(0);const high={...renderer.stats};
    renderer.suspend();const frames=renderer.stats.frames;renderer.render(window.__hdLab.camera,1);const suspended=renderer.stats.frames===frames;renderer.resume();
    return {first,cached,low,high,suspended,rgba:Array.from(rgba),glError:gl.getError()};
  });
  assert.ok(result.first.drawCalls>0);assert.ok(result.first.triangles>0);
  assert.equal(result.cached.uploadedBytes,result.first.uploadedBytes,'unchanged geometry must not upload');
  assert.equal(result.low.shadowDrawCalls,0);assert.ok(result.high.shadowDrawCalls>0);
  assert.equal(result.suspended,true);assert.equal(result.glError,0);assert.deepEqual(errors,[]);
  await mkdir('artifacts',{recursive:true});await page.screenshot({path:'artifacts/sandbox.png'});
  console.log(JSON.stringify(result,null,2));console.log('Browser smoke passed; screenshot: artifacts/sandbox.png');
}catch(error){console.error(error);console.error('Optional smoke requires Playwright and an installed Chromium browser.');process.exitCode=1;}
finally{await browser?.close();server?.kill();}
