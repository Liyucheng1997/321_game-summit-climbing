/* 森林、草地、花、岩石：播种、LOD 与材质 */
import * as THREE from 'three';
import { NOISE, TERRAIN, LIGHT, SURF } from '../render/glsl.js';
import { HALF, TEXEL, HN } from './layout.js';
import { clamp, lerp, smooth, mulberry, noise3, fbm3, hash2, TAU } from '../core/math.js';

/* ---------- 枝叶贴图：手绘一枝云杉/落叶松小枝 ---------- */
function twigTexture(kind) {
  const S = 512, cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d'), r = mulberry(kind * 91 + 5); c.clearRect(0, 0, S, S); c.lineCap = 'round';
  const needle = (x, y, a, l, w, t) => { const v = kind ? [128 + t * 70, 92 + t * 62, 26 + t * 30] : [36 + t * 30, 49 + t * 36, 32 + t * 24]; c.strokeStyle = `rgb(${v.map(Math.round)})`; c.lineWidth = w; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke(); };
  const sprig = (x, y, a, len, lv) => {
    const n = Math.floor(len / 3.2); let px = x, py = y; const bend = (r() - 0.5) * 0.012;
    for (let i = 0; i < n; i++) {
      const t = i / n; a += bend + (r() - 0.5) * 0.03; const nx = px + Math.cos(a) * 3.2, ny = py + Math.sin(a) * 3.2;
      c.strokeStyle = kind ? '#5a4226' : '#43301f'; c.lineWidth = (lv ? 2.2 : 5) * (1 - t * 0.75); c.beginPath(); c.moveTo(px, py); c.lineTo(nx, ny); c.stroke();
      const L = (kind ? 11 : 12) * (1 - t * 0.35); for (const s of [-1, 1]) if (i % 2 === 0 || !kind) needle(px, py, a + s * (0.6 + r() * 0.5), L * (0.7 + r() * 0.5), kind ? 1.6 : 1.9, r());
      if (!lv && i > 5 && i % 10 === 0 && i < n - 4) { const l2 = (1 - t) * 165 + 24; sprig(px, py, a - 0.82 - r() * 0.2, l2 * (0.8 + r() * 0.3), 1); sprig(px, py, a + 0.82 + r() * 0.2, l2 * (0.8 + r() * 0.3), 1); }
      px = nx; py = ny;
    } };
  sprig(6, S / 2, 0, S - 34, 0);
  // 膨胀颜色到透明区，避免 mip 黑边
  const im = c.getImageData(0, 0, S, S), d = im.data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 8) { d[i] = kind ? 150 : 56; d[i + 1] = kind ? 110 : 74; d[i + 2] = kind ? 36 : 42; }
  const t = new THREE.DataTexture(new Uint8Array(d.buffer.slice(0)), S, S, THREE.RGBAFormat); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}

