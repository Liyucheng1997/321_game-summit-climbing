/* 地形：CPU 高度查询 + GPU 四叉树 LOD 渲染 + 远距阴影 */
import * as THREE from 'three';
import { NOISE, TERRAIN, LIGHT, SURF } from '../render/glsl.js';
import { MAP, HALF, HN, TEXEL, FAR, FN, DETAIL_N } from './layout.js';
import { clamp, lerp, smooth } from '../core/math.js';

const NORM_FS = NOISE + /* glsl */`varying vec2 vUv;uniform highp sampler2D t;uniform float uN,uC,uFarM;
float H(vec2 o){return textureLod(t,vUv+o/uN,0.).r;}
void main(){float h=H(vec2(0));float dx=(H(vec2(1,0))-H(vec2(-1,0)))*.5+(H(vec2(1,1))-H(vec2(-1,1))+H(vec2(1,-1))-H(vec2(-1,-1)))*.25,dz=(H(vec2(0,1))-H(vec2(0,-1)))*.5+(H(vec2(1,1))-H(vec2(1,-1))+H(vec2(-1,1))-H(vec2(-1,-1)))*.25;vec3 n=normalize(vec3(-dx,4.*uC*.5,-dz));
  float ao=0.;for(int i=0;i<12;i++){float a=float(i)*.5236,mx=0.;for(int k=1;k<=9;k++){float r=pow(1.62,float(k))*1.1;float d=H(vec2(cos(a),sin(a))*r)-h;mx=max(mx,d/(r*uC));}ao+=1.-mx/sqrt(1.+mx*mx);}ao/=12.;
  float cv=(H(vec2(3,0))+H(vec2(-3,0))+H(vec2(0,3))+H(vec2(0,-3))-4.*h)/(uC*6.);gl_FragColor=vec4(n.x,n.z,ao,cv);}`;
const FSH_FS = NOISE + TERRAIN + /* glsl */`varying vec2 vUv;uniform vec3 uSunDir;void main(){vec2 p=(vUv-.5)*MAPS;vec3 L=uSunDir;if(L.y<-.03){gl_FragColor=vec4(9e3,1.,0.,0.);return;}float top=-1e3,tt=0.;float t=5.;vec2 q=normalize(L.xz);float sl=L.y/length(L.xz);for(int i=0;i<74;i++){vec2 x=p+q*t;float h=heightFast(x)-sl*t;if(h>top){top=h;tt=t;}t+=max(3.,t*.055);if(t>9000.||sl*t>1500.)break;}gl_FragColor=vec4(top,.7+tt*.009,0.,1.);}`;

const TVS_COMMON = NOISE + TERRAIN + /* glsl */`attribute vec4 aN;uniform vec3 uCam;uniform sampler2D tPrints;uniform vec4 uPrints;varying vec3 vP;varying float vMg;
vec3 terrPos(){float s=aN.z;vec2 g=position.xz;vec2 w=aN.xy+g*s;float d=distance(vec3(w.x,uCam.y,w.y),uCam);vec2 ww=w;d=max(d,abs(uCam.y-heightFast(w))*.8);float R=s*aN.w;float k=clamp((d-R*.72)/(R*.24),0.,1.);vec2 f=fract(g*16.)*2./32.;g-=f*k;w=aN.xy+g*s;vMg=k;
  float h=heightBase(w);if(s<140.&&edgeBlend(w)<=0.){float fd=1.-smoothstep(70.,130.,d);if(fd>0.)h+=detailH(w)*fd;
    if(d<20.){vec2 pu=w/uPrints.x;h-=textureLod(tPrints,pu,0.).r*uPrints.y*(1.-smoothstep(14.,19.,d));}}
  return vec3(w.x,h,w.y);}`;
