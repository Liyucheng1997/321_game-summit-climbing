/* 岩壁渲染：岩体分块网格、岩点实例、镁粉痕迹 */
import * as THREE from 'three';
import { NOISE, LIGHT, SURF } from '../render/glsl.js';
import { WallFn, HOLD } from './wallfn.js';
import { rockGeo } from './nature.js';
import { mulberry, fbm3, clamp, lerp } from '../core/math.js';
const VS = `varying vec3 vP,vN;void main(){vP=position;vN=normal;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`;
export const ICE_FN = /* glsl */`
vec4 iceShade(vec3 P,vec3 N0,vec3 V,float d){vec3 N=N0;S a=triS(P,N0,.21,L_ICE),b=triS(P+3.,N0,.047,L_ICE);N=normalize(N0+a.n*.55*(1.-smoothstep(30.,120.,d))+b.n*.6);vec3 al=mix(a.a,b.a,.5);float dep=pow(sat(dot(N0,V)),1.5);al=mix(vec3(.74,.83,.89),al*vec3(.9,1.05,1.12),.35+.6*dep);
 float sn=smoothstep(.28,.62,N0.y+(b.h-.5)*.7);float fr=smoothstep(.45,.8,texture(tNoise,P.xy*.05+P.z*.03).r+(a.h-.5)*.4)*.55;al=mix(al,vec3(.83,.87,.91),max(sn,fr));float ro=mix(.13+.25*a.h,.6,max(sn,fr));return vec4(al,ro)*1.;}`;
const FS = NOISE + LIGHT + SURF + ICE_FN + /* glsl */`varying vec3 vP,vN;uniform float uIce;void main(){vec3 V=uCam-vP;float d=length(V);V/=d;vec3 N0=normalize(vN),N;
 if(uIce>.5){vec4 q=iceShade(vP,N0,V,d);S a=triS(vP,N0,.21,L_ICE);N=normalize(N0+a.n*.5);vec4 c=shade(vP,N,V,q.rgb,q.a,.03,a.ao,vec3(.35,.62,.8)*.9,1.);float th=sat(1.-dot(N0,V));c.rgb+=vec3(.10,.36,.46)*shIrr(-N0)*.05*(1.-th);gl_FragColor=c;return;}
 S s=rockS(vP,N0,d,N);float strat=texture(tNoise,vec2(dot(vP.xz,vec2(.004,.003)),vP.y*.03)).b;vec3 al=s.a*(.78+.5*strat);float dark=smoothstep(.55,.8,texture(tNoise,vec2(vP.x*.035+vP.z*.02,vP.y*.006)).a)*(1.-smoothstep(.2,.6,N0.y));al*=1.-dark*.45;
 float gr=smoothstep(.62,.85,N0.y+(s.h-.5)*.4)*(1.-smoothstep(430.,520.,vP.y));al=mix(al,mix(vec3(.06,.07,.026),vec3(.14,.115,.055),texture(tNoise,vP.xz*.11).r)*(.6+.8*s.h),gr*.85);
 float sn=snowCover(vP,normalize(N0+N*.4),s.h);if(sn>.01){vec3 Ns=N0;vec4 q=snowS(vP,V,d,Ns);al=mix(al,q.rgb,sn);N=normalize(mix(N,Ns,sn));}
 gl_FragColor=shade(vP,N,V,al,mix(s.r,.58,sn),.035,s.ao,vec3(.2,.3,.4)*sn*.3,1.);}`;
const HVS = NOISE + /* glsl */`attribute mat4 iM;attribute vec4 iC;varying vec3 vP,vN,vL;varying vec4 vC;void main(){vec4 p=iM*vec4(position,1.);vP=p.xyz;vN=normalize(mat3(iM)*normal);vL=position;vC=iC;gl_Position=projectionMatrix*viewMatrix*p;}`;
const HFS = NOISE + LIGHT + SURF + ICE_FN + /* glsl */`varying vec3 vP,vN,vL;varying vec4 vC;uniform float uIce;uniform vec4 uGlow;void main(){vec3 V=uCam-vP;float d=length(V);V/=d;vec3 N0=normalize(vN),N;S s=rockS(vP,N0,d,N);vec3 al=s.a;float ro=s.r;vec3 ss=vec3(0.);
 if(uIce>.5){vec4 q=iceShade(vP,N0,V,d);al=mix(q.rgb,vec3(.62,.78,.86),.4);ro=.35;ss=vec3(.3,.5,.6);N=N0;}
 al*=.95+.25*vC.y;if(vC.z>.5)al*=vec3(1.05,.70,.52); // 松动岩块偏红褐
 float ch=vC.x*smoothstep(.32,.62,texture(tNoise,vL.xy*.7+vC.y*7.).a*.7+N0.y*.35);al=mix(al,vec3(.72,.71,.69),ch*.75);ro=mix(ro,.95,ch);
 float bs=smoothstep(.05,.55,vL.z);al*=mix(.72,1.,bs);vec4 c=shade(vP,N,V,al,ro,.035,s.ao*mix(.45,1.,bs),ss,1.);float g=smoothstep(uGlow.w,0.,distance(vP,uGlow.xyz))*step(.001,uGlow.w);c.rgb+=g*vec3(1.,.72,.36)*(uSunCol.g*.06+.05+shIrr(vec3(0,1,0)).g*.05)*(.6+.4*sin(uTime*4.));gl_FragColor=c;}`;
