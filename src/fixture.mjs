// Original, procedural offline scene. This module contains no game-derived assets.
const TAU = Math.PI * 2;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const lerp = (a,b,t) => a + (b-a)*t;
const smoothstep = (a,b,x) => { const t = clamp((x-a)/(b-a),0,1); return t*t*(3-2*t); };
const srgb = v => v <= .04045 ? v / 12.92 : ((v + .055)/1.055)**2.4;
const color = hex => [srgb((hex>>16&255)/255),srgb((hex>>8&255)/255),srgb((hex&255)/255)];
const mix = (a,b,t) => a.map((v,i) => lerp(v,b[i],t));
const tint = (a,k) => a.map(v=>clamp(v*k,0,1));
const unit = (x,y,z) => {const l=Math.hypot(x,y,z)||1;return [x/l,y/l,z/l];};
const sub = (a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
function normal(a,b,c){
  const u=sub(b,a),v=sub(c,a);
  return unit(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]);
}
const riverX = z => 7 + 6 * Math.sin(z*.052);
const riverWidth = z => 4.2 + 8.8 * Math.exp(-((z-22)**2)/250);
const bankDistance = (x,z) => Math.abs(x-riverX(z))-riverWidth(z);
const ridge = (x,z) => 3.1 + 1.1*Math.sin(x*.095+z*.04) + .8*Math.cos(z*.14-x*.045)
  + 1.4*Math.sin((x+z)*.067) + 3.1*Math.exp(-((x+29)**2+(z+16)**2)/250)
  + 3.6*Math.exp(-((x-42)**2+(z+37)**2)/370)
  + 2.8*Math.exp(-((x+41)**2+(z-41)**2)/380);
function groundHeight(x,z){
  const d=bankDistance(x,z);
  const base=lerp(-3.65,0.02,smoothstep(-riverWidth(z),.4,d));
  let h=base+smoothstep(.2,11,d)*Math.max(1.8,ridge(x,z));
  // Two buildable terraces; fade them into the natural terrain.
  const t1=1-smoothstep(8,15,Math.hypot((x+28)*.92,z+13));
  h=lerp(h,5.5,t1);
  const t2=1-smoothstep(5,12,Math.hypot(x-30,z+13));
  h=lerp(h,3.1,t2);
  return h;
}
const groundNormal = (x,z) => unit(groundHeight(x-.15,z)-groundHeight(x+.15,z),.3,groundHeight(x,z-.15)-groundHeight(x,z+.15));
const stone=color(0xa29b84), darkStone=color(0x7c827a), capStone=color(0xc0b59a), mortar=color(0x6d6b64);
const plank=color(0x815c3b), bark=color(0x68503a), iron=color(0x50686a);
const moss=color(0x819357), leaf=color(0x577742), pine=color(0x3d694b), gold=color(0xb3a05f);

class Batch {
  constructor(material, opacity=1){this.material=material;this.opacity=opacity;this.p=[];this.n=[];this.c=[];this.i=[];}
  vertex(p,n,c){const idx=this.p.length/3;this.p.push(...p);this.n.push(...n);this.c.push(...c);return idx;}
  tri(a,b,c,col){const n=normal(a,b,c);const i=this.vertex(a,n,col);this.vertex(b,n,col);this.vertex(c,n,col);this.i.push(i,i+1,i+2);}
  quad(a,b,c,d,col){const n=normal(a,b,c);const i=this.vertex(a,n,col);this.vertex(b,n,col);this.vertex(c,n,col);this.vertex(d,n,col);this.i.push(i,i+1,i+2,i,i+2,i+3);}
  mesh(){return {id:'fixture-'+this.material,material:this.material,opacity:this.opacity,revision:0,positions:new Float32Array(this.p),normals:new Float32Array(this.n),colors:new Float32Array(this.c),indices:new Uint32Array(this.i)};}
}
function rng(seed) {
  let s=seed>>>0;
  return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};
}
function pointSegment(x,z,ax,az,bx,bz){
  const vx=bx-ax,vz=bz-az, t=clamp(((x-ax)*vx+(z-az)*vz)/(vx*vx+vz*vz),0,1);
  return Math.hypot(x-ax-vx*t,z-az-vz*t);
}
const roads = [
  [-29,-13,-20,-7],[-20,-7,-11,-2],[-11,-2,-6,-2],
  [20,-2,25,-7],[25,-7,31,-13],[31,-13,39,-20],
  [-20,-7,-28,2],[-28,2,-38,17]
];
function roadDistance(x,z){return Math.min(...roads.map(r=>pointSegment(x,z,...r)));}
function terrainColor(x,z,h){
  const d=bankDistance(x,z), n=groundNormal(x,z);
  const wave=.5+.24*Math.sin(x*.36+z*.15)+.16*Math.cos(z*.49-x*.32)+.10*Math.sin(x*.79+z*.46);
  let col=mix(color(0x557a48),color(0x829b5e),clamp(wave,0,1));
  col=mix(col,color(0x8c9475),smoothstep(.85,.56,n[1])*.75);
  col=mix(color(0xa39372),col,smoothstep(.4,4.5,d));
  col=mix(color(0x547474),col,smoothstep(-2.5,-.2,h));
  const road=1-smoothstep(1.1,2.3,roadDistance(x,z));
  col=mix(col,tint(color(0xb29c77),.92+.14*wave),road*smoothstep(.4,1.0,d));
  return tint(col,.87+.22*wave);
}

