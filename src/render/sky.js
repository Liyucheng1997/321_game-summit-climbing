/* 物理大气：透射 LUT → 多重散射 LUT → 天空视图 LUT；并在 CPU 端得到日光颜色与环境光球谐 */
import * as THREE from 'three';
import { NOISE } from './glsl.js';
import { clamp, smooth, lerp, DEG } from '../core/math.js';
export const VS = /* glsl */`varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`;

export const ATMO = /* glsl */`
const float RG=6360.,RT=6460.;
const vec3 BR=vec3(5.802e-3,13.558e-3,33.1e-3);const float BMS=3.996e-3,BME=4.44e-3;const vec3 BO=vec3(.650e-3,1.881e-3,.085e-3);
uniform float uMie;
float rs(vec3 o,vec3 d,float R){float b=dot(o,d),c=dot(o,o)-R*R,h=b*b-c;if(h<0.)return -1.;h=sqrt(h);float t=-b-h;return t>=0.?t:-b+h;}
void med(float h,out vec3 sR,out float sM,out vec3 ex){float dr=exp(-h/8.),dm=exp(-h/1.2)*uMie,dz=max(0.,1.-abs(h-25.)/15.);sR=BR*dr;sM=BMS*dm;ex=sR+BME*dm+BO*dz;}
`;
const TRANS_FS = NOISE + ATMO + /* glsl */`varying vec2 vUv;void main(){float r=mix(RG,RT,vUv.y*vUv.y),mu=vUv.x*2.-1.;mu=sign(mu)*mu*mu;vec3 o=vec3(0,r,0),d=vec3(sqrt(max(0.,1.-mu*mu)),mu,0);if(rs(o,d,RG)>0.&&mu<0.){gl_FragColor=vec4(0,0,0,1);return;}float t=rs(o,d,RT),dt=t/40.;vec3 od=vec3(0.);for(int i=0;i<40;i++){vec3 p=o+d*(float(i)+.5)*dt,a,e;float m;med(length(p)-RG,a,m,e);od+=e*dt;}gl_FragColor=vec4(exp(-od),1.);}`;
const TR = /* glsl */`uniform sampler2D tTrans;vec3 trans(float r,float mu){return texture(tTrans,vec2(sign(mu)*sqrt(abs(mu))*.5+.5,sqrt(clamp((r-RG)/(RT-RG),0.,1.)))).rgb;}`;
const MS_FS = NOISE + ATMO + TR + /* glsl */`varying vec2 vUv;void main(){float mus=vUv.x*2.-1.,r=mix(RG+.01,RT-.01,vUv.y);vec3 sd=vec3(sqrt(1.-mus*mus),mus,0),o=vec3(0,r,0),L=vec3(0.),F=vec3(0.);
for(int i=0;i<8;i++)for(int j=0;j<8;j++){float ct=1.-2.*(float(i)+.5)/8.,ph=6.2832*(float(j)+.5)/8.,st=sqrt(1.-ct*ct);vec3 d=vec3(st*cos(ph),ct,st*sin(ph));float tg=rs(o,d,RG),t=(d.y<0.&&tg>0.)?tg:rs(o,d,RT);float dt=t/20.;vec3 T=vec3(1.);for(int k=0;k<20;k++){vec3 p=o+d*(float(k)+.5)*dt,sR,ex;float sM,R=length(p);med(R-RG,sR,sM,ex);vec3 ts=trans(R,dot(p,sd)/R),st2=exp(-ex*dt),sc=sR+sM,in1=(sc-sc*st2)/ex;F+=T*in1;L+=T*in1*ts*.0796;T*=st2;}if(d.y<0.&&tg>0.){vec3 p=o+d*tg;L+=T*trans(RG,dot(p,sd)/RG)*max(0.,dot(p,sd)/RG)*.3/PI;}}
L/=64.;F/=64.;gl_FragColor=vec4(L/(1.-F),1.);}`;
const VIEW_FS = NOISE + ATMO + TR + /* glsl */`varying vec2 vUv;uniform sampler2D tMS;uniform vec3 uS;uniform float uR,uInt;
void main(){float az=(vUv.x*2.-1.)*PI,v=vUv.y*2.-1.;float el=sign(v)*v*v*PI*.5;vec3 d=vec3(cos(el)*sin(az),sin(el),cos(el)*cos(az));vec3 o=vec3(0,uR,0);float tg=rs(o,d,RG),t=(d.y<0.&&tg>0.)?tg:rs(o,d,RT);t=max(t,.0);float c=dot(d,uS),pr=.0596831*(1.+c*c),g=.8,pm=.119366*(1.-g*g)*(1.+c*c)/((2.+g*g)*pow(1.+g*g-2.*g*c,1.5));
vec3 L=vec3(0.),T=vec3(1.);float pt=0.;for(int i=0;i<32;i++){float f=(float(i)+1.)/32.;float nt=t*f*f,dt=nt-pt;vec3 p=o+d*(pt+dt*.5),sR,ex;pt=nt;float sM,R=length(p);med(R-RG,sR,sM,ex);float mus=dot(p,uS)/R;vec3 ts=trans(R,mus);float es=rs(p,uS,RG)>0.?0.:1.;vec3 ms=texture(tMS,vec2(mus*.5+.5,(R-RG)/(RT-RG))).rgb;vec3 S=(sR*pr+sM*pm)*ts*es+(sR+sM)*ms,st=exp(-ex*dt);L+=T*(S-S*st)/ex;T*=st;}
gl_FragColor=vec4(L*uInt,1.);}`;

