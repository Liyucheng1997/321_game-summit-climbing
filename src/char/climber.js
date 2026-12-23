/* 登山者：全身 IK 求解 + 蒙皮渲染 + 随身装备 */
import * as THREE from 'three';
import { NOISE, LIGHT, SURF } from '../render/glsl.js';
import { SKYFN } from '../render/sky.js';
import { BONES, BI, BIND, J, UP, LO, TH, SH, ADIR } from './rig.js';
import { MATS, MAT_KEYS } from './bake.js';
import { Kit, propMat, propMesh } from '../world/propkit.js';
import { clamp, lerp } from '../core/math.js';
const V3 = THREE.Vector3, Q4 = THREE.Quaternion, v = (x, y, z) => new V3(x, y, z);
const VS = NOISE + /* glsl */`attribute vec4 aB,aW;attribute vec2 aA;uniform mat4 uB[${BONES.length}];uniform vec4 uMt[${MAT_KEYS.length}];uniform float uTy[${MAT_KEYS.length}];uniform float uFlap;uniform float uTime;varying vec3 vP,vN,vO,vNo,vC;varying vec3 vM;varying mat3 vR;
void main(){vec3 o=position/16000.;ivec4 b=ivec4(aB);mat4 m=uB[b.x]*aW.x+uB[b.y]*aW.y+uB[b.z]*aW.z+uB[b.w]*aW.w;int k=int(aA.y+.5);vec4 mt=uMt[k];float ty=uTy[k];vec3 n=normal;vec3 q=o;
 if(ty<.5)q+=n*(sin(uTime*19.+o.y*31.+o.x*17.)*.5+sin(uTime*27.+o.y*13.))*.0022*uFlap;vec4 w=m*vec4(q,1.);vP=w.xyz;vR=mat3(m);vN=vR*n;vO=o;vNo=n;vC=mt.rgb;vM=vec3(mt.a,ty,aA.x/255.);gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`;
const FS = NOISE + LIGHT + SURF + SKYFN + /* glsl */`varying vec3 vP,vN,vO,vNo,vC,vM;varying mat3 vR;uniform vec4 uFrost;void main(){vec3 V=normalize(uCam-vP),N=normalize(vN),No=normalize(vNo);vec3 al=vC;float ro=vM.x,ty=vM.y,ao=vM.z,f0=.04;vec3 ss=vec3(0.);
 if(ty<2.5||ty>6.5){float sc=ty<.5?6.5:ty<1.5?9.:4.;S s=triS(vO,No,sc,ty>1.5&&ty<2.5?L_ROCK:L_CLOTH);S b=triS(vO+.7,No,2.3,L_FOREST);al*=ty>1.5&&ty<2.5?vec3(.75+.5*s.h):s.a*1.05;al*=.82+.36*texture(tNoise,vO.xy*1.7+vO.z).r;vec3 nn=vR*(No+s.n*(ty<.5?.16:.30));N=normalize(nn);ro=clamp(ro+(s.h-.5)*.2,.1,1.);
  if(ty<.5){float r=pow(1.-sat(dot(N,V)),3.);al+=al*r*.6;ss=vec3(.22);}else al+=al*pow(1.-sat(dot(N,V)),4.)*.8;}
 else if(ty<3.5){ss=vec3(1.,.36,.22)*.22;f0=.028;al*=.92+.16*texture(tNoise,vO.xy*4.).a;}
 else if(ty<4.5){al*=1.-.18*smoothstep(.6,.8,texture(tNoise,vO.xz*3.+vO.y).a);f0=.05;}
 else if(ty<5.5){f0=.12;}else f0=.6;
 float dirt=smoothstep(.25,.0,vO.y)*.5;al=mix(al,vec3(.10,.078,.055),dirt*smoothstep(.35,.7,texture(tNoise,vO.xy*2.+vO.z).g)*step(ty,2.5));
 float fr=uFrost.x*smoothstep(.15,.75,N.y+(texture(tNoise,vO.xz*5.+vO.y*3.).a-.5)*.9);al=mix(al,vec3(.8,.84,.88),fr*.85);ro=mix(ro,.7,fr);
 vec4 c=shade(vP,N,V,al,ro,f0,ao,ss,1.);if(ty>3.5&&ty<6.5){vec3 R=reflect(-V,N);float F=f0+(1.-f0)*pow(1.-sat(dot(N,V)),5.);c.rgb+=skyLut(R)*F*(ty>4.5&&ty<5.5?1.4:.45)*ao*(1.-fr);}c.a+=2.;gl_FragColor=c;}`;
