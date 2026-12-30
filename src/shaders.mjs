// Original GLSL ES 3.00 shaders. World coordinates are Y-up.
const TONE_GLSL = `
vec3 tonemap(vec3 color, float exposure) {
    // Soft filmic highlight compression, then gamma to the canvas' sRGB display.
    color *= exposure;
    color = (color * (2.51 * color + 0.03)) /
            (color * (2.43 * color + 0.59) + 0.14);
    return pow(clamp(color, 0.0, 1.0), vec3(1.0/2.2));
}`;

const SKY_GLSL = `
vec3 skyBase(vec3 dir, vec3 sunDir, vec3 fogColor) {
    float h = dir.y;
    vec3 zenith = vec3(0.10, 0.26, 0.47);
    vec3 horizon = mix(fogColor, vec3(0.50, 0.63, 0.74), 0.30);
    vec3 c = mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.55));
    c = mix(fogColor, c, smoothstep(-0.10, 0.06, h));
    float sd = max(dot(dir, sunDir), 0.0);
    c += vec3(1.0, 0.68, 0.40) * pow(sd, 24.0) * 0.22;
    c += vec3(1.0, 0.80, 0.55) * pow(sd, 180.0) * 0.55;
    return c;
}
vec3 sunDisc(vec3 dir, vec3 sunDir) {
    float sd = max(dot(dir, sunDir), 0.0);
    return vec3(1.0, 0.92, 0.78) * pow(sd, 1200.0) * 5.0;
}`;

