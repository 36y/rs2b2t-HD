import { MATERIALS, QUALITY_PRESETS, normalizeConfig, validateScene, validateCamera, validateDimensions } from './contract.mjs';
import { getDetailTextures } from './detail-textures.mjs';
import {
  sceneVertex, sceneFragment, depthVertex, depthFragment, skyVertex, skyFragment,
  postVertex, brightFragment, blurFragment, compositeFragment,
} from './shaders.mjs';

export { QUALITY_PRESETS };

const UNIT_Y = [0, 1, 0];
const GL_BYTES_PER_DEPTH_PIXEL = 4;
const emptyBounds = () => ({ min: [0,0,0], max: [0,0,0], center: [0,0,0], radius: 1 });

function multiply(out, a, b) {
  for (let i=0;i<4;i++) {
    const x=b[i*4], y=b[i*4+1], z=b[i*4+2], w=b[i*4+3];
    for(let j=0;j<4;j++) out[i*4+j]=a[j]*x+a[4+j]*y+a[8+j]*z+a[12+j]*w;
  }
  return out;
}
function perspective(out, fov, aspect, near, far) {
  out.fill(0);
  const f=1/Math.tan(fov/2);
  out[0]=f/aspect;
  out[5]=f;
  out[10]=(far+near)/(near-far);
  out[11]=-1;
  out[14]=2*far*near/(near-far);
  return out;
}
function orthographicBounds(out, minX, maxX, minY, maxY, near, far) {
  out.fill(0);
  out[0]=2/(maxX-minX); out[5]=2/(maxY-minY);
  out[10]=-2/(far-near);
  out[12]=-(maxX+minX)/(maxX-minX);
  out[13]=-(maxY+minY)/(maxY-minY);
  out[14]=-(far+near)/(far-near);
  out[15]=1;
  return out;
}
function transformPoint(m, x, y, z, out) {
  out[0]=m[0]*x+m[4]*y+m[8]*z+m[12];
  out[1]=m[1]*x+m[5]*y+m[9]*z+m[13];
  out[2]=m[2]*x+m[6]*y+m[10]*z+m[14];
  out[3]=m[3]*x+m[7]*y+m[11]*z+m[15];
  return out;
}
function lookAt(out, eye, target, up=UNIT_Y) {
  let zx=eye[0]-target[0],zy=eye[1]-target[1],zz=eye[2]-target[2];
  let len=Math.hypot(zx,zy,zz);
  zx/=len;zy/=len;zz/=len;
  let xx=up[1]*zz-up[2]*zy,xy=up[2]*zx-up[0]*zz,xz=up[0]*zy-up[1]*zx;
  len=Math.hypot(xx,xy,xz);
  if(len<1e-6) { xx=zy; xy=-zx; xz=0; len=Math.hypot(xx,xy,xz); }
  xx/=len;xy/=len;xz/=len;
  const yx=zy*xz-zz*xy, yy=zz*xx-zx*xz, yz=zx*xy-zy*xx;
  out[0]=xx;out[1]=yx;out[2]=zx;out[3]=0;
  out[4]=xy;out[5]=yy;out[6]=zy;out[7]=0;
  out[8]=xz;out[9]=yz;out[10]=zz;out[11]=0;
  out[12]=-xx*eye[0]-xy*eye[1]-xz*eye[2];
  out[13]=-yx*eye[0]-yy*eye[1]-yz*eye[2];
  out[14]=-zx*eye[0]-zy*eye[1]-zz*eye[2];out[15]=1;
  return out;
}
function planes(out,m) {
  for(let i=0;i<6;i++) {
    const row=Math.floor(i/2),sign=i%2?-1:1, offset=i*4;
    for(let j=0;j<4;j++) out[offset+j]=m[j*4+3]+sign*m[j*4+row];
    const len=Math.hypot(out[offset],out[offset+1],out[offset+2]);
    for(let j=0;j<4;j++) out[offset+j]/=len;
  }
}
function inFrustum(b,p) {
  for(let i=0;i<24;i+=4) {
    if(p[i]*b.center[0]+p[i+1]*b.center[1]+p[i+2]*b.center[2]+p[i+3]<-b.radius) return false;
  }
  return true;
}
function bounds(positions) {
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<positions.length;i+=3) for(let j=0;j<3;j++){
    min[j]=Math.min(min[j],positions[i+j]);max[j]=Math.max(max[j],positions[i+j]);
  }
  if(!positions.length) return emptyBounds();
  const center=min.map((v,i)=>(v+max[i])/2);
  const radius=Math.hypot(max[0]-center[0],max[1]-center[1],max[2]-center[2]);
  return {min,max,center,radius};
}
function transformBounds(b,t) {
  if(!t)return b;
  const tx=t[0],ty=t[1],tz=t[2],s=t[3],c=t[4];
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity,minZ=Infinity,maxZ=-Infinity;
  for(let i=0;i<8;i++){
    const x=(i&1)?b.max[0]:b.min[0],y=(i&2)?b.max[1]:b.min[1],z=(i&4)?b.max[2]:b.min[2];
    const px=x*c-z*s+tx,py=y+ty,pz=x*s+z*c+tz;
    if(px<minX)minX=px;if(px>maxX)maxX=px;
    if(py<minY)minY=py;if(py>maxY)maxY=py;
    if(pz<minZ)minZ=pz;if(pz>maxZ)maxZ=pz;
  }
  const min=[minX,minY,minZ],max=[maxX,maxY,maxZ];
  const center=[(minX+maxX)/2,(minY+maxY)/2,(minZ+maxZ)/2];
  return {min,max,center,radius:Math.hypot(maxX-center[0],maxY-center[1],maxZ-center[2])};
}
function unionBounds(iterable) {
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  let count=0;
  for(const item of iterable){
    for(let j=0;j<3;j++){min[j]=Math.min(min[j],item.bounds.min[j]);max[j]=Math.max(max[j],item.bounds.max[j]);}
    count++;
  }
  if(!count) return emptyBounds();
  const center=min.map((v,i)=>(v+max[i])/2);
  const radius=Math.hypot(max[0]-center[0],max[1]-center[1],max[2]-center[2]);
  return {min,max,center,radius};
}
function compile(gl,type,source) {
  const shader=gl.createShader(type);
  if(!shader) throw new Error('Unable to allocate shader');
  gl.shaderSource(shader,source);gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) {
    const log=gl.getShaderInfoLog(shader);gl.deleteShader(shader);
    throw new Error('HD shader compilation failed: '+log);
  }
  return shader;
}
function program(gl,vert,frag,names) {
  let v, f, p;
  try {
    v=compile(gl,gl.VERTEX_SHADER,vert);
    f=compile(gl,gl.FRAGMENT_SHADER,frag);
    p=gl.createProgram();
    if(!p) throw new Error('Unable to allocate GPU program');
    gl.attachShader(p,v);gl.attachShader(p,f);gl.linkProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS)) throw new Error('HD shader linking failed: '+gl.getProgramInfoLog(p));
    return {handle:p,u:Object.fromEntries(names.map(name=>[name,gl.getUniformLocation(p,name)]))};
  } catch(error) {
    if(p)gl.deleteProgram(p); throw error;
  } finally { if(v)gl.deleteShader(v);if(f)gl.deleteShader(f); }
}
function destroyMesh(gl, resource) {
  gl.deleteVertexArray(resource.vao);
  gl.deleteBuffer(resource.vertex);
  gl.deleteBuffer(resource.index);
}
function destroyPost(gl, post) {
  if(!post)return;
  for(const key of ['sceneFbo','brightFbo','blurAFbo','blurBFbo','refractFbo','msaaFbo'])if(post[key])gl.deleteFramebuffer(post[key]);
  for(const key of ['msaaColorRb','msaaDepthRb'])if(post[key])gl.deleteRenderbuffer(post[key]);
  for(const key of ['sceneColor','brightTex','blurATex','blurBTex','depthTex','refractColor','refractDepth'])if(post[key])gl.deleteTexture(post[key]);
}
function upload(gl, mesh) {
  const vao=gl.createVertexArray(),vertex=gl.createBuffer(),index=gl.createBuffer();
  const data={vao,vertex,index};
  try {
    if(!vao||!vertex||!index)throw new Error('Unable to allocate geometry buffers');
    const {positions,normals,colors,indices,uvs,splatUvs}=mesh;
    // One immutable VBO and one index buffer per mesh revision.
    const count=positions.length/3;
    const floats=9+(uvs?2:0)+(splatUvs?2:0), stride=floats*4;
    const uvOffset=9, splatOffset=uvs?11:9;
    const vertices=new Float32Array(count*floats);
    for(let v=0;v<count;v++){
      const i=v*3, j=v*floats;
      vertices[j]=positions[i];vertices[j+1]=positions[i+1];vertices[j+2]=positions[i+2];
      vertices[j+3]=normals[i];vertices[j+4]=normals[i+1];vertices[j+5]=normals[i+2];
      vertices[j+6]=colors[i];vertices[j+7]=colors[i+1];vertices[j+8]=colors[i+2];
      if(uvs){vertices[j+uvOffset]=uvs[v*2];vertices[j+uvOffset+1]=uvs[v*2+1];}
      if(splatUvs){vertices[j+splatOffset]=splatUvs[v*2];vertices[j+splatOffset+1]=splatUvs[v*2+1];}
    }
    gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,vertex);
    gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);
    for(let i=0;i<3;i++){
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i,3,gl.FLOAT,false,stride,i*12);
    }
    if(uvs){
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3,2,gl.FLOAT,false,stride,uvOffset*4);
    }
    if(splatUvs){
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4,2,gl.FLOAT,false,stride,splatOffset*4);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
    gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,null);
    if(gl.getError()!==gl.NO_ERROR)throw new Error('WebGL geometry upload failed (GPU memory or driver error)');
    const localBounds=bounds(positions);
    const transform=Array.isArray(mesh.transform)&&mesh.transform.length===5?mesh.transform.slice(0,5):null;
    return {...data,revision:mesh.revision??0, count:indices.length, bytes:vertices.byteLength+indices.byteLength,
      localBounds,transform,bounds:transformBounds(localBounds,transform),material:MATERIALS.indexOf(mesh.material),opacity:mesh.opacity??1, distance:0,
      textureId:mesh.textureId??null, splatTextureId:mesh.splatTextureId??null,
      alphaTest:!!mesh.alphaTest, cullBack:!!mesh.cullBack};
  } catch(error) {destroyMesh(gl,data);gl.bindVertexArray(null);throw error;}
}
function applyAnisotropy(gl,target,anisoExt,maxAniso){
  if(anisoExt&&maxAniso>1)gl.texParameterf(target,anisoExt.TEXTURE_MAX_ANISOTROPY_EXT,maxAniso);
}
function createTexture(gl, texture, anisoExt=null, maxAniso=1) {
  const handle=gl.createTexture();
  if(!handle)throw new Error('Unable to allocate texture');
  try {
    gl.bindTexture(gl.TEXTURE_2D,handle);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    applyAnisotropy(gl,gl.TEXTURE_2D,anisoExt,maxAniso);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,texture.width,texture.height,0,gl.RGBA,gl.UNSIGNED_BYTE,texture.data);
    gl.generateMipmap(gl.TEXTURE_2D);
    return {handle,bytes:texture.data.byteLength,width:texture.width,height:texture.height,data:texture.data};
  } catch(error) {gl.deleteTexture(handle);throw error;}
}
function createDetailArray(gl, data, size, layers, srgb, anisoExt, maxAniso) {
  const handle=gl.createTexture();
  if(!handle)throw new Error('Unable to allocate detail texture');
  try {
    gl.bindTexture(gl.TEXTURE_2D_ARRAY,handle);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_S,gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_T,gl.REPEAT);
    applyAnisotropy(gl,gl.TEXTURE_2D_ARRAY,anisoExt,maxAniso);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY,0,srgb?gl.SRGB8_ALPHA8:gl.RGBA8,size,size,layers,0,gl.RGBA,gl.UNSIGNED_BYTE,data);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    return {handle,bytes:data.byteLength};
  } catch(error) {gl.deleteTexture(handle);throw error;}
}
function syncGeometry(gl, meshes, previous, keepUnused=false, frame=0) {
  const next=new Map(), added=[];let uploaded=0;
  if(keepUnused)for(const [id,resource] of previous){resource.active=false;next.set(id,resource);}
  try {
    for(const mesh of meshes){
      const prior=previous.get(mesh.id);
      let resource=prior;
      if(!unchanged(resource,mesh)){
        resource=upload(gl,mesh);added.push(resource);uploaded+=resource.bytes;
        if(prior)destroyMesh(gl,prior);
      }
      if(keepUnused&&resource.localBounds&&Array.isArray(mesh.transform)&&mesh.transform.length===5){
        resource.transform=mesh.transform;
        resource.bounds=transformBounds(resource.localBounds,resource.transform);
      }
      resource.active=true;resource.lastUsed=frame;
      next.set(mesh.id,resource);
    }
  } catch(error){for(const resource of added)destroyMesh(gl,resource);throw error;}
  if(keepUnused){
    for(const [id,resource] of next){
      if(resource.active===false&&frame-(resource.lastUsed??frame)>300){destroyMesh(gl,resource);next.delete(id);}
    }
  } else {
    for(const [id,resource] of previous)if(next.get(id)!==resource)destroyMesh(gl,resource);
  }
  return {next,uploaded,uploadCount:added.length};
}
function unchanged(resource,mesh) {
  if(!resource)return false;
  // Stable IDs plus revisions are the resource key. An omitted revision is 0.
  return resource.revision===(mesh.revision??0);
}