const DFS = 'void main(){gl_FragColor=vec4(1.);}';

/* 正交基 → 四元数：把 (bd,bh) 坐标架转到 (d,h) */
const _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _a = v(), _b = v(), _c = v();
export function frameQ(bd, bh, d, h, out = new Q4()) { const f = (m, d, h) => { _a.copy(d).normalize(); _b.copy(h).addScaledVector(_a, -h.dot(_a)); if (_b.lengthSq() < 1e-8) _b.set(_a.y, -_a.x, 0.01).addScaledVector(_a, -_b.dot(_a)); _b.normalize(); _c.crossVectors(_a, _b); return m.makeBasis(_a, _b, _c); }; f(_m1, d, h); f(_m2, bd, bh); return out.setFromRotationMatrix(_m1.multiply(_m2.transpose())); }
const Bv = BIND.map(b => v(...b));
const SIDE = { L: 1, R: -1 };
const AD = { L: v(ADIR[0], ADIR[1], 0), R: v(-ADIR[0], ADIR[1], 0) }, AB = { L: v(-ADIR[1], ADIR[0], 0), R: v(ADIR[1], ADIR[0], 0) }, NZ = v(0, 0, -1), PZ = v(0, 0, 1), PY = v(0, 1, 0);
const TD = { L: Bv[BI.shinL].clone().sub(Bv[BI.thighL]).normalize(), R: Bv[BI.shinR].clone().sub(Bv[BI.thighR]).normalize() }, SD = { L: Bv[BI.footL].clone().sub(Bv[BI.shinL]).normalize(), R: Bv[BI.footR].clone().sub(Bv[BI.shinR]).normalize() };
const L1 = Bv[BI.shinL].distanceTo(Bv[BI.thighL]), L2 = Bv[BI.footL].distanceTo(Bv[BI.shinL]);
export const ARM = UP + LO, LEG = L1 + L2;

/* 姿态：求解器输入。全部为世界坐标 */
export class Pose {
  constructor() { this.hip = v(0, 0.95, 0); this.hipQ = new Q4(); this.chQ = new Q4(); this.hdQ = new Q4(); for (const s of ['L', 'R']) this[s] = { hand: v(0.4 * SIDE[s], 0.9, 0.1), hf: v(0, -1, 0), hb: v(SIDE[s], 0, 0), elbow: v(0.3 * SIDE[s], -0.4, -1), foot: v(0.1 * SIDE[s], 0.082, 0), ff: v(0, 0, 1), fu: v(0, 1, 0), knee: v(0.12 * SIDE[s], 0, 1), toe: 0, shrug: 0 }; }
  copy(p) { return this.lerp(p, 1); }
  lerp(p, t) { this.hip.lerp(p.hip, t); this.hipQ.slerp(p.hipQ, t); this.chQ.slerp(p.chQ, t); this.hdQ.slerp(p.hdQ, t); for (const s of ['L', 'R']) { const a = this[s], b = p[s]; for (const k of ['hand', 'hf', 'hb', 'elbow', 'foot', 'ff', 'fu', 'knee']) a[k].lerp(b[k], t); a.toe = lerp(a.toe, b.toe, t); a.shrug = lerp(a.shrug, b.shrug, t); } return this; }
}