const TVS = TVS_COMMON + `void main(){vP=terrPos();gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`;
export const TERR_ALB = /* glsl */`
/* 地表合成：返回材质，N 被细节扰动 */
S groundS(vec3 P,inout vec3 N,vec4 m,vec4 nt,float dist,vec3 V,out float snow,out float spk,out float wet){
  vec4 nz=texture(tNoise,P.xz*.0031),nz2=texture(tNoise,P.xz*.027);if(dist>700.){vec4 q=texture(tNoise,P.xz*.00037);float k=smoothstep(700.,2600.,dist);nz=mix(nz,q,k);nz2=mix(nz2,mix(q.wzyx,nz,.4),k);}float slope=1.-N.y;vec3 N0=N;
  float tl=440.+(nz.r-.5)*150.;float alp=smoothstep(tl-160.,tl+90.,P.y);
  float rock=max(m.g*step(.35,m.g),smoothstep(.29,.43,slope+(nz2.g-.5)*.20));rock=max(rock,smoothstep(.17,.32,slope+(nz2.r-.5)*.22)*alp*.9);
  float scree=smoothstep(.56,.80,nz.g*.5+nz2.b*.25+m.b*.42+alp*.34+slope*.35-.12+smoothstep(470.,560.,P.y)*.4);
  float forest=forestD(P,slope,m.a);
  S g=smp(P.xz*.31,L_GRASS);{S g2=smp(P.xz*.047+.3,L_GRASS);g.a=mix(g.a,g2.a,.4);}
  g.a*=mix(vec3(1.02,1.05,.9),vec3(1.65,1.2,.74),smoothstep(.42,.95,nz.r+alp*.3)*.8)*(.8+.55*nz2.a);
  S o=g;float fo=smoothstep(.35,.65,forest+(g.h-.5)*.5);if(fo>.01)o=mixS(o,smp(P.xz*.27,L_FOREST),fo);
  float sc=smoothstep(.3,.7,scree+(o.h-.5)*.3);if(sc>.01){S q=smp(P.xz*.19,L_SCREE);S q2=smp(P.xz*.052,L_SCREE);q.a=mix(q.a,q2.a,.4)*(.75+.5*nz2.r);o=mixS(o,q,sc);}
  if(dist>500.){float k=smoothstep(500.,1500.,dist)*smoothstep(.2,.7,forest);o.a=mix(o.a,vec3(.021,.031,.016)*(.7+.6*nz2.b),k);}
  float tr=smoothstep(.25,.62,m.r+(o.h-.5)*-.25+(nz2.b-.5)*.3);if(tr>.01)o=mixS(o,smp(P.xz*.36,L_DIRT),tr);
  float nk=1.-smoothstep(30.,220.,dist);N=normalize(N0+vec3(o.n.x,0.,o.n.y)*.85*nk);
  float rk=smoothstep(.32,.68,rock+(.5-o.h)*.3);if(rk>.01){vec3 Nw;S r=rockS(P,N0,dist,Nw);float strat=texture(tNoise,vec2(dot(P.xz,vec2(.002,.0013)),P.y*.021+nz2.r*.12)).b;r.a*=.74+.52*strat;o.a=mix(o.a,r.a,rk);o.h=mix(o.h,r.h,rk);o.r=mix(o.r,r.r,rk);o.ao=mix(o.ao,r.ao,rk);N=normalize(mix(N,Nw,rk));}
  wet=smoothstep(1.3,.15,P.y+(nz2.g-.5)*.8);if(P.y<20.){o.a*=mix(1.,.42,wet);o.r=mix(o.r,.28,wet);}
  snow=snowCover(P,normalize(mix(N0,N,.35)),o.h);snow=mix(snow,snow*.8,m.r*(1.-smoothstep(700.,900.,P.y)));spk=0.;
  if(snow>.01){vec3 Ns=N0;vec4 s=snowS(P,V,dist,Ns);o.a=mix(o.a,s.rgb,snow);o.r=mix(o.r,.58,snow);o.ao=mix(o.ao,1.,snow);N=normalize(mix(N,Ns,snow));spk=s.a*snow;}
  // 裂缝冰壁
  float ice=smoothstep(.22,.45,slope)*smoothstep(330.,250.,abs(P.x-215.))*smoothstep(230.,170.,abs(P.z+480.))*smoothstep(.72,.52,nt.b)*step(500.,P.y);
  if(ice>.01){S i=triS(P,N0,.11,L_ICE);o.a=mix(o.a,i.a*mix(vec3(.5,.8,1.),vec3(1.),sat(nt.b*1.6)),ice);o.r=mix(o.r,.2,ice);snow*=1.-ice*.5;}
  return o;}
`;
const TFS = NOISE + TERRAIN + LIGHT + SURF + TERR_ALB + /* glsl */`varying vec3 vP;varying float vMg;uniform sampler2D tPrints;uniform vec4 uPrints;
void main(){vec3 V=uCam-vP;float dist=length(V);V/=dist;float e=edgeBlend(vP.xz);vec4 nt=texture(tNorm,vP.xz/MAPS+.5);vec4 m=texture(tMask,vP.xz/MAPS+.5);
  if(e>0.){vec4 f=texture(tFarNorm,vP.xz/FARS+.5);nt=mix(nt,f,e);m=mix(m,vec4(0.,0.,.4,0.),e);}
  vec3 N=vec3(nt.x,0.,nt.y);N.y=sqrt(max(.02,1.-dot(N,N)));N=normalize(N);
  if(dist>900.){vec4 q=texture(tNoise,vP.xz*.0009)-.5,q2=texture(tNoise,vP.xz*.0037)-.5;N=normalize(N+vec3(q.r+q2.r*.7,0.,q.g+q2.g*.7)*.5*smoothstep(900.,4000.,dist)*(.3+2.*(1.-N.y)));}
  if(dist<100.&&e<=0.){float k=1.-smoothstep(60.,100.,dist);vec2 E=vec2(.35,0.);float hx=detailH(vP.xz+E)-detailH(vP.xz-E),hz=detailH(vP.xz+E.yx)-detailH(vP.xz-E.yx);N=normalize(N-vec3(hx,0.,hz)/.7*N.y*k);}
  float pr=0.;if(dist<20.){vec2 pu=vP.xz/uPrints.x;float t=1.5/512.;pr=texture(tPrints,pu).r;float k=(1.-smoothstep(14.,19.,dist))*uPrints.y;vec2 g=vec2(texture(tPrints,pu+vec2(t,0)).r-texture(tPrints,pu-vec2(t,0)).r,texture(tPrints,pu+vec2(0,t)).r-texture(tPrints,pu-vec2(0,t)).r);N=normalize(N+vec3(g.x,0.,g.y)*k*7.);}
  float sn,sp,wet;vec3 Ng=N;S s=groundS(vP,N,m,nt,dist,V,sn,sp,wet);
  float ao=s.ao*mix(1.,nt.z,.85)*(1.-pr*.35);if(vP.y<0.){s.a*=vec3(.55,.75,.7);}
  vec4 c=shade(vP,N,V,s.a,s.r,mix(.035,.022,sn),ao,vec3(.25,.4,.55)*sn*.35,1.);c.rgb+=sp*uSunCol*.5*sunShadow(vP,N);
  gl_FragColor=c;}`;
