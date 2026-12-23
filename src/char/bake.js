/* 登山者建模：有向距离场 → 表面网格（surface nets），法线、遮蔽、蒙皮权重全部由距离场解析得到 */
import { clamp, lerp, smooth, noise3, fbm3, smin } from '../core/math.js';
import { J, BI, ADIR, UP, LO } from './rig.js';
const len = Math.hypot;
const cap = (x, y, z, a, b, r0, r1) => { const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2], t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)); return len(px - bx * t, py - by * t, pz - bz * t) - lerp(r0, r1, t); };
const ell = (x, y, z, c, r) => { const px = x - c[0], py = y - c[1], pz = z - c[2], k0 = len(px / r[0], py / r[1], pz / r[2]), k1 = len(px / (r[0] * r[0]), py / (r[1] * r[1]), pz / (r[2] * r[2])); return k1 < 1e-9 ? -Math.min(...r) : k0 * (k0 - 1) / k1; };
const box = (x, y, z, c, h, r) => { const a = Math.abs(x - c[0]) - h[0] + r, b = Math.abs(y - c[1]) - h[1] + r, d = Math.abs(z - c[2]) - h[2] + r; return len(Math.max(a, 0), Math.max(b, 0), Math.max(d, 0)) + Math.min(Math.max(a, b, d), 0) - r; };
const torus = (x, y, z, c, R, r, sx = 1, sz = 1) => { const q = len((x - c[0]) / sx, (z - c[2]) / sz) - R; return len(q * Math.min(sx, sz), y - c[1]) - r; };
const chain = (x, y, z, P, r) => { let d = 9; for (let i = 1; i < P.length; i++) d = Math.min(d, cap(x, y, z, P[i - 1], P[i], r, r)); return d; };
/* 材质：[r,g,b(线性), 粗糙度, 类型] 类型 0 尼龙 1 粗布 2 皮/橡胶 3 皮肤 4 硬壳 5 镜片 6 金属 7 泡沫 */
export const MATS = {
  jacket: [0.56, 0.115, 0.018, 0.52, 0], seam: [0.30, 0.05, 0.01, 0.6, 0], pants: [0.032, 0.036, 0.045, 0.72, 1], knee: [0.014, 0.015, 0.018, 0.75, 1], glove: [0.028, 0.027, 0.028, 0.66, 2], palm: [0.20, 0.115, 0.05, 0.7, 2], cuff: [0.045, 0.048, 0.055, 0.7, 1],
  boot: [0.17, 0.085, 0.036, 0.55, 2], sole: [0.012, 0.012, 0.012, 0.85, 2], sock: [0.35, 0.06, 0.035, 0.9, 1], lace: [0.42, 0.08, 0.03, 0.8, 1], skin: [0.46, 0.255, 0.17, 0.52, 3], buff: [0.05, 0.13, 0.17, 0.85, 1], helmet: [0.66, 0.67, 0.66, 0.28, 4], hstripe: [0.52, 0.10, 0.02, 0.3, 4], hdark: [0.015, 0.016, 0.018, 0.5, 4], lens: [0.012, 0.010, 0.012, 0.05, 5], frame: [0.02, 0.02, 0.022, 0.35, 4],
  pack: [0.082, 0.112, 0.062, 0.82, 1], packd: [0.05, 0.068, 0.04, 0.82, 1], strap: [0.115, 0.062, 0.03, 0.62, 2], buckle: [0.35, 0.33, 0.30, 0.35, 6], pad: [0.05, 0.16, 0.24, 0.92, 7], rope: [0.05, 0.22, 0.30, 0.75, 1], harness: [0.02, 0.022, 0.026, 0.7, 1], hloop: [0.45, 0.10, 0.02, 0.7, 1], metal: [0.55, 0.56, 0.58, 0.28, 6], metalb: [0.05, 0.16, 0.42, 0.3, 6], chalk: [0.10, 0.16, 0.20, 0.85, 1],
};
export const MAT_KEYS = Object.keys(MATS); const M = Object.fromEntries(MAT_KEYS.map((k, i) => [k, i]));
let mat = 0; // 最近一次求值的材质
const pick = (d, m, d2, m2) => { if (d2 < d) { mat = m2; return d2; } return d; };