export const sceneVertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aColor;
layout(location=3) in vec2 aUv;
uniform mat4 uViewProjection;
uniform mat4 uView;
uniform mat4 uLightProjection[3];
out vec3 vPosition;
out vec3 vNormal;
out vec3 vColor;
out vec2 vUv;
out float vViewDepth;
out vec4 vLight[3];
void main() {
  vPosition = aPosition;
  vNormal = aNormal;
  vColor = aColor;
  vUv = aUv;
  vViewDepth = -(uView * vec4(aPosition, 1.0)).z;
  vLight[0] = uLightProjection[0] * vec4(aPosition, 1.0);
  vLight[1] = uLightProjection[1] * vec4(aPosition, 1.0);
  vLight[2] = uLightProjection[2] * vec4(aPosition, 1.0);
  gl_Position = uViewProjection * vec4(aPosition, 1.0);
}`;

export const sceneFragment = `#version 300 es
precision highp float;
precision highp sampler2DArray;
in vec3 vPosition;
in vec3 vNormal;
in vec3 vColor;
in vec2 vUv;
in float vViewDepth;
in vec4 vLight[3];
out vec4 fragColor;
uniform sampler2DArray uShadowMap;
uniform sampler2D uTexture;
uniform int uHasTexture;
uniform int uAlphaTest;
uniform int uCascadeCount;
uniform float uCascadeSplits[3];
uniform vec3 uCamera;
uniform vec3 uSunDirection;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uTime;
uniform float uExposure;
uniform float uAmbientStrength;
uniform float uOpacity;
uniform int uMaterial;
uniform int uMaterials;
uniform int uWater;
uniform int uShadowKernel;
uniform int uDirect;
uniform vec2 uShadowTexel;
${TONE_GLSL}
${SKY_GLSL}
float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float noise(vec2 p) {
    vec2 cell=floor(p), f=fract(p);
    vec2 u=f*f*(3.0-2.0*f);
    return mix(mix(hash(cell), hash(cell+vec2(1.0,0.0)),u.x),
               mix(hash(cell+vec2(0.0,1.0)),hash(cell+vec2(1.0)),u.x),u.y);
}
float textureNoise(vec3 p, vec3 normal) {
    vec3 w=abs(normal);
    w/=max(dot(w,vec3(1.0)),0.001);
    return noise(p.yz)*w.x+noise(p.xz)*w.y+noise(p.xy)*w.z;
}
float heightNoise(vec3 p, vec3 n, int mat) {
    if (mat == 1) return textureNoise(p*0.62,n)*0.55+textureNoise(p*2.9,n)*0.32+textureNoise(p*9.0,n)*0.16;
    if (mat == 2) return textureNoise(p*1.9,n)*0.62+textureNoise(p*7.6,n)*0.30;
    if (mat == 3) return noise(vec2((p.x+p.z)*3.4,p.y*1.15))*0.78+textureNoise(p*5.5,n)*0.22;
    if (mat == 4) return textureNoise(p*2.7,n)*0.80+textureNoise(p*7.2,n)*0.24;
    return textureNoise(p*1.7,n);
}
vec3 bumpNormal(vec3 n, vec3 p, float height, float strength) {
    vec3 dpdx=dFdx(p), dpdy=dFdy(p);
    float dhdx=dFdx(height), dhdy=dFdy(height);
    vec3 r1=cross(dpdy,n), r2=cross(n,dpdx);
    float det=dot(dpdx,r1);
    float s=det<0.0?-1.0:1.0;
    vec3 grad=(dhdx*r1+dhdy*r2)*s;
    return normalize(max(abs(det),1e-9)*n-strength*grad);
}
float shadowVisibility(vec3 n) {
    if (uShadowKernel == 0 || uCascadeCount <= 0) return 1.0;
    int cascade = 0;
    if (vViewDepth > uCascadeSplits[0]) cascade = 1;
    if (uCascadeCount > 2 && vViewDepth > uCascadeSplits[1]) cascade = 2;
    if (cascade >= uCascadeCount) return 1.0;
    if (cascade == 1 && vViewDepth > uCascadeSplits[1]) return 1.0;
    if (cascade == 2 && vViewDepth > uCascadeSplits[2]) return 1.0;
    vec4 light = vLight[0];
    if (cascade == 1) light = vLight[1];
    else if (cascade == 2) light = vLight[2];
    vec3 p = light.xyz / light.w * 0.5 + 0.5;
    if (p.x <= 0.0 || p.y <= 0.0 || p.x >= 1.0 || p.y >= 1.0 ||
        p.z <= 0.0 || p.z >= 1.0) return 1.0;
    float bias = max(0.0006, 0.0022*(1.0-dot(n,uSunDirection)));
    int samples = uShadowKernel == 2 ? 16 : 8;
    float rotation = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float visible = 0.0;
    for (int i = 0; i < 16; i++) {
      if (i >= samples) break;
      float fi = float(i) + 0.5;
      float r = sqrt(fi / float(samples)) * 1.9;
      float a = float(i) * 2.39996323 + rotation;
      vec2 uv = p.xy + vec2(cos(a), sin(a)) * r * uShadowTexel;
      float depth = texture(uShadowMap, vec3(uv, float(cascade))).r;
      visible += step(p.z - bias, depth);
    }
    return mix(visible/float(samples), 1.0, smoothstep(0.88, 1.0, max(abs(p.x*2.0-1.0),abs(p.y*2.0-1.0))));
}
void main() {
    vec3 geoN=normalize(vNormal);
    if(!gl_FrontFacing) geoN=-geoN;
    vec3 eye=normalize(uCamera-vPosition);
    vec3 p=vPosition;
    vec3 base=vColor;
    if(uHasTexture==1) {
      vec4 texel=texture(uTexture,vUv);
      if(uAlphaTest==1 && texel.a<0.5) discard;
      base*=texel.rgb;
    }
    base=max(base,vec3(0.001));
    bool water=(uMaterial==5 && uWater==1);
    float roughness=0.82;
    vec3 n=geoN;
    float dist=length(uCamera-vPosition);
    if(uMaterials==1 && !water) {
      // Distance fade avoids high-frequency shimmer in the far field.
      float detail=1.0-smoothstep(38.0,105.0,dist);
      float macro=textureNoise(p*0.28,geoN);
      float micro=textureNoise(p*3.7,geoN);
      float grain=textureNoise(p*12.1,geoN);
      float variation=(macro-0.5)*0.32+((micro-0.5)*0.28+(grain-0.5)*0.10)*detail;
      float bumpStrength=0.0;
      if(uHasTexture==0) {
        if(uMaterial==1) {
          // Ground: low frequency patchiness mixed with dust/grass granularity.
          base*=1.0+variation*1.5;
          base=mix(base,base*vec3(1.15,0.95,0.71),smoothstep(0.50,0.79,macro)*0.25);
        } else if(uMaterial==2) {
          base*=1.0+variation*2.0;
        } else if(uMaterial==3) {
          float fibers=noise(vec2(p.x*8.0+p.z*8.0,p.y*0.6));
          base*=1.0+(fibers-0.5)*0.35+variation;
        } else if(uMaterial==4) {
          base*=1.0+variation*1.8;
        } else if(uMaterial==6) {
          base*=1.0+variation;
        }
      }
      if(uMaterial==1) {
        bumpStrength=0.17;
      } else if(uMaterial==2) {
        roughness=0.65;
        bumpStrength=0.15;
      } else if(uMaterial==3) {
        roughness=0.7;
        bumpStrength=0.13;
      } else if(uMaterial==4) {
        roughness=0.92;
        bumpStrength=0.16;
      } else if(uMaterial==6) {
        roughness=0.2;
        bumpStrength=0.04;
      }
      float bumpFade=1.0-smoothstep(28.0,88.0,dist);
      if(bumpStrength>0.0 && bumpFade>0.0) {
        float h=heightNoise(p,geoN,uMaterial);
        n=normalize(mix(geoN,bumpNormal(geoN,p,h,bumpStrength),bumpFade));
      }
    }
    float visible=shadowVisibility(geoN);
    vec3 hemisphere=mix(vec3(0.52,0.40,0.31),vec3(0.53,0.69,0.89),n.y*0.5+0.5);
    vec3 sun=vec3(1.0,0.86,0.69);
    vec3 color;
    float specStrength;
    float terrainLight=max(dot(n,uSunDirection),0.0);
    if(water) {
      float t=uTime;
      vec2 waveDir;
      vec2 g=vec2(0.0);
      float h=0.0;
      float ph;
      waveDir=normalize(vec2(0.84,0.54));
      ph=dot(p.xz,waveDir)*0.72+t*1.05; h+=sin(ph)*0.45; g+=waveDir*cos(ph)*0.72*0.45;
      waveDir=normalize(vec2(-0.36,0.93));
      ph=dot(p.xz,waveDir)*1.55-t*1.42; h+=sin(ph)*0.26; g+=waveDir*cos(ph)*1.55*0.26;
      float waveDetail=1.0-smoothstep(40.0,110.0,dist);
      waveDir=normalize(vec2(0.93,-0.37));
      ph=dot(p.xz,waveDir)*3.10+t*2.10; h+=sin(ph)*0.13*waveDetail; g+=waveDir*cos(ph)*3.10*0.13*waveDetail;
      waveDir=normalize(vec2(-0.72,-0.69));
      ph=dot(p.xz,waveDir)*5.40-t*2.65; h+=sin(ph)*0.055*waveDetail; g+=waveDir*cos(ph)*5.40*0.055*waveDetail;
      n=normalize(vec3(-g.x*0.30,1.0,-g.y*0.30));
      terrainLight=max(dot(n,uSunDirection),0.0);
      float fresnel=0.025+0.975*pow(1.0-max(dot(n,eye),0.0),5.0);
      vec3 reflectDir=normalize(reflect(-eye,n));
      reflectDir.y=abs(reflectDir.y)+0.03;
      vec3 reflection=skyBase(normalize(reflectDir),uSunDirection,uFogColor);
      vec3 deepWater=base*clamp(0.82+0.08*h,0.66,0.96)*vec3(0.52,1.0,1.32);
      float reflectionMix=clamp(fresnel*0.78+0.08,0.0,0.92);
      color=deepWater*(hemisphere*uAmbientStrength+sun*terrainLight*visible*0.95);
      color=mix(color,reflection,reflectionMix);
      roughness=0.08;
      specStrength=1.15;
    } else {
      // Cool sky fill retains detail in the shadow; warm sunlight adds directional contrast.
      color=base*(hemisphere*uAmbientStrength+sun*terrainLight*visible*1.12);
      if(uMaterial==4 && uMaterials==1) {
        float back=max(dot(-n,uSunDirection),0.0);
        color+=base*sun*back*0.14;
      }
      specStrength=(uMaterial==6?0.64:0.065);
    }
    vec3 halfVector=normalize(uSunDirection+eye);
    float gloss=mix(160.0,7.0,roughness);
    float spec=pow(max(dot(n,halfVector),0.0),gloss)*terrainLight*visible;
    color+=sun*spec*specStrength;
    // Height-dependent exponential aerial perspective.
    float fog=1.0-exp(-pow(dist*uFogDensity*max(0.45,exp(-max(vPosition.y,0.0)*0.006)),1.55));
    color=mix(color,uFogColor,clamp(fog,0.0,0.97));
    fragColor=vec4(uDirect==1?tonemap(color,uExposure):color,uOpacity);
}`;

export const depthVertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
uniform mat4 uLightProjection;
void main(){ gl_Position=uLightProjection*vec4(aPosition,1.0); }`;