/* 岩点造型 */
const FAC = [0, 1, 2, 3, 4, 5].map(t => { const r = mulberry(t * 17 + 3); return t === 5 ? [] : [...Array(18)].map(() => { const z = r() * 2 - 1, a = r() * 6.283, q = Math.sqrt(1 - z * z); return [q * Math.cos(a), z, q * Math.sin(a), 0.60 + r() * 0.34]; }); });
function holdGeo(t) {
  const g = new THREE.IcosahedronGeometry(1, 4), p = g.attributes.position, map = new Map(), P = [], I = []; const sh = [[1.35, 0.72, 1.05], [1.4, 0.55, 0.74], [1.15, 0.45, 0.52], [1.3, 1.1, 0.62], [0.7, 1.45, 0.78], [0.95, 0.8, 0.5]][t];
  for (let i = 0; i < p.count; i++) { let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const k = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`; let id = map.get(k); if (id === undefined) { let n = fbm3(x * 1.4 + t * 9, y * 1.4, z * 1.4, 3) * 0.42 + fbm3(x * 5, y * 5 + t, z * 5, 2) * 0.08; for (const q of FAC[t]) { const d = x * q[0] + y * q[1] + z * q[2]; if (d > 0.1) n = Math.min(n, q[3] / d - 1); } let r = 1 + n; let X = x * r * sh[0], Y = y * r * sh[1], Z = z * r * sh[2]; if (t < 3) { const top = sh[1] * 0.42; if (Y > top) Y = top + (Y - top) * 0.16; if (t === 0 && Z > 0 && Y > 0) Y += Z * 0.22; } if (t === 4 && X > sh[0] * 0.35) X = sh[0] * 0.35 + (X - sh[0] * 0.35) * 0.2; if (t === 5) { const c = Math.hypot(X * 0.9, Y); if (c < 0.55 && Z > 0) Z *= 0.35 + c * 1.1; } id = P.length / 3; P.push(X, Y, Z); map.set(k, id); } I.push(id); }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setIndex(I); o.computeVertexNormals(); return o;
}
export class Walls {
  constructor(gfx, defs, meshes) {
    this.gfx = gfx; this.casters = []; this.list = defs.map(d => { const w = new WallFn(d); w.buildHolds(); return w; }); this.byId = Object.fromEntries(this.list.map(w => [w.id, w])); this.glow = { value: new THREE.Vector4() };
    const idx = new Map(), index = (mx, my, st) => { const k = mx + ',' + my + ',' + st; if (idx.has(k)) return idx.get(k); const I = []; for (let j = 0; j < my; j += st) for (let i = 0; i < mx; i += st) { const i1 = Math.min(mx, i + st), j1 = Math.min(my, j + st), a = j * (mx + 1) + i, b = j * (mx + 1) + i1, c = j1 * (mx + 1) + i, d = j1 * (mx + 1) + i1; I.push(a, b, c, b, d, c); } const r = new THREE.Uint16BufferAttribute(I, 1); idx.set(k, r); return r; };
    const dep = gfx.mat(VS, 'void main(){gl_FragColor=vec4(1.);}', {}, { side: THREE.DoubleSide }), mats = [0, 1].map(i => gfx.mat(VS, FS, { uIce: { value: i } }, { side: THREE.DoubleSide })); this.chunks = [];
    this.list.forEach((w, wi) => { for (const c of meshes[wi]) { const mk = (st) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', pa); g.setAttribute('normal', na); g.setIndex(index(c.mx, c.my, st)); return g; }; const pa = new THREE.BufferAttribute(c.P, 3), na = new THREE.BufferAttribute(c.N, 3); const g = mk(1), g2 = mk(4); g.computeBoundingSphere(); g2.boundingSphere = g.boundingSphere; const m = new THREE.Mesh(g, mats[w.ice ? 1 : 0]); m.userData.depthMat = dep; m.matrixAutoUpdate = false; gfx.scene.add(m); this.casters.push(m); this.chunks.push({ m, g, g2, c: g.boundingSphere.center, r: g.boundingSphere.radius }); } });
    // 岩点：每帧只实例化镜头附近的
    const geos = [0, 1, 2, 3, 4, 5].map(holdGeo), M = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), UPV = new THREE.Vector3(0, 1, 0), R = mulberry(8); this.max = 1500;
    this.inst = [0, 1].map(ice => geos.map((geo, t) => { if (ice !== (t === 5 ? 1 : 0)) return null; const g = new THREE.InstancedBufferGeometry(); g.index = geo.index; g.setAttribute('position', geo.attributes.position); g.setAttribute('normal', geo.attributes.normal); const im = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 16), 16).setUsage(THREE.DynamicDrawUsage), ic = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('iM', im); g.setAttribute('iC', ic); g.instanceCount = 0; const m = new THREE.Mesh(g, gfx.mat(HVS, HFS, { uIce: { value: ice }, uGlow: this.glow })); m.frustumCulled = false; m.visible = false; m.userData.depthMat = gfx.mat(HVS, 'void main(){gl_FragColor=vec4(1.);}'); m.userData.cas = 1; gfx.scene.add(m); this.casters.push(m); return { m, g, im, ic }; })).flat().filter(Boolean); this.instOf = (t) => this.inst.find((_, i) => i === t);
    for (const w of this.list) for (const h of w.holds) { const t = h.t; Z.set(h.n[0], h.n[1] * 0.4, h.n[2]).normalize(); X.crossVectors(UPV, Z).normalize(); X.applyAxisAngle(Z, h.rot); Y.crossVectors(Z, X); const s = h.s * (t === HOLD.ICE ? 1 : 1.35), dz = ([-0.10, -0.12, -0.10, -0.30, -0.18, -0.12][t] - (h.main || t === 5 ? 0 : 0.10)) * s; M.makeBasis(X.clone().multiplyScalar(s), Y.clone().multiplyScalar(s), Z.clone().multiplyScalar(s)); M.setPosition(h.p[0] + Z.x * dz, h.p[1] + Z.y * dz, h.p[2] + Z.z * dz); h.M = new Float32Array(16); M.toArray(h.M);
      const reach = t === HOLD.ICE ? 0.1 : [1.15, 0.78, 0.55, 0.55, 0.75, 0.4][t] * s; h.g = [h.p[0] + Z.x * (dz + reach * 0.8), h.p[1] + (t < 3 ? [0.5, 0.36, 0.3][t] * s : t === 4 ? 0.2 * s : 0) + Z.y * dz, h.p[2] + Z.z * (dz + reach * 0.8)]; h.z = [Z.x, Z.y, Z.z]; h.ch = h.main ? 0.55 + R() * 0.45 : 0; h.ch0 = h.ch; }
    this.lastC = new THREE.Vector3(1e9, 0, 0);
  }
  chalk(h, v = 1) { if (h.ch < v) { h.ch = v; this.dirty = true; } }
  remove(h) { h.gone = true; this.dirty = true; }
  restore() { for (const w of this.list) for (const h of w.holds) { h.gone = false; h.hang = 0; } this.dirty = true; }
  update(cam) {
    const p = cam.position; for (const k of this.chunks) k.m.geometry = k.c.distanceTo(p) - k.r > 90 ? k.g2 : k.g; if (!this.dirty && this.lastC.distanceTo(p) < 2) return; this.dirty = false; this.lastC.copy(p); const n = this.inst.map(() => 0);
    for (const w of this.list) { if (Math.hypot(p.x - w.x, p.z - w.z) > w.W / 2 + 60) continue; const l = w.local(p.x, p.y, p.z), R = 30; w.near(l[0], l[1], R, (h) => { const i = h.t, o = this.inst[i]; if (n[i] >= this.max) return; const dx = h.p[0] - p.x, dy = h.p[1] - p.y, dz = h.p[2] - p.z; if (dx * dx + dy * dy + dz * dz > R * R) return; o.im.array.set(h.M, n[i] * 16); const c = o.ic.array, k = n[i] * 4; c[k] = h.ch; c[k + 1] = h.v; c[k + 2] = h.loose ? 1 : 0; n[i]++; }); }
    this.inst.forEach((o, i) => { o.g.instanceCount = n[i]; o.m.visible = n[i] > 0; o.im.needsUpdate = o.ic.needsUpdate = true; });
  }
  /* 附近岩壁；用于抓岩、碰撞、站立 */
  at(x, z, m = 8) { for (const w of this.list) { const l = w.local(x, 0, z); if (Math.abs(l[0]) < w.W / 2 + 1 && l[2] < m && l[2] > -w.lean * w.H - 8) return [w, l]; } return null; }
}