/* 绗缝：沿轴向的格子鼓包 */
const quilt = (t, per, d) => { const f = Math.abs(((t / per) % 1 + 1) % 1 - 0.5) * 2; const g = 1 - f * f * f * f; return [d * (g - 0.75), f]; };
function jacket(x, y, z) {
  const ax = Math.abs(x), S = ax; const wr = fbm3(x * 9, y * 9, z * 9, 3);
  let t = ell(x, y, z, [0, 1.29, -0.012], [0.182, 0.215, 0.128]); t = smin(t, ell(x, y, z, [0, 1.07, 0.004], [0.166, 0.2, 0.126]), 0.09); t = smin(t, ell(S, y, z, [0.088, 1.385, -0.018], [0.105, 0.075, 0.092]), 0.05); t = smin(t, cap(x, y, z, [0, 0.955, 0], [0, 1.0, 0], 0.158, 0.156) + Math.abs(z) * 0.18 - 0.012, 0.06);
  const A = J.L.arm, E = J.L.fore, W = J.L.hand; const px = S - A[0], py = y - A[1], tA = px * ADIR[0] + py * ADIR[1];
  let ar = cap(S, y, z, A, E, 0.071, 0.057); ar = smin(ar, cap(S, y, z, E, [lerp(E[0], W[0], 0.93), lerp(E[1], W[1], 0.93), W[2]], 0.058, 0.044), 0.02);
  const [q1, f1] = quilt(y - 0.02 + wr * 0.006, 0.066, 0.013), [q2, f2] = quilt(tA - 0.02 + wr * 0.006, 0.068, 0.011); const wA = smooth(-0.02, 0.05, tA) * smooth(-0.02, 0.03, t - ar);
  const el = Math.exp(-Math.pow((tA - UP) / 0.05, 2)); ar += Math.sin(tA * 150 + noise3(x * 20, y * 20, z * 20) * 2.5) * 0.0035 * el;
  let d = smin(t, ar, 0.045); d -= lerp(q1, q2, wA) + wr * 0.006 + noise3(x * 30, y * 30, z * 30) * 0.0012; const f = lerp(f1, f2, wA); mat = f > 0.93 ? M.seam : M.jacket;
  // 前襟拉链、领子、垂在背后的兜帽
  if (z > 0 && ax < 0.012 && y < 1.5) { d += 0.004 * (1 - ax / 0.012); if (ax < 0.005) mat = M.hdark; }
  const col = Math.max(Math.abs(len(x / 0.078, (z + 0.004) / 0.082) - 1) * 0.078 - 0.013, Math.abs(y - 1.487 + z * 0.12) - 0.038); if (col < d) mat = M.jacket; d = smin(d, col, 0.022);
  const hood = Math.max(ell(x, y, z, [0, 1.452, -0.088], [0.112, 0.062, 0.062]), -ell(x, y, z, [0, 1.50, -0.05], [0.072, 0.055, 0.052])); d = smin(d, hood - wr * 0.006, 0.02);
  const hem = Math.max(Math.abs(d + 0.004) - 0.006, Math.abs(y - 0.905) - 0.014); d = Math.max(d, 0.895 - y); if (hem < d) { d = hem; } if (y < 0.918) mat = M.seam;
  // 袖口外不要
  return d;
}
function pants(x, y, z) {
  const S = Math.abs(x), L = J.L, n = fbm3(x * 8, y * 6, z * 8, 3); let d = ell(x, y, z, [0, 0.935, -0.006], [0.152, 0.105, 0.112]); d = smin(d, ell(S, y, z, [0.07, 0.885, -0.045], [0.088, 0.1, 0.082]), 0.05);
  const K = L.shin, A = L.foot; let l = cap(S, y, z, [0.088, 0.89, 0], K, 0.09, 0.066); l = smin(l, cap(S, y, z, K, [A[0], 0.17, A[2]], 0.067, 0.058), 0.03); l = smin(l, ell(S, y, z, [0.1, 0.36, -0.025], [0.058, 0.13, 0.062]), 0.04); d = smin(d, l, 0.055);
  const kn = Math.exp(-Math.pow((y - 0.5) / 0.06, 2)), an = Math.exp(-Math.pow((y - 0.2) / 0.05, 2)), cr = Math.exp(-Math.pow((y - 0.86) / 0.05, 2));
  d -= n * 0.010 + Math.sin(y * 135 + n * 9 + z * 25) * 0.0035 * kn * (z < 0.02 ? 1 : 0.4) + Math.sin(y * 170 + n * 10) * 0.004 * an + Math.sin(y * 110 + S * 60 + n * 6) * 0.0028 * cr; mat = M.pants;
  if (Math.abs(y - 0.505) < 0.085 && z > 0.02) { mat = M.knee; d -= 0.0025; } const pk = box(S, y, z, [0.178, 0.7, 0.005], [0.016, 0.085, 0.062], 0.012); if (pk < d + 0.004) mat = M.knee; d = smin(d, pk, 0.008); return Math.max(d, 0.135 - y);
}
function boots(x, y, z) {
  const S = Math.abs(x), c = 0.106; let d = cap(S, y, z, [c, 0.21, -0.02], [c, 0.1, -0.018], 0.056, 0.056); d = smin(d, ell(S, y, z, [c + 0.002, 0.066, 0.075], [0.047, 0.05, 0.105]), 0.045); d = smin(d, ell(S, y, z, [c, 0.07, -0.045], [0.044, 0.062, 0.052]), 0.03); d = Math.max(d, 0.024 - y); d -= fbm3(x * 14, y * 14, z * 14, 2) * 0.003; mat = M.boot; if (y < 0.062) { d -= 0.0035; mat = M.sole; } if (y > 0.185) { mat = M.cuff; d -= 0.004 + 0.003 * Math.sin(y * 210); }
  const sl = Math.max(len(Math.max(0, Math.abs(S - c) - 0.022), Math.max(0, Math.abs(z - 0.045) - 0.112)) - 0.03, Math.abs(y - 0.014) - 0.016); let tread = Math.abs(((z / 0.027) % 1 + 1) % 1 - 0.5); const s2 = y < 0.012 ? sl + (tread < 0.17 ? 0.006 : 0) : sl; if (s2 < d) mat = M.sole; d = smin(d, s2, 0.004);
  if (z > -0.01 && y > 0.075 && y < 0.18) { const v = ((y / 0.021) % 1 + 1) % 1 - 0.5, sl2 = Math.abs(S - c) - 0.024; const la = Math.max(Math.abs(d) - 0.004, len(v * 0.021, 0) - 0.0035, sl2); if (la < d) { d = la; mat = M.lace; } } return d;
}
function gloves(x, y, z) {
  const S = Math.abs(x), W = J.L.hand; const u = (S - W[0]) * ADIR[0] + (y - W[1]) * ADIR[1], v = -(S - W[0]) * ADIR[1] + (y - W[1]) * ADIR[0], w = z - W[2]; // u 沿手臂，v 手背方向，w 拇指侧
  let d = box(u, v, w, [0.05, 0, 0.002], [0.05, 0.021, 0.043], 0.018); d = smin(d, cap(u, v, w, [-0.035, 0, 0], [0.02, 0, 0], 0.037, 0.032), 0.02); mat = M.glove; if (v < -0.012) mat = M.palm;
  for (let i = 0; i < 4; i++) { const w0 = 0.034 - i * 0.0225, L = [0.95, 1.06, 1, 0.82][i]; const a = [0.092, 0.002, w0], b = [0.092 + 0.040 * L, -0.008, w0 * 1.02], c = [0.092 + 0.056 * L, -0.034 * L, w0 * 1.0], e = [0.092 + 0.044 * L, -0.056 * L, w0 * 0.98]; let f = cap(u, v, w, a, b, 0.0128, 0.0122); f = Math.min(f, cap(u, v, w, b, c, 0.0122, 0.0115)); f = Math.min(f, cap(u, v, w, c, e, 0.0115, 0.0102)); if (f < d) mat = v < -0.03 ? M.palm : M.glove; d = smin(d, f, 0.007); }
  let t = cap(u, v, w, [0.018, -0.008, 0.036], [0.058, -0.02, 0.066], 0.0165, 0.0135); t = Math.min(t, cap(u, v, w, [0.058, -0.02, 0.066], [0.088, -0.034, 0.062], 0.0135, 0.011)); d = smin(d, t, 0.012); const cf = Math.max(Math.abs(len(v, w) - 0.043) - 0.006, Math.abs(u + 0.03) - 0.026); if (cf < d) mat = M.cuff; d = smin(d, cf, 0.006); return d - noise3(x * 40, y * 40, z * 40) * 0.0012;
}
function head(x, y, z) {
  const S = Math.abs(x); let d = ell(x, y, z, [0, 1.655, 0.012], [0.074, 0.104, 0.092]); d = smin(d, ell(x, y, z, [0, 1.598, 0.036], [0.054, 0.055, 0.062]), 0.03); d = smin(d, cap(x, y, z, [0, 1.655, 0.1], [0, 1.632, 0.118], 0.010, 0.0145), 0.016); d = smin(d, ell(S, y, z, [0.04, 1.63, 0.072], [0.026, 0.022, 0.024]), 0.02); d = smin(d, ell(S, y, z, [0.0765, 1.65, 0.0], [0.01, 0.028, 0.018]), 0.006); mat = M.skin;
  // 面巾（可拉到鼻梁）
  let b = cap(x, y, z, [0, 1.47, -0.006], [0, 1.585, 0.018], 0.072, 0.074) ; b = smin(b, ell(x, y, z, [0, 1.6, 0.042], [0.064, 0.05, 0.074]), 0.03); b = smin(b, cap(x, y, z, [0, 1.64, 0.092], [0, 1.62, 0.108], 0.018, 0.022), 0.02); b = Math.max(b, y - 1.640 - z * 0.10); b -= Math.sin(y * 190 + noise3(x * 14, y * 9, z * 14) * 5) * 0.0028 + noise3(x * 22, y * 22, z * 22) * 0.002; d = pick(d, 0, b, M.buff);
  // 冰川镜
  const gl = Math.max(Math.abs(ell(x, y, z, [0, 1.665, 0.012], [0.082, 0.11, 0.104])) - 0.004, Math.abs(y - 1.668) - 0.024 + 0.010 * Math.abs(S - 0.034) / 0.034, 0.055 - z, S < 0.007 ? Math.abs(y - 1.678) - 0.006 : -1); if (gl < d) mat = Math.abs(y - 1.668) > 0.0175 - 0.010 * Math.abs(S - 0.034) / 0.034 || S < 0.009 ? M.frame : M.lens; d = Math.min(d, gl); const tm = cap(S, y, z, [0.079, 1.675, 0.055], [0.081, 1.672, -0.03], 0.004, 0.004); d = pick(d, 0, tm, M.frame);
  // 头盔
  const hc = [0, 1.70, -0.004]; let h = ell(x, y, z, hc, [0.106, 0.094, 0.132]); const rib = Math.abs(((x / 0.046) % 1 + 1) % 1 - 0.5); h -= 0.0045 * smooth(0.12, 0.34, rib) * smooth(1.71, 1.75, y); const cut = 1.690 + smooth(0.02, 0.1, z) * 0.012 - smooth(0.0, -0.1, z) * 0.028; let sh = Math.max(h, -(h + 0.017), cut - y); const vent = Math.max(Math.abs(((x / 0.046) % 1 + 1) % 1 - 0.5) * 0.046 - 0.0085, Math.abs(z + 0.02) - 0.055, 1.755 - y); sh = Math.max(sh, -vent); const inner = Math.max(h + 0.012, cut + 0.006 - y); const brim = Math.max(Math.abs(h + 0.002) - 0.010, Math.abs(y - cut - 0.004) - 0.006); const he = Math.min(sh, brim); if (he < d) mat = he === brim ? M.hdark : Math.abs(x) < 0.013 && z > -0.2 && y > 1.72 ? M.hstripe : M.helmet; d = Math.min(d, he); d = pick(d, 0, inner, M.hdark);
  const st = chain(S, y, z, [[0.084, 1.69, 0.03], [0.074, 1.625, 0.03], [0.03, 1.558, 0.05]], 0.0042); d = pick(d, 0, st, M.strap); const lampB = box(x, y, z, [0, 1.735, 0.132], [0.021, 0.015, 0.012], 0.006); d = pick(d, 0, lampB, M.hdark); const ln = len(x, y - 1.735, z - 0.143) - 0.0095; d = pick(d, 0, ln, M.metal); const bd = Math.max(Math.abs(h) - 0.005, Math.abs(y - 1.728) - 0.010); d = pick(d, 0, bd, M.hdark); return d;
}
function pack(x, y, z) {
  const S = Math.abs(x), n = fbm3(x * 7, y * 7, z * 7, 3); let d = box(x, y, z, [0, 1.20, -0.222], [0.142 - (y - 1.2) * 0.05, 0.235, 0.088], 0.055) - n * 0.010 - Math.sin(y * 34 + n * 4) * 0.0025; mat = M.pack; if (y < 1.03) mat = M.packd;
  const lid = box(x, y, z, [0, 1.462, -0.215], [0.146, 0.046, 0.102], 0.036) - n * 0.008; if (lid < d) mat = M.packd; d = smin(d, lid, 0.010); const fp = box(x, y, z, [0, 1.17, -0.313], [0.098, 0.115, 0.026], 0.022) - n * 0.006; if (fp < d) mat = M.packd; d = smin(d, fp, 0.008); const sp = box(S, y, z, [0.156, 1.1, -0.215], [0.026, 0.092, 0.056], 0.022) - n * 0.006; if (sp < d) mat = M.packd; d = smin(d, sp, 0.008);
  // 皮带扣带
  for (const sx of [0.062]) { const st = Math.max(Math.abs(d) - 0.0045, Math.abs(S - sx) - 0.011, -0.2 - z > 0 ? -1 : 0.01, y - 1.5); if (st < d) { d = st; mat = M.strap; } const b = box(S, y, z, [sx, 1.39, -0.318], [0.016, 0.011, 0.006], 0.003); d = pick(d, 0, b, M.buckle); }
  // 防潮垫
  const py = y - 0.935, pz = z + 0.232, pr = len(py, pz), an = Math.atan2(py, pz); let pd = Math.max(pr - 0.066 - 0.003 * Math.sin(an * 3 + 1), S - 0.215); const sp2 = Math.abs((((pr / 0.0125) - an / 6.283) % 1 + 1) % 1 - 0.5); if (S > 0.208) pd += sp2 < 0.13 ? 0.006 : 0; d = pick(d, 0, pd, M.pad); const pb = Math.max(Math.abs(pr - 0.068) - 0.004, Math.abs(S - 0.12) - 0.012); d = pick(d, 0, pb, M.strap);
  // 绳圈挂在顶上
  for (let i = 0; i < 5; i++) { const cy = 1.528 + (i % 2) * 0.013, R = 0.088 + i * 0.006; const q = len(len(x, (z + 0.205) * 1.15) - R, y - cy - Math.sin(Math.atan2(z + 0.205, x) * (2 + i) + i) * 0.005) - 0.0062; d = pick(d, 0, q, M.rope); } 
  // 肩带、腰带
  const s1 = chain(S, y, z, [[0.082, 1.41, -0.14], [0.088, 1.478, -0.07], [0.092, 1.47, 0.03], [0.098, 1.40, 0.098], [0.108, 1.30, 0.128], [0.128, 1.20, 0.112], [0.152, 1.13, 0.03], [0.142, 1.1, -0.12]], 0.0); { const m0 = mat, jd = jacket(x, y, z); mat = m0; const sd = Math.max(s1 - 0.026, Math.min(Math.abs(jd - 0.006) - 0.0085, s1 - 0.011)); if (sd < d) { mat = M.strap; d = sd; } } const ch = Math.max(len(Math.max(0, S - 0.095), y - 1.335, (z - 0.128 + S * S * 1.2)) - 0.0065, 0); d = pick(d, 0, ch, M.strap); const cb = box(x, y, z, [0, 1.335, 0.134], [0.017, 0.011, 0.006], 0.003); d = pick(d, 0, cb, M.buckle); return d;
}
function harness(x, y, z) {
  const S = Math.abs(x); let d = 9; const b = Math.max(Math.abs(len(x / 0.176, (z + 0.002) / 0.136) - 1) * 0.145 - 0.007, Math.abs(y - 0.955) - 0.021); mat = M.harness; d = b; const lp = J.L; const q = [S - 0.093, y - 0.80 - (S - 0.093) * 0.5, z + 0.003]; const ll = Math.max(Math.abs(len(q[0] / 0.098, q[2] / 0.098) - 1) * 0.095 - 0.006, Math.abs(q[1]) - 0.017); d = pick(d, 0, ll, M.harness); const bl = cap(x, y, z, [0, 0.955, 0.142], [0, 0.862, 0.112], 0.0085, 0.0085); d = pick(d, 0, bl, M.hloop);
  // 装备环与快挂
  const gear = (gx, gz, m1, m2) => { const c1 = Math.abs(len((x - gx) / 0.0125, (y - 0.905) / 0.026) - 1) * 0.0125; const k = len(c1, z - gz) - 0.0036; d = pick(d, 0, k, m1); d = pick(d, 0, box(x, y, z, [gx, 0.855, gz], [0.0075, 0.032, 0.003], 0.003), m2); const c2 = Math.abs(len((x - gx) / 0.0125, (y - 0.80) / 0.026) - 1) * 0.0125; d = pick(d, 0, len(c2, z - gz) - 0.0036, m1); };
  gear(0.182, 0.035, M.metal, M.hloop); gear(0.188, 0.0, M.metalb, M.rope); gear(0.184, -0.035, M.metal, M.hloop); gear(-0.182, 0.035, M.metalb, M.rope); gear(-0.188, 0.0, M.metal, M.hloop);
  const cb = Math.max(cap(x, y, z, [0.085, 0.93, -0.17], [0.085, 0.83, -0.178], 0.048, 0.044), y - 0.93); d = pick(d, 0, cb, M.chalk); const rim = len(len(x - 0.085, z + 0.17) - 0.047, y - 0.928) - 0.0085; d = pick(d, 0, rim, M.seam); return d;
}
const PARTS = [
  { n: 'jacket', f: jacket, h: 0.0088, b: [[-0.72, 0.87, -0.18], [0.72, 1.57, 0.16]] }, { n: 'pants', f: pants, h: 0.0095, b: [[-0.23, 0.12, -0.16], [0.23, 1.06, 0.15]] }, { n: 'boots', f: boots, h: 0.0058, b: [[-0.18, -0.01, -0.13], [0.18, 0.225, 0.21]] },
  { n: 'gloveL', f: gloves, h: 0.0043, b: [[0.56, 0.93, -0.09], [0.82, 1.2, 0.09]] }, { n: 'gloveR', f: gloves, h: 0.0043, b: [[-0.82, 0.93, -0.09], [-0.56, 1.2, 0.09]] }, { n: 'head', f: head, h: 0.0048, b: [[-0.13, 1.46, -0.16], [0.13, 1.82, 0.18]] },
  { n: 'pack', f: pack, h: 0.0068, b: [[-0.24, 0.85, -0.37], [0.24, 1.57, 0.17]] }, { n: 'harness', f: harness, h: 0.0042, b: [[-0.22, 0.75, -0.25], [0.22, 1.0, 0.17]] }];