/* ---------- 树几何：树干 + 轮生下垂枝片 ---------- */
function treeGeo(seed, kind, lod) {
  const r = mulberry(seed), P = [], N = [], UV = [], A = [], I = []; // A: 类型(0 干/1 叶), 遮蔽, 摆动
  const v = (p, n, u, w, t, ao, sw) => { P.push(...p); N.push(...n); UV.push(u, w); A.push(t, ao, sw); return P.length / 3 - 1; };
  const H = 1, R = kind ? 0.0105 : 0.0125, sides = lod ? 5 : 9, segs = lod ? 4 : 9, bx = (t) => Math.sin(t * 3 + seed) * 0.006 * t, bz = (t) => Math.cos(t * 2.3 + seed) * 0.006 * t;
  for (let j = 0; j <= segs; j++) { const t = j / segs, rad = R * (Math.pow(1 - t, 0.9) + 0.02) * (1 + 0.55 * Math.exp(-t * 34)); for (let i = 0; i <= sides; i++) { const a = i / sides * TAU; v([Math.cos(a) * rad + bx(t), t * H * 0.985 - 0.012, Math.sin(a) * rad + bz(t)], [Math.cos(a), 0.05, Math.sin(a)], i / sides * 1.2, t * 9, 0, 0.55 + 0.45 * smooth(0, 0.05, t), t * t * 0.4); if (j < segs && i < sides) { const q = j * (sides + 1) + i; I.push(q, q + sides + 1, q + 1, q + 1, q + sides + 1, q + sides + 2); } } }
  const whorls = lod ? 15 : (kind ? 24 : 30), start = kind ? 0.17 : 0.09 + r() * 0.06;
  for (let w = 0; w < whorls; w++) {
    const t = start + (1 - start) * Math.pow((w + r() * 0.6) / whorls, 0.92), env = kind ? Math.pow(1 - t, 0.72) * 0.21 * smooth(start - 0.05, start + 0.22, t) : Math.pow(1 - t, 0.82) * 0.215 * smooth(start - 0.08, start + 0.12, t), n = lod ? 5 : (t > 0.85 ? 4 : 6), a0 = r() * TAU;
    for (let k = 0; k < n; k++) {
      const a = a0 + (k + r() * 0.5) / n * TAU, L = (env + 0.016) * (0.72 + r() * 0.5), dir = [Math.cos(a), Math.sin(a)], up = kind ? lerp(0.05, 0.75, t) : lerp(-0.28, 0.75, Math.pow(t, 1.4)) + (r() - 0.5) * 0.2, y0 = t * H, sg = lod ? 1 : 2, cards = lod ? 1 : 2, wd = L * (lod ? 0.92 : 0.62);
      for (let c = 0; c < cards; c++) {
        const roll = (c ? 1.05 : -0.28) + (r() - 0.5) * 0.5, sx = -dir[1], sz = dir[0]; let base = -1;
        for (let s = 0; s <= sg; s++) { const q = s / sg, out = q * L, y = y0 + out * up - (kind ? 0.1 : 0.42) * q * q * L + (kind ? 0 : q * q * q * L * 0.16), cx = dir[0] * out + bx(t), cz = dir[1] * out + bz(t), hw = wd * 0.5;
          for (const m of [-1, 1]) { const ox = sx * Math.cos(roll) * m * hw, oy = Math.sin(roll) * m * hw * (0.55) - Math.abs(m) * 0.12 * hw, oz = sz * Math.cos(roll) * m * hw; const px = cx + ox, py = y + oy, pz = cz + oz; const nl = Math.hypot(px, pz) || 1; const nn = [px / nl * 0.75, 0.62, pz / nl * 0.75], l = Math.hypot(...nn); const id = v([px, py, pz], nn.map(e => e / l), q, m * 0.5 + 0.5, 1, clamp(0.32 + 0.75 * q * (0.6 + 0.4 * t)), t * t * 0.4 + q * 0.12); if (base < 0) base = id; }
          if (s) { const b = base + (s - 1) * 2; I.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); } }
      } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setAttribute('aT', new THREE.Float32BufferAttribute(A, 3)); g.setIndex(I); return g;
}

const TREE_VS = NOISE + /* glsl */`attribute vec3 aT;attribute vec4 iP,iQ;uniform float uTime;uniform vec4 uWind;varying vec3 vN,vP,vT;varying vec2 vU;varying vec4 vI;
void main(){float s=iP.w,a=iQ.x;mat2 R=mat2(cos(a),sin(a),-sin(a),cos(a));vec3 p=position*s;p.xz=R*p.xz;vec3 n=normal;n.xz=R*n.xz;
 float g=.5+.5*sin(uTime*.7+dot(iP.xz,vec2(.031,.023)))*vn2(iP.xz*.02+uTime*.25*uWind.xy);float w=uWind.z*(.3+g)*aT.z*s;p.x+=uWind.x*w*.35+sin(uTime*2.1+iP.x+p.y*.7)*.012*w;p.z+=uWind.y*w*.35+cos(uTime*1.7+iP.z+p.y*.6)*.012*w;p.y+=sin(uTime*3.3+p.x*2.+iP.z)*.01*w*aT.x;
 vP=iP.xyz+p;vN=n;vT=aT;vU=uv;vI=iQ;gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`;
const FADE = /* glsl */`void fade(float f){if(f<1.){float n=ign(gl_FragCoord.xy+fract(uFrame*.618)*31.);if(f>=0.?n>f:n<1.+f)discard;}}`;
const TREE_FS = NOISE + LIGHT + SURF + FADE + /* glsl */`varying vec3 vN,vP,vT;varying vec2 vU;varying vec4 vI;uniform sampler2D tTwig;
void main(){fade(vI.w);vec3 V=normalize(uCam-vP),N=normalize(vN);vec3 al;float ro=.78,ao=vT.y;vec3 ss=vec3(0.);
 if(vT.x>.5){vec4 t=texture(tTwig,vU);float lod=textureQueryLodX(vU);if(t.a<mix(.42,.22,sat(lod*.33)))discard;al=t.rgb*t.rgb*mix(vec3(.66,.72,.72),vec3(1.10,1.0,.80),vI.z);ss=vec3(.75,.75,.42)*.6;if(!gl_FrontFacing)N=normalize(N*.6+vec3(0.,.2,0.)); 
  float sn=smoothstep(uSnowLine-200.,uSnowLine-60.,vP.y+vI.z*60.)*smoothstep(.35,.7,N.y+t.g*.3)*.8;al=mix(al,vec3(.8,.84,.88),sn);}
 else{S s=smp(vU*vec2(1.,1.),L_BARK);al=s.a*1.2;N=normalize(N+vec3(s.n.x*-N.z,s.n.y*.4,s.n.x*N.x)*.9);ao*=s.ao;ro=s.r;}
 gl_FragColor=shade(vP+N*.12*vT.x,N,V,al,ro,.03,ao,ss,1.);}`.replace('textureQueryLodX(vU)', 'log2(max(length(dFdx(vU)),length(dFdy(vU)))*512.+1e-6)');
const TREE_DFS = NOISE + `varying vec3 vT;varying vec2 vU;uniform sampler2D tTwig;void main(){if(vT.x>.5&&texture(tTwig,vU).a<.35)discard;gl_FragColor=vec4(1.);}`;
/* 替身：烘焙的侧视图，圆柱朝向相机 */
const IMP_VS = NOISE + /* glsl */`attribute vec4 iP,iQ;uniform vec3 uCam;varying vec2 vU;varying vec3 vP,vR,vF;varying vec4 vI;void main(){vec3 d=uCam-iP.xyz;vec2 f=normalize(d.xz);vec3 r=vec3(-f.y,0.,f.x)*-1.;vec3 p=iP.xyz+r*position.x*iP.w*.56+vec3(0.,(position.y*1.04-.02)*iP.w,0.);p+=vec3(f.x,0.,f.y)*iP.w*.05;vR=r;vF=vec3(f.x,0.,f.y);vU=vec2(position.x+.5,position.y);vU.x=vU.x*.25+iQ.y*.25;vP=p;vI=iQ;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`;
const IMP_FS = NOISE + LIGHT + SURF + FADE + /* glsl */`varying vec2 vU;varying vec3 vP,vR,vF;varying vec4 vI;uniform sampler2D tImp,tImpN;void main(){fade(vI.w);vec4 c=texture(tImp,vU);float l=log2(max(length(dFdx(vU*vec2(1024.,512.))),length(dFdy(vU*vec2(1024.,512.))))+1e-6);if(c.a<mix(.45,.2,sat(l*.35)))discard;vec3 n=texture(tImpN,vU).xyz*2.-1.;vec3 N=normalize(vR*n.x+vec3(0,1,0)*n.y+vF*n.z);vec3 V=normalize(uCam-vP);vec3 al=c.rgb*c.rgb/max(c.a,.2)*mix(vec3(.66,.72,.72),vec3(1.10,1.0,.80),vI.z);float sn=smoothstep(uSnowLine-200.,uSnowLine-60.,vP.y+vI.z*60.)*.45;al=mix(al,vec3(.8,.84,.88),sn);
 gl_FragColor=shade(vP,N,V,al,.8,.03,.72,vec3(.75,.75,.42)*.4,1.);}`;
const BAKE_VS = `attribute vec3 aT;varying vec3 vN,vT;varying vec2 vU;void main(){vN=normal;vT=aT;vU=uv;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`;
const BAKE_FS = NOISE + `uniform sampler2D tTwig;uniform float uM;varying vec3 vN,vT;varying vec2 vU;void main(){vec4 t=vec4(.35,.29,.24,1.);if(vT.x>.5){t=texture(tTwig,vU);if(t.a<.4)discard;t.rgb*=.55+.5*vT.y;}gl_FragColor=uM>.5?vec4(normalize(vN)*.5+.5,1.):vec4(t.rgb,1.);}`;

class Inst { // 可每帧重填的实例缓冲
  constructor(geo, mat, dmat, max) { const g = this.g = new THREE.InstancedBufferGeometry(); g.index = geo.index; for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]); this.a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage); this.b = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('iP', this.a); g.setAttribute('iQ', this.b); this.max = max; this.n = 0; this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.userData.depthMat = dmat; }
  reset() { this.n = 0; } push(x, y, z, s, a, b, c, d) { if (this.n >= this.max) return; const i = this.n++ * 4, A = this.a.array, B = this.b.array; A[i] = x; A[i + 1] = y; A[i + 2] = z; A[i + 3] = s; B[i] = a; B[i + 1] = b; B[i + 2] = c; B[i + 3] = d; }
  flush() { this.g.instanceCount = this.n; this.mesh.visible = this.n > 0; if (this.n) { for (const q of [this.a, this.b]) { q.clearUpdateRanges(); q.addUpdateRange(0, this.n * 4); q.needsUpdate = true; } } }
}

