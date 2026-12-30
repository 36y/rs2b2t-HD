// Original GLSL ES 3.00 shaders. World coordinates are Y-up.
const TONE_GLSL = `
vec3 tonemap(vec3 color, float exposure) {
    color *= exposure;
    color = (color * (2.51 * color + 0.03)) /
            (color * (2.43 * color + 0.59) + 0.14);
    return pow(clamp(color, 0.0, 1.0), vec3(1.0/2.2));
}`;

const SKY_GLSL = `
vec3 skyBase(vec3 dir, vec3 sunDir, vec3 sunColor, vec3 fogColor) {
    vec3 zen = vec3(0.055, 0.17, 0.40);
    vec2 dxz = dir.xz;
    vec2 sxz = sunDir.xz;
    float sunSide = dxz.x*dxz.x + dxz.y*dxz.y > 1e-6 && sxz.x*sxz.x + sxz.y*sxz.y > 1e-6
        ? max(dot(normalize(dxz), normalize(sxz)), 0.0) : 0.0;
    vec3 horizonCool = mix(fogColor, vec3(0.29, 0.45, 0.64), 0.30);
    vec3 horizonWarm = mix(horizonCool, sunColor * 0.55, 0.45);
    vec3 horizon = mix(horizonCool, horizonWarm, pow(sunSide, 1.6) * 0.75);
    vec3 c = mix(horizon, zen, pow(clamp(dir.y, 0.0, 1.0), 0.46));
    c = mix(fogColor, c, smoothstep(-0.10, 0.05, dir.y));
    float sd = max(dot(dir, sunDir), 0.0);
    c += sunColor * pow(sd, 24.0) * 0.16;
    c += sunColor * pow(sd, 180.0) * 0.50;
    return c;
}
vec3 sunDisc(vec3 dir, vec3 sunDir, vec3 sunColor) {
    float sd = max(dot(dir, sunDir), 0.0);
    return sunColor * pow(sd, 1400.0) * 4.0;
}`;