export const FIXTURE_CAMERA = {
  position:[47,34,56], target:[-4,1,-6], fov:.82, near:.2, far:200
};
export const recommendedCamera = FIXTURE_CAMERA;
export const recommendedLightDirection = [-.55,.78,.43];

/**
 * Deterministically generates a self-contained outdoor lighting fixture.
 * The terrain is indexed with continuous smooth normals; constructed geometry
 * is faceted with flat normals. All vertex colors are linear-light RGB.
 * No textures, game cache files, models, or other third-party assets are used.
 */
export function createFixture(seed=12345){
  const random=rng(seed);
  const mats = {terrain:new Batch('terrain'),stone:new Batch('stone'),wood:new Batch('wood'),foliage:new Batch('foliage'),water:new Batch('water',.86),metal:new Batch('metal'),plain:new Batch('plain')};
  const vary=(c,amt=.14)=>tint(c,1-amt+2*amt*random());
  const terrain=mats.terrain, extent=56, step=1, size=extent*2/step+1;
  // Keep neighboring ground tiles sharing vertices for smooth lighting.
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const x=-extent+i*step,z=-extent+j*step,h=groundHeight(x,z);
    terrain.vertex([x,h,z],groundNormal(x,z),terrainColor(x,z,h));
  }
  for(let j=0;j<size-1;j++)for(let i=0;i<size-1;i++){
    const a=j*size+i,b=a+1,d=a+size,c=d+1;terrain.i.push(a,d,b,b,d,c);
  }
  const water=mats.water, waterColor=color(0x4d959c);
  // Basin-shaped surface avoids covering the distant terrain with a huge plane.
  for(let j=0;j<=112;j++){
    const z=-56+j,center=riverX(z), half=riverWidth(z)+.65;
    water.vertex([center-half,0,z],[0,1,0],waterColor);
    water.vertex([center+half,0,z],[0,1,0],waterColor);
    if(j<112){const i=j*2;water.i.push(i,i+2,i+1,i+1,i+2,i+3);}
  }

  function box(mat,x,y,z,w,h,d,col,yaw=0){
    const c=Math.cos(yaw),s=Math.sin(yaw),p=([a,b,e])=>[x+a*c-e*s,y+b,z+a*s+e*c];
    const a=p([-w/2,0,-d/2]),b=p([w/2,0,-d/2]),e=p([-w/2,0,d/2]),f=p([w/2,0,d/2]);
    const A=p([-w/2,h,-d/2]),B=p([w/2,h,-d/2]),E=p([-w/2,h,d/2]),F=p([w/2,h,d/2]);
    mat.quad(a,A,B,b,vary(col,.07));mat.quad(e,f,F,E,vary(col,.07));
    mat.quad(a,e,E,A,vary(col,.07));mat.quad(b,B,F,f,vary(col,.07));
    mat.quad(A,E,F,B,vary(col,.05));mat.quad(a,b,f,e,col);
  }
  function frustum(mat,x,y,z,r0,r1,h,col,n=8,phase=0,flatten=1, caps=true){
    const ring=(i,r,H)=>[x+Math.cos(phase+TAU*i/n)*r,y+H,z+Math.sin(phase+TAU*i/n)*r*flatten];
    for(let i=0;i<n;i++){
      const a=ring(i,r0,0),b=ring(i+1,r0,0);
      if(r1<=0)mat.tri(a,[x,y+h,z],b,vary(col,.13));
      else mat.quad(a,ring(i,r1,h),ring(i+1,r1,h),b,vary(col,.1));
      if(caps){mat.tri([x,y,z],a,b,col);if(r1>0)mat.tri([x,y+h,z],ring(i+1,r1,h),ring(i,r1,h),col);}
    }
  }
  function beam(mat,a,b,thickness,col,n=6){
    const v=unit(...sub(b,a)),up=Math.abs(v[1])>.9?[1,0,0]:[0,1,0];
    const U=unit(v[1]*up[2]-v[2]*up[1],v[2]*up[0]-v[0]*up[2],v[0]*up[1]-v[1]*up[0]);
    const V=[U[1]*v[2]-U[2]*v[1],U[2]*v[0]-U[0]*v[2],U[0]*v[1]-U[1]*v[0]];
    const pt=(p,i)=>p.map((q,k)=>q+(U[k]*Math.cos(TAU*i/n)+V[k]*Math.sin(TAU*i/n))*thickness);
    for(let i=0;i<n;i++)mat.quad(pt(a,i),pt(b,i),pt(b,i+1),pt(a,i+1),vary(col,.075));
  }
  function wall(x0,z0,x1,z1,y,h,t,col=stone,broken=false){
    const len=Math.hypot(x1-x0,z1-z0),yaw=Math.atan2(z1-z0,x1-x0);
    const ux=(x1-x0)/len,uz=(z1-z0)/len;
    const courses=Math.ceil(h/.8), count=Math.ceil(len/1.7);
    const heights=Array.from({length:count},()=>broken?Math.max(1,courses-Math.floor(random()*courses*.8)):courses);
    if(!broken) box(mats.stone,(x0+x1)/2,y,(z0+z1)/2,len-.04,h,t*.92,mortar,yaw);
    for(let row=0;row<courses;row++){
      for(let i=0;i<count;i++){
        const seg=len/count,dist=(i+.5)*seg;
        if(row>=heights[i])continue;
        box(mats.stone,x0+ux*dist,y+row*h/courses,z0+uz*dist,seg-.055,h/courses-.035,t,vary(col,.18),yaw);
      }
    }
    if(!broken){
      box(mats.stone,(x0+x1)/2,y+h,(z0+z1)/2,len,.22,t+.24,capStone,yaw);
      for(let i=0;i<Math.floor(len/2.4);i++){
        const dist=1.1+i*2.4;box(mats.stone,x0+ux*dist,y+h+.22,z0+uz*dist,1.2,.72,t+.1,vary(col),yaw);
      }
    }
    // A darker line at the footing reads like damp stone.
    box(mats.stone,(x0+x1)/2,y-.22,(z0+z1)/2,len,.30,t+.14,mortar,yaw);
  }
  function tower(x,z,y,r,height,flag=false){
    frustum(mats.stone,x,y-.3,z,r*1.12,r*1.12,.40,capStone,12);
    const sides=12,step=.75,rows=Math.floor(height/step);
    frustum(mats.stone,x,y-.03,z,r*.93,r*.93,rows*step+.08,mortar,sides);
    for(let row=0;row<rows;row++){
      const y0=y+row*step,h=step-.025;
      // Each cylinder strip is a curved-looking ring with separate masonry colors.
      for(let i=0;i<sides;i++){
        const a=TAU*(i+.045)/sides,b=TAU*(i+.955)/sides;
        const at=(theta,Y,R=r)=>[x+Math.cos(theta)*R,Y,z+Math.sin(theta)*R];
        const q=[at(a,y0),at(a,y0+h),at(b,y0+h),at(b,y0)];
        const slit=row>1&&row<5&&i%4===1;
        if(slit){
          // A narrow actual recessed slit with a dark back; side blocks remain solid.
          const a1=lerp(a,b,.40),b1=lerp(a,b,.60);
          mats.stone.quad(at(a,y0),at(a,y0+h),at(a1,y0+h),at(a1,y0),vary(stone,.2));
          mats.stone.quad(at(b1,y0),at(b1,y0+h),at(b,y0+h),at(b,y0),vary(stone,.2));
          mats.plain.quad(at(a1,y0,r*.97),at(a1,y0+h,r*.97),at(b1,y0+h,r*.97),at(b1,y0,r*.97),color(0x222e31));
        }else mats.stone.quad(...q,vary(stone,.18));
      }
    }
    const yy=y+rows*step;
    frustum(mats.stone,x,yy-.06,z,r*1.15,r*1.19,.46,capStone,12);
    frustum(mats.stone,x,yy+.38,z,r*1.19,r,.38,darkStone,12);
    if(flag){
      frustum(mats.metal,x,yy+.75,z,r*.98,r*.84,.80,iron,12);
      frustum(mats.metal,x,yy+1.55,z,r*.84,r*.43,1.45,color(0x6c8b83),12);
      frustum(mats.metal,x,yy+3,z,r*.43,0,.94,iron,12);
      beam(mats.metal,[x,yy+3.91,z],[x,yy+5.0,z],.09,gold);
      frustum(mats.metal,x,yy+4.66,z,.25,.36,.24,gold,8);
      frustum(mats.metal,x,yy+4.9,z,.36,0,.24,gold,8);
    }else{
      for(let i=0;i<9;i++){const angle=TAU*i/9;box(mats.stone,x+Math.cos(angle)*r*.88,yy+.74,z+Math.sin(angle)*r*.88,1.15,.85,.86,capStone,angle+Math.PI/2);}
    }
  }
  // Main focal landmark: a hilltop, copper-roofed observatory and ruined outer enclosure.
  const ox=-28,oz=-13,oy=groundHeight(ox,oz);
  frustum(mats.stone,ox,oy-.15,oz,7.2,7.0,.55,mortar,12);
  frustum(mats.stone,ox,oy+.37,oz,6.7,6.7,.34,capStone,12);
  tower(ox,oz,oy+.7,3.22,8.5,true);
  const ax=ox-6,az=oz+4,bx=ox+5.8,bz=oz+5.1;
  tower(ax,az,oy-.1,1.85,4.9,false);
  tower(bx,bz,oy-.1,1.68,4.1,false);
  wall(ax,az,ox-2.0,oz+5.5,oy,2.7,1.02,stone);
  wall(ox+1.25,oz+5.5,bx,bz,oy,2.7,1.02,stone);
  wall(ax,az,ox-7,oz-4,oy,3.2,1.1,darkStone,true);
  wall(bx,bz,ox+7.5,oz-5,oy,2.45,1.15,darkStone,true);
  // Entry gate arch above the gap; individual voussoirs.
  function arch(mat,x,y,z,r,width,depth,col){
    for(let i=0;i<16;i++){
      let a=Math.PI*i/16,b=Math.PI*(i+1)/16;
      const q=(theta,R,Z)=>[x+Math.cos(theta)*R,y+Math.sin(theta)*R,Z];
      const zi=z-depth/2,zo=z+depth/2,R=r+width;
      mat.quad(q(a,r,zo),q(a,R,zo),q(b,R,zo),q(b,r,zo),vary(col));
      mat.quad(q(b,r,zi),q(b,R,zi),q(a,R,zi),q(a,r,zi),vary(col));
      mat.quad(q(a,r,zi),q(a,r,zo),q(b,r,zo),q(b,r,zi),vary(col));
      mat.quad(q(b,R,zi),q(b,R,zo),q(a,R,zo),q(a,R,zi),vary(col));
    }
  }
  arch(mats.stone,ox-.35,oy+1.65,oz+5.5,1.65,.42,1.12,capStone);
  for(let i=0;i<5;i++)box(mats.stone,ox-.35,oy-.05+i*.11,oz+6.8-i*.48,3.05,.15,.55,capStone);
  // A horizontal brass armillary in the entrance plaza.
  const cx=ox+4.3,cz=oz-3.4,cy=oy+.72;
  frustum(mats.stone,cx,cy,cz,.82,.62,.7,capStone,8);
  beam(mats.metal,[cx,cy+.6,cz],[cx,cy+2.6,cz],.11,iron);
  for(let k=0;k<3;k++)for(let i=0;i<18;i++){
    const tilt=k*TAU/3,pt=t=>[cx+Math.cos(t)*.84*Math.cos(tilt),cy+2.2+Math.sin(t)*.84,cz+Math.cos(t)*.84*Math.sin(tilt)];
    beam(mats.metal,pt(TAU*i/18),pt(TAU*(i+1)/18),.044,gold,5);
  }

  // Three-span stone bridge (real arches and deck, not painted-on openings).
  const bz0=-2, deckY=3.35, bridgeL=-6,bridgeR=20, bw=4.1;
  const spans=[[-1.9,2.15],[6.65,4.75],[15.2,2.55]];
  // Fill deck supports outside of each arch.
  const bridgeEdges=[bridgeL];
  for(const [center,r] of spans)bridgeEdges.push(center-r,center+r);
  bridgeEdges.push(bridgeR);
  // The central arch radius is horizontal, with a lower elliptical rise.
  function bridgeArch(center,r){
    const baseY=-1.1, rise=Math.min(3.65,r*.95);
    const point=(t,R=0,z=bz0)=>[center+Math.cos(t)*(r+R),baseY+Math.sin(t)*(rise+R*.65),z];
    for(let i=0;i<16;i++){
      const a=i*Math.PI/16,b=(i+1)*Math.PI/16,zF=bz0+bw/2,zB=bz0-bw/2;
      const p0=point(a,0,zF),p1=point(b,0,zF),p2=point(a,0,zB),p3=point(b,0,zB);
      const q0=point(a,.52,zF),q1=point(b,.52,zF),q2=point(a,.52,zB),q3=point(b,.52,zB);
      const T=(p,Z)=>[p[0],deckY,Z];
      mats.stone.quad(p0,q0,q1,p1,vary(capStone));
      mats.stone.quad(p3,q3,q2,p2,vary(capStone));
      mats.stone.quad(p2,p0,p1,p3,darkStone);
      if(Math.max(q0[1],q1[1])<deckY+.01){
        mats.stone.quad(q0,T(q0,zF),T(q1,zF),q1,vary(stone,.16));
        mats.stone.quad(q3,T(q3,zB),T(q2,zB),q2,vary(stone,.16));
      }
    }
  }
  for(const sp of spans)bridgeArch(...sp);
  for(let i=0;i+1<bridgeEdges.length;i+=2){
    const a=bridgeEdges[i],b=bridgeEdges[i+1],w=b-a;
    if(w>0)box(mats.stone,(a+b)/2,-3.5,bz0,w,deckY+3.5,bw,vary(stone));
  }
  box(mats.stone,(bridgeL+bridgeR)/2,deckY,bz0,bridgeR-bridgeL,.32,bw+.25,capStone);
  for(let i=0;i<13;i++){
    const x=bridgeL+(i+.5)*2;
    for(const side of [-1,1])box(mats.stone,x,deckY+.29,bz0+side*(bw/2),1.92,.7,.41,vary(stone));
  }
  for(const side of [-1,1])box(mats.stone,(bridgeL+bridgeR)/2,deckY+1,bz0+side*bw/2,bridgeR-bridgeL,.16,.58,capStone);
  for(const x of [bridgeL,bridgeR])for(const side of [-1,1]){
    const px=x,pz=bz0+side*(bw/2-0.3);
    box(mats.stone,px,deckY+.3,pz,.75,1.44,.75,stone);
    box(mats.stone,px,deckY+1.74,pz,1.03,.20,1.03,capStone);
  }
  // Low-profile ramp slabs onto the river banks.
  for(const side of [-1,1])for(let i=1;i<=5;i++){
    const x=(side<0?bridgeL:bridgeR)+side*i*.85;
    const g=groundHeight(x,bz0);
    const top=lerp(deckY+.31,g+.13,i/5);
    if(top>g)box(mats.stone,x,g-.1,bz0,.9,top-g+.1,bw-.18,vary(stone));
  }

  // Shepherd cottages: stone footing, wooden trim, slate or clay gabled roofs.
  function cottage(x,z,w,d,yaw,roofColor){
    const y=groundHeight(x,z),c=Math.cos(yaw),s=Math.sin(yaw),P=(a,b,e)=>[x+a*c-e*s,y+b,z+a*s+e*c];
    box(mats.stone,x,y-.32,z,w+.26,.8,d+.26,darkStone,yaw);
    box(mats.stone,x,y+.45,z,w,2.75,d,color(0xd1c39f),yaw);
    const ridgeY=4.65,wallY=3.15,half=w*.56,end=d*.58;
    mats.wood.quad(P(-half,wallY,-end),P(-half,wallY,end),P(0,ridgeY,end),P(0,ridgeY,-end),vary(roofColor));
    mats.wood.quad(P(0,ridgeY,-end),P(0,ridgeY,end),P(half,wallY,end),P(half,wallY,-end),vary(roofColor));
    mats.wood.tri(P(-half,wallY,end),P(half,wallY,end),P(0,ridgeY,end),plank);
    mats.wood.tri(P(half,wallY,-end),P(-half,wallY,-end),P(0,ridgeY,-end),plank);
    beam(mats.wood,P(-half,wallY,end),P(0,ridgeY,end),.10,plank);
    beam(mats.wood,P(0,ridgeY,end),P(half,wallY,end),.10,plank);
    for(const a of [-w/2,w/2])for(const e of [-d/2,d/2]){
      const p=P(a,.45,e);box(mats.wood,p[0],p[1],p[2],.15,2.75,.15,plank,yaw);
    }
    const door=P(0,.45,d/2+.025);box(mats.wood,door[0],door[1],door[2],.95,1.75,.14,plank,yaw);
    const win=P(w*.30,1.45,d/2+.03);box(mats.wood,win[0],win[1],win[2],.66,.72,.13,plank,yaw);
    box(mats.plain,win[0]-s*.085,win[1]+.08,win[2]+c*.085,.48,.49,.11,color(0x423c33),yaw);
    const chimney=P(-w*.25,3.1,-d*.19);box(mats.stone,chimney[0],chimney[1],chimney[2],.69,1.75,.72,darkStone,yaw);
    box(mats.stone,chimney[0],chimney[1]+1.75,chimney[2],.91,.18,.92,capStone,yaw);
  }
  cottage(27,-10,4.8,4.1,.15,color(0x92704d));
  cottage(33,-17,5.6,4.7,-.22,color(0x626e72));
  cottage(36,-5.8,4.3,4.4,.76,color(0x9a7358));

  // Fence posts and rails with a few intentional broken sections.
  function fence(x0,z0,x1,z1,count){
    for(let i=0;i<count;i++){
      const t=i/(count-1),x=lerp(x0,x1,t),z=lerp(z0,z1,t),y=groundHeight(x,z);
      box(mats.wood,x,y-.15,z,.15,1.18,.15,plank);
      if(i+1<count&&random()>.10){
        const T=(i+1)/(count-1),X=lerp(x0,x1,T),Z=lerp(z0,z1,T),Y=groundHeight(X,Z);
        for(const k of [.36,.83])beam(mats.wood,[x,y+k,z],[X,Y+k,Z],.06,plank,4);
      }
    }
  }
  fence(23,-5,31,-1,9);fence(31,-1,40,-6,12);fence(-19,-7,-15,-3.5,5);
  // A tiny timber jetty with angled support posts.
  const jx=26, jz=16, pierEnd=17;
  for(let i=0;i<12;i++)box(mats.wood,jx-i*.74,.42,jz,.72,.14,2.06,vary(plank,.18));
  for(const p of [jx-1,jx-4.5,jx-8.1])for(const q of [jz-.83,jz+.83]){
    box(mats.wood,p,-2.4,q,.23,3.2,.23,bark);
    box(mats.wood,p,.68,q,.32,.12,.32,plank);
  }
  box(mats.wood,pierEnd,.61,jz,1.22,.35,1.38,plank);
  // Off-grid boulders are faceted irregular ellipsoids.
  function rock(x,z,scale,col){
    const y=groundHeight(x,z),h=scale*(.4+.35*random()),n=5+Math.floor(random()*3);
    frustum(mats.stone,x,y-.18,z,scale*.76,scale*.53,h,col,n,random()*TAU,.75);
    frustum(mats.stone,x,y-.18+h,z,scale*.53,scale*.12,h*.40,tint(col,1.08),n,random()*.2,.75);
  }
  function tree(x,z,height,type){
    const y=groundHeight(x,z),r=height*.065;
    frustum(mats.wood,x,y-.1,z,r*1.28,r*.63,height*.71,bark,7,random());
    if(type===0){ // conifers
      const p=height*.42;
      for(let k=0;k<4;k++){
        const base=p+k*height*.12,rad=height*(.31-.049*k);
        frustum(mats.foliage,x,y+base,z,rad,rad*.14,height*.34,vary(pine,.17),7,k*.5);
      }
    }else{ // round-crowned woodland trees
      for(let i=0;i<5;i++){
        const a=i*TAU/5,rad=height*.22;
        const dx=Math.cos(a)*rad*.7,dz=Math.sin(a)*rad*.7;
        const cy=y+height*(.64+.10*random());
        beam(mats.wood,[x,y+height*.45,z],[x+dx,cy,z+dz],r*.42,bark);
        frustum(mats.foliage,x+dx,cy-height*.12,z+dz,rad*.6,rad,height*.15,vary(leaf),7,a);
        frustum(mats.foliage,x+dx,cy+height*.03,z+dz,rad,rad*.20,height*.22,vary(leaf,.2),7,a);
      }
      frustum(mats.foliage,x,y+height*.81,z,height*.26,height*.09,height*.21,vary(leaf,.12),7,1.1);
    }
  }
  // Scatter woodland in natural-looking clusters. Maintain clear view corridors and path.
  for(let i=0;i<330;i++){
    const x=-52+random()*104,z=-52+random()*104;
    if(bankDistance(x,z)<3||roadDistance(x,z)<2.4)continue;
    if(Math.hypot(x-ox,z-oz)<13||Math.hypot(x-31,z+11)<11)continue;
    const cluster=.50+.29*Math.sin(x*.22+z*.13)+.20*Math.cos(z*.22-x*.19);
    if(random()>cluster*.79)continue;
    if(x>17&&x<42&&z>0&&z<29&&random()>.38)continue;
    const h=3.2+random()*4.6;
    tree(x,z,h,random()>.55?1:0);
  }
  // Deliberate foreground silhouettes on the west and east lake banks.
  tree(-9,31,6.8,0);tree(-15,25.5,5.2,1);tree(29,35,7.1,0);tree(36,24,5.2,1);
  for(let i=0;i<120;i++){
    const x=-53+random()*106,z=-53+random()*106;
    if(bankDistance(x,z)<.5||roadDistance(x,z)<2.0||Math.hypot(x-ox,z-oz)<12||Math.hypot(x-31,z+11)<10)continue;
    rock(x,z,.23+random()*1.1,vary(random()>.7?moss:darkStone,.18));
  }
  // Small reeds and a few flowering tufts along the waterline.
  for(let i=0;i<75;i++){
    const z=-49+random()*98,side=random()<.5?-1:1;
    const x=riverX(z)+side*(riverWidth(z)+.28+random()*.65),y=groundHeight(x,z);
    if(Math.abs(z-bz0)<4||y<-.08)continue;
    for(let j=0;j<4;j++){
      const xx=x+(random()-.5)*.46,zz=z+(random()-.5)*.46,h=.45+random()*.69;
      beam(mats.foliage,[xx,y-.05,zz],[xx+(random()-.5)*.13,y+h,zz+(random()-.5)*.15],.018,vary(moss),3);
    }
  }
  return {meshes:Object.values(mats).filter(b=>b.i.length>0).map(b=>b.mesh())};
}