const TDVS = TVS_COMMON + `void main(){vP=terrPos();gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`;

export class Terrain {
  constructor(gfx, near, farH) {
    this.gfx = gfx; this.H = near.H; this.F = farH; this.mask = near.mask; this.dA = near.detA; this.dB = near.detB;
    const U = gfx.U, r = gfx.r, tf = (d, n, w) => { const t = new THREE.DataTexture(d, n, n, THREE.RedFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = w || THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t; };
    U.tHeight.value = tf(this.H, HN); U.tFar.value = tf(this.F, FN);
    const m = new THREE.DataTexture(this.mask, HN, HN, THREE.RGBAFormat); m.minFilter = THREE.LinearMipmapLinearFilter; m.magFilter = THREE.LinearFilter; m.generateMipmaps = true; m.needsUpdate = true; U.tMask.value = m;
    const dd = new Float32Array(DETAIL_N * DETAIL_N * 2); for (let i = 0; i < DETAIL_N * DETAIL_N; i++) { dd[i * 2] = this.dA[i]; dd[i * 2 + 1] = this.dB[i]; }
    const dt = new THREE.DataTexture(dd, DETAIL_N, DETAIL_N, THREE.RGFormat, THREE.FloatType); dt.wrapS = dt.wrapT = THREE.RepeatWrapping; dt.minFilter = dt.magFilter = THREE.LinearFilter; dt.needsUpdate = true; U.tDetail.value = dt;
    const mk = (n) => gfx.rt(n, n, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 4 });
    this.nRT = mk(HN); gfx.draw(gfx.pass(NORM_FS, { t: U.tHeight, uN: { value: HN }, uC: { value: TEXEL }, uFarM: { value: 0 } }), this.nRT); U.tNorm.value = this.nRT.texture;
    this.fRT = mk(FN); gfx.draw(gfx.pass(NORM_FS, { t: U.tFar, uN: { value: FN }, uC: { value: FAR / FN }, uFarM: { value: 1 } }), this.fRT); U.tFarNorm.value = this.fRT.texture;
    this.sRT = new THREE.WebGLRenderTarget(1024, 1024, { format: THREE.RGBAFormat, type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false }); U.tFarSh.value = this.sRT.texture; this.mFsh = gfx.pass(FSH_FS, U); this.lastSun = new THREE.Vector3(9, 9, 9);
    // 脚印
    this.PN = 512; this.prints = new Uint8Array(this.PN * this.PN); this.pTex = new THREE.DataTexture(this.prints, this.PN, this.PN, THREE.RedFormat); this.pTex.wrapS = this.pTex.wrapT = THREE.RepeatWrapping; this.pTex.minFilter = this.pTex.magFilter = THREE.LinearFilter; this.pTex.needsUpdate = true; U.tPrints.value = this.pTex; U.uPrints.value.set(40.96, 0.16, 0, 0);
    this.buildPyramid(); this.buildMesh();
  }
  /* ---- CPU 查询（与 GPU 顶点着色器一致） ---- */
  _bic(H, N, u, v) {
    const px = u * N - 0.5, py = v * N - 0.5, ix = Math.floor(px), iy = Math.floor(py), f = px - ix, g = py - iy;
    const w = (f) => { const a = 1 - f, f2 = f * f, f3 = f2 * f; return [a * a * a / 6, (4 - 6 * f2 + 3 * f3) / 6, (1 + 3 * f + 3 * f2 - 3 * f3) / 6, f3 / 6]; }; const wx = w(f), wy = w(g); let s = 0;
    for (let j = 0; j < 4; j++) { const y = clamp(iy - 1 + j, 0, N - 1) * N; for (let i = 0; i < 4; i++) s += H[y + clamp(ix - 1 + i, 0, N - 1)] * wx[i] * wy[j]; } return s;
  }
  base(x, z) { const e = smooth(1880, 2030, Math.max(Math.abs(x), Math.abs(z))); const n = e < 1 ? this._bic(this.H, HN, x / MAP + 0.5, z / MAP + 0.5) : 0; return e > 0 ? lerp(n, this._bic(this.F, FN, x / FAR + 0.5, z / FAR + 0.5), e) : n; }
  maskAt(x, z, c) { const gx = clamp((x + HALF) / TEXEL - 0.5, 0, HN - 1.001), gz = clamp((z + HALF) / TEXEL - 0.5, 0, HN - 1.001), i = gx | 0, j = gz | 0, u = gx - i, v = gz - j, k = (j * HN + i) * 4 + c, m = this.mask; return (lerp(lerp(m[k], m[k + 4], u), lerp(m[k + HN * 4], m[k + HN * 4 + 4], u), v)) / 255; }
  _det(a, x, z) { const N = DETAIL_N, gx = x * N - 0.5, gz = z * N - 0.5, i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j, w = (q) => ((q % N) + N) % N, i0 = w(i), i1 = w(i + 1), j0 = w(j) * N, j1 = w(j + 1) * N; return lerp(lerp(a[j0 + i0], a[j0 + i1], u), lerp(a[j1 + i0], a[j1 + i1], u), v); }
  detail(x, z) { const r = this.maskAt(x, z, 1), t = this.maskAt(x, z, 0); let a = 0, b = 0; if (r > 0) a = this._det(this.dA, x / 14, z / 14) + this._det(this.dA, x / 4.7 + 0.37, z / 4.7 + 0.37) * 0.42; if (r < 1) b = this._det(this.dB, x / 14, z / 14) + this._det(this.dB, x / 4.7 + 0.37, z / 4.7 + 0.37) * 0.5; return lerp(b * 0.7, a * 1.1, r) * (1 - t * 0.85); }
  height(x, z) { return this.base(x, z) + this.detail(x, z); }
  normal(x, z, out = new THREE.Vector3(), e = 0.6) { return out.set(this.height(x - e, z) - this.height(x + e, z), 2 * e, this.height(x, z - e) - this.height(x, z + e)).normalize(); }
  baseNormal(x, z, out = new THREE.Vector3(), e = 2) { return out.set(this.base(x - e, z) - this.base(x + e, z), 2 * e, this.base(x, z - e) - this.base(x, z + e)).normalize(); }
  /* 射线与地面求交（相机、落点） */
  raycast(o, d, max = 60) { let t = 0; for (let i = 0; i < 90; i++) { const y = o.y + d.y * t - this.height(o.x + d.x * t, o.z + d.z * t); if (y < 0.02) return t; t += Math.max(0.05, y * 0.45); if (t > max) return -1; } return -1; }
  stamp(x, z, r, depth, dirx = 0, dirz = 1, elong = 1) {
    const N = this.PN, S = 40.96, c = S / N, R = Math.ceil(r * elong * 1.6 / c); const ix = Math.floor(x / c), iz = Math.floor(z / c);
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const px = (ix + i + 0.5) * c - x, pz = (iz + j + 0.5) * c - z, u = (px * dirx + pz * dirz) / elong, v = -px * dirz + pz * dirx, d = Math.hypot(u, v) / r; if (d > 1.5) continue; const k = (((iz + j) % N) + N) % N * N + (((ix + i) % N) + N) % N; const val = d < 1 ? depth * (1 - d * d * d * 0.35) : 0; if (val * 255 > this.prints[k]) this.prints[k] = Math.min(255, val * 255); }
    this.pDirty = true;
  }
  /* 脚印贴图随玩家滚动：离开范围的行列清零 */
  scrollPrints(x, z) {
    const N = this.PN, c = 40.96 / N, cx = Math.floor(x / c), cz = Math.floor(z / c); const L = this.pc; this.pc = [cx, cz]; if (!L) { this.prints.fill(0); this.pDirty = true; return; } const m = (q) => ((q % N) + N) % N; const dx = cx - L[0], dz = cz - L[1]; if (!dx && !dz) return;
    if (Math.abs(dx) > N / 2 || Math.abs(dz) > N / 2) { this.prints.fill(0); this.pDirty = true; return; }
    for (let k = 0; k < Math.abs(dx); k++) { const col = m((dx > 0 ? L[0] + N / 2 + k : L[0] - N / 2 - 1 - k)); for (let j = 0; j < N; j++) this.prints[j * N + col] = 0; }
    for (let k = 0; k < Math.abs(dz); k++) { const row = m((dz > 0 ? L[1] + N / 2 + k : L[1] - N / 2 - 1 - k)); this.prints.fill(0, row * N, row * N + N); } this.pDirty = true;
  }
  /* 指定高度场小范围改动（扎营整地）后刷新 GPU 贴图 */
  flatten(x, z, r0, r1) {
    const y = this.base(x, z), i0 = Math.floor((x - r1 + HALF) / TEXEL), i1 = Math.ceil((x + r1 + HALF) / TEXEL), j0 = Math.floor((z - r1 + HALF) / TEXEL), j1 = Math.ceil((z + r1 + HALF) / TEXEL);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const px = (i + 0.5) * TEXEL - HALF, pz = (j + 0.5) * TEXEL - HALF, d = Math.hypot(px - x, pz - z), k = j * HN + i; this.H[k] = lerp(y, this.H[k], smooth(r0, r1, d)); if (d < r1) { this.mask[k * 4 + 3] = 255; this.mask[k * 4 + 1] *= smooth(r0, r1, d); } }
    this.gfx.U.tHeight.value.needsUpdate = true; this.gfx.U.tMask.value.needsUpdate = true; this.renorm = true;
  }
  buildPyramid() {
    let n = 512, mn = new Float32Array(n * n).fill(1e9), mx = new Float32Array(n * n).fill(-1e9); const H = this.H;
    for (let j = 0; j < HN; j++) for (let i = 0; i < HN; i++) { const k = (j >> 2) * n + (i >> 2), h = H[j * HN + i]; if (h < mn[k]) mn[k] = h; if (h > mx[k]) mx[k] = h; }
    this.pyr = [{ n, mn, mx }]; while (n > 1) { const m = n >> 1, a = new Float32Array(m * m).fill(1e9), b = new Float32Array(m * m).fill(-1e9); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = (j >> 1) * m + (i >> 1), q = j * n + i; if (mn[q] < a[k]) a[k] = mn[q]; if (mx[q] > b[k]) b[k] = mx[q]; } n = m; mn = a; mx = b; this.pyr.push({ n, mn, mx }); }
  }
  buildMesh() {
    const G = 32, pos = [], idx = []; for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) pos.push(i / G, 0, j / G); for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const a = j * (G + 1) + i, b = a + 1, c = a + G + 1, d = c + 1; if ((i + j) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b); }
    const g = this.geo = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); this.max = 1400; this.inst = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4); this.inst.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aN', this.inst);
    const U = this.gfx.U; const mesh = this.mesh = new THREE.Mesh(g, this.gfx.mat(TVS, TFS)); mesh.frustumCulled = false; mesh.userData.depthMat = this.gfx.mat(TDVS, 'void main(){gl_FragColor=vec4(1.);}', {}, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 });
    this.leaf = 8; this.lodK = 2.7;
  }
  range(size) { return size * this.lodK; }
  /* 四叉树遍历。cull 为 null 时返回阴影用的近处节点 */
  select(cam, fr, maxD) {
    const a = this.inst.array, C = cam.position, box = this._b || (this._b = new THREE.Box3()); let n = 0; const K = this.lodK, S = this;
    const mm = (x, z, s) => { if (x < -HALF || z < -HALF || x + s > HALF || z + s > HALF || s > 4096) return s > 4096 || Math.max(Math.abs(x + s / 2), Math.abs(z + s / 2)) > 20000 ? [-60, 2600] : S.farMM(x, z, s); const l = Math.round(Math.log2(s / 8)), p = S.pyr[l]; if (!p) return [-60, 2600]; const k = Math.round((z + HALF) / s) * p.n + Math.round((x + HALF) / s); return [p.mn[k] - 1.5, p.mx[k] + 1.5]; };
    const rec = (x, z, s) => {
      const [lo, hi] = mm(x, z, s); box.min.set(x, lo, z); box.max.set(x + s, hi, z + s); if (fr && !fr.intersectsBox(box)) return;
      const dx = Math.max(x - C.x, 0, C.x - x - s), dz = Math.max(z - C.z, 0, C.z - z - s), dy = Math.max(lo - C.y, 0, C.y - hi), d = Math.hypot(dx, dy * 0.8, dz); if (maxD && d > maxD) return;
      if (s > S.leaf && d < (s / 2) * K) { const h = s / 2; rec(x, z, h); rec(x + h, z, h); rec(x, z + h, h); rec(x + h, z + h, h); return; }
      if (n < S.max) { a[n * 4] = x; a[n * 4 + 1] = z; a[n * 4 + 2] = s; a[n * 4 + 3] = K; n++; }
    };
    for (let j = -4; j < 4; j++) for (let i = -4; i < 4; i++) rec(i * 4096 + (0), j * 4096, 4096);
    this.geo.instanceCount = n; this.inst.needsUpdate = true; return n;
  }
  farMM(x, z, s) { const key = x + ',' + z + ',' + s; const c = this._fc || (this._fc = new Map()); let r = c.get(key); if (r) return r; let lo = 1e9, hi = -1e9; const q = FAR / FN, i0 = clamp(Math.floor((x + FAR / 2) / q) - 1, 0, FN - 1), i1 = clamp(Math.ceil((x + s + FAR / 2) / q) + 1, 0, FN - 1), j0 = clamp(Math.floor((z + FAR / 2) / q) - 1, 0, FN - 1), j1 = clamp(Math.ceil((z + s + FAR / 2) / q) + 1, 0, FN - 1); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const h = this.F[j * FN + i]; if (h < lo) lo = h; if (h > hi) hi = h; } if (x < HALF && x + s > -HALF && z < HALF && z + s > -HALF) { lo = Math.min(lo, -20); hi = Math.max(hi, 1230); } r = [lo - 5, hi + 5]; c.set(key, r); return r; }
  update(cam) {
    const g = this.gfx; const s = g.U.uSunDir.value; if (s.distanceTo(this.lastSun) > 0.004) { g.draw(this.mFsh, this.sRT); this.lastSun.copy(s); }
    if (this.renorm) { this.renorm = false; g.draw(g.pass(NORM_FS, { t: g.U.tHeight, uN: { value: HN }, uC: { value: TEXEL }, uFarM: { value: 0 } }), this.nRT); }
    this.scrollPrints(cam.position.x, cam.position.z); if (this.pDirty) { this.pTex.needsUpdate = true; this.pDirty = false; }
    this.fr = this.fr || new THREE.Frustum(); this._pv = this._pv || new THREE.Matrix4(); cam.updateMatrixWorld(); this._pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse.copy(cam.matrixWorld).invert()); this.fr.setFromProjectionMatrix(this._pv);
  }
}