export const sceneVertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aColor;
layout(location=3) in vec2 aUv;
layout(location=4) in vec2 aSplatUv;
uniform mat4 uViewProjection;
uniform mat4 uView;
uniform mat4 uLightProjection[3];
uniform vec3 uMeshOffset;
uniform vec2 uMeshYaw;
out vec3 vPosition;
out vec3 vNormal;
out vec3 vColor;
out vec2 vUv;
out vec2 vSplatUv;
out float vViewDepth;
out vec4 vLight[3];
void main() {
  float c = uMeshYaw.y, s = uMeshYaw.x;
  vec3 p = vec3(aPosition.x * c - aPosition.z * s, aPosition.y, aPosition.x * s + aPosition.z * c) + uMeshOffset;
  vec3 n = vec3(aNormal.x * c - aNormal.z * s, aNormal.y, aNormal.x * s + aNormal.z * c);
  vPosition = p;
  vNormal = n;
  vColor = aColor;
  vUv = aUv;
  vSplatUv = aSplatUv;
  vViewDepth = -(uView * vec4(p, 1.0)).z;
  vLight[0] = uLightProjection[0] * vec4(p, 1.0);
  vLight[1] = uLightProjection[1] * vec4(p, 1.0);
  vLight[2] = uLightProjection[2] * vec4(p, 1.0);
  gl_Position = uViewProjection * vec4(p, 1.0);
}`;

export const sceneFragment = `#version 300 es
precision highp float;
precision highp sampler2DArray;
in vec3 vPosition;
in vec3 vNormal;
in vec3 vColor;
in vec2 vUv;
in vec2 vSplatUv;
in float vViewDepth;
in vec4 vLight[3];
out vec4 fragColor;
uniform sampler2DArray uShadowMap;
uniform sampler2D uTexture;
uniform sampler2D uSplatMap;
uniform sampler2D uRefractColor;
uniform sampler2D uRefractDepth;
uniform vec2 uResolution;
uniform int uHasRefraction;
uniform sampler2DArray uDetailAlbedo;
uniform sampler2DArray uDetailNormal;
uniform float uDetailAvgLuma[32];
uniform int uAssetLibrary;
uniform ivec4 uTerrainLayers;
uniform ivec4 uTerrainCounts;
uniform int uModelLayers[14];
uniform vec3 uWaterSurface;
uniform vec3 uWaterDepthColor;
uniform vec3 uWaterFoamColor;
uniform float uWaterFresnel;
uniform float uWaterOpacity;
uniform float uWaterSpecStrength;
uniform float uWaterSpecGloss;
uniform float uWaterNormalStrength;
uniform float uWaterDuration;
uniform int uPointCount;
uniform vec3 uPointPos[8];
uniform vec3 uPointColor[8];
uniform float uPointRadius[8];
uniform int uWaterNormalA;
uniform int uWaterNormalB;
uniform int uWaterFoamLayer;
uniform int uHasTexture;
uniform int uHasSplat;
uniform int uAlphaTest;
uniform int uCascadeCount;
uniform float uCascadeSplits[3];
uniform vec3 uCamera;
uniform vec3 uSunDirection;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform vec3 uAmbientSkyColor;
uniform vec3 uAmbientGroundColor;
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
float shadowVisibility(vec3 n, vec3 geoN) {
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
    float bias = max(0.0007, 0.0025*(1.0-dot(geoN,uSunDirection)));
    int samples = uShadowKernel == 2 ? 12 : 8;
    float rotation = float(cascade) * 1.0471976;
    // Soft penumbra radius grows slightly toward the cascade edge and with distance.
    float cascadeT = cascade == 0 ? vViewDepth / max(uCascadeSplits[0], 0.001) : 1.0;
    float radius = mix(1.25, 2.2, cascadeT);
    float visible = 0.0;
    for (int i = 0; i < 16; i++) {
      if (i >= samples) break;
      float fi = float(i) + 0.5;
      float r = sqrt(fi / float(samples)) * radius;
      float a = float(i) * 2.39996323 + rotation;
      vec2 uv = p.xy + vec2(cos(a), sin(a)) * r * uShadowTexel;
      float depth = texture(uShadowMap, vec3(uv, float(cascade))).r;
      visible += step(p.z - bias, depth);
    }
    return mix(visible/float(samples), 1.0, smoothstep(0.88, 1.0, max(abs(p.x*2.0-1.0),abs(p.y*2.0-1.0))));
}
int pickLayer(int base, int count) {
    if (count <= 1) return base;
    vec2 cell = floor(vPosition.xz);
    float h = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453123);
    return base + min(count - 1, int(h * float(count)));
}
void sampleDetailXZ(int layer, float scale, vec2 xz, out vec3 col, out vec2 tn, out float rough) {
    vec2 uv = xz * scale;
    col = texture(uDetailAlbedo, vec3(uv, float(layer))).rgb;
    vec4 nm = texture(uDetailNormal, vec3(uv, float(layer)));
    tn = nm.xy * 2.0 - 1.0;
    rough = nm.a;
}
void sampleDetailWorld(int layer, float scale, vec3 pos, vec3 geoN, out vec3 col, out vec3 perturb, out float rough) {
    vec3 an = abs(geoN);
    vec2 uv;
    vec3 tx, ty;
    if (an.y >= an.x && an.y >= an.z) {
        uv = pos.xz * scale; tx = vec3(1.0,0.0,0.0); ty = vec3(0.0,0.0,1.0);
    } else if (an.x >= an.z) {
        uv = pos.zy * scale; tx = vec3(0.0,0.0,1.0); ty = vec3(0.0,1.0,0.0);
    } else {
        uv = pos.xy * scale; tx = vec3(1.0,0.0,0.0); ty = vec3(0.0,1.0,0.0);
    }
    col = texture(uDetailAlbedo, vec3(uv, float(layer))).rgb;
    vec4 nm = texture(uDetailNormal, vec3(uv, float(layer)));
    vec2 tn = nm.xy * 2.0 - 1.0;
    perturb = tx * tn.x + ty * tn.y;
    rough = nm.a;
}
int materialLayer(int mat) {
    if (mat == 2) return 4;
    if (mat == 3) return 3;
    if (mat == 4) return 5;
    if (mat == 6) return 6;
    return -1;
}
void main() {
    vec3 geoN=normalize(vNormal);
    if(!gl_FrontFacing) geoN=-geoN;
    vec3 eye=normalize(uCamera-vPosition);
    vec3 base=vColor;
    if(uHasTexture==1) {
      vec4 texel=texture(uTexture,vUv);
      if(uAlphaTest==1 && texel.a<0.5) discard;
      base*=texel.rgb;
    }
    base=max(base,vec3(0.001));
    bool water=(uMaterial==5 && uWater==1);
    vec3 n=geoN;
    float roughness=0.82;
    float dist=length(uCamera-vPosition);
    vec4 splat=vec4(0.0);
    float splatSum=0.0;
    if(uHasSplat==1) {
      splat=texture(uSplatMap,vSplatUv);
      splatSum=splat.r+splat.g+splat.b+splat.a;
    }
    if(!water) {
      bool useSplat=uHasSplat==1 && splatSum>0.01;
      if(useSplat) {
        vec4 w=splat/max(splatSum,1e-4);
        w.r=max(0.0,w.r+(noise(vPosition.xz*0.55+vec2(1.7,4.2))-0.5)*0.22);
        w.g=max(0.0,w.g+(noise(vPosition.xz*0.55+vec2(9.1,2.3))-0.5)*0.22);
        w.b=max(0.0,w.b+(noise(vPosition.xz*0.55+vec2(4.4,7.8))-0.5)*0.18);
        w.a=max(0.0,w.a+(noise(vPosition.xz*0.55+vec2(6.6,1.9))-0.5)*0.18);
        w/=max(w.r+w.g+w.b+w.a,1e-4);
        int lG = uAssetLibrary == 1 ? pickLayer(uTerrainLayers.x, uTerrainCounts.x) : 0;
        int lD = uAssetLibrary == 1 ? pickLayer(uTerrainLayers.y, uTerrainCounts.y) : 1;
        int lC = uAssetLibrary == 1 ? pickLayer(uTerrainLayers.z, uTerrainCounts.z) : 2;
        int lW = uAssetLibrary == 1 ? pickLayer(uTerrainLayers.w, uTerrainCounts.w) : 3;
        vec3 cG,cD,cC,cW; vec2 nG,nD,nC,nW; float rG,rD,rC,rW;
        sampleDetailXZ(lG,0.55,vPosition.xz,cG,nG,rG);
        sampleDetailXZ(lD,0.70,vPosition.xz,cD,nD,rD);
        sampleDetailXZ(lC,0.85,vPosition.xz,cC,nC,rC);
        sampleDetailXZ(lW,0.60,vPosition.xz,cW,nW,rW);
        float macroA=noise(vPosition.xz*0.075+vec2(3.1,7.7));
        float macroB=noise(vPosition.xz*0.19+vec2(11.3,2.4));
        vec2 nxy=w.r*nG+w.g*nD+w.b*nC+w.a*nW;
        roughness=w.r*rG+w.g*rD+w.b*rC+w.a*rW;
        if(uAssetLibrary == 1) {
          vec3 qG=cG/max(uDetailAvgLuma[lG],0.03);
          vec3 qD=cD/max(uDetailAvgLuma[lD],0.03);
          vec3 qC=cC/max(uDetailAvgLuma[lC],0.03);
          vec3 qW=cW/max(uDetailAvgLuma[lW],0.03);
          vec3 ratio=w.r*qG+w.g*qD+w.b*qC+w.a*qW;
          base*=mix(vec3(1.0),ratio,0.86);
          base*=mix(0.86,1.14,macroA);
          float grassWeight=(uTerrainLayers.x<=2)?w.r:0.0;
          if(grassWeight>0.01) {
            float gl=dot(base,vec3(0.2126,0.7152,0.0722));
            vec3 natural=gl*vec3(0.80,1.02,0.58)+base*0.22;
            base=mix(base,natural,clamp(grassWeight*0.62,0.0,0.62));
            base*=mix(1.0,0.78,clamp(grassWeight,0.0,1.0));
          }
          base=mix(base,base*vec3(1.08,1.02,0.84),w.r*smoothstep(0.55,0.88,macroB)*0.22);
        } else {
          vec3 albedo=w.r*cG+w.g*cD+w.b*cC+w.a*cW;
          albedo*=mix(0.88,1.12,macroA);
          albedo=mix(albedo,albedo*vec3(1.09,1.03,0.82),w.r*smoothstep(0.55,0.88,macroB)*0.24);
          float baseLuma=dot(base,vec3(0.2126,0.7152,0.0722));
          vec3 chroma=clamp(base/max(baseLuma,0.03),vec3(0.65),vec3(1.45));
          float lightScale=clamp(baseLuma/0.16,0.85,1.18);
          albedo*=mix(vec3(1.0),chroma,0.12)*mix(1.0,lightScale,0.5);
          base=albedo;
        }
        n=normalize(geoN+vec3(nxy.x,0.0,nxy.y)*0.62);
      } else {
        if(uMaterials==1 && uMaterial==1) {
          float detailFade=1.0-smoothstep(38.0,105.0,dist);
          float macro=textureNoise(vPosition*0.28,geoN);
          float micro=textureNoise(vPosition*2.1,geoN);
          float variation=(macro-0.5)*0.24+((micro-0.5)*0.12)*detailFade;
          base*=1.0+variation*1.1;
          base=mix(base,base*vec3(1.15,0.95,0.71),smoothstep(0.50,0.79,macro)*0.20);
          roughness=0.85;
        }
        if(uMaterials==1) {
          int layer = uAssetLibrary == 1 ? uModelLayers[uMaterial] : materialLayer(uMaterial);
          if(layer>=0) {
            float scale = uAssetLibrary == 1
              ? (uMaterial==2 ? 0.62 : uMaterial==3 ? 0.72 : uMaterial==4 ? 0.80 : uMaterial==6 ? 1.10 : 0.80)
              : (uMaterial==2 ? 0.72 : uMaterial==3 ? 0.62 : uMaterial==4 ? 0.85 : 1.35);
            vec3 dCol,dPerturb; float dRough;
            sampleDetailWorld(layer,scale,vPosition,geoN,dCol,dPerturb,dRough);
            float refLuma=max(uDetailAvgLuma[layer],0.03);
            vec3 ratio=dCol/refLuma;
            float blend = uAssetLibrary == 1 ? (uHasTexture==1 ? 0.36 : 0.58) : (uHasTexture==1 ? 0.36 : 0.55);
            base*=mix(vec3(1.0),ratio,blend);
            float macro=0.88+0.24*noise(vPosition.xz*0.16+vec2(5.3,9.1)+vPosition.y*0.7);
            base*=macro;
            roughness=mix(roughness,dRough,0.6);
            n=normalize(geoN+dPerturb*(uHasTexture==1?0.30:0.42));
          }
        }
      }
    }
    float visible=shadowVisibility(n,geoN);
    vec3 hemisphere=mix(uAmbientGroundColor,uAmbientSkyColor,n.y*0.5+0.5);
    vec3 color;
    float specStrength;
    float NdotL=max(dot(n,uSunDirection),0.0);
    if(water) {
      float speed = uAssetLibrary == 1 ? 1.0 / max(uWaterDuration, 0.25) : 1.0;
      float t=uTime*speed;
      vec2 xz=vPosition.xz;
      int wnA = uAssetLibrary == 1 ? uWaterNormalA : 7;
      int wnB = uAssetLibrary == 1 ? uWaterNormalB : 7;
      vec4 n1=texture(uDetailNormal,vec3(xz*0.36+vec2(t*0.017,t*0.011),float(wnA)));
      vec4 n2=texture(uDetailNormal,vec3(xz*0.78+vec2(-t*0.024,t*0.017),float(wnB)));
      float ns = uAssetLibrary == 1 ? clamp(uWaterNormalStrength*7.0,0.22,1.4) : 0.7;
      vec2 g=((n1.xy*2.0-1.0)+(n2.xy*2.0-1.0)*0.72)*ns;
      float ph;
      vec2 dir;
      dir=normalize(vec2(0.84,0.54)); ph=dot(xz,dir)*0.55+t*0.9; g+=dir*cos(ph)*0.12;
      dir=normalize(vec2(-0.36,0.93)); ph=dot(xz,dir)*1.35-t*1.2; g+=dir*cos(ph)*0.08;
      n=normalize(vec3(-g.x*0.42,1.0,-g.y*0.42));
      NdotL=max(dot(n,uSunDirection),0.0);
      float shore=0.0, depth=0.35;
      if(uHasSplat==1) {
        shore=splat.r;
        depth=clamp(splat.g,0.0,1.0);
      }
      vec3 shallow=uAssetLibrary==1 ? uWaterSurface*0.32 : vec3(0.045,0.18,0.205);
      vec3 deep=uAssetLibrary==1 ? mix(uWaterSurface,uWaterDepthColor,0.65)*0.20 : vec3(0.006,0.036,0.064);
      vec3 body=mix(shallow,deep,clamp(depth*0.85+0.10,0.0,1.0));
      if(uHasSplat==0) body=mix(base*vec3(0.5,0.86,1.0),vec3(0.008,0.04,0.07),0.45);
      float fresnel=0.02+0.98*pow(1.0-max(dot(n,eye),0.0),5.0);
      vec3 reflectDir=normalize(reflect(-eye,n));
      reflectDir.y=abs(reflectDir.y)+0.02;
      vec3 reflection=skyBase(normalize(reflectDir),uSunDirection,uSunColor,uFogColor);
      vec3 transmitLight=hemisphere*uAmbientStrength+uSunColor*NdotL*visible*0.48;
      vec3 transmitted=body*transmitLight;
      if(uHasRefraction==1) {
        vec2 screenUv=gl_FragCoord.xy/uResolution;
        float refractStrength=0.012/(1.0+dist*0.12);
        vec2 refrUv=clamp(screenUv+vec2(g.x,-g.y)*refractStrength,vec2(0.002),vec2(0.998));
        vec3 refracted=texture(uRefractColor,refrUv).rgb;
        float refrDepth=texture(uRefractDepth,refrUv).r;
        if(refrDepth>=0.99999) refracted=mix(refracted,uFogColor,0.55);
        vec3 absorb=mix(vec3(0.72,0.92,0.94),vec3(0.34,0.61,0.72),clamp(depth,0.0,1.0));
        float clarity=mix(0.40,0.13,clamp(depth,0.0,1.0));
        transmitted=mix(transmitted,refracted*absorb,clarity);
      }
      float fresnelAmount = uAssetLibrary == 1 ? uWaterFresnel : 0.9;
      float refl=clamp(0.06+fresnel*fresnelAmount,0.0,0.95);
      color=mix(transmitted,reflection,refl);
      float foamNoise;
      if(uAssetLibrary == 1) {
        foamNoise=texture(uDetailAlbedo,vec3(vPosition.xz*0.8+vec2(t*0.03,t*0.017),float(uWaterFoamLayer))).r;
      } else {
        foamNoise=textureNoise(vPosition*1.25,vec3(0.0,1.0,0.0));
      }
      float foam=smoothstep(0.72,0.98,shore)*(0.45+0.55*foamNoise);
      vec3 foamLight=hemisphere*uAmbientStrength+uSunColor*max(NdotL,0.2)*0.85;
      vec3 foamTint=uAssetLibrary==1 ? uWaterFoamColor : vec3(0.86,0.92,0.94);
      color=mix(color,foamTint*foamLight,clamp(foam,0.0,0.72));
      roughness=0.06;
      specStrength=0.0;
      vec3 halfV=normalize(uSunDirection+eye);
      float nh=max(dot(n,halfV),0.0);
      float glintAmt = uAssetLibrary == 1 ? clamp(uWaterSpecStrength*2.0,0.1,2.0) : 0.7;
      float sharp = uAssetLibrary == 1 ? clamp(uWaterSpecGloss*0.7,32.0,520.0) : 260.0;
      float glint=(pow(nh,sharp)*2.2+pow(nh,max(sharp*0.18,24.0))*0.22)*visible*glintAmt;
      color+=uSunColor*glint;
    } else {
      color=base*(hemisphere*uAmbientStrength+uSunColor*NdotL*visible*0.88);
      if(uMaterial==4 && uMaterials==1) {
        float back=max(dot(-n,uSunDirection),0.0);
        color+=base*uSunColor*back*(0.35+0.45*max(dot(n,eye),0.0))*0.42;
      }
      if(uMaterial==0) {
        float rim=pow(1.0-max(dot(n,eye),0.0),3.0);
        color+=base*hemisphere*rim*0.22;
      }
      specStrength = uMaterial==6 ? 1.55 : uMaterial==4 ? 0.22 : uMaterial==3 ? 0.5
        : uMaterial==2 ? 0.55 : uMaterial==1 ? 0.32 : 0.35;
      vec3 halfV=normalize(uSunDirection+eye);
      float gloss=mix(160.0,6.0,roughness);
      float norm=(gloss+2.0)/8.0;
      float spec=pow(max(dot(n,halfV),0.0),gloss)*norm;
      float fresnelSpec=0.04+0.96*pow(1.0-max(dot(eye,halfV),0.0),5.0);
      color+=uSunColor*spec*fresnelSpec*specStrength*NdotL*visible;
    }
    vec3 pointLight=vec3(0.0);
    for(int i=0;i<8;i++){
      if(i>=uPointCount) break;
      vec3 toLight=uPointPos[i]-vPosition;
      float dl=length(toLight);
      float att=clamp(1.0-dl/max(uPointRadius[i],0.01),0.0,1.0);
      att*=att;
      float pulse=0.9+0.1*sin(uTime*5.0+float(i)*1.7);
      float pndl=max(dot(n,toLight/max(dl,0.001)),0.0);
      pointLight+=uPointColor[i]*(att*pndl*pulse);
    }
    if(!water) color+=base*pointLight*1.8; else color+=pointLight*0.1;
    vec3 viewDir=-eye;
    vec3 fogColor=uFogColor+uSunColor*0.10*pow(max(dot(viewDir,uSunDirection),0.0),3.0);
    float fog=1.0-exp(-pow(dist*uFogDensity*max(0.45,exp(-max(vPosition.y,0.0)*0.006)),1.55));
    color=mix(color,fogColor,clamp(fog,0.0,0.97));
    float alpha=water?1.0:uOpacity;
    fragColor=vec4(uDirect==1?tonemap(color,uExposure):color,alpha);
}`;

export const depthVertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
uniform mat4 uLightProjection;
uniform vec3 uMeshOffset;
uniform vec2 uMeshYaw;
void main(){
  float c=uMeshYaw.y,s=uMeshYaw.x;
  vec3 p=vec3(aPosition.x*c-aPosition.z*s,aPosition.y,aPosition.x*s+aPosition.z*c)+uMeshOffset;
  gl_Position=uLightProjection*vec4(p,1.0);
}`;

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
uniform vec3 uSunColor;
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
    vec3 c=skyBase(dir,uSunDirection,uSunColor,uFogColor)+sunDisc(dir,uSunDirection,uSunColor);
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
    float knee=max(brightness-0.82,0.0);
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
uniform vec2 uResolution;
uniform float uNear;
uniform float uFar;
uniform float uTanFov;
uniform float uAspect;
uniform float uSSAO;
uniform int uFXAA;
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
    const int SAMPLES=8;
    float radius=0.38;
    float bias=0.045;
    float occ=0.0;
    for(int i=0;i<SAMPLES;i++){
      float fi=float(i);
      float r=sqrt((fi+0.5)/float(SAMPLES));
      float theta=fi*2.39996323;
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
      if(delta>bias && delta<radius*3.0) occ+=smoothstep(0.0,1.0,radius/max(delta,1e-4));
    }
    return clamp(pow(1.0-occ/float(SAMPLES),1.35),0.0,1.0);
}
vec3 fxaa(vec2 uv) {
    vec3 rgbM=texture(uScene,uv).rgb;
    vec2 texel=1.0/uResolution;
    vec3 rgbN=texture(uScene,uv+vec2(0.0,texel.y)).rgb;
    vec3 rgbS=texture(uScene,uv-vec2(0.0,texel.y)).rgb;
    vec3 rgbE=texture(uScene,uv+vec2(texel.x,0.0)).rgb;
    vec3 rgbW=texture(uScene,uv-vec2(texel.x,0.0)).rgb;
    const vec3 L=vec3(0.299,0.587,0.114);
    float lM=dot(rgbM,L), lN=dot(rgbN,L), lS=dot(rgbS,L), lE=dot(rgbE,L), lW=dot(rgbW,L);
    float lMin=min(lM,min(min(lN,lS),min(lE,lW)));
    float lMax=max(lM,max(max(lN,lS),max(lE,lW)));
    if(lMax-lMin<max(0.055,lMax*0.18)) return rgbM;
    vec2 dir=vec2(-(lN-lS),(lE-lW));
    float reduce=max((lN+lS+lE+lW)*0.03125,0.0078125);
    float rcp=1.0/(min(abs(dir.x),abs(dir.y))+reduce);
    dir=clamp(dir*rcp,-4.0,4.0)*texel;
    vec3 rgbA=0.5*(texture(uScene,uv+dir*(1.0/3.0-0.5)).rgb+texture(uScene,uv+dir*(2.0/3.0-0.5)).rgb);
    vec3 rgbB=rgbA*0.5+0.25*(texture(uScene,uv-dir*0.5).rgb+texture(uScene,uv+dir*0.5).rgb);
    float lB=dot(rgbB,L);
    if(lB<lMin||lB>lMax) return rgbA;
    return rgbB;
}
void main() {
    float depth=texture(uDepth,vUv).r;
    float ao=uSSAO>0.5?ambientOcclusion(vUv,depth):1.0;
    ao=mix(1.0,ao,0.68);
    vec3 scene=(uFXAA==1?fxaa(vUv):texture(uScene,vUv).rgb)*ao;
    vec3 color=scene+texture(uBloom,vUv).rgb*uBloomStrength;
    color=tonemap(color,uExposure);
    float luma=dot(color,vec3(0.2126,0.7152,0.0722));
    vec3 tint=mix(vec3(0.965,0.995,1.035),vec3(1.035,1.005,0.965),smoothstep(0.0,1.0,luma));
    color*=tint;
    color=mix(vec3(luma),color,1.015);
    color=(color-0.5)*1.025+0.5;
    color=clamp(color,0.0,1.0);
    fragColor=vec4(color,1.0);
}`;