export const depthFragment = `#version 300 es
precision highp float;
void main(){}`;

export const skyVertex = `#version 300 es
precision highp float;
out vec2 vNdc;
void main() {
    vec2 p=vec2(gl_VertexID==1 ? 3.0 : -1.0, gl_VertexID==2 ? 3.0 : -1.0);
    vNdc=p;
    gl_Position=vec4(p,0.99999,1.0);
}`;
export const skyFragment = `#version 300 es
precision highp float;
in vec2 vNdc;
out vec4 fragColor;
uniform vec3 uFogColor;
uniform vec3 uSunDirection;
uniform vec3 uCamera;
uniform vec3 uForward;
uniform vec3 uRight;
uniform vec3 uUp;
uniform float uTanFov;
uniform float uAspect;
uniform float uExposure;
uniform int uDirect;
${TONE_GLSL}
${SKY_GLSL}
void main() {
    vec3 dir=normalize(uForward+uRight*(vNdc.x*uAspect*uTanFov)+uUp*(vNdc.y*uTanFov));
    vec3 c=skyBase(dir,uSunDirection,uFogColor)+sunDisc(dir,uSunDirection);
    fragColor=vec4(uDirect==1?tonemap(c,uExposure):c,1.0);
}`;

export const postVertex = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
    vec2 p=vec2(gl_VertexID==1 ? 3.0 : -1.0, gl_VertexID==2 ? 3.0 : -1.0);
    vUv=p*0.5+0.5;
    gl_Position=vec4(p,0.0,1.0);
}`;
export const brightFragment = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uScene;
uniform float uExposure;
void main() {
    vec3 c=texture(uScene,vUv).rgb*uExposure;
    float brightness=max(max(c.r,c.g),c.b);
    float knee=max(brightness-0.72,0.0);
    c*=knee/max(brightness,1e-4);
    fragColor=vec4(c,1.0);
}`;
export const blurFragment = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uImage;
uniform vec2 uDirection;
void main() {
    vec3 c=texture(uImage,vUv).rgb*0.227027;
    c+=(texture(uImage,vUv+uDirection*1.3846).rgb+texture(uImage,vUv-uDirection*1.3846).rgb)*0.316216;
    c+=(texture(uImage,vUv+uDirection*3.2308).rgb+texture(uImage,vUv-uDirection*3.2308).rgb)*0.070270;
    fragColor=vec4(c,1.0);
}`;
export const compositeFragment = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform sampler2D uDepth;
uniform mat4 uProjection;
uniform float uNear;
uniform float uFar;
uniform float uTanFov;
uniform float uAspect;
uniform float uSSAO;
uniform float uExposure;
uniform float uBloomStrength;
${TONE_GLSL}
float linearDepth(float d) {
    float z=d*2.0-1.0;
    return (2.0*uNear*uFar)/(uFar+uNear-z*(uFar-uNear));
}
vec3 viewPos(vec2 uv,float d) {
    float dist=linearDepth(d);
    vec2 ndc=uv*2.0-1.0;
    return vec3(ndc.x*uAspect*uTanFov*dist,ndc.y*uTanFov*dist,-dist);
}
float hash12(vec2 p) {
    return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);
}
float ambientOcclusion(vec2 uv,float d) {
    if(d>=0.99999) return 1.0;
    vec3 p=viewPos(uv,d);
    vec3 n=normalize(cross(dFdx(p),dFdy(p)));
    if(n.z<0.0) n=-n;
    vec3 up=abs(n.z)<0.999?vec3(0.0,0.0,1.0):vec3(1.0,0.0,0.0);
    vec3 tangent=normalize(cross(up,n));
    vec3 bitangent=cross(n,tangent);
    float angle=hash12(gl_FragCoord.xy)*6.2831853;
    const int SAMPLES=12;
    float radius=0.6;
    float bias=0.025;
    float occ=0.0;
    for(int i=0;i<SAMPLES;i++){
      float fi=float(i);
      float r=sqrt((fi+0.5)/float(SAMPLES));
      float theta=fi*2.39996323+angle;
      vec2 disk=vec2(cos(theta),sin(theta))*r;
      float z=sqrt(max(0.0,1.0-r*r));
      vec3 dir=normalize(tangent*disk.x+bitangent*disk.y+n*z);
      vec3 sp=p+dir*radius*(0.35+0.65*r);
      vec4 clip=uProjection*vec4(sp,1.0);
      if(clip.w<=0.0) continue;
      vec2 suv=clip.xy/clip.w*0.5+0.5;
      if(suv.x<0.0||suv.x>1.0||suv.y<0.0||suv.y>1.0) continue;
      float sd=texture(uDepth,suv).r;
      if(sd>=0.99999) continue;
      float sceneDist=linearDepth(sd);
      float sampleDist=-sp.z;
      float delta=sampleDist-sceneDist;
      if(delta>bias) occ+=smoothstep(0.0,1.0,radius/max(delta,1e-4));
    }
    return clamp(pow(1.0-occ/float(SAMPLES),1.4),0.0,1.0);
}
void main() {
    float ao=uSSAO>0.5?ambientOcclusion(vUv,texture(uDepth,vUv).r):1.0;
    vec3 color=texture(uScene,vUv).rgb*ao+texture(uBloom,vUv).rgb*uBloomStrength;
    color=tonemap(color,uExposure);
    // Ordered hash dither keeps smooth sky gradients free of 8-bit banding.
    float dither=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-0.5;
    fragColor=vec4(color+dither/255.0,1.0);
}`;