/* 蒙皮：按骨链投影在关节处平滑过渡 */
function weights(part, x, y, z, out) {
  const s = x >= 0 ? 'L' : 'R', S = Math.abs(x), W = {}; const L = J.L; const tor = () => { const a = smooth(0.99, 1.12, y), b = smooth(1.13, 1.30, y), c = smooth(1.445, 1.51, y) * (part === 'jacket' ? 0.6 : 1); return { hips: 1 - a, spine: a * (1 - b), chest: b * (1 - c), neck: c }; };
  if (part === 'pack') { const b = smooth(0.95, 1.2, y); W.spine = (1 - b) * 0.5; W.chest = 1 - W.spine; } else if (part === 'harness') { const leg = y < 0.86 && S > 0.015 ? smooth(0.86, 0.80, y) * 0.75 : 0; W.hips = 1 - leg; W['thigh' + s] = leg; } else if (part === 'head') { const t = smooth(1.49, 1.575, y); W.neck = (1 - t); W.head = t; } else if (part.startsWith('glove')) { const u = (S - L.hand[0]) * ADIR[0] + (y - L.hand[1]) * ADIR[1], t = smooth(-0.045, 0.012, u); W['hand' + s] = t; W['fore' + s] = 1 - t; }
  else if (part === 'boots') { const t = smooth(0.15, 0.085, y), q = smooth(0.075, 0.125, z) * t; W['shin' + s] = 1 - t; W['foot' + s] = t - q; W['toe' + s] = q; } else if (part === 'pants') { const h = smooth(0.965, 0.82, y) * smooth(-0.005, 0.03, S), k = smooth(0.555, 0.455, y); W.hips = 1 - h; W['thigh' + s] = h * (1 - k); W['shin' + s] = h * k; }
  else { const t = (S - L.arm[0]) * ADIR[0] + (y - L.arm[1]) * ADIR[1], perp = Math.abs(-(S - L.arm[0]) * ADIR[1] + (y - L.arm[1]) * ADIR[0]); const a = smooth(-0.05, 0.075, t) * smooth(0.2, 0.11, perp), e = smooth(UP - 0.05, UP + 0.05, t), cl = smooth(0.05, 0.17, S) * smooth(1.27, 1.40, y) * (1 - a) * 0.6; const T = tor(); for (const k in T) W[k] = T[k] * (1 - a) * (1 - cl); W['clav' + s] = cl; W['arm' + s] = a * (1 - e); W['fore' + s] = a * e; }
  const l = Object.entries(W).filter(e => e[1] > 0.002).sort((a, b) => b[1] - a[1]).slice(0, 4); const sum = l.reduce((q, e) => q + e[1], 0); for (let i = 0; i < 4; i++) { out[i] = l[i] ? BI[l[i][0]] : 0; out[i + 4] = l[i] ? l[i][1] / sum : 0; }
}