export function rockGeo(seed, sub = 4, sharp = 1) {
  const g0 = new THREE.IcosahedronGeometry(1, sub === 4 ? 14 : 5), p = g0.attributes.position, r = mulberry(seed); const planes = []; for (let i = 0; i < 16; i++) { const z = r() * 2 - 1, a = r() * TAU, q = Math.sqrt(1 - z * z); planes.push([q * Math.cos(a), z, q * Math.sin(a), 0.62 + r() * 0.33]); }
  const map = new Map(), pos = [], idx = []; const sx = 0.85 + r() * 0.5, sy = 0.62 + r() * 0.35, sz = 0.85 + r() * 0.4;
  for (let i = 0; i < p.count; i++) { let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const key = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`; let id = map.get(key); if (id === undefined) { let R = 1.05; for (const q of planes) { const d = x * q[0] + y * q[1] + z * q[2]; if (d > 0.05) { const t = q[3] / d; const k = 0.05; const h = clamp(0.5 + 0.5 * (R - t) / k); R = lerp(R, t, h) - k * h * (1 - h); } } R += fbm3(x * 2.1 + seed, y * 2.1, z * 2.1, 4) * 0.13 + fbm3(x * 7 + seed, y * 7, z * 7, 3) * 0.035; id = pos.length / 3; pos.push(x * R * sx, y * R * sy, z * R * sz); map.set(key, id); } idx.push(id); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
export const ROCK_VS = NOISE + /* glsl */`attribute vec4 iP,iQ;varying vec3 vP,vN;varying vec4 vI;varying float vH;void main(){float a=iQ.x,b=iQ.y;mat2 R=mat2(cos(a),sin(a),-sin(a),cos(a)),Q=mat2(cos(b),sin(b),-sin(b),cos(b));vec3 p=position,n=normal;p.xy=Q*p.xy;n.xy=Q*n.xy;p.xz=R*p.xz;n.xz=R*n.xz;vP=iP.xyz+p*iP.w;vN=n;vI=iQ;vH=p.y;gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`;
export const ROCK_FS = NOISE + LIGHT + SURF + FADE + /* glsl */`varying vec3 vP,vN;varying vec4 vI;varying float vH;void main(){fade(vI.w);vec3 V=uCam-vP;float d=length(V);V/=d;vec3 N=normalize(vN),Nw;S s=rockS(vP,N,d,Nw);vec3 al=s.a*(.85+.4*vI.z);float moss=smoothstep(.45,.8,N.y+(s.h-.5)*.5)*smoothstep(.45,.65,texture(tNoise,vP.xz*.05).r)*(1.-smoothstep(260.,420.,vP.y));al=mix(al,vec3(.055,.068,.022)*(.6+s.h),moss*.8);float sn=snowCover(vP,normalize(N+Nw*.4),s.h);vec3 Ns=N;if(sn>.01){vec4 q=snowS(vP,V,d,Ns);al=mix(al,q.rgb,sn);Nw=normalize(mix(Nw,Ns,sn));}
 float ao=s.ao*smoothstep(-.75,.1,vH+.1);if(vP.y<.35){al*=.45;s.r=.25;}gl_FragColor=shade(vP,Nw,V,al,mix(s.r,.58,sn),.035,ao,vec3(.25,.4,.55)*sn*.3,1.);}`;

/* ---------- 草 ---------- */
const GRASS_VS = (flower) => NOISE + TERRAIN + LIGHT.split('float shTap')[0] + SURF + /* glsl */`uniform vec4 uGr;uniform vec4 uWind;uniform vec4 uPush;varying vec3 vP,vN,vC;varying float vT;varying vec2 vU;
void main(){float n=uGr.x,cs=uGr.y,id=float(gl_InstanceID);vec2 g=vec2(mod(id,n),floor(id/n))-n*.5;vec2 c0=floor(uCam.xz/cs)+g;vec2 h=h22(c0+.5);vec2 w=(c0+h)*cs;float d=distance(w,uCam.xz);vec4 rr=vec4(h22(c0+9.),h22(c0+31.));
 gl_Position=vec4(2.,2.,2.,1.);float R=n*.5*cs;float fd=(1.-smoothstep(R*.62,R*.97,d))*smoothstep(uGr.z*.55,uGr.z,d+.01);if(fd<.02||rr.w>fd)return;vec4 vc=viewMatrix*vec4(w.x,uCam.y,w.y,1.);if(d>6.&&vc.z>0.&&abs(uCam.y-heightFast(w))<12.)return;
 vec4 m=textureLod(tMask,w/MAPS+.5,0.);vec4 nt=textureLod(tNorm,w/MAPS+.5,0.);float y=heightBase(w);vec3 P=vec3(w.x,y,w.y);float slope=1.-sqrt(max(0.,1.-dot(nt.xy,nt.xy)));
 vec4 nz=textureLod(tNoise,w*.0031,0.),nz2=textureLod(tNoise,w*.027,0.),nz3=textureLod(tNoise,w*.011,0.);float forest=forestD(P,slope,m.a);
 float tl=440.+(nz.r-.5)*150.,alp=smoothstep(tl-160.,tl+90.,y);float den=(1.-smoothstep(.15,.5,m.r))*(1.-smoothstep(.2,.36,slope+(nz2.g-.5)*.2))*(1.-smoothstep(.56,.8,nz.g*.5+nz2.b*.25+m.b*.42+alp*.34+slope*.35-.12+smoothstep(470.,560.,y)*.4))*(1.-smoothstep(uSnowLine-190.,uSnowLine-60.,y))*smoothstep(.35,.95,y)*(1.-m.g);den*=mix(1.,.28,smoothstep(.3,.7,forest));
 float cl=smoothstep(.25,.75,nz2.a*.6+nz3.r*.4);${flower ? 'float ff=smoothstep(.52,.66,nz3.b)*(1.-forest);den*=ff*.5;' : ''}if(rr.z>den)return;y+=detailH(w);
 float H=${flower ? '(.16+.2*rr.y)' : '(.10+.30*cl*(.5+rr.y))*mix(1.,.45,alp)'}*uGr.w*sqrt(fd);float a=rr.x*6.283;vec2 f=vec2(cos(a),sin(a));vec2 vd=normalize(uCam.xz-w);
 float t=position.y;float gust=vn2(w*.12-uWind.xy*uTime*2.2)*.7+vn2(w*.45-uWind.xy*uTime*3.1)*.3;vec2 bend=f*(.25+.5*rr.y)*H+uWind.xy*uWind.z*(.12+gust*.6)*H*1.3;vec2 pd=w-uPush.xz;float pl=length(pd);bend+=pd/max(pl,.05)*smoothstep(.55,.1,pl)*H*1.1*step(abs(y-uPush.y),1.2);
 float bl=min(length(bend),H*1.25);bend=bend/max(length(bend),1e-4)*bl;float wd=${flower ? '1.' : '(.0045+.0035*rr.w)*(1.+d*.05)*(1.-t*t*.92)'};vec2 sd=normalize(mix(vec2(-f.y,f.x),vec2(-vd.y,vd.x),.55));
 vec3 p=vec3(w.x,y-.02,w.y);p.xz+=bend*t*t;p.y+=H*t*sqrt(max(.1,1.-bl*bl*.45/(H*H)*t));${flower ? 'vec3 hd=p;p=hd;p.xz+=sd*position.x*(position.z>.5?.017:.0022);p.y+=position.z>.5?(position.y-1.)*0.+uv.y*.03:0.;' : 'p.xz+=sd*position.x*wd;'}
 vP=p;vT=t;vU=uv;vec3 tn=normalize(vec3(nt.x,1.-slope,nt.y));vN=normalize(tn*1.1+vec3(f.x,0.,f.y)*.35+vec3(-f.y,0.,f.x)*position.x*.35);
 vec3 al=mix(vec3(.036,.046,.017),vec3(.108,.118,.046),.35+.6*rr.y)*mix(vec3(1.02,1.05,.9),vec3(1.65,1.2,.74),smoothstep(.42,.95,nz.r+alp*.3)*.8)*(.8+.55*nz2.a);al=mix(al,vec3(.21,.165,.085),step(.86,rr.x)*.8);vC=al*mix(.55,1.55,t);
 ${flower ? 'float k=floor(rr.x*4.);vec3 fc=k<1.?vec3(.78,.76,.7):k<2.?vec3(.62,.45,.05):k<3.?vec3(.30,.16,.52):vec3(.60,.16,.26);if(position.z>.5)vC=fc*mix(.75,1.1,uv.y);' : ''}
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`;
const GRASS_FS = NOISE + LIGHT + /* glsl */`varying vec3 vP,vN,vC;varying float vT;varying vec2 vU;void main(){vec3 V=normalize(uCam-vP),N=normalize(vN);if(dot(N,V)<0.)N=normalize(N-V*dot(N,V)*1.2);gl_FragColor=shade(vP+vec3(0.,.03,0.),N,V,vC,.7,.03,mix(.38,1.,vT),vec3(1.,1.05,.5)*.9*vT,1.);}`;

export class Nature {
  constructor(gfx, T, q) { this.gfx = gfx; this.T = T; this.q = q; this.casters = []; }
  async build(tick) {
    const { gfx, T } = this, r = gfx.r;
    // 噪声贴图回读，CPU 播种与 GPU 地表保持一致
    const N = 512, nrt = new THREE.WebGLRenderTarget(N, N, { depthBuffer: false }); gfx.draw(gfx.pass(`varying vec2 vUv;uniform sampler2D t;void main(){gl_FragColor=textureLod(t,vUv,0.);}`, { t: gfx.U.tNoise }), nrt); const buf = new Uint8Array(N * N * 4); r.readRenderTargetPixels(nrt, 0, 0, N, N, buf); nrt.dispose();
    this.noise = (x, z, s, c) => { const gx = x * s * N - 0.5, gz = z * s * N - 0.5, i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j, w = (a) => ((a % N) + N) % N, q = (a, b) => buf[(w(b) * N + w(a)) * 4 + c]; return lerp(lerp(q(i, j), q(i + 1, j), u), lerp(q(i, j + 1), q(i + 1, j + 1), u), v) / 255; };
    this.forest = (x, z, y, slope) => { const a = this.noise(x, z, 0.0016, 2), b = this.noise(x, z, 0.0071, 1); return smooth(0.40, 0.54, a * 0.75 + b * 0.25 + smooth(700, 1100, Math.abs(x)) * 0.10) * (1 - smooth(255, 345, y + (b - 0.5) * 110)) * (1 - smooth(0.30, 0.42, slope)) * (1 - T.maskAt(x, z, 3)) * smooth(1.2, 4, y); };
    this.plantTrees(); await tick(); this.makeTreeMeshes(); await tick(); this.plantRocks(); await tick(); this.makeGrass();
  }
  plantTrees() {
    const T = this.T, S = 6.2, list = [], n = new THREE.Vector3(), half = HALF - 40; const lim = this.q.trees;
    for (let gz = -half; gz < half; gz += S) for (let gx = -half; gx < half; gx += S) {
      const i = Math.round(gx / S), j = Math.round(gz / S), x = gx + (hash2(i, j, 1) - 0.5) * S * 0.95, z = gz + (hash2(i, j, 2) - 0.5) * S * 0.95; const k = (Math.floor((z + HALF) / TEXEL) * HN + Math.floor((x + HALF) / TEXEL)), y0 = T.H[k]; if (!(y0 > 1.2) || y0 > 410) continue; if (Math.hypot(x, z - 500) > 1650) continue;
      const dx = (T.H[k + 1] - T.H[k - 1]) / 4, dz = (T.H[k + HN] - T.H[k - HN]) / 4, sl = 1 - 1 / Math.sqrt(1 + dx * dx + dz * dz), f = this.forest(x, z, y0, sl); const lone = 0.012 * (1 - T.maskAt(x, z, 3)) * (y0 < 330 ? 1 : 0) * (sl < 0.3 ? 1 : 0); if (hash2(i, j, 3) > Math.max(f * 0.86, lone)) continue;
      const y = T.base(x, z) - 0.15, edge = 1 - smooth(200, 345, y), s = lerp(5, 11, edge) + hash2(i, j, 4) ** 1.6 * lerp(4, 15, edge) * (0.55 + 0.45 * f); const larch = this.noise(x, z, 0.0043, 3) * 0.7 + hash2(i, j, 5) * 0.3 + smooth(110, 250, y) * 0.22 > 0.66 ? 1 : 0; list.push([x, y, z, s, hash2(i, j, 6) * TAU, larch * 2 + (hash2(i, j, 7) > 0.5 ? 1 : 0), hash2(i, j, 8)]);
    }
    if (list.length > lim) { list.sort((a, b) => hash2(a[0] * 9 | 0, a[2] * 9 | 0) - hash2(b[0] * 9 | 0, b[2] * 9 | 0)); const near = list.filter(t => Math.abs(t[0]) < 420 && t[2] > 100 && t[2] < 1500), rest = list.filter(t => !(Math.abs(t[0]) < 420 && t[2] > 100 && t[2] < 1500)); list.length = 0; list.push(...near, ...rest.slice(0, Math.max(0, lim - near.length))); }
    const C = 64, cells = new Map(); for (const t of list) { const key = Math.floor(t[0] / C) * 1000 + Math.floor(t[2] / C); let c = cells.get(key); if (!c) cells.set(key, c = { t: [], x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, z0: 1e9, z1: -1e9 }); c.t.push(t); c.x0 = Math.min(c.x0, t[0] - 4); c.x1 = Math.max(c.x1, t[0] + 4); c.y0 = Math.min(c.y0, t[1]); c.y1 = Math.max(c.y1, t[1] + t[3]); c.z0 = Math.min(c.z0, t[2] - 4); c.z1 = Math.max(c.z1, t[2] + 4); }
    this.cells = [...cells.values()].map(c => ({ box: new THREE.Box3(new THREE.Vector3(c.x0, c.y0, c.z0), new THREE.Vector3(c.x1, c.y1, c.z1)), a: new Float32Array(c.t.flat()), n: c.t.length })); this.treeCount = list.length;
    this.treeGrid = new Map(); for (const t of list) { const k = Math.floor(t[0] / 8) + ',' + Math.floor(t[2] / 8); (this.treeGrid.get(k) || this.treeGrid.set(k, []).get(k)).push([t[0], t[2], t[3] * 0.02 + 0.12]); }
  }
  makeTreeMeshes() {
    const { gfx } = this, r = gfx.r, tw = [twigTexture(0), twigTexture(1)]; this.near = []; this.mid = []; const variants = [[11, 0], [27, 0], [35, 1], [48, 1]];
    const atlas = new THREE.WebGLRenderTarget(1024, 512, { depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }), atN = atlas.clone(); const sc = new THREE.Scene(), oc = new THREE.OrthographicCamera(-0.28, 0.28, 1.02, -0.02, 0, 4); oc.position.set(0, 0, 2); oc.updateMatrixWorld(); r.setClearColor(0x2c3a22, 0);
    const geos = variants.map(([s, k]) => [treeGeo(s, k, 0), treeGeo(s, k, 1)]);
    for (const [rt, m] of [[atlas, 0], [atN, 1]]) { rt.texture.generateMipmaps = false; r.setClearColor(m ? 0x8080ff : 0x1c2616, 0); r.setRenderTarget(rt); r.clear(true, true, false); variants.forEach(([s, k], i) => { const mesh = new THREE.Mesh(geos[i][0], gfx.pass(BAKE_FS, { tTwig: { value: tw[k] }, uM: { value: m } })); mesh.material.vertexShader = BAKE_VS; mesh.material.depthTest = mesh.material.depthWrite = true; mesh.material.side = THREE.DoubleSide; mesh.frustumCulled = false; sc.clear(); sc.add(mesh); rt.viewport.set(i * 256, 0, 256, 512); if (i === 3) rt.texture.generateMipmaps = true; r.setRenderTarget(rt); r.render(sc, oc); }); rt.viewport.set(0, 0, 1024, 512); }
    r.setClearColor(0, 0);
    variants.forEach(([s, k], i) => { const u = { tTwig: { value: tw[k] } }; const fm = gfx.mat(TREE_VS, TREE_FS, u, { side: THREE.DoubleSide }), dm = gfx.mat(TREE_VS, TREE_DFS, u, { side: THREE.DoubleSide }); const a = new Inst(geos[i][0], fm, dm, 700), b = new Inst(geos[i][1], fm, dm, 5000); a.mesh.userData.cas = 1; b.mesh.userData.minCas = 1; this.near.push(a); this.mid.push(b); gfx.scene.add(a.mesh, b.mesh); this.casters.push(a.mesh, b.mesh); });
    const q = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0); this.imp = new Inst(q, gfx.mat(IMP_VS, IMP_FS, { tImp: { value: atlas.texture }, tImpN: { value: atN.texture } }, { side: THREE.DoubleSide }), null, 40000); gfx.scene.add(this.imp.mesh);
  }
  plantRocks() {
    const { gfx, T } = this, max = this.q.rocks, out = []; const rnd = mulberry(404); const n = new THREE.Vector3();
    for (let i = 0; i < max * 14 && out.length < max; i++) { const near = rnd() < 0.72, x = near ? (rnd() - 0.5) * 900 : (rnd() - 0.5) * 2600, z = near ? -1350 + rnd() * 2750 : -1500 + rnd() * 3000; const y = T.base(x, z); if (y < -2) continue; T.baseNormal(x, z, n); const sl = 1 - n.y; const w = this.noise(x, z, 0.0031, 1) * 0.5 + this.noise(x, z, 0.027, 2) * 0.25 + T.maskAt(x, z, 2) * 0.42 + smooth(200, 520, y) * 0.3; if (sl > 0.36 || rnd() > smooth(0.42, 0.85, w) + 0.05) continue; const tr = T.maskAt(x, z, 0), cl = T.maskAt(x, z, 3); let s = 0.16 + Math.pow(rnd(), 5) * 3.6; if (tr > 0.02 || cl > 0.3) { if (cl > 0.55 || tr > 0.3) continue; s = Math.min(s, 0.35); } if (y > 480 && s < 0.5) s += 0.3; out.push([x, T.height(x, z) - s * 0.22, z, s, rnd() * TAU, (rnd() - 0.5) * 0.7, rnd(), 0]); }
    this.rocks = out.map(o => { o[7] = Math.floor(rnd() * 4); return o; }); const mk = (sub) => [3, 8, 15, 21].map(s => rockGeo(s, sub)); const m = gfx.mat(ROCK_VS, ROCK_FS), dm = gfx.mat(ROCK_VS, 'void main(){gl_FragColor=vec4(1.);}'); this.rNear = mk(4).map(g => new Inst(g, m, dm, 260)); this.rFar = mk(2).map(g => new Inst(g, m, dm, 2600)); for (const i of [...this.rNear, ...this.rFar]) { gfx.scene.add(i.mesh); this.casters.push(i.mesh); }
    this.rockGrid = new Map(); for (const o of out) if (o[3] > 0.55) { const k = Math.floor(o[0] / 8) + ',' + Math.floor(o[2] / 8); (this.rockGrid.get(k) || this.rockGrid.set(k, []).get(k)).push(o); }
  }
  makeGrass() {
    const { gfx } = this; this.push = { value: new THREE.Vector4(0, -999, 0, 0) }; const q = this.q.grass; if (!q) return;
    const blade = (seg) => { const p = [], id = []; for (let i = 0; i <= seg; i++) { const t = i / seg; if (i === seg) p.push(0, 1, 0); else p.push(-1, t, 0, 1, t, 0); } for (let i = 0; i < seg - 1; i++) id.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3); id.push(seg * 2 - 2, seg * 2 - 1, seg * 2); const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(p.length / 3 * 2), 2)); g.setIndex(id); return g; };
    const add = (g, n, cs, inner, hs, fl) => { g.instanceCount = n * n; const m = new THREE.Mesh(g, gfx.mat(GRASS_VS(fl), GRASS_FS, { uGr: { value: new THREE.Vector4(n, cs, inner, hs) }, uPush: this.push }, { side: THREE.DoubleSide })); m.frustumCulled = false; gfx.scene.add(m); (this.grass = this.grass || []).push(m); };
    add(blade(4), Math.round(420 * q), 0.095 / Math.sqrt(q), 0, 1, false); add(blade(2), Math.round(420 * q), 0.27 / Math.sqrt(q), 14, 1.12, false);
    // 花：茎 + 交叉花瓣
    const p = [], uv = [], id = []; const tri = (a) => { const b = p.length / 3; a.forEach(v => { p.push(v[0], v[1], v[2]); uv.push(v[3] || 0, v[4] || 0); }); id.push(b, b + 1, b + 2, b, b + 2, b + 3); }; tri([[-1, 0, 0], [1, 0, 0], [1, 1, 0], [-1, 1, 0]]); tri([[-1, 1, 1, 0, 0], [1, 1, 1, 1, 0], [0.7, 1, 1, 1, 1], [-0.7, 1, 1, 0, 1]]); const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(id); add(g, Math.round(150 * Math.sqrt(q)), 0.36, 0, 1.25, true);
  }
  /* 每帧重填 LOD。pass: -1 主视图；0..2 阴影级联 */
  fill(cam, fr, pass, maxD) {
    const C = cam.position, L0 = this.q.lod0, L1 = this.q.lod1, near = this.near, mid = this.mid, imp = this.imp; for (const i of [...near, ...mid]) i.reset(); if (pass < 0) imp.reset();
    for (const c of this.cells) { const d = c.box.distanceToPoint(C); if (pass >= 0 ? d > maxD : !fr.intersectsBox(c.box)) continue; const a = c.a; const far = pass < 0 && d > L1 * 1.12;
      for (let i = 0; i < c.n; i++) { const o = i * 7, x = a[o], y = a[o + 1], z = a[o + 2], s = a[o + 3], v = a[o + 5]; if (far) { imp.push(x, y, z, s, a[o + 4], v, a[o + 6], 1); continue; }
        const D = Math.hypot(x - C.x, z - C.z); if (pass >= 0) { if (D > maxD) continue; (pass < 2 && D < L0 ? near : mid)[v].push(x, y, z, s, a[o + 4], v, a[o + 6], 1); continue; }
        const f0 = 1 - smooth(L0 * 0.86, L0, D), f1 = 1 - smooth(L1 * 0.88, L1, D); if (f0 > 0) near[v].push(x, y, z, s, a[o + 4], v, a[o + 6], f0); if (f0 < 1 && f1 > 0) mid[v].push(x, y, z, s, a[o + 4], v, a[o + 6], f0 > 0 ? -f0 : f1); if (f1 < 1) imp.push(x, y, z, s, a[o + 4], v, a[o + 6], f1 > 0 ? -f1 : 1); } }
    for (const i of [...near, ...mid]) i.flush(); if (pass < 0) imp.flush();
    const RN = this.rNear, RF = this.rFar; for (const i of [...RN, ...RF]) i.reset(); const sp = this._s || (this._s = new THREE.Sphere());
    for (const o of this.rocks) { const D = Math.hypot(o[0] - C.x, o[1] - C.y, o[2] - C.z), s = o[3], mx = pass >= 0 ? maxD : 60 + s * 420; if (D > mx) continue; if (pass < 0) { sp.center.set(o[0], o[1], o[2]); sp.radius = s * 1.5; if (!fr.intersectsSphere(sp)) continue; } (D < 14 + s * 14 ? RN : RF)[o[7]].push(o[0], o[1], o[2], s, o[4], o[5], o[6], pass < 0 ? 1 - smooth(mx * 0.8, mx, D) : 1); }
    for (const i of [...RN, ...RF]) i.flush();
  }
}
