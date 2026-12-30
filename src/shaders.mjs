// Original GLSL ES 3.00 shaders. World coordinates are Y-up.
export const sceneVertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aColor;
uniform mat4 uViewProjection;
uniform mat4 uLightProjection;
out vec3 vPosition;
out vec3 vNormal;
out vec3 vColor;
out vec4 vLight;
void main() {
  vPosition = aPosition;
  vNormal = aNormal;
  vColor = aColor;
  vLight = uLightProjection * vec4(aPosition, 1.0);
  gl_Position = uViewProjection * vec4(aPosition, 1.0);
}`;

export const sceneFragment = `#version 300 es
precision highp float;
in vec3 vPosition;
in vec3 vNormal;
in vec3 vColor;
in vec4 vLight;
out vec4 fragColor;
uniform sampler2D uShadowMap;
uniform vec3 uCamera;
uniform vec3 uSunDirection;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uTime;
uniform float uExposure;
uniform float uAmbientStrength;
uniform float uMaterialScale;
uniform float uOpacity;
uniform int uMaterial;
uniform int uMaterials;
uniform int uWater;
uniform int uShadowKernel;
uniform vec2 uShadowTexel;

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
float shadowVisibility(vec3 n) {
    if (uShadowKernel == 0) return 1.0;
    vec3 p = vLight.xyz / vLight.w * 0.5 + 0.5;
    if (p.x <= 0.0 || p.y <= 0.0 || p.x >= 1.0 || p.y >= 1.0 ||
        p.z <= 0.0 || p.z >= 1.0) return 1.0;
    float bias = max(0.00055, 0.0019*(1.0-dot(n,uSunDirection)));
    float visible = 0.0, samples=0.0;
    for(int y=-2;y<=2;y++) {
      for(int x=-2;x<=2;x++) {
        if(abs(x)>uShadowKernel || abs(y)>uShadowKernel) continue;
        vec2 uv=p.xy + vec2(float(x),float(y))*uShadowTexel;
        float depth=texture(uShadowMap,uv).r;
        visible += step(p.z-bias,depth);
        samples += 1.0;
      }
    }
    return mix(visible/samples, 1.0, smoothstep(0.88, 1.0, max(abs(p.x*2.0-1.0),abs(p.y*2.0-1.0))));
}
vec3 tone(vec3 color) {
    // Soft filmic highlight compression, then gamma to the canvas' sRGB display.
    color *= uExposure;
    color = (color * (2.51 * color + 0.03)) /
            (color * (2.43 * color + 0.59) + 0.14);
    return pow(clamp(color, 0.0, 1.0), vec3(1.0/2.2));
}
void main() {
    vec3 n=normalize(vNormal);
    if(!gl_FrontFacing) n=-n;
    vec3 eye=normalize(uCamera-vPosition);
    vec3 p=vPosition*uMaterialScale;
    vec3 base=max(vColor,vec3(0.001));
    bool water=(uMaterial==5 && uWater==1);
    float roughness=0.82;
    if(uMaterials==1 && !water) {
      // Distance fade avoids high-frequency shimmer in the far field.
      float detail=1.0-smoothstep(38.0,105.0,length(uCamera-vPosition)*uMaterialScale);
      float macro=textureNoise(p*0.28,n);
      float micro=textureNoise(p*3.7,n);
      float grain=textureNoise(p*12.1,n);
      float variation=(macro-0.5)*0.32+((micro-0.5)*0.28+(grain-0.5)*0.10)*detail;
      if(uMaterial==1) {
        // Ground: low frequency patchiness mixed with dust/grass granularity.
        base*=1.0+variation*1.5;
        base=mix(base,base*vec3(1.15,0.95,0.71),smoothstep(0.50,0.79,macro)*0.25);
      } else if(uMaterial==2) {
        base*=1.0+variation*2.0;
        roughness=0.65;
      } else if(uMaterial==3) {
        float fibers=noise(vec2(p.x*8.0+p.z*8.0,p.y*0.6));
        base*=1.0+(fibers-0.5)*0.35+variation;
        roughness=0.7;
      } else if(uMaterial==4) {
        base*=1.0+variation*1.8;
        roughness=0.92;
      } else if(uMaterial==6) {
        base*=1.0+variation;
        roughness=0.2;
      }
    }
    float terrainLight = max(dot(n,uSunDirection),0.0);
    if (water) {
      float t=uTime;
      float wave1=sin(dot(p.xz,vec2(1.42,0.79))+t*1.1);
      float wave2=sin(dot(p.xz,vec2(-0.63,2.14))-t*0.87);
      float wave3=sin(dot(p.xz,vec2(4.8,-2.9))+t*1.74);
      n=normalize(vec3(0.095*wave1+0.045*wave3,1.0,0.09*wave2-0.035*wave3));
      terrainLight=max(dot(n,uSunDirection),0.0);
      float fresnel=pow(1.0-max(dot(n,eye),0.0),4.0);
      float ripple=0.90 + 0.11*wave1*wave2 + 0.035*wave3;
      vec3 deepWater=base*ripple*vec3(0.74,1.15,1.18);
      vec3 reflectSky=mix(vec3(0.20,0.40,0.59),vec3(0.51,0.62,0.72),fresnel);
      base=mix(deepWater,reflectSky,0.17+fresnel*0.65);
      roughness=0.12;
    }
    float visible=shadowVisibility(n);
    vec3 hemisphere=mix(vec3(0.52,0.40,0.31),vec3(0.53,0.69,0.89),n.y*0.5+0.5);
    vec3 sun=vec3(1.0,0.86,0.69);
    // Cool sky fill retains detail in the shadow; warm sunlight adds directional contrast.
    vec3 color=base*(hemisphere*uAmbientStrength + sun*terrainLight*visible*1.12);
    if(uMaterial==4 && uMaterials==1) {
      float back=max(dot(-n,uSunDirection),0.0);
      color+=base*sun*back*0.14;
    }
    vec3 halfVector=normalize(uSunDirection+eye);
    float gloss=mix(160.0,7.0,roughness);
    float spec=pow(max(dot(n,halfVector),0.0),gloss)*terrainLight*visible;
    float specStrength=water?1.45:(uMaterial==6?0.64:0.065);
    color += sun * spec * specStrength;
    float d=length(vPosition-uCamera);
    // Height-dependent exponential aerial perspective.
    float fog=1.0-exp(-pow(d*uFogDensity*max(0.45,exp(-max(vPosition.y,0.0)*0.006)),1.55));
    color=mix(color,uFogColor,clamp(fog,0.0,0.97));
    fragColor=vec4(tone(color),uOpacity);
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
out vec2 vUv;
void main() {
    vec2 p=vec2(gl_VertexID==1 ? 3.0 : -1.0, gl_VertexID==2 ? 3.0 : -1.0);
    vUv=p*0.5+0.5;
    gl_Position=vec4(p,0.99999,1.0);
}`;
export const skyFragment = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec3 uFogColor;
uniform float uExposure;
void main() {
    vec3 zenith=vec3(0.12,0.28,0.49);
    vec3 c=mix(uFogColor,zenith,smoothstep(0.13,1.0,vUv.y));
    c*=uExposure;
    c=(c*(2.51*c+0.03))/(c*(2.43*c+0.59)+0.14);
    fragColor=vec4(pow(clamp(c,0.0,1.0),vec3(1.0/2.2)),1.0);
}`;