/**
 * Standalone WebGL2 backend. A dedicated canvas is required.
 * Scene arrays remain owned by the host and must be immutable for each revision.
 */
function makePostTexture(gl, w, h) {
  const texture = gl.createTexture();
  if (!texture) throw new Error('Unable to allocate post texture');
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
  return texture;
}
function makePostDepth(gl, w, h) {
  const texture = gl.createTexture();
  if (!texture) throw new Error('Unable to allocate post depth texture');
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
  return texture;
}
function makePostTarget(gl, texture, depthTexture) {
  const framebuffer = gl.createFramebuffer();
  if (!framebuffer) throw new Error('Unable to allocate post framebuffer');
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  if (depthTexture) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTexture, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('HD post framebuffer unavailable');
  return framebuffer;
}

export class HdRenderer {
  constructor(canvas,options={}) {
    if(!canvas || typeof canvas.getContext!=='function')throw new TypeError('A dedicated canvas is required');
    this.canvas=canvas;
    this.config=normalizeConfig(options);
    this.gl=canvas.getContext('webgl2',{alpha:false,antialias:true,depth:true,stencil:false,preserveDrawingBuffer:false,powerPreference:'high-performance'});
    if(!this.gl)throw new Error('WebGL 2 is unavailable; keep the classic renderer active.');
    this.status='ready';this.lastError=null;this.suspended=false;
    this.requestedWidth=canvas.width||1;this.requestedHeight=canvas.height||1;
    this.resources=new Map();this.cachedScene={meshes:[]};this.sceneBounds=emptyBounds();
    this.dynamicResources=new Map();this.cachedDynamic=[];
    this.textures=new Map();this.whiteTexture=null;
    this.detailAlbedo=null;this.detailNormal=null;this.detailBytes=0;this.detailAvgLuma=null;this.detailLayers=8;
    this.cachedMaterialLibrary=null;this.themeName='temperate';
    this.anisoExt=null;this.maxAniso=1;
    this.stats={frames:0,drawCalls:0,shadowDrawCalls:0,triangles:0,gpuBytes:0,
      uploadedBytes:0,meshUploads:0,meshCount:0,visibleMeshes:0,shadowMapSize:0,width:0,height:0,cpuMs:0,
      gpuMs:0,gpuName:'unknown',hardwareAccelerated:false,timerQuery:false};
    this.view=new Float32Array(16);this.projection=new Float32Array(16);
    this.vp=new Float32Array(16);this.lightView=new Float32Array(16);
    this.lightOrtho=new Float32Array(16);this.lightVP=new Float32Array(16);
    this.lightVPs=new Float32Array(48);this.cascadeSplits=new Float32Array(3);
    this.lightFrustums=[new Float32Array(24),new Float32Array(24),new Float32Array(24)];
    this.cascadeCount=1;
    this.frustum=new Float32Array(24);
    this.opaque=[];this.transparent=[];this.water=[];
    this.pointLights=[];this.pointPositions=new Float32Array(24);this.pointColors=new Float32Array(24);this.pointRadii=new Float32Array(8);
    this.cascadeCorners=new Float32Array(24);this.cascadeQ=new Float32Array(4);
    this.terrainLayers=Int32Array.of(0,1,2,3);this.terrainCounts=Int32Array.of(1,1,1,1);
    this.modelLayers=Int32Array.of(-1,-1,2,3,4,-1,6,7,8,9,10,11,12,-1);
    this.timerExt=null;this.gpuPending=[];this.post=null;this.hdrSupported=false;
    this.onLost=(event)=>{
      event.preventDefault();
      if(this.status==='destroyed')return;
      this.status='lost';
      this.resources.clear();this.dynamicResources.clear();this.textures.clear();
      this.mainProgram=this.depthProgram=this.skyProgram=null;
      this.brightProgram=this.blurProgram=this.compositeProgram=null;
      this.post=null;this.postVao=null;this.whiteTexture=null;
      this.detailAlbedo=null;this.detailNormal=null;this.detailBytes=0;this.detailAvgLuma=null;
      this.pointLights=[];
    this.pointPositions=new Float32Array(24);
    this.pointColors=new Float32Array(24);
    this.pointRadii=new Float32Array(8);
    this.timerExt=null;this.gpuPending.length=0;this.stats.gpuMs=0;
    this.shadow=null;this.skyVao=null;this.stats.gpuBytes=0;this.stats.shadowMapSize=0;
    };
    this.onRestored=()=>{
      if(this.status==='destroyed')return;
      try {
        this.initialize();
        this.status='ready';
        this.setScene(this.cachedScene);
        this.setDynamic(this.cachedDynamic);
        if(this.cachedMaterialLibrary)this.setMaterialLibrary(this.cachedMaterialLibrary);
        this.status=this.suspended?'suspended':'ready';this.lastError=null;
      }catch(error){this.disposeGpu();this.status='error';this.lastError=error;}
    };
    canvas.addEventListener?.('webglcontextlost',this.onLost,false);
    canvas.addEventListener?.('webglcontextrestored',this.onRestored,false);
    try {this.initialize();} catch(error) {this.destroy();throw error;}
  }
  initialize(){
    const gl=this.gl;
    this.anisoExt=gl.getExtension('EXT_texture_filter_anisotropic')||gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic')||null;
    this.maxAniso=this.anisoExt?Math.min(16,gl.getParameter(this.anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT)):1;
    const debugInfo=gl.getExtension('WEBGL_debug_renderer_info');
    const gpuName=debugInfo?gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
    this.timerExt=gl.getExtension('EXT_disjoint_timer_query_webgl2')||null;
    this.stats.gpuName=String(gpuName??'unknown');
    this.stats.hardwareAccelerated=!/swiftshader|llvmpipe|software|microsoft basic render/i.test(this.stats.gpuName);
    this.stats.timerQuery=!!this.timerExt;
    this.mainProgram=program(gl,sceneVertex,sceneFragment,[
      'uViewProjection','uView','uLightProjection[0]','uMeshOffset','uMeshYaw','uShadowMap','uTexture','uSplatMap','uHasTexture','uHasSplat',
      'uAlphaTest','uCascadeCount','uCascadeSplits[0]','uDetailAlbedo','uDetailNormal','uDetailAvgLuma[0]',
      'uCamera','uSunDirection','uSunColor','uFogColor','uFogDensity','uTime','uExposure','uAmbientStrength',
      'uAmbientSkyColor','uAmbientGroundColor','uOpacity','uMaterial','uMaterials','uWater','uShadowKernel','uDirect',
      'uShadowTexel','uRefractColor','uRefractDepth','uHasRefraction','uResolution',
      'uAssetLibrary','uTerrainLayers','uTerrainCounts','uModelLayers[0]','uWaterSurface','uWaterDepthColor',
      'uWaterFoamColor','uWaterFresnel','uWaterOpacity','uWaterSpecStrength','uWaterSpecGloss',
      'uWaterNormalStrength','uWaterDuration','uPointCount','uPointPos[0]','uPointColor[0]','uPointRadius[0]','uWaterNormalA','uWaterNormalB','uWaterFoamLayer']);
    this.depthProgram=program(gl,depthVertex,depthFragment,['uLightProjection','uMeshOffset','uMeshYaw']);
    this.skyProgram=program(gl,skyVertex,skyFragment,[
      'uFogColor','uSunColor','uSunDirection','uCamera','uForward','uRight','uUp','uTanFov','uAspect','uExposure','uDirect']);
    this.hdrSupported=!!gl.getExtension('EXT_color_buffer_float');
    if(this.hdrSupported){
      try {
        this.brightProgram=program(gl,postVertex,brightFragment,['uScene','uExposure']);
        this.blurProgram=program(gl,postVertex,blurFragment,['uImage','uDirection']);
        this.compositeProgram=program(gl,postVertex,compositeFragment,[
          'uScene','uBloom','uDepth','uProjection','uResolution','uNear','uFar','uTanFov','uAspect','uSSAO','uFXAA',
          'uExposure','uBloomStrength']);
        this.postVao=gl.createVertexArray();
        if(!this.postVao)throw new Error('Unable to allocate post geometry');
      } catch(error) {
        this.hdrSupported=false;
        this.brightProgram=this.blurProgram=this.compositeProgram=null;
        if(this.postVao){gl.deleteVertexArray(this.postVao);this.postVao=null;}
      }
    }
    this.skyVao=gl.createVertexArray();
    if(!this.skyVao)throw new Error('Unable to allocate sky geometry');
    this.whiteTexture=gl.createTexture();
    if(!this.whiteTexture)throw new Error('Unable to allocate fallback texture');
    gl.bindTexture(gl.TEXTURE_2D,this.whiteTexture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
    gl.bindTexture(gl.TEXTURE_2D,null);
    const details=getDetailTextures();
    this.detailAlbedo=createDetailArray(gl,details.albedo,details.size,details.layers,true,this.anisoExt,this.maxAniso);
    this.detailNormal=createDetailArray(gl,details.normal,details.size,details.layers,false,this.anisoExt,this.maxAniso);
    this.detailBytes=details.albedo.byteLength+details.normal.byteLength;
    this.detailAvgLuma=details.avgLuma;
    this.detailLayers=details.layers??8;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY,null);
    this.createShadow();
    this.resize(this.requestedWidth,this.requestedHeight);
    gl.clearDepth(1);
    gl.disable(gl.CULL_FACE);
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
  }
  createShadow(){
    const gl=this.gl;
    const size=this.config.shadows?Math.min(this.config.shadowResolution,gl.getParameter(gl.MAX_TEXTURE_SIZE)):1;
    const cascades=this.config.shadows?this.config.shadowCascades:1;
    if(this.shadow?.size===size&&this.shadow.cascades===cascades)return;
    const texture=gl.createTexture(),framebuffer=gl.createFramebuffer();
    try {
      if(!texture||!framebuffer)throw new Error('Unable to allocate shadow map');
      gl.bindTexture(gl.TEXTURE_2D_ARRAY,texture);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texImage3D(gl.TEXTURE_2D_ARRAY,0,gl.DEPTH_COMPONENT24,size,size,cascades,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
      gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,texture,0,0);
      gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('HD shadow framebuffer unavailable');
      if(gl.getError()!==gl.NO_ERROR)throw new Error('HD shadow texture allocation failed');
      gl.clear(gl.DEPTH_BUFFER_BIT);
      const previous=this.shadow;
      this.shadow={size,cascades,texture,framebuffer};
      if(previous){gl.deleteFramebuffer(previous.framebuffer);gl.deleteTexture(previous.texture);}
      this.updateMemoryStats();
    } catch(error){if(texture)gl.deleteTexture(texture);if(framebuffer)gl.deleteFramebuffer(framebuffer);throw error;}
    finally {gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.bindTexture(gl.TEXTURE_2D_ARRAY,null);}
  }
  createPostTargets(width,height){
    const gl=this.gl;
    const bw=Math.max(1,width>>1),bh=Math.max(1,height>>1);
    if(this.post&&this.post.width===width&&this.post.height===height)return;
    const next={width,height,bloomWidth:bw,bloomHeight:bh};
    try {
      next.sceneColor=makePostTexture(gl,width,height);
      next.brightTex=makePostTexture(gl,bw,bh);
      next.blurATex=makePostTexture(gl,bw,bh);
      next.blurBTex=makePostTexture(gl,bw,bh);
      next.depthTex=makePostDepth(gl,width,height);
      next.sceneFbo=makePostTarget(gl,next.sceneColor,next.depthTex);
      next.brightFbo=makePostTarget(gl,next.brightTex,null);
      next.blurAFbo=makePostTarget(gl,next.blurATex,null);
      next.blurBFbo=makePostTarget(gl,next.blurBTex,null);
      const previous=this.post;
      this._msaaFailed=false;
      this.post=next;
      if(previous)destroyPost(gl,previous);
      this.updateMemoryStats();
    } catch(error) {
      destroyPost(gl,next);
      throw error;
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.bindTexture(gl.TEXTURE_2D,null);
    }
  }
  ensureRefractionTargets(){
    const p=this.post;
    if(!p)return false;
    if(p.refractFbo)return true;
    const gl=this.gl;
    try {
      p.refractColor=makePostTexture(gl,p.width,p.height);
      p.refractDepth=makePostDepth(gl,p.width,p.height);
      p.refractFbo=makePostTarget(gl,p.refractColor,p.refractDepth);
      this.updateMemoryStats();
      return true;
    } catch(error) {
      destroyPost(gl,p);
      this.post=null;
      this.hdrSupported=false;
      return false;
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.bindTexture(gl.TEXTURE_2D,null);
    }
  }
  ensureMsaaTargets(){
    const p=this.post;
    if(!p)return false;
    if(p.msaaFbo)return true;
    if(this._msaaFailed)return false;
    const gl=this.gl;
    try {
      const samples=Math.min(4,gl.getParameter(gl.MAX_SAMPLES)||0);
      if(samples<2)throw new Error('MSAA unavailable');
      const color=gl.createRenderbuffer(),depth=gl.createRenderbuffer(),fbo=gl.createFramebuffer();
      if(!color||!depth||!fbo)throw new Error('MSAA allocation failed');
      gl.bindRenderbuffer(gl.RENDERBUFFER,color);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER,samples,gl.RGBA16F,p.width,p.height);
      gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER,samples,gl.DEPTH_COMPONENT24,p.width,p.height);
      gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.RENDERBUFFER,color);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('MSAA framebuffer unavailable');
      p.msaaFbo=fbo;p.msaaColorRb=color;p.msaaDepthRb=depth;p.msaaSamples=samples;
      this.updateMemoryStats();
      return true;
    } catch(error) {
      this._msaaFailed=true;
      try{if(p.msaaFbo)gl.deleteFramebuffer(p.msaaFbo);if(p.msaaColorRb)gl.deleteRenderbuffer(p.msaaColorRb);if(p.msaaDepthRb)gl.deleteRenderbuffer(p.msaaDepthRb);}catch{}
      p.msaaFbo=p.msaaColorRb=p.msaaDepthRb=null;
      return false;
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.bindRenderbuffer(gl.RENDERBUFFER,null);
    }
  }
  updateMemoryStats(){
    let bytes=(this.shadow?.size??0)**2*GL_BYTES_PER_DEPTH_PIXEL*(this.shadow?.cascades??1);
    for(const mesh of this.resources.values())bytes+=mesh.bytes;
    let activeDynamic=0;
    for(const mesh of this.dynamicResources.values()){
      bytes+=mesh.bytes;
      if(mesh.active!==false)activeDynamic++;
    }
    for(const texture of this.textures.values())bytes+=texture.bytes;
    bytes+=this.detailBytes;
    if(this.post){
      const p=this.post;
      bytes+=p.width*p.height*12+(p.refractColor?p.width*p.height*12:0)+p.bloomWidth*p.bloomHeight*8*3;
      if(p.msaaFbo)bytes+=p.width*p.height*12*(p.msaaSamples??4);
    }
    this.stats.gpuBytes=bytes;
    this.stats.meshCount=this.resources.size+activeDynamic;
    this.stats.shadowMapSize=this.config.shadows?(this.shadow?.size??0):0;
  }
  assertAlive(){if(this.status==='destroyed')throw new Error('Renderer has been destroyed');}
  setScene(scene){
    this.assertAlive();
    validateScene(scene);
    if(this.status==='lost'){this.cachedScene=scene;return this.stats;}
    if(this.status==='error')throw this.lastError??new Error('Renderer unavailable');
    const gl=this.gl;
    let uploaded=0,uploadCount=0;
    const nextTextures=new Map(),newTextures=[];
    try {
      if(scene.textures){
        for(const texture of scene.textures){
          let resource=this.textures.get(texture.id);
          if(!resource||resource.data!==texture.data||resource.width!==texture.width||resource.height!==texture.height){
            resource=createTexture(gl,texture,this.anisoExt,this.maxAniso);newTextures.push(resource);uploaded+=resource.bytes;
          }
          nextTextures.set(texture.id,resource);
        }
      }
      const synced=syncGeometry(gl,scene.meshes,this.resources);
      uploaded+=synced.uploaded;uploadCount+=synced.uploadCount;
      for(const [id,texture] of this.textures)if(nextTextures.get(id)!==texture)gl.deleteTexture(texture.handle);
      this.textures=nextTextures;
      this.resources=synced.next;this.cachedScene=scene;this.sceneBounds=unionBounds(synced.next.values());
    } catch(error){
      for(const texture of newTextures)gl.deleteTexture(texture.handle);
      gl.bindTexture(gl.TEXTURE_2D,null);throw error;
    }
    gl.bindTexture(gl.TEXTURE_2D,null);
    this.stats.uploadedBytes+=uploaded;this.stats.meshUploads+=uploadCount;this.updateMemoryStats();
    return this.stats;
  }
  setDynamic(meshes){
    this.assertAlive();
    if(!Array.isArray(meshes))throw new TypeError('setDynamic expects an array of meshes');
    validateScene({meshes});
    if(this.status==='lost'){this.cachedDynamic=meshes;return this.stats;}
    if(this.status==='error')throw this.lastError??new Error('Renderer unavailable');
    const synced=syncGeometry(this.gl,meshes,this.dynamicResources,true,this.stats.frames);
    this.dynamicResources=synced.next;this.cachedDynamic=meshes;
    this.stats.uploadedBytes+=synced.uploaded;this.stats.meshUploads+=synced.uploadCount;
    this.updateMemoryStats();
    return this.stats;
  }
  configure(options={}){
    this.assertAlive();
    const previous=this.config;this.config=normalizeConfig(options,previous);
    if(this.status!=='lost'&&this.status!=='error'){
      try {this.createShadow();this.resize(this.requestedWidth,this.requestedHeight);}
      catch(error){this.config=previous;this.createShadow();this.resize(this.requestedWidth,this.requestedHeight);throw error;}
    }
    return this.config;
  }
  setTheme(name){
    if(typeof name!=='string'||!name)throw new TypeError('theme name must be a non-empty string');
    this.themeName=name;
    return this.themeName;
  }
  setPointLights(lights){
    this.assertAlive();
    if(!Array.isArray(lights)||lights.length>8)throw new RangeError('point lights must be an array of at most 8');
    const next=[];
    for(const light of lights){
      if(!light||!Array.isArray(light.position)||light.position.length<3||!Array.isArray(light.color)||light.color.length<3)throw new TypeError('invalid point light');
      const position=light.position.slice(0,3).map(Number),color=light.color.slice(0,3).map(Number);
      const radius=Number(light.radius),intensity=Number(light.intensity??1);
      if(![...position,...color,radius,intensity].every(Number.isFinite)||radius<=0)throw new RangeError('invalid point light values');
      next.push({position,color:color.map((v)=>v*intensity),radius});
    }
    this.pointLights=next;
    return this.pointLights.length;
  }
  setMaterialLibrary(library){
    this.assertAlive();
    if(!library||typeof library!=='object')throw new TypeError('material library must be an object');
    const {size,layers,albedo,normal,avgLuma}=library;
    if(!Number.isInteger(size)||size<1||size>1024)throw new RangeError('material library size');
    if(!Number.isInteger(layers)||layers<1||layers>32)throw new RangeError('material library layers');
    if(!(albedo instanceof Uint8Array)||albedo.length!==size*size*4*layers)throw new RangeError('material library albedo');
    if(!(normal instanceof Uint8Array)||normal.length!==size*size*4*layers)throw new RangeError('material library normal');
    if(!(avgLuma instanceof Float32Array)||avgLuma.length<layers)throw new RangeError('material library avgLuma');
    this.cachedMaterialLibrary=library;
    if(this.status==='lost'||this.status==='error')return {layers,size};
    const gl=this.gl;
    const nextAlbedo=createDetailArray(gl,albedo,size,layers,true,this.anisoExt,this.maxAniso);
    let nextNormal;
    try{nextNormal=createDetailArray(gl,normal,size,layers,false,this.anisoExt,this.maxAniso);}
    catch(error){gl.deleteTexture(nextAlbedo.handle);throw error;}
    const previousAlbedo=this.detailAlbedo,previousNormal=this.detailNormal;
    this.detailAlbedo=nextAlbedo;this.detailNormal=nextNormal;
    this.detailBytes=albedo.byteLength+normal.byteLength;
    const lum=new Float32Array(32);
    lum.set(avgLuma.subarray(0,Math.min(32,avgLuma.length)));
    this.detailAvgLuma=lum;this.detailLayers=layers;
    if(previousAlbedo)gl.deleteTexture(previousAlbedo.handle);
    if(previousNormal)gl.deleteTexture(previousNormal.handle);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY,null);
    this.updateMemoryStats();
    return {layers,size};
  }
  resize(width,height){
    this.assertAlive();
    const size=validateDimensions(width,height);
    this.requestedWidth=size.width;this.requestedHeight=size.height;
    if(this.status==='lost')return;
    const max=this.gl.getParameter(this.gl.MAX_VIEWPORT_DIMS);
    const limit=this.gl.getParameter(this.gl.MAX_RENDERBUFFER_SIZE);
    const w=Math.max(1,Math.min(Math.round(size.width*this.config.renderScale),max[0],limit));
    const h=Math.max(1,Math.min(Math.round(size.height*this.config.renderScale),max[1],limit));
    if(this.canvas.width!==w)this.canvas.width=w;
    if(this.canvas.height!==h)this.canvas.height=h;
    this.stats.width=w;this.stats.height=h;
    if(this.hdrSupported){
      try {
        this.createPostTargets(w,h);
      } catch(error) {
        if(this.post){destroyPost(this.gl,this.post);this.post=null;}
        this.hdrSupported=false;
      }
    }
  }
  suspend(){
    this.assertAlive();this.suspended=true;
    if(this.status==='ready')this.status='suspended';
  }
  resume(){
    this.assertAlive();this.suspended=false;
    if(this.status==='suspended')this.status='ready';
  }
  prepareCascades(camera,shadowFar){
    const n=Math.max(1,Math.min(3,this.config.shadowCascades|0,this.shadow?.cascades??1));
    this.cascadeCount=n;
    const near=Math.max(0.001,camera.near);
    const far=Math.max(near+0.05,Math.min(shadowFar,camera.far,this.config.maxDrawDistance));
    const pos=camera.position,target=camera.target,camUp=camera.up??UNIT_Y;
    let fx=target[0]-pos[0],fy=target[1]-pos[1],fz=target[2]-pos[2];
    const fl=Math.hypot(fx,fy,fz)||1;fx/=fl;fy/=fl;fz/=fl;
    let rx=camUp[1]*fz-camUp[2]*fy,ry=camUp[2]*fx-camUp[0]*fz,rz=camUp[0]*fy-camUp[1]*fx;
    const rl=Math.hypot(rx,ry,rz)||1;rx/=rl;ry/=rl;rz/=rl;
    const ux=ry*fz-rz*fy,uy=rz*fx-rx*fz,uz=rx*fy-ry*fx;
    const aspect=this.canvas.width/this.canvas.height;
    const tanFov=Math.tan(camera.fov/2);
    const sun=this.config.sunDirection;
    const sunUp=Math.abs(sun[1])>0.99?[0,0,1]:UNIT_Y;
    const corners=this.cascadeCorners;
    const q=this.cascadeQ;
    for(let c=0;c<3;c++){
      if(c>=n){
        this.lightVPs.set(this.lightVPs.subarray((n-1)*16,n*16),c*16);
        this.cascadeSplits[c]=far;
        continue;
      }
      const split=c===n-1?far:near*Math.pow(far/near,(c+1)/n);
      this.cascadeSplits[c]=split;
      const z0=c===0?near:this.cascadeSplits[c-1];
      let k=0,cx=0,cy=0,cz=0;
      for(let iz=0;iz<2;iz++){
        const z=iz?split:z0,h=z*tanFov,w=h*aspect;
        for(let iy=-1;iy<=1;iy+=2)for(let ix=-1;ix<=1;ix+=2){
          const px=pos[0]+fx*z+rx*ix*w+ux*iy*h;
          const py=pos[1]+fy*z+ry*ix*w+uy*iy*h;
          const pz=pos[2]+fz*z+rz*ix*w+uz*iy*h;
          corners[k++]=px;corners[k++]=py;corners[k++]=pz;cx+=px;cy+=py;cz+=pz;
        }
      }
      cx/=8;cy/=8;cz/=8;
      let radius=0;
      for(let i=0;i<8;i++){
        const d=Math.hypot(corners[i*3]-cx,corners[i*3+1]-cy,corners[i*3+2]-cz);
        if(d>radius)radius=d;
      }
      const dist=radius+2;
      lookAt(this.lightView,[cx+sun[0]*dist,cy+sun[1]*dist,cz+sun[2]*dist],[cx,cy,cz],sunUp);
      let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity,minZ=Infinity,maxZ=-Infinity;
      for(let i=0;i<8;i++){
        transformPoint(this.lightView,corners[i*3],corners[i*3+1],corners[i*3+2],q);
        minX=Math.min(minX,q[0]);maxX=Math.max(maxX,q[0]);
        minY=Math.min(minY,q[1]);maxY=Math.max(maxY,q[1]);
        minZ=Math.min(minZ,q[2]);maxZ=Math.max(maxZ,q[2]);
      }
      const pad=0.05;
      const nearZ=Math.max(0.01,-maxZ-pad);
      const farZ=Math.max(nearZ+0.05,-minZ+pad);
      orthographicBounds(this.lightOrtho,minX-pad,maxX+pad,minY-pad,maxY+pad,nearZ,farZ);
      multiply(this.lightVP,this.lightOrtho,this.lightView);
      this.lightVPs.set(this.lightVP,c*16);
      planes(this.lightFrustums[c],this.lightVP);
    }
  }
  render(inputCamera,timeSeconds=0){
    this.assertAlive();
    if(this.status!=='ready'||this.gl.isContextLost())return this.stats;
    if(typeof timeSeconds!=='number'||!Number.isFinite(timeSeconds))throw new TypeError('timeSeconds must be finite');
    const camera=validateCamera(inputCamera),gl=this.gl,config=this.config;
    const start=performance.now();
    const far=Math.max(camera.near+0.01,Math.min(camera.far,config.maxDrawDistance));
    perspective(this.projection,camera.fov,this.canvas.width/this.canvas.height,camera.near,far);
    lookAt(this.view,camera.position,camera.target,camera.up??UNIT_Y);
    multiply(this.vp,this.projection,this.view);planes(this.frustum,this.vp);
    const stats=this.stats;
    stats.drawCalls=0;stats.shadowDrawCalls=0;stats.triangles=0;stats.visibleMeshes=0;
    const stats0=stats;
    let timerQuery=null;
    if(this.timerExt&&this.gpuPending.length<4){
      timerQuery=gl.createQuery();
      if(timerQuery)gl.beginQuery(this.timerExt.TIME_ELAPSED_EXT,timerQuery);else timerQuery=null;
    }
    const useShadows=config.shadows&&config.shadowKernel>0;
    if(useShadows) {
      this.prepareCascades(camera,config.shadowDistance);
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.shadow.framebuffer);
      gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LESS);gl.depthMask(true);
      gl.disable(gl.BLEND);gl.disable(gl.CULL_FACE);
      gl.useProgram(this.depthProgram.handle);
      gl.colorMask(false,false,false,false);
      gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1.0,1.8);
      for(let c=0;c<this.cascadeCount;c++){
        gl.framebufferTextureLayer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,this.shadow.texture,0,c);
        gl.viewport(0,0,this.shadow.size,this.shadow.size);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        this.lightVP.set(this.lightVPs.subarray(c*16,c*16+16));
        gl.uniformMatrix4fv(this.depthProgram.u.uLightProjection,false,this.lightVP);
        const frustum=this.lightFrustums[c];
        for(const map of [this.resources,this.dynamicResources]){
          for(const r of map.values()){
            if(r.active===false||r.opacity<1||r.material===5||!r.count||!inFrustum(r.bounds,frustum))continue;
            const dt=r.transform;
            gl.uniform3f(this.depthProgram.u.uMeshOffset,dt?dt[0]:0,dt?dt[1]:0,dt?dt[2]:0);
            gl.uniform2f(this.depthProgram.u.uMeshYaw,dt?dt[3]:0,dt?dt[4]:1);
            gl.bindVertexArray(r.vao);gl.drawElements(gl.TRIANGLES,r.count,gl.UNSIGNED_INT,0);
            stats.shadowDrawCalls++;
          }
        }
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);gl.colorMask(true,true,true,true);
    } else {
      this.cascadeCount=0;
      this.cascadeSplits.fill(0);
      this.lightVPs.fill(0);
      for(let c=0;c<3;c++)this.lightVPs[c*16]=this.lightVPs[c*16+5]=this.lightVPs[c*16+10]=this.lightVPs[c*16+15]=1;
    }
    const usePost=this.hdrSupported&&!!this.post;
    const useMsaa=usePost&&config.antiAlias==='msaa'&&this.ensureMsaaTargets();
    gl.bindFramebuffer(gl.FRAMEBUFFER,usePost?(useMsaa?this.post.msaaFbo:this.post.sceneFbo):null);
    gl.viewport(0,0,this.canvas.width,this.canvas.height);
    gl.depthMask(true);
    gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    // Sky is drawn before opaque objects with depth writes disabled.
    gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);gl.depthMask(false);
    gl.useProgram(this.skyProgram.handle);
    const camUp=camera.up??UNIT_Y;
    let fx=camera.target[0]-camera.position[0],fy=camera.target[1]-camera.position[1],fz=camera.target[2]-camera.position[2];
    const fl=Math.hypot(fx,fy,fz);fx/=fl;fy/=fl;fz/=fl;
    let rx=camUp[1]*fz-camUp[2]*fy,ry=camUp[2]*fx-camUp[0]*fz,rz=camUp[0]*fy-camUp[1]*fx;
    const rl=Math.hypot(rx,ry,rz);rx/=rl;ry/=rl;rz/=rl;
    const ux=ry*fz-rz*fy,uy=rz*fx-rx*fz,uz=rx*fy-ry*fx;
    gl.uniform3fv(this.skyProgram.u.uFogColor,config.fogColor);
    gl.uniform3fv(this.skyProgram.u.uSunColor,config.sunColor);
    gl.uniform3fv(this.skyProgram.u.uSunDirection,config.sunDirection);
    gl.uniform3fv(this.skyProgram.u.uCamera,camera.position);
    gl.uniform3fv(this.skyProgram.u.uForward,[fx,fy,fz]);
    gl.uniform3fv(this.skyProgram.u.uRight,[rx,ry,rz]);
    gl.uniform3fv(this.skyProgram.u.uUp,[ux,uy,uz]);
    gl.uniform1f(this.skyProgram.u.uTanFov,Math.tan(camera.fov/2));
    gl.uniform1f(this.skyProgram.u.uAspect,this.canvas.width/this.canvas.height);
    gl.uniform1f(this.skyProgram.u.uExposure,config.exposure);
    gl.uniform1i(this.skyProgram.u.uDirect,usePost?0:1);
    gl.bindVertexArray(this.skyVao);gl.drawArrays(gl.TRIANGLES,0,3);
    gl.enable(gl.DEPTH_TEST);gl.depthMask(true);

    gl.useProgram(this.mainProgram.handle);
    const u=this.mainProgram.u;
    gl.uniformMatrix4fv(u.uViewProjection,false,this.vp);
    gl.uniformMatrix4fv(u.uView,false,this.view);
    gl.uniformMatrix4fv(u['uLightProjection[0]'],false,this.lightVPs);
    gl.uniform1i(u.uCascadeCount,useShadows?this.cascadeCount:0);
    gl.uniform1fv(u['uCascadeSplits[0]'],this.cascadeSplits);
    gl.uniform3fv(u.uCamera,camera.position);
    gl.uniform3fv(u.uSunDirection,config.sunDirection);
    gl.uniform3fv(u.uSunColor,config.sunColor);
    gl.uniform3fv(u.uFogColor,config.fogColor);
    gl.uniform3fv(u.uAmbientSkyColor,config.ambientSkyColor);
    gl.uniform3fv(u.uAmbientGroundColor,config.ambientGroundColor);
    gl.uniform1f(u.uFogDensity,config.fog?config.fogDensity:0);
    gl.uniform1f(u.uTime,timeSeconds%3600);
    gl.uniform1f(u.uExposure,config.exposure);
    gl.uniform1f(u.uAmbientStrength,config.ambientStrength);
    gl.uniform1i(u.uMaterials,config.materials?1:0);
    gl.uniform1i(u.uWater,config.water?1:0);
    gl.uniform1i(u.uShadowKernel,useShadows?config.shadowKernel:0);
    gl.uniform1i(u.uDirect,usePost?0:1);
    gl.uniform2f(u.uShadowTexel,1/this.shadow.size,1/this.shadow.size);
    gl.uniform2f(u.uResolution,this.canvas.width,this.canvas.height);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.shadow.texture);
    gl.uniform1i(u.uShadowMap,0);
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,this.whiteTexture);
    gl.uniform1i(u.uTexture,1);
    gl.uniform1i(u.uHasTexture,0);
    gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,this.whiteTexture);
    gl.uniform1i(u.uSplatMap,2);
    gl.uniform1i(u.uHasSplat,0);
    gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.detailAlbedo.handle);
    gl.uniform1i(u.uDetailAlbedo,3);
    gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.detailNormal.handle);
    gl.uniform1i(u.uDetailNormal,4);
    gl.uniform1fv(u['uDetailAvgLuma[0]'],this.detailAvgLuma);
    gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,usePost?this.post.refractColor:this.whiteTexture);
    gl.uniform1i(u.uRefractColor,5);
    gl.activeTexture(gl.TEXTURE6);gl.bindTexture(gl.TEXTURE_2D,usePost?this.post.refractDepth:this.whiteTexture);
    gl.uniform1i(u.uRefractDepth,6);
    gl.uniform1i(u.uHasRefraction,0);
    gl.uniform1i(u.uAlphaTest,0);
    const lib=this.cachedMaterialLibrary;
    gl.uniform1i(u.uAssetLibrary,lib?1:0);
    this.terrainLayers.set([0,1,2,3]);
    this.terrainCounts.set([1,1,1,1]);
    this.modelLayers.set([-1,-1,2,3,4,-1,6,7,8,9,10,11,12,-1]);
    gl.uniform4iv(u.uTerrainLayers,this.terrainLayers);
    gl.uniform4iv(u.uTerrainCounts,this.terrainCounts);
    gl.uniform1iv(u['uModelLayers[0]'],this.modelLayers);
    gl.uniform3f(u.uWaterSurface,0.045,0.18,0.205);
    gl.uniform3f(u.uWaterDepthColor,0.006,0.036,0.064);
    gl.uniform3f(u.uWaterFoamColor,0.86,0.92,0.94);
    gl.uniform1f(u.uWaterFresnel,0.9);
    gl.uniform1f(u.uWaterOpacity,0.5);
    gl.uniform1f(u.uWaterSpecStrength,0.5);
    gl.uniform1f(u.uWaterSpecGloss,200);
    gl.uniform1f(u.uWaterNormalStrength,0.09);
    gl.uniform1f(u.uWaterDuration,1);
    const pointLights=this.pointLights??[];
    gl.uniform1i(u.uPointCount,pointLights.length);
    if(pointLights.length){
      for(let i=0;i<pointLights.length;i++){
        const l=pointLights[i];
        this.pointPositions.set(l.position,i*3);
        this.pointColors.set(l.color,i*3);
        this.pointRadii[i]=l.radius;
      }
      gl.uniform3fv(u['uPointPos[0]'],this.pointPositions);
      gl.uniform3fv(u['uPointColor[0]'],this.pointColors);
      gl.uniform1fv(u['uPointRadius[0]'],this.pointRadii);
    }
    gl.uniform1i(u.uWaterNormalA,lib?.indices?.water_normal_a??7);
    gl.uniform1i(u.uWaterNormalB,lib?.indices?.water_normal_b??7);
    gl.uniform1i(u.uWaterFoamLayer,lib?.indices?.water_foam??7);
    if(lib){
      const theme=lib.themes?.[this.themeName]??lib.themes?.temperate;
      if(theme?.terrain){
        for(let i=0;i<4;i++){
          const slot=theme.terrain[i]??theme.terrain[0];
          this.terrainLayers[i]=slot?.base??i;this.terrainCounts[i]=Math.max(1,slot?.count??1);
        }
        gl.uniform4iv(u.uTerrainLayers,this.terrainLayers);
        gl.uniform4iv(u.uTerrainCounts,this.terrainCounts);
      }
      if(theme?.materials){
        const m=theme.materials;
        this.modelLayers.set([-1,-1,m.stone??lib.indices?.wall_stone??2,m.wood??lib.indices?.wood_grain??3,
          m.foliage??lib.indices?.leaves??4,-1,m.metal??lib.indices?.metal??6,m.bark??lib.indices?.bark??7,
          m.fabric??lib.indices?.fabric??8,m.leather??lib.indices?.fur??9,m.plaster??lib.indices?.plaster??10,
          m.roof??lib.indices?.roof_shingles??11,m.glass??lib.indices?.gem??12,m.rock??lib.indices?.rock_smooth??13]);
        gl.uniform1iv(u['uModelLayers[0]'],this.modelLayers);
      }
      const water=lib.water?.[theme?.water??'WATER']??lib.water?.WATER;
      if(water){
        gl.uniform3fv(u.uWaterSurface,water.surfaceColor);
        gl.uniform3fv(u.uWaterDepthColor,water.depthColor);
        gl.uniform3fv(u.uWaterFoamColor,water.foamColor);
        gl.uniform1f(u.uWaterFresnel,water.fresnelAmount);
        gl.uniform1f(u.uWaterOpacity,water.baseOpacity);
        gl.uniform1f(u.uWaterSpecStrength,water.specularStrength);
        gl.uniform1f(u.uWaterSpecGloss,water.specularGloss);
        gl.uniform1f(u.uWaterNormalStrength,water.normalStrength);
        gl.uniform1f(u.uWaterDuration,water.duration);
        const normalLayer=water.normalMap?.toLowerCase()==='water_normal_map_2'
          ? (lib.indices?.water_normal_b??7) : (lib.indices?.water_normal_a??7);
        gl.uniform1i(u.uWaterNormalA,normalLayer);
      }
    }

    this.opaque.length=0;this.transparent.length=0;this.water.length=0;
    for(const map of [this.resources,this.dynamicResources]){
      for(const r of map.values()){
        if(r.active===false||!r.count||r.opacity<=0||!inFrustum(r.bounds,this.frustum))continue;
        if(usePost && config.water && r.material===5){
          const c=r.bounds.center,p=camera.position;
          r.distance=(c[0]-p[0])**2+(c[1]-p[1])**2+(c[2]-p[2])**2;
          this.water.push(r);
        } else if(r.opacity<1){
          const c=r.bounds.center,p=camera.position;
          r.distance=(c[0]-p[0])**2+(c[1]-p[1])**2+(c[2]-p[2])**2;
          this.transparent.push(r);
        } else this.opaque.push(r);
      }
    }
    stats.visibleMeshes=this.opaque.length+this.transparent.length+this.water.length;
    let boundTexture='',boundSplat='',cullState=false;
    const setCull=(on)=>{
      if(on===cullState)return;
      cullState=on;
      if(on){gl.enable(gl.CULL_FACE);gl.frontFace(gl.CCW);}
      else gl.disable(gl.CULL_FACE);
    };
    const draw=(r)=>{
      const textureId=r.textureId??'';
      if(textureId!==boundTexture){
        const texture=textureId?this.textures.get(textureId):null;
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D,texture?texture.handle:this.whiteTexture);
        gl.uniform1i(u.uHasTexture,texture?1:0);
        boundTexture=textureId;
      }
      const splatId=r.splatTextureId??'';
      if(splatId!==boundSplat){
        const splat=splatId?this.textures.get(splatId):null;
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D,splat?splat.handle:this.whiteTexture);
        gl.uniform1i(u.uHasSplat,splat?1:0);
        boundSplat=splatId;
      }
      setCull(r.cullBack);
      const tr=r.transform;
      gl.uniform3f(u.uMeshOffset,tr?tr[0]:0,tr?tr[1]:0,tr?tr[2]:0);
      gl.uniform2f(u.uMeshYaw,tr?tr[3]:0,tr?tr[4]:1);
      gl.uniform1i(u.uAlphaTest,r.alphaTest?1:0);
      gl.uniform1i(u.uMaterial,r.material);
      gl.uniform1f(u.uOpacity,r.opacity);
      gl.bindVertexArray(r.vao);gl.drawElements(gl.TRIANGLES,r.count,gl.UNSIGNED_INT,0);
      stats.drawCalls++;stats.triangles+=r.count/3;
    };
    for(const r of this.opaque)draw(r);
    if(this.transparent.length){
      this.transparent.sort((a,b)=>b.distance-a.distance);
      gl.enable(gl.BLEND);gl.depthMask(false);
      for(const r of this.transparent)draw(r);
      gl.depthMask(true);gl.disable(gl.BLEND);
    }
    if(useMsaa){
      const p=this.post;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,p.msaaFbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,p.sceneFbo);
      gl.blitFramebuffer(0,0,this.canvas.width,this.canvas.height,0,0,this.canvas.width,this.canvas.height,
        gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT,gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER,p.sceneFbo);
    }
    if(this.water.length){
      const p=this.post;
      let refraction=false;
      if(p){
        if(!p.refractFbo)refraction=this.ensureRefractionTargets();
        else refraction=true;
      }
      if(refraction){
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER,p.sceneFbo);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,p.refractFbo);
        gl.blitFramebuffer(0,0,this.canvas.width,this.canvas.height,0,0,this.canvas.width,this.canvas.height,
          gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT,gl.NEAREST);
        gl.bindFramebuffer(gl.FRAMEBUFFER,p.sceneFbo);
        gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,p.refractColor);
        gl.activeTexture(gl.TEXTURE6);gl.bindTexture(gl.TEXTURE_2D,p.refractDepth);
        gl.uniform1i(u.uHasRefraction,1);
      }
      this.water.sort((a,b)=>b.distance-a.distance);
      gl.enable(gl.DEPTH_TEST);gl.depthMask(true);gl.disable(gl.BLEND);
      for(const r of this.water)draw(r);
      gl.uniform1i(u.uHasRefraction,0);
    }
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(null);gl.bindTexture(gl.TEXTURE_2D,null);gl.activeTexture(gl.TEXTURE0);
    if(usePost)this.renderPost(gl,config,camera,far);
    if(timerQuery){
      gl.endQuery(this.timerExt.TIME_ELAPSED_EXT);
      this.gpuPending.push(timerQuery);
      this.pollGpuTimer();
    }
    stats0.frames++;stats0.cpuMs=performance.now()-start;
    return stats0;
  }
  pollGpuTimer(){
    const gl=this.gl,ext=this.timerExt;
    if(!ext)return;
    if(gl.getParameter(ext.GPU_DISJOINT_EXT)){
      for(const q of this.gpuPending)gl.deleteQuery(q);
      this.gpuPending.length=0;this.stats.gpuMs=0;return;
    }
    while(this.gpuPending.length){
      const q=this.gpuPending[0];
      if(!gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE))break;
      const ns=Number(gl.getQueryParameter(q,gl.QUERY_RESULT));
      gl.deleteQuery(q);this.gpuPending.shift();
      if(Number.isFinite(ns))this.stats.gpuMs=ns/1e6;
    }
  }
  renderPost(gl,config,camera,far){
    const p=this.post;
    gl.bindVertexArray(this.postVao);
    gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);gl.depthMask(false);
    if(config.bloom){
      gl.bindFramebuffer(gl.FRAMEBUFFER,p.brightFbo);
      gl.viewport(0,0,p.bloomWidth,p.bloomHeight);
      gl.useProgram(this.brightProgram.handle);
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,p.sceneColor);
      gl.uniform1i(this.brightProgram.u.uScene,0);
      gl.uniform1f(this.brightProgram.u.uExposure,config.exposure);
      gl.drawArrays(gl.TRIANGLES,0,3);
      gl.useProgram(this.blurProgram.handle);
      gl.uniform1i(this.blurProgram.u.uImage,0);
      for(let pass=0,source=p.brightTex;pass<2;pass++){
        gl.bindFramebuffer(gl.FRAMEBUFFER,p.blurAFbo);gl.bindTexture(gl.TEXTURE_2D,source);
        gl.uniform2f(this.blurProgram.u.uDirection,1/p.bloomWidth,0);
        gl.drawArrays(gl.TRIANGLES,0,3);
        gl.bindFramebuffer(gl.FRAMEBUFFER,p.blurBFbo);gl.bindTexture(gl.TEXTURE_2D,p.blurATex);
        gl.uniform2f(this.blurProgram.u.uDirection,0,1/p.bloomHeight);
        gl.drawArrays(gl.TRIANGLES,0,3);
        source=p.blurBTex;
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.viewport(0,0,this.canvas.width,this.canvas.height);
    gl.useProgram(this.compositeProgram.handle);
    const u=this.compositeProgram.u;
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,p.sceneColor);gl.uniform1i(u.uScene,0);
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,config.bloom?p.blurBTex:p.sceneColor);gl.uniform1i(u.uBloom,1);
    gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,p.depthTex);gl.uniform1i(u.uDepth,2);
    gl.uniformMatrix4fv(u.uProjection,false,this.projection);
    gl.uniform2f(u.uResolution,this.canvas.width,this.canvas.height);
    gl.uniform1f(u.uNear,camera.near);
    gl.uniform1f(u.uFar,far);
    gl.uniform1f(u.uTanFov,Math.tan(camera.fov/2));
    gl.uniform1f(u.uAspect,this.canvas.width/this.canvas.height);
    gl.uniform1f(u.uSSAO,config.ssao?1:0);
    gl.uniform1f(u.uExposure,config.exposure);
    gl.uniform1f(u.uBloomStrength,config.bloom?0.28:0);
    gl.uniform1i(u.uFXAA,config.antiAlias==='fxaa'?1:0);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,null);
    gl.bindVertexArray(null);
    gl.depthMask(true);
  }
  disposeGpu(){
    const gl=this.gl;
    if(!gl.isContextLost()){
      for(const r of this.resources.values())destroyMesh(gl,r);
      for(const r of this.dynamicResources.values())destroyMesh(gl,r);
      for(const texture of this.textures.values())gl.deleteTexture(texture.handle);
      if(this.whiteTexture)gl.deleteTexture(this.whiteTexture);
      if(this.detailAlbedo)gl.deleteTexture(this.detailAlbedo.handle);
      if(this.detailNormal)gl.deleteTexture(this.detailNormal.handle);
      if(this.shadow){gl.deleteFramebuffer(this.shadow.framebuffer);gl.deleteTexture(this.shadow.texture);}
      if(this.mainProgram)gl.deleteProgram(this.mainProgram.handle);
      if(this.depthProgram)gl.deleteProgram(this.depthProgram.handle);
      if(this.skyProgram)gl.deleteProgram(this.skyProgram.handle);
      if(this.brightProgram)gl.deleteProgram(this.brightProgram.handle);
      if(this.blurProgram)gl.deleteProgram(this.blurProgram.handle);
      if(this.compositeProgram)gl.deleteProgram(this.compositeProgram.handle);
      if(this.skyVao)gl.deleteVertexArray(this.skyVao);
      if(this.postVao)gl.deleteVertexArray(this.postVao);
      if(this.post)destroyPost(gl,this.post);
    }
    this.resources.clear();this.dynamicResources.clear();this.textures.clear();
    this.whiteTexture=null;this.detailAlbedo=null;this.detailNormal=null;this.detailBytes=0;this.detailAvgLuma=null;this.detailLayers=8;
    this.shadow=null;this.skyVao=null;this.post=null;this.postVao=null;
    this.mainProgram=this.depthProgram=this.skyProgram=null;
    this.brightProgram=this.blurProgram=this.compositeProgram=null;
    this.hdrSupported=false;
    this.opaque.length=this.transparent.length=this.water.length=0;
    this.stats.gpuBytes=0;this.stats.meshCount=0;this.stats.shadowMapSize=0;
  }
  destroy(){
    if(this.status==='destroyed')return;
    this.canvas.removeEventListener?.('webglcontextlost',this.onLost,false);
    this.canvas.removeEventListener?.('webglcontextrestored',this.onRestored,false);
    this.disposeGpu();this.cachedScene={meshes:[]};this.cachedDynamic=[];this.cachedMaterialLibrary=null;this.status='destroyed';
  }
}