export class Climber {
  constructor(gfx, data) {
    this.gfx = gfx; const g = this.geo = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(data.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(data.nrm, 4, true)); g.setAttribute('aB', new THREE.BufferAttribute(data.bi, 4)); g.setAttribute('aW', new THREE.BufferAttribute(data.bw, 4, true)); g.setAttribute('aA', new THREE.BufferAttribute(data.am, 2)); g.setIndex(new THREE.BufferAttribute(data.idx, 1));
    this.mats = BONES.map(() => new THREE.Matrix4()); this.P = BONES.map((_, i) => Bv[i].clone()); this.Q = BONES.map(() => new Q4());
    const u = { uB: { value: this.mats }, uMt: { value: MAT_KEYS.map(k => new THREE.Vector4(...MATS[k].slice(0, 4))) }, uTy: { value: MAT_KEYS.map(k => MATS[k][4]) }, uFlap: { value: 0 }, uFrost: { value: new THREE.Vector4() } }; this.u = u;
    this.root = new THREE.Group(); const m = this.mesh = new THREE.Mesh(g, gfx.mat(VS, FS, u)); m.frustumCulled = false; m.userData.depthMat = gfx.mat(VS, DFS, u); this.root.add(m); gfx.scene.add(this.root); gfx.casters.push(m); this.makeGear(); this.pose = new Pose(); this.solve(this.pose);
  }
  setColor(k, c) { const m = this.u.uMt.value[MAT_KEYS.indexOf(k)]; m.x = c[0]; m.y = c[1]; m.z = c[2]; }
  makeGear() {
    const g = this.gfx, pm = this.pm = propMat(g), met = { c: [0.52, 0.53, 0.55], r: 0.3 }, dark = { c: [0.02, 0.02, 0.022], r: 0.6 }, red = { c: [0.5, 0.06, 0.015], r: 0.4 };
    // 冰镐：握把在原点，杆沿 +y，镐尖朝 -x（掌心外侧）
    const k = new Kit(), pts = [[0, -0.05, 0], [0.004, 0.08, 0], [0.012, 0.22, 0], [0.004, 0.36, 0], [-0.03, 0.455, 0]]; k.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => v(...p))), 28, 0.0125, 10), red); k.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.slice(0, 3).map(p => v(...p))), 16, 0.0165, 10), dark); k.at(new THREE.SphereGeometry(0.019, 10, 8), dark, 0, -0.055, 0);
    const sh = new THREE.Shape(); sh.moveTo(0.02, 0.012); sh.quadraticCurveTo(-0.10, 0.030, -0.205, -0.062); sh.lineTo(-0.198, -0.070); for (let i = 0; i < 6; i++) { sh.lineTo(-0.182 + i * 0.018, -0.056 + i * 0.0085); sh.lineTo(-0.178 + i * 0.018, -0.047 + i * 0.0075); } sh.quadraticCurveTo(-0.04, -0.016, 0.02, -0.018); k.at(new THREE.ExtrudeGeometry(sh, { depth: 0.006, bevelEnabled: true, bevelSize: 0.0012, bevelThickness: 0.001, bevelSegments: 1 }), met, -0.03, 0.455, -0.003, 0, 0, -0.1); k.box(0.055, 0.03, 0.026, met, 0.018, 0.458, 0); k.rod([0, -0.06, 0], [0, -0.10, 0], 0.006, 0.0012, met); const ag = k.geo(); this.axe = { L: propMesh(g, ag, pm), R: propMesh(g, ag, pm) };
    const c = new Kit(); for (const x of [-0.036, 0.036]) { c.box(0.006, 0.012, 0.2, met, x, 0.0, 0.035); for (const z of [-0.055, -0.01, 0.05, 0.1]) c.at(new THREE.ConeGeometry(0.008, 0.032, 4), met, x, -0.018, z, Math.PI, 0.7, 0); } c.box(0.076, 0.008, 0.02, met, 0, 0, -0.03); c.box(0.076, 0.008, 0.02, met, 0, 0, 0.075); for (const x of [-0.018, 0.018]) c.at(new THREE.ConeGeometry(0.009, 0.045, 4), met, x, -0.004, 0.165, Math.PI / 2 + 0.25, 0, 0); c.box(0.03, 0.012, 0.05, red, 0, 0.012, 0.03); c.at(new THREE.TorusGeometry(0.05, 0.004, 5, 18, Math.PI), dark, 0, 0.03, 0.065, 0.15, 0, 0); c.at(new THREE.TorusGeometry(0.05, 0.004, 5, 18, Math.PI), dark, 0, 0.055, -0.05, -0.5, 0, 0); const cg = c.geo(); this.cramp = { L: propMesh(g, cg, pm), R: propMesh(g, cg, pm) };
    const p = new Kit(); p.rod([0, 0.02, 0], [0, -0.74, 0], 0.0085, 0.006, { c: [0.03, 0.16, 0.24], r: 0.35 }); p.rod([0, -0.70, 0], [0, -1.12, 0], 0.0062, 0.0045, met); p.rod([0, 0.1, 0], [0, -0.03, 0], 0.0145, 0.013, dark); p.at(new THREE.SphereGeometry(0.018, 10, 8), dark, 0, 0.108, 0); p.at(new THREE.CylinderGeometry(0.03, 0.024, 0.006, 14), dark, 0, -1.06, 0); p.at(new THREE.ConeGeometry(0.005, 0.03, 6), met, 0, -1.13, 0, Math.PI); const pg = p.geo(); this.pole = { L: propMesh(g, pg, pm), R: propMesh(g, pg, pm) };
    for (const o of [this.axe, this.cramp, this.pole]) for (const s of ['L', 'R']) { o[s].matrixAutoUpdate = false; o[s].frustumCulled = false; g.scene.add(o[s]); } this.show = { axe: 0, cramp: false, pole: false, stowed: true };
  }
  _limb(S, T, l1, l2, hint, out) { const d = _x.subVectors(T, S); let L = d.length(); const mx = (l1 + l2) * 0.9985; if (L > mx) { T = _y.copy(S).addScaledVector(d, mx / L); L = mx; } if (L < 0.12) L = 0.12; d.normalize(); const a = clamp((l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), -1, 1), h = l1 * Math.sqrt(1 - a * a); const n = _z.copy(hint).addScaledVector(d, -hint.dot(d)); if (n.lengthSq() < 1e-6) n.set(0, 0, 1); n.normalize(); out.mid.copy(S).addScaledVector(d, l1 * a).addScaledVector(n, h); out.end.copy(T); out.n.copy(n); return out; }
  solve(p) {
    const P = this.P, Q = this.Q, set = (i, q, parent, pp) => { Q[i].copy(q); if (parent >= 0) P[i].copy(Bv[i]).sub(Bv[parent]).applyQuaternion(Q[parent]).add(P[parent]); };
    P[0].copy(p.hip); Q[0].copy(p.hipQ); const sq = _q1.copy(p.hipQ).slerp(p.chQ, 0.5); set(BI.spine, sq, 0); set(BI.chest, p.chQ, BI.spine); set(BI.neck, _q2.copy(p.chQ).slerp(p.hdQ, 0.45), BI.chest); set(BI.head, p.hdQ, BI.neck);
    for (const s of ['L', 'R']) {
      const t = p[s], x = SIDE[s], ci = BI['clav' + s], ai = BI['arm' + s], fi = BI['fore' + s], hi = BI['hand' + s];
      // 锁骨随手的方向抬起
      P[ci].copy(Bv[ci]).sub(Bv[BI.chest]).applyQuaternion(Q[BI.chest]).add(P[BI.chest]); const lc = _u.copy(t.hand).sub(P[ci]).applyQuaternion(_q2.copy(Q[BI.chest]).invert()); const ln = lc.length() || 1; const up = clamp(lc.y / ln + 0.25, -0.25, 1) * clamp((ln - 0.35) / 0.35), fw = clamp(lc.z / ln, -0.4, 1) * clamp((ln - 0.3) / 0.4); _q3.setFromEuler(_e.set(0, -fw * 0.38 * x, up * 0.55 * x)); Q[ci].copy(Q[BI.chest]).multiply(_q3);
      P[ai].copy(Bv[ai]).sub(Bv[ci]).applyQuaternion(Q[ci]).add(P[ci]); this._limb(P[ai], t.hand, UP, LO, t.elbow, _o); P[fi].copy(_o.mid); P[hi].copy(_o.end); frameQ(AD[s], NZ, _w.subVectors(P[fi], P[ai]), _o.n, Q[ai]); frameQ(AD[s], NZ, _w.subVectors(P[hi], P[fi]), _o.n, Q[fi]); frameQ(AD[s], AB[s], t.hf, t.hb, Q[hi]);
      // 前臂扭转：吸收一半手腕扭转，避免“糖纸”
      { const ax = _w.normalize(); _u.copy(AB[s]).applyQuaternion(Q[hi]); _x.copy(AB[s]).applyQuaternion(Q[fi]); _u.addScaledVector(ax, -_u.dot(ax)); _x.addScaledVector(ax, -_x.dot(ax)); if (_u.lengthSq() > 1e-4 && _x.lengthSq() > 1e-4) { _u.normalize(); _x.normalize(); let an = Math.acos(clamp(_u.dot(_x), -1, 1)); if (_y.crossVectors(_x, _u).dot(ax) < 0) an = -an; Q[fi].premultiply(_q3.setFromAxisAngle(ax, clamp(an, -2, 2) * 0.55)); } }
      const ti = BI['thigh' + s], si = BI['shin' + s], oi = BI['foot' + s], ei = BI['toe' + s]; P[ti].copy(Bv[ti]).sub(Bv[0]).applyQuaternion(Q[0]).add(P[0]); this._limb(P[ti], t.foot, L1, L2, t.knee, _o); P[si].copy(_o.mid); P[oi].copy(_o.end); frameQ(TD[s], PZ, _w.subVectors(P[si], P[ti]), _o.n, Q[ti]); frameQ(SD[s], PZ, _w.subVectors(P[oi], P[si]), _o.n, Q[si]); frameQ(PZ, PY, t.ff, t.fu, Q[oi]); P[ei].copy(Bv[ei]).sub(Bv[oi]).applyQuaternion(Q[oi]).add(P[oi]); Q[ei].copy(Q[oi]).multiply(_q3.setFromEuler(_e.set(-t.toe, 0, 0)));
    }
    for (let i = 0; i < BONES.length; i++) { const m = this.mats[i]; m.compose(P[i], Q[i], ONE); _t.makeTranslation(-Bv[i].x, -Bv[i].y, -Bv[i].z); m.multiply(_t); }
    this.gear();
  }
  gear() {
    const sh = this.show; for (const s of ['L', 'R']) { const x = SIDE[s], hi = BI['hand' + s], oi = BI['foot' + s];
      const place = (m, vis, bone, bx, by, bz, e, flip = 1) => { m.visible = vis; if (!vis) return; _t.compose(_u.set(bx, by, bz), _q3.setFromEuler(e), _w.set(flip, 1, 1)); m.matrix.copy(this.mats[bone]).multiply(_t); m.matrixWorldNeedsUpdate = true; };
      const W = J[s].hand, g = [W[0] + (0.092 * ADIR[0] + 0.030 * ADIR[1]) * x, W[1] + 0.092 * ADIR[1] - 0.030 * ADIR[0], 0.0];
      if (sh.axe > 0 && (sh.axe > 1 || s === 'R')) { this._basis(this.axe[s], hi, g, s, 0); } else { place(this.axe[s], sh.stowed, BI.chest, 0.150 * x, 1.36, -0.325, _e.set(0, x > 0 ? -1.57 : 1.57, Math.PI), 1); }
      place(this.cramp[s], sh.cramp, oi, J[s].foot[0], -0.004, 0, _e.set(0, 0, 0)); if (sh.pole && !(sh.axe > 0 && s === 'R')) this._basis(this.pole[s], hi, g, s, 1); else this.pole[s].visible = false; }
  }
  /* 手中工具：杆身沿拇指方向，工具尖端朝向手指前方 */
  _basis(m, bone, g, s, isPole) { m.visible = true; const x = SIDE[s]; const y = isPole ? _x.set(0, 0, 1) : _x.set(0, 0, 1), f = _y.set(ADIR[0] * x, ADIR[1], 0); const X = isPole ? f.clone() : f.clone().negate(); const Z = _z.crossVectors(X, y); _t.makeBasis(X, y, Z).setPosition(g[0], g[1], g[2] - (isPole ? 0.05 : 0.02)); m.matrix.copy(this.mats[bone]).multiply(_t); if (isPole && this.poleTip?.[s]) { const o = _u.setFromMatrixPosition(m.matrix), t = this.poleTip[s]; const up = _w.subVectors(o, t); const L = up.length(); up.normalize(); const xx = _x.setFromMatrixColumn(m.matrix, 0); xx.addScaledVector(up, -xx.dot(up)).normalize(); const zz = _z.crossVectors(xx, up); _t.makeBasis(xx, up, zz); _t.setPosition(o); m.matrix.copy(_t); } m.matrixWorldNeedsUpdate = true; }
  bone(n) { return this.P[BI[n]]; }
  headPos(out = v()) { return out.set(0, 1.74, 0.14).sub(Bv[BI.head]).applyQuaternion(this.Q[BI.head]).add(this.P[BI.head]); }
  setVisible(b) { this.root.visible = b; this.mesh.visible = b; if (!b) for (const o of [this.axe, this.cramp, this.pole]) for (const s of ['L', 'R']) o[s].visible = false; }
}
const _x = v(), _y = v(), _z = v(), _u = v(), _w = v(), _q1 = new Q4(), _q2 = new Q4(), _q3 = new Q4(), _e = new THREE.Euler(), _t = new THREE.Matrix4(), ONE = v(1, 1, 1), _o = { mid: v(), end: v(), n: v() };