function mesh(part, P) {
  const { f, h, b } = part, nx = Math.ceil((b[1][0] - b[0][0]) / h) + 1, ny = Math.ceil((b[1][1] - b[0][1]) / h) + 1, nz = Math.ceil((b[1][2] - b[0][2]) / h) + 1, D = new Float32Array(nx * ny * nz).fill(1), C = 5, cr = h * C * 0.95;
  for (let k = 0; k < nz; k += C) for (let j = 0; j < ny; j += C) for (let i = 0; i < nx; i += C) { const d = f(b[0][0] + (i + C / 2 - 0.5) * h, b[0][1] + (j + C / 2 - 0.5) * h, b[0][2] + (k + C / 2 - 0.5) * h); if (Math.abs(d) > cr + 0.012) { if (d < 0) for (let c = k; c < Math.min(nz, k + C); c++) for (let q = j; q < Math.min(ny, j + C); q++) D.fill(-1, (c * ny + q) * nx + i, (c * ny + q) * nx + Math.min(nx, i + C)); continue; } for (let c = k; c < Math.min(nz, k + C); c++) for (let q = j; q < Math.min(ny, j + C); q++) for (let p = i; p < Math.min(nx, i + C); p++) D[(c * ny + q) * nx + p] = f(b[0][0] + p * h, b[0][1] + q * h, b[0][2] + c * h); }
  const vi = new Int32Array(nx * ny * nz).fill(-1), sx = nx, sy = nx * ny; const E = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]]; const g = new Float32Array(8), base = P.pos.length / 3; const w8 = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const q = k * sy + j * sx + i; let m = 0; for (let c = 0; c < 8; c++) { const v = D[q + (c & 1) + ((c >> 1) & 1) * sx + (c >> 2) * sy]; g[c] = v; if (v < 0) m |= 1 << c; } if (m === 0 || m === 255) continue; let x = 0, y = 0, z = 0, n = 0; for (const [a, c] of E) { if (((m >> a) & 1) === ((m >> c) & 1)) continue; const t = g[a] / (g[a] - g[c]); x += (a & 1) + ((c & 1) - (a & 1)) * t; y += ((a >> 1) & 1) + (((c >> 1) & 1) - ((a >> 1) & 1)) * t; z += (a >> 2) + ((c >> 2) - (a >> 2)) * t; n++; }
    let X = b[0][0] + (i + x / n) * h, Y = b[0][1] + (j + y / n) * h, Z = b[0][2] + (k + z / n) * h; const e = h * 0.35, G = () => { const gx = f(X + e, Y, Z) - f(X - e, Y, Z), gy = f(X, Y + e, Z) - f(X, Y - e, Z), gz = f(X, Y, Z + e) - f(X, Y, Z - e), l = len(gx, gy, gz) || 1; return [gx / l, gy / l, gz / l]; }; let N = G(); const d0 = clamp(f(X, Y, Z), -h, h); X -= N[0] * d0 * 0.9; Y -= N[1] * d0 * 0.9; Z -= N[2] * d0 * 0.9; N = G(); f(X - N[0] * 0.0004, Y - N[1] * 0.0004, Z - N[2] * 0.0004); const mt = mat;
    vi[q] = P.pos.length / 3; P.pos.push(X, Y, Z); P.nrm.push(...N); P.mat.push(mt); weights(part.n, X, Y, Z, w8); P.bi.push(w8[0], w8[1], w8[2], w8[3]); P.bw.push(w8[4], w8[5], w8[6], w8[7]); }
  const quad = (a, b2, c, d, fl) => { if (a < 0 || b2 < 0 || c < 0 || d < 0) return; if (fl) P.idx.push(a, b2, c, a, c, d); else P.idx.push(a, c, b2, a, d, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const q = k * sy + j * sx + i, s = D[q] < 0; if (s !== D[q + 1] < 0) quad(vi[q - sx - sy], vi[q - sy], vi[q], vi[q - sx], s); if (s !== D[q + sx] < 0) quad(vi[q - 1 - sy], vi[q - 1], vi[q], vi[q - sy], s); if (s !== D[q + sy] < 0) quad(vi[q - 1 - sx], vi[q - sx], vi[q], vi[q - 1], s); }
  part.r = [base, P.pos.length / 3];
}
export function bakeClimber() {
  const P = { pos: [], nrm: [], mat: [], bi: [], bw: [], idx: [] }; const ranges = {}; for (const p of PARTS) { const i0 = P.idx.length; mesh(p, P); ranges[p.n] = [i0, P.idx.length - i0]; }
  const n = P.pos.length / 3, ao = new Uint8Array(n); const inb = (p, x, y, z, m) => x > p.b[0][0] - m && x < p.b[1][0] + m && y > p.b[0][1] - m && y < p.b[1][1] + m && z > p.b[0][2] - m && z < p.b[1][2] + m;
  for (let i = 0; i < n; i++) { let o = 0; const x = P.pos[i * 3], y = P.pos[i * 3 + 1], z = P.pos[i * 3 + 2], a = P.nrm[i * 3], b = P.nrm[i * 3 + 1], c = P.nrm[i * 3 + 2]; for (const [t, w] of [[0.012, 0.5], [0.035, 0.5], [0.085, 0.6]]) { let d = t; const X = x + a * t, Y = y + b * t, Z = z + c * t; for (const p of PARTS) if (inb(p, X, Y, Z, 0.02)) d = Math.min(d, p.f(X, Y, Z)); o += clamp(1 - d / t) * w; } ao[i] = 255 * clamp(1 - o * 0.72, 0.12, 1); }
  const q = new Int16Array(n * 3), nr = new Int8Array(n * 4), bw = new Uint8Array(n * 4), bi = new Uint8Array(P.bi), am = new Uint8Array(n * 2); for (let i = 0; i < n * 3; i++) q[i] = Math.round(P.pos[i] * 16000); for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) nr[i * 4 + k] = Math.round(P.nrm[i * 3 + k] * 127); let s = 0; for (let k = 1; k < 4; k++) { bw[i * 4 + k] = Math.round(P.bw[i * 4 + k] * 255); s += bw[i * 4 + k]; } bw[i * 4] = 255 - s; am[i * 2] = ao[i]; am[i * 2 + 1] = P.mat[i]; }
  return { pos: q, nrm: nr, bi, bw, am, idx: new Uint32Array(P.idx), ranges, n };
}
