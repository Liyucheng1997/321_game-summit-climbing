/* 道具工具箱：把基本形体合并成带材质通道的几何，统一着色 */
import * as THREE from 'three';
import { NOISE, LIGHT, SURF } from '../render/glsl.js';
export const LAY = { rock: 0, scree: 1, snow: 4, ice: 5, bark: 7, cloth: 8, wood: 9, none: -1 };
export class Kit {
  constructor() { this.p = []; this.n = []; this.c = []; this.m = []; this.i = []; }
  /* mat: {c:[r,g,b], l:layer, r:rough, s:贴图缩放, t:透光, e:自发光} */
  add(g, mat, M) { if (g.index === null) { const n = g.attributes.position.count; g.setIndex([...Array(n).keys()]); } if (!g.attributes.normal) g.computeVertexNormals(); const P = g.attributes.position, N = g.attributes.normal, b = this.p.length / 3, v = new THREE.Vector3(), nm = M ? new THREE.Matrix3().getNormalMatrix(M) : null; for (let k = 0; k < P.count; k++) { v.fromBufferAttribute(P, k); if (M) v.applyMatrix4(M); this.p.push(v.x, v.y, v.z); v.fromBufferAttribute(N, k); if (nm) v.applyMatrix3(nm).normalize(); this.n.push(v.x, v.y, v.z); this.c.push(mat.c[0], mat.c[1], mat.c[2], mat.r ?? 0.8); this.m.push(mat.l ?? -1, mat.s ?? 1, mat.t ?? 0, mat.e ?? 0); } const flip = M && M.determinant() < 0; const I = g.index.array; for (let k = 0; k < I.length; k += 3) this.i.push(b + I[k], b + I[k + (flip ? 2 : 1)], b + I[k + (flip ? 1 : 2)]); return this; }
  at(g, mat, x, y, z, rx = 0, ry = 0, rz = 0, s = 1) { return this.add(g, mat, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s))); }
  rod(a, b, r0, r1, mat, seg = 8) { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length(); return this.add(new THREE.CylinderGeometry(r1, r0, L, seg, 1), mat, new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1))); }
  box(w, h, d, mat, x, y, z, rx, ry, rz) { return this.at(new THREE.BoxGeometry(w, h, d), mat, x, y, z, rx, ry, rz); }
  geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('aC', new THREE.Float32BufferAttribute(this.c, 4)); g.setAttribute('aM', new THREE.Float32BufferAttribute(this.m, 4)); g.setIndex(this.i); g.computeBoundingSphere(); return g; }
}
const VS = (def) => NOISE + /* glsl */`attribute vec4 aC,aM;uniform float uTime;uniform vec4 uWind;varying vec3 vP,vN,vO,vNo;varying vec4 vC,vM;${def.pars || ''}void main(){vec3 p=position,n=normal;${def.vert || ''}vO=position;vNo=normal;vec4 w=modelMatrix*vec4(p,1.);vP=w.xyz;vN=mat3(modelMatrix)*n;vC=aC;vM=aM;gl_Position=projectionMatrix*viewMatrix*w;}`;
const FS = NOISE + LIGHT + SURF + /* glsl */`varying vec3 vP,vN,vO,vNo;varying vec4 vC,vM;uniform vec4 uProp;void main(){vec3 V=uCam-vP;float d=length(V);V/=d;vec3 N=normalize(vN);if(!gl_FrontFacing)N=-N;vec3 al=vC.rgb;float ro=vC.a,ao=1.;
 if(vM.x>=-.5){S s=triS(vO,normalize(vNo),vM.y,floor(vM.x+.5));al*=vM.x>7.5&&vM.x<8.5?s.a:s.a*3.2;N=normalize(N+s.n*(.75)*sign(dot(N,vN)+1e-4));ao*=s.ao;ro=clamp(ro+(s.h-.5)*.15,.04,1.);}
 float sn=snowCover(vP,normalize(vN),.5)*uProp.x;al=mix(al,vec3(.8,.835,.88),sn);ro=mix(ro,.6,sn);
 vec4 c=shade(vP,N,V,al,ro,vC.a<.4&&vM.x<0.?.25:.035,ao,vec3(vM.z),1.);c.rgb+=vC.rgb*vM.w*uProp.y;gl_FragColor=c;}`;
export function propMat(gfx, def = {}) { const u = { uProp: { value: new THREE.Vector4(1, 1, 0, 0) }, ...(def.u || {}) }; const m = gfx.mat(VS(def), FS, u, { side: THREE.DoubleSide }); m.dep = gfx.mat(VS(def), 'void main(){gl_FragColor=vec4(1.);}', u, { side: THREE.DoubleSide }); return m; }
export function propMesh(gfx, geo, mat, cast = true) { const m = new THREE.Mesh(geo, mat); m.userData.depthMat = mat.dep; if (cast) gfx.casters.push(m); return m; }