/* 供天空背景与雾使用：按方向取天空亮度 */
export const SKYFN = /* glsl */`uniform sampler2D tSky;uniform vec4 uNight;
vec3 skyLut(vec3 d){float az=atan(d.x,d.z)/PI*.5+.5,el=asin(clamp(d.y,-1.,1.))/(PI*.5);return textureLod(tSky,vec2(az,sign(el)*sqrt(abs(el))*.5+.5),0.).rgb+uNight.rgb*(.35+.65*sat(1.-abs(d.y)));}`;

const F = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
export const SUN_E = 22;

export class Sky {
  constructor(gfx, U) {
    this.gfx = gfx; this.U = U; this.mie = { value: 1 };
    this.trans = new THREE.WebGLRenderTarget(256, 64, F); this.ms = new THREE.WebGLRenderTarget(32, 32, F);
    this.view = new THREE.WebGLRenderTarget(512, 192, { ...F, wrapS: THREE.RepeatWrapping });
    this.small = new THREE.WebGLRenderTarget(32, 32, { ...F, type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.mTrans = gfx.pass(TRANS_FS, { uMie: this.mie }); this.mMS = gfx.pass(MS_FS, { uMie: this.mie, tTrans: { value: this.trans.texture } });
    this.mView = gfx.pass(VIEW_FS, { uMie: this.mie, tTrans: { value: this.trans.texture }, tMS: { value: this.ms.texture }, uS: { value: new THREE.Vector3() }, uR: { value: 6363 }, uInt: { value: SUN_E } });
    this.mCopy = gfx.pass(NOISE + `varying vec2 vUv;uniform sampler2D t;void main(){float v=vUv.y*2.-1.;v=sign(v)*sqrt(abs(v));gl_FragColor=textureLod(t,vec2(vUv.x,v*.5+.5),0.);}`, { t: { value: this.view.texture } });
    U.tSky.value = this.view.texture;
    this.sun = new THREE.Vector3(); this.moon = new THREE.Vector3(); this.sh = [...Array(9)].map(() => new THREE.Vector3()); this.buf = new Float32Array(32 * 32 * 4);
    this.lastMie = -1; this.first = true; this.pending = false; this.avgSky = new THREE.Color();
  }
  /* 时刻 → 太阳方向（北纬 30°，秋） */
  setTime(h) {
    const ha = (h - 12.2) * 15 * DEG, lat = 30 * DEG, dec = 2 * DEG;
    const sy = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha), sx = -Math.cos(dec) * Math.sin(ha), sz = Math.sin(lat) * Math.cos(dec) * Math.cos(ha) - Math.cos(lat) * Math.sin(dec);
    this.sun.set(sx, sy, sz).normalize(); this.elev = Math.asin(this.sun.y) / DEG;
    const hm = ha + Math.PI * 0.86; this.moon.set(-Math.sin(hm) * 0.9, Math.cos(hm) * 0.75 + 0.12, 0.45 + 0.2 * Math.cos(hm)).normalize();
  }
  sunTrans(dir, alt) {
    let x = 0, y = 6360 + alt; const mu = dir.y, st = Math.sqrt(Math.max(0, 1 - mu * mu)), b = y * mu, c = y * y - 6460 * 6460, t = -b + Math.sqrt(b * b - c), dt = t / 40, od = [0, 0, 0];
    if (mu < 0 && b * b - (y * y - 6360 * 6360) > 0) return [0, 0, 0];
    for (let i = 0; i < 40; i++) { const s = (i + 0.5) * dt, h = Math.hypot(st * s, y + mu * s) - 6360, dr = Math.exp(-h / 8), dm = Math.exp(-h / 1.2) * this.mie.value, dz = Math.max(0, 1 - Math.abs(h - 25) / 15); od[0] += (5.802e-3 * dr + 4.44e-3 * dm + 0.65e-3 * dz) * dt; od[1] += (13.558e-3 * dr + 4.44e-3 * dm + 1.881e-3 * dz) * dt; od[2] += (33.1e-3 * dr + 4.44e-3 * dm + 0.085e-3 * dz) * dt; }
    return od.map(v => Math.exp(-v));
  }
  update(camY, overcast, snowy) {
    const g = this.gfx, U = this.U, alt = (3280 + camY * 2.4) / 1000, e = this.elev;
    if (this.lastMie !== this.mie.value) { g.draw(this.mTrans, this.trans); g.draw(this.mMS, this.ms); this.lastMie = this.mie.value; }
    this.mView.uniforms.uS.value.copy(this.sun); this.mView.uniforms.uR.value = 6360 + alt; g.draw(this.mView, this.view);
    // 直射光：白天太阳，夜晚月亮
    const day = smooth(-3.2, -0.6, e), T = this.sunTrans(this.sun, alt), oc = 1 - overcast * 0.93;
    const moonUp = clamp(this.moon.y * 4) * (1 - smooth(-9, -3.5, e)); this.night = 1 - smooth(-9, 2, e); this.moonUp = moonUp;
    if (day > 0.001) { U.uSunDir.value.copy(this.sun); U.uSunCol.value.set(T[0], T[1], T[2]).multiplyScalar(SUN_E * day * oc); }
    else { U.uSunDir.value.copy(this.moon); U.uSunCol.value.set(0.52, 0.66, 1).multiplyScalar(0.115 * moonUp * oc); }
    U.uDisk.value.copy(this.sun); U.uDiskCol.value.set(T[0], T[1], T[2]);
    U.uNight.value.set(0.0022, 0.0034, 0.0066, this.night);
    // 环境光：异步回读天空 LUT
    if (this.first) { g.draw(this.mCopy, this.small); g.r.readRenderTargetPixels(this.small, 0, 0, 32, 32, this.buf); this.project(overcast, snowy, 1); this.first = false; }
    else if (!this.pending) { g.draw(this.mCopy, this.small); this.pending = true; g.r.readRenderTargetPixelsAsync(this.small, 0, 0, 32, 32, this.buf).then(() => { this.pending = false; this.project(overcast, snowy, 0.25); }).catch(() => { this.pending = false; }); }
  }
  project(oc, snowy, k) {
    const b = this.buf, o = this._acc || (this._acc = [...Array(9)].map(() => [0, 0, 0])); o.forEach(v => { v[0] = v[1] = v[2] = 0; });
    const U = this.U, S = U.uSunCol.value, sd = U.uSunDir.value; let up = [0, 0, 0], uw = 0; const N = 32;
    const add = (dx, dy, dz, r, g, bl, w) => { const Y = [0.282095, 0.488603 * dy, 0.488603 * dz, 0.488603 * dx, 1.092548 * dx * dy, 1.092548 * dy * dz, 0.315392 * (3 * dz * dz - 1), 1.092548 * dx * dz, 0.546274 * (dx * dx - dy * dy)]; for (let i = 0; i < 9; i++) { o[i][0] += r * Y[i] * w; o[i][1] += g * Y[i] * w; o[i][2] += bl * Y[i] * w; } };
    const nt = U.uNight.value; const samples = [];
    for (let j = 16; j < N; j++) for (let i = 0; i < N; i++) { const v = (j + 0.5) / N * 2 - 1, el = v * Math.PI / 2, az = ((i + 0.5) / N * 2 - 1) * Math.PI, w = Math.cos(el) * (Math.PI / N) * (2 * Math.PI / N), q = (j * N + i) * 4; const c = [b[q] + nt.x * 0.8, b[q + 1] + nt.y * 0.8, b[q + 2] + nt.z * 0.8].map(x => (isFinite(x) ? x : 0)); samples.push([Math.cos(el) * Math.sin(az), v, Math.cos(el) * Math.cos(az), c, w, el]); const s = Math.sin(el); up[0] += c[0] * w * s; up[1] += c[1] * w * s; up[2] += c[2] * w * s; uw += w * s; }
    const grey = (up[0] + up[1] + up[2]) / 3 / Math.PI;
    for (const s of samples) { const g = s[3], m = oc * 0.85, L = grey * (1.0 + 0.8 * Math.sin(s[5])) * 1.25 + SUN_E * 0.028 * oc * smooth(-3, 20, this.elev); add(s[0], Math.sin(s[5]), s[2], lerp(g[0], L * 0.96, m), lerp(g[1], L, m), lerp(g[2], L * 1.06, m), s[4]); }
    // 地面反弹
    const a = lerp(0.13, 0.62, snowy), nl = Math.max(0, sd.y), gr = [0, 1, 2].map(i => (up[i] + [S.x, S.y, S.z][i] * nl * 0.6) / Math.PI * a * [1, 0.97, 0.88][i]);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 16; i++) { const el = -(j + 0.5) / 8 * Math.PI / 2, az = i / 16 * Math.PI * 2; add(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az), gr[0], gr[1], gr[2], Math.cos(el) * (Math.PI / 16) * (Math.PI / 8)); }
    for (let i = 0; i < 9; i++) { const v = U.uSH.value[i]; v.x = lerp(v.x, o[i][0], k); v.y = lerp(v.y, o[i][1], k); v.z = lerp(v.z, o[i][2], k); }
    this.avgSky.setRGB(up[0] / Math.PI, up[1] / Math.PI, up[2] / Math.PI);
  }
}
