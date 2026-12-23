/* 地形生成：山脊骨架 → 噪声 → 水力/热力侵蚀 → 场地与步道雕刻 */
import { clamp, lerp, smooth, smax, noise2, fbm2, ridged2, voronoi2, mulberry, MinHeap, wrapAngle, TAU } from '../core/math.js';
import { MAP, HALF, HN, TEXEL, FAR, FN, DETAIL_N, LAKE, SUMMIT, RIDGES, PROFILE, WALLS, CAMPS, LEGS } from './layout.js';

const prog = (p, t) => postMessage({ type: 'progress', p, t });

/* ---------- 远景：连绵雪山 ---------- */
function farHeight(x, z) {
  const wx = x + 900 * fbm2(x * 0.00022 + 3, z * 0.00022, 3), wz = z + 900 * fbm2(x * 0.00022, z * 0.00022 + 9, 3);
  const r = ridged2(wx * 0.00026 + 1.7, wz * 0.00026 + 0.6, 7, 1.9);
  const big = 0.5 + 0.5 * fbm2(x * 0.00009 + 5, z * 0.00009 + 2, 3);
  const d = Math.hypot(x, z);
  let amp = lerp(200, 1550, smooth(2600, 13000, d)) * (0.55 + 0.9 * big);
  // 南面山谷与湖泊下游保持开阔，形成纵深
  const valley = Math.exp(-Math.pow((x + 250 + 600 * Math.sin(z * 0.0004)) / 1500, 2)) * smooth(600, 2400, z);
  amp *= 1 - 0.82 * valley * (1 - smooth(14000, 22000, z));
  return -14 + amp * Math.pow(r, 1.45) * 1.25 + fbm2(x * 0.002, z * 0.002, 4) * 26;
}

/* ---------- 近景基础形体 ---------- */
function profile(z) { for (let i = 1; i < PROFILE.length; i++) if (z > PROFILE[i][0]) { const a = PROFILE[i - 1], b = PROFILE[i], t = clamp((a[0] - z) / (a[0] - b[0])); return lerp(a[1], b[1], t); } return PROFILE[PROFILE.length - 1][1]; }
const SEG = []; for (const r of RIDGES) for (let i = 1; i < r.length; i++) SEG.push([...r[i - 1], ...r[i]]);
function ridgeField(x, z) {
  let h = -1e3;
  for (const s of SEG) {
    const dx = s[3] - s[0], dz = s[4] - s[1], t = clamp(((x - s[0]) * dx + (z - s[1]) * dz) / (dx * dx + dz * dz));
    const d = Math.hypot(x - s[0] - dx * t, z - s[1] - dz * t), y = lerp(s[2], s[5], t);
    const drop = 230 * (1 - Math.exp(-d / 165)) + d * 0.52;
    h = smax(h, y - drop, 60);
  }
  return h;
}
function baseHeight(x, z) {
  const w1 = fbm2(x * 0.0022 + 1, z * 0.0022 + 7, 4), w2 = fbm2(x * 0.0022 + 11, z * 0.0022 - 3, 4);
  const near = smooth(0, 500, Math.abs(x) + Math.max(0, z - 900) * 0.4);
  const wx = x + w1 * lerp(38, 95, near), wz = z + w2 * lerp(38, 95, near);
  let h = ridgeField(wx, wz);
  // 中央盆地/台阶
  const half = lerp(330, 560, smooth(300, 1200, z)) * lerp(1, 0.55, smooth(-700, -1250, z));
  const cx = lerp(20, 150, smooth(-300, -1300, z));
  const c = profile(wz) - Math.pow(Math.max(0, Math.abs(wx - cx) - half * 0.45) / half, 2) * 210;
  h = smax(h, c, 46);
  h = smax(h, -16 + fbm2(x * 0.004, z * 0.004, 3) * 14 + smooth(300, 1400, Math.abs(x)) * 60, 40);
  const calm = Math.exp(-Math.pow(x / 330, 2)) * smooth(-260, 60, z), amp = smooth(-10, 160, h) * lerp(0.4, 1, near) * (1 - 0.72 * calm);
  h += (ridged2(wx * 0.0042 + 2, wz * 0.0042 + 5, 5, 1.6) - 0.45) * 95 * amp;
  h += fbm2(x * 0.013, z * 0.013, 4) * 13 * lerp(0.35, 1, amp) * (1 - 0.5 * calm);
  const edge = smooth(HALF * 0.66, HALF * 0.985, Math.max(Math.abs(x), Math.abs(z)));
  return edge > 0 ? lerp(h, farHeight(x, z), edge) : h;
}

/* ---------- 水力侵蚀（液滴） ---------- */
function erode(H, N, cell, drops, seed, P, mask) {
  const rnd = mulberry(seed), flow = new Float32Array(N * N);
  const R = P.radius, bx = [], bw = []; let ws = 0;
  for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const d = Math.hypot(i, j); if (d < R + 0.01) { const w = R + 0.5 - d; bx.push(j * N + i); bw.push(w); ws += w; } }
  for (let i = 0; i < bw.length; i++) bw[i] /= ws;
  const lo = R + 2, hi = N - R - 3;
  for (let n = 0; n < drops; n++) {
    let x = lo + rnd() * (hi - lo), y = lo + rnd() * (hi - lo), dx = 0, dy = 0, v = 1, w = 1, sed = 0;
    if (mask && rnd() > mask(x, y)) continue;
    for (let s = 0; s < P.steps; s++) {
      const ix = x | 0, iy = y | 0, u = x - ix, t = y - iy, k = iy * N + ix;
      const a = H[k], b = H[k + 1], c = H[k + N], d = H[k + N + 1];
      const gx = (b - a) * (1 - t) + (d - c) * t, gy = (c - a) * (1 - u) + (d - b) * u, h = a * (1 - u) * (1 - t) + b * u * (1 - t) + c * (1 - u) * t + d * u * t;
      dx = dx * P.inertia - gx * (1 - P.inertia); dy = dy * P.inertia - gy * (1 - P.inertia);
      const l = Math.hypot(dx, dy); if (l < 1e-6) break; dx /= l; dy /= l;
      const nx = x + dx, ny = y + dy; if (nx < lo || ny < lo || nx > hi || ny > hi) break;
      const jx = nx | 0, jy = ny | 0, p = nx - jx, q = ny - jy, m = jy * N + jx;
      const h2 = H[m] * (1 - p) * (1 - q) + H[m + 1] * p * (1 - q) + H[m + N] * (1 - p) * q + H[m + N + 1] * p * q;
      const dh = (h2 - h) / cell;
      flow[k] += w;
      const cap = Math.max(-dh, 0.01) * v * w * P.cap;
      if (sed > cap || dh > 0) {
        const dep = dh > 0 ? Math.min(dh, sed) : (sed - cap) * P.dep; sed -= dep; const D = dep * cell;
        H[k] += D * (1 - u) * (1 - t); H[k + 1] += D * u * (1 - t); H[k + N] += D * (1 - u) * t; H[k + N + 1] += D * u * t;
      } else {
        const er = Math.min((cap - sed) * P.ero, -dh); sed += er; const E = er * cell;
        for (let i = 0; i < bx.length; i++) H[k + bx[i]] -= E * bw[i];
      }
      v = Math.sqrt(Math.max(0, v * v - dh * P.grav)); w *= 1 - P.evap; if (w < 0.02) break; x = nx; y = ny;
    }
  }
  return flow;
}
/* 热力侵蚀：过陡处崩落成碎石坡，talus 随噪声变化以保留岩壁 */
function thermal(H, N, cell, iters, talusFn) {
  for (let it = 0; it < iters; it++) for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
    const k = j * N + i, h = H[k]; let m = 0, mk = -1;
    for (const o of [1, -1, N, -N]) { const d = h - H[k + o]; if (d > m) { m = d; mk = k + o; } }
    const T = talusFn(i, j, h) * cell; if (m > T) { const e = (m - T) * 0.25; H[k] -= e; H[mk] += e; }
  }
}

/* 三次样条上采样 2x */
function upsample2(src, n) {
  const m = n * 2, out = new Float32Array(m * m), tmp = new Float32Array(m * n);
  const W = [[-0.0703, 0.8672, 0.2266, -0.0235], [-0.0235, 0.2266, 0.8672, -0.0703]];
  const c = (i) => (i < 0 ? 0 : i >= n ? n - 1 : i);
  for (let j = 0; j < n; j++) for (let i = 0; i < m; i++) { const b = (i >> 1) - (i & 1 ? 0 : 1), w = i & 1 ? W[0] : W[1], r = j * n; tmp[j * m + i] = src[r + c(b - 1)] * w[0] + src[r + c(b)] * w[1] + src[r + c(b + 1)] * w[2] + src[r + c(b + 2)] * w[3]; }
  for (let j = 0; j < m; j++) { const b = (j >> 1) - (j & 1 ? 0 : 1), w = j & 1 ? W[0] : W[1], a0 = c(b - 1) * m, a1 = c(b) * m, a2 = c(b + 1) * m, a3 = c(b + 2) * m; for (let i = 0; i < m; i++) out[j * m + i] = tmp[a0 + i] * w[0] + tmp[a1 + i] * w[1] + tmp[a2 + i] * w[2] + tmp[a3 + i] * w[3]; }
  return out;
}

function genFar() {
  const N = FN, cell = FAR / N, H = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = farHeight((i + 0.5) * cell - FAR / 2, (j + 0.5) * cell - FAR / 2);
  const c0 = N / 2;
  const mask = (x, y) => smooth(HALF * 1.0 / cell, HALF * 1.35 / cell, Math.max(Math.abs(x - c0), Math.abs(y - c0)));
  erode(H, N, cell, 260000, 77, { radius: 2, steps: 46, inertia: 0.08, cap: 5, dep: 0.25, ero: 0.35, grav: 9, evap: 0.02 }, mask);
  postMessage({ type: 'far', H }, [H.buffer]);
}

/* 微地形贴图：R 岩石棱角（m，±），G 草地起伏 */
function genDetail() {
  const n = DETAIL_N, a = new Float32Array(n * n), b = new Float32Array(n * n), v = [0, 0, 0];
  const per = (x, y, p, s) => { const ix = Math.floor(x), iy = Math.floor(y), u0 = x - ix, v0 = y - iy, w = (i, j) => { const m = (q) => ((q % p) + p) % p; return Math.floor(s * 1000) * 0 + (hashv(m(ix + i), m(iy + j), s)); }; const u = u0 * u0 * (3 - 2 * u0), t = v0 * v0 * (3 - 2 * v0); return lerp(lerp(w(0, 0), w(1, 0), u), lerp(w(0, 1), w(1, 1), u), t); };
  function hashv(x, y, s) { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 * 2 - 1; }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i / n, y = j / n;
    voronoi2(x * 7 + 0.35 * per(x * 8, y * 8, 8, 3), y * 7 + 0.35 * per(x * 8, y * 8, 8, 4), 7, 5, v); const f1 = v[0], id = v[2], e = v[1];
    voronoi2(x * 18, y * 18, 18, 9, v);
    a[j * n + i] = (id - 0.5) * 0.55 * smooth(0, 0.16, e) + (0.45 - f1) * 0.3 + (v[2] - 0.5) * 0.16 * smooth(0, 0.2, v[1]) + per(x * 32, y * 32, 32, 6) * 0.05;
    b[j * n + i] = per(x * 5, y * 5, 5, 1) * 0.1 + per(x * 13, y * 13, 13, 2) * 0.05 + per(x * 40, y * 40, 40, 8) * 0.025;
  }
  return { a, b };
}

function genNear() {
  prog(0.02, '抬升地壳');
  const n = HN / 2, cell = MAP / n; let H = new Float32Array(n * n);
  for (let j = 0; j < n; j++) { for (let i = 0; i < n; i++) H[j * n + i] = baseHeight((i + 0.5) * cell - HALF, (j + 0.5) * cell - HALF); if (j % 128 === 0) prog(0.02 + 0.3 * j / n); }
  prog(0.33, '雨水侵蚀山体');
  const talus = (i, j, h) => { const x = (i + 0.5) * cell - HALF, z = (j + 0.5) * cell - HALF; return 0.95 + 1.5 * smooth(-0.15, 0.4, noise2(x * 0.006, z * 0.006)) * smooth(60, 260, h); };
  thermal(H, n, cell, 3, talus);
  const inMap = (x, y) => 1 - smooth(n * 0.44, n * 0.495, Math.max(Math.abs(x - n / 2), Math.abs(y - n / 2)));
  const flow1 = erode(H, n, cell, 230000, 11, { radius: 3, steps: 64, inertia: 0.06, cap: 6, dep: 0.2, ero: 0.32, grav: 9, evap: 0.015 }, inMap);
  thermal(H, n, cell, 2, talus);
  prog(0.6, '雕琢沟壑');
  const N = HN; H = upsample2(H, n); let flow = upsample2(flow1, n);
  { // 陡处：棱角、岩层台阶、竖向沟槽；缓处：小起伏
    const S = new Float32Array(N * N); for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const k = j * N + i; S[k] = Math.hypot(H[k + 1] - H[k - 1], H[k + N] - H[k - N]) / (2 * TEXEL); }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, x = (i + 0.5) * TEXEL - HALF, z = (j + 0.5) * TEXEL - HALF, sl = S[k], st = smooth(0.55, 1.15, sl), calm = 1 - 0.75 * Math.exp(-(x * x) / 32000) * smooth(-1100, -200, z);
      let h = H[k] + fbm2(x * 0.05, z * 0.05, 3) * (0.6 + 1.4 * st) * calm;
      if (st > 0.01) {
        h += (ridged2(x * 0.021 + 3, z * 0.021, 4, 1.4) - 0.5) * 17 * st;
        const w = h + fbm2(x * 0.008, z * 0.008, 3) * 26 + x * 0.09, per = 17 + 5 * noise2(x * 0.002, z * 0.002), t = w / per, f = t - Math.floor(t), q = f < 0.72 ? f * 0.42 / 0.72 : 0.42 + (f - 0.72) / 0.28 * 0.58;
        h += (q - f) * per * 0.85 * st;
      }
      H[k] = h;
    } }
  const flow2 = erode(H, N, TEXEL, 170000, 23, { radius: 2, steps: 40, inertia: 0.05, cap: 4, dep: 0.2, ero: 0.22, grav: 9, evap: 0.02 }, (x, y) => inMap(x / 2, y / 2) * 0.9 + 0.02);
  for (let k = 0; k < N * N; k++) flow[k] = flow[k] + flow2[k] * 1.5;

  /* ---- 采样与雕刻工具 ---- */
  const idx = (x, z) => { const i = clamp(Math.round((x + HALF) / TEXEL - 0.5), 0, N - 1), j = clamp(Math.round((z + HALF) / TEXEL - 0.5), 0, N - 1); return j * N + i; };
  const at = (x, z) => { const gx = clamp((x + HALF) / TEXEL - 0.5, 0, N - 1.001), gz = clamp((z + HALF) / TEXEL - 0.5, 0, N - 1.001), i = gx | 0, j = gz | 0, u = gx - i, v = gz - j, k = j * N + i; return lerp(lerp(H[k], H[k + 1], u), lerp(H[k + N], H[k + N + 1], u), v); };
  const each = (x, z, r, fn) => { const i0 = clamp(Math.floor((x - r + HALF) / TEXEL), 0, N - 1), i1 = clamp(Math.ceil((x + r + HALF) / TEXEL), 0, N - 1), j0 = clamp(Math.floor((z - r + HALF) / TEXEL), 0, N - 1), j1 = clamp(Math.ceil((z + r + HALF) / TEXEL), 0, N - 1); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * N + i, (i + 0.5) * TEXEL - HALF, (j + 0.5) * TEXEL - HALF); };
  const trail = new Float32Array(N * N), rockM = new Float32Array(N * N), clear = new Float32Array(N * N);

  prog(0.72, '注满湖水');
  each(LAKE.x, LAKE.z, LAKE.r * 1.9, (k, x, z) => {
    const a = Math.atan2(z - LAKE.z, x - LAKE.x), r = LAKE.r * (1 + 0.2 * noise2(Math.cos(a) * 1.4 + 3, Math.sin(a) * 1.4 + 3) + 0.07 * noise2(Math.cos(a) * 5, Math.sin(a) * 5)), d = Math.hypot(x - LAKE.x, z - LAKE.z) / r;
    if (d < 1) H[k] = Math.min(H[k], -0.5 - LAKE.depth * Math.pow(1 - d, 0.8)) ;
    else { const shore = lerp(-0.5, Math.max(H[k], 1.2 + (d - 1) * 14), smooth(1, 1.35, d)); H[k] = lerp(shore, H[k], smooth(1.3, 1.85, d)); }
  });
  /* 台地：营地 */
  const flat = (x, z, y, r0, r1) => each(x, z, r1, (k, px, pz) => { const d = Math.hypot(px - x, pz - z) + noise2(px * 0.15, pz * 0.15) * r0 * 0.25; H[k] = lerp(y, H[k], smooth(r0, r1, d)); });
  for (const c of CAMPS) if (!c.wall) { c.y = lerp(at(c.x, c.z), c.y, 0.5); flat(c.x, c.z, c.y, c.r, c.r * 4.2); }
  flat(SUMMIT.x, SUMMIT.z, at(SUMMIT.x, SUMMIT.z) + 4, 4, 34);

  /* 岩壁：在高度场里切出台阶，岩面本体由主线程的高精度网格覆盖 */
  prog(0.76, '劈出岩壁');
  const wallsOut = WALLS.map(w => {
    const n = [Math.sin(w.yaw), Math.cos(w.yaw)], r = [n[1], -n[0]];
    const o = { ...w, nx: n[0], nz: n[1], rx: r[0], rz: r[1] };
    o.y = lerp(at(w.x + n[0] * 10, w.z + n[1] * 10), w.y, 0.6);
    const ext = w.W / 2 + 46, back = 70, front = 42;
    each(w.x, w.z, Math.hypot(ext, back) + 6, (k, x, z) => {
      const dx = x - w.x, dz = z - w.z, a = dx * r[0] + dz * r[1], b = -(dx * n[0] + dz * n[1]);
      if (Math.abs(a) > ext || b < -front || b > back) return;
      const side = 1 - smooth(w.W / 2 + 3, ext, Math.abs(a) + noise2(x * 0.06, z * 0.06) * 9);
      const lean = w.lean * w.H, base = o.y + noise2(x * 0.08, z * 0.08) * 0.35, top = o.y + w.H + noise2(x * 0.07 + 9, z * 0.07) * 0.4 + Math.max(0, b - 10) * 0.16;
      // 网格前方是地面，背后是台顶；岩体网格的内缘比高度场更靠外 1.5~2 m
      const step = smooth(lean * 0.55 + 1.6, lean + 5.2, b);
      const t = lerp(base, top, step), wf = smooth(-front, -front * 0.35, b) * (1 - smooth(back * 0.42, back, b));
      H[k] = lerp(H[k], t, side * wf);
      rockM[k] = Math.max(rockM[k], side * smooth(-3, 2, b) * (1 - smooth(9, 18, b)));
      clear[k] = Math.max(clear[k], side * (1 - smooth(10, 22, Math.abs(b))));
    });
    return o;
  });
  const W = Object.fromEntries(wallsOut.map(w => [w.id, w]));

  /* 冰川裂缝（冰碛营地与蓝冰壁之间） */
  const crev = [];
  { const defs = [[215, -425, 0.9, 120, 6.2], [262, -505, 1.15, 105, 7], [196, -560, 1.35, 90, 5.6]];
    for (const [x, z, ang, L, w] of defs) crev.push({ x, z, ux: Math.cos(ang - 1.0), uz: Math.sin(ang - 1.0) * 0.5 - 0.05, L, w }); }

  prog(0.8, '踏勘路线');
  const Gc = 12, gn = Math.floor(MAP / Gc), hC = new Float32Array(gn * gn);
  for (let j = 0; j < gn; j++) for (let i = 0; i < gn; i++) hC[j * gn + i] = at((i + 0.5) * Gc - HALF, (j + 0.5) * Gc - HALF);
  const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [1, 2], [-1, 2], [-2, 1], [-2, -1], [-1, -2], [1, -2], [2, -1]], dang = dirs.map(d => Math.atan2(d[1], d[0]));
  const gArr = new Float64Array(gn * gn * 17), came = new Int32Array(gn * gn * 17), done = new Uint8Array(gn * gn * 17);
  const path = (ax, az, bx, bz) => {
    const c = (v) => clamp(Math.floor((v + HALF) / Gc), 2, gn - 3), S = c(az) * gn + c(ax), E = c(bz) * gn + c(bx), ei = E % gn, ej = (E / gn) | 0;
    const ND = 16, NS = 17, hp = new MinHeap(); gArr.fill(1e18); came.fill(-1); done.fill(0); gArr[S * NS + 16] = 0; hp.push(0, S * NS + 16); let goal = -1, it = 0;
    while (hp.size && it++ < 3000000) {
      const st = hp.pop(); if (done[st]) continue; done[st] = 1; const cur = (st / NS) | 0, cd = st % NS; if (cur === E) { goal = st; break; }
      const ci = cur % gn, cj = (cur / gn) | 0, gs = gArr[st];
      for (let d = 0; d < ND; d++) {
        let turn = cd === 16 ? 0 : Math.abs(wrapAngle(dang[d] - dang[cd])); if (turn > 1.6) continue;
        const ni = ci + dirs[d][0], nj = cj + dirs[d][1]; if (ni < 2 || nj < 2 || ni > gn - 3 || nj > gn - 3) continue;
        const nb = nj * gn + ni, L = Math.hypot(dirs[d][0], dirs[d][1]) * Gc, gr = Math.abs(hC[nb] - hC[cur]) / L; let cst = L * (1 + 7 * gr * gr + Math.max(0, gr - 0.3) * 50 + Math.max(0, gr - 0.46) * 420) + turn * turn * 5;
        const px = (ni + 0.5) * Gc - HALF, pz = (nj + 0.5) * Gc - HALF; if (hC[nb] < 1.4) cst += 400;
        for (const w of wallsOut) { const dx = px - w.x, dz = pz - w.z, a = Math.abs(dx * w.rx + dz * w.rz), b = -(dx * w.nx + dz * w.nz); if (a < w.W / 2 + 16 && b > -2 && b < 12) cst += 900; }
        const ns = nb * NS + d, ng = gs + cst; if (ng < gArr[ns]) { gArr[ns] = ng; came[ns] = st; hp.push(ng + Math.hypot(ei - ni, ej - nj) * Gc * 1.9, ns); }
      }
    }
    if (goal < 0) return [[ax, az], [bx, bz]];
    const out = []; for (let s = goal; s !== -1; s = came[s]) { const c2 = (s / NS) | 0; out.push([(c2 % gn + 0.5) * Gc - HALF, (((c2 / gn) | 0) + 0.5) * Gc - HALF]); }
    out.reverse(); out[0] = [ax, az]; out[out.length - 1] = [bx, bz]; return out;
  };
  const resolve = (p) => { if (typeof p[0] === 'number') return p; const w = W[p[1]]; const b = p[0] === 'base' ? 6 : -(w.lean * w.H + 9); return [w.x + w.nx * b, w.z + w.nz * b]; };
  const legs = [];
  for (const leg of LEGS) {
    let pts = []; const P = leg.pts.map(resolve);
    for (let i = 1; i < P.length; i++) { const s = path(P[i - 1][0], P[i - 1][1], P[i][0], P[i][1]); pts = pts.concat(i > 1 ? s.slice(1) : s); }
    for (let it = 0; it < 3; it++) { const o = [pts[0]]; for (let k = 0; k < pts.length - 1; k++) { const a = pts[k], b = pts[k + 1]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); } o.push(pts[pts.length - 1]); pts = o; }
    const rs = [pts[0]]; let carry = 0; const STEP = 2;
    for (let k = 1; k < pts.length; k++) { const a = pts[k - 1], b = pts[k], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-5) continue; let p = STEP - carry; while (p <= L) { rs.push([lerp(a[0], b[0], p / L), lerp(a[1], b[1], p / L)]); p += STEP; } carry = L - (p - STEP); }
    // 微小摆动，让小径自然
    for (let k = 3; k < rs.length - 3; k++) { rs[k][0] += noise2(k * 0.09, leg.id.charCodeAt(1)) * 1.3; rs[k][1] += noise2(k * 0.09, leg.id.charCodeAt(1) + 40) * 1.3; }
    let hs = rs.map(p => at(p[0], p[1])); const h0 = hs[0], h1 = hs[hs.length - 1];
    for (let s = 0; s < 4; s++) { const q = hs.slice(); for (let k = 1; k < hs.length - 1; k++) { let a = 0, c = 0; for (let m = -9; m <= 9; m++) if (hs[k + m] !== undefined) { a += hs[k + m]; c++; } q[k] = a / c; } hs = q; } hs[0] = h0; hs[hs.length - 1] = h1;
    legs.push({ id: leg.id, side: !!leg.side, pts: rs.map((p, k) => [p[0], hs[k], p[1]]) });
  }
  prog(0.88, '踩出小径');
  { const best = new Float32Array(N * N).fill(99), th = new Float32Array(N * N), touched = [];
    for (const leg of legs) for (let k = 0; k < leg.pts.length - 1; k++) { const a = leg.pts[k], b = leg.pts[k + 1], dx = b[0] - a[0], dz = b[2] - a[2], L2 = dx * dx + dz * dz || 1; each((a[0] + b[0]) / 2, (a[2] + b[2]) / 2, 11, (q, x, z) => { const t = clamp(((x - a[0]) * dx + (z - a[2]) * dz) / L2), d = Math.hypot(x - a[0] - dx * t, z - a[2] - dz * t); if (d < best[q]) { if (best[q] === 99) touched.push(q); best[q] = d; th[q] = lerp(a[1], b[1], t); } }); }
    for (const q of touched) { const d = best[q]; const x = (q % N + 0.5) * TEXEL - HALF, z = (((q / N) | 0) + 0.5) * TEXEL - HALF; let nearWall = 0; for (const w of wallsOut) { const dx = x - w.x, dz = z - w.z; if (Math.abs(dx * w.rx + dz * w.rz) < w.W / 2 + 8 && Math.abs(dx * w.nx + dz * w.nz) < 14) nearWall = 1; } if (!nearWall) H[q] = lerp(th[q], H[q], smooth(1.8, 10.5, d)); trail[q] = Math.max(trail[q], 1 - smooth(0.2, 2.6, d)); clear[q] = Math.max(clear[q], 1 - smooth(2.5, 6, d)); } }
  /* 裂缝最后切，保证穿过路线 */
  const bridges = [];
  { const L3 = legs.find(l => l.id === 'L3').pts;
    [0.62, 0.74, 0.86].forEach((f, q) => {
      const i = Math.floor(L3.length * f), a = L3[i - 3], p = L3[i], b = L3[i + 3], l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, tx = (b[0] - a[0]) / l, tz = (b[2] - a[2]) / l, ux = -tz, uz = tx, w = [6.2, 7.4, 5.8][q]; let u0 = -80, u1 = 80;
      // 裂缝只在梯子处与路线相交：别处靠近路线时提前收口
      for (const leg of legs) leg.pts.forEach((s, j) => { if (leg.id === 'L3' && Math.abs(j - i) < 8) return; const dx = s[0] - p[0], dz = s[2] - p[2], u = dx * ux + dz * uz, vv = dx * tx + dz * tz; if (Math.abs(vv) < 22) { if (u > 0) u1 = Math.min(u1, Math.max(7, u - 13)); else u0 = Math.max(u0, Math.min(-7, u + 13)); } }); const L = u1 - u0, off = (u0 + u1) / 2;
      const len = w + 5.5, y0 = at(p[0] - tx * len / 2, p[2] - tz * len / 2), y1 = at(p[0] + tx * len / 2, p[2] + tz * len / 2);
      each(p[0], p[2], L * 0.6, (k, x, z) => { const dx = x - p[0], dz = z - p[2], u = dx * ux + dz * uz, v0 = dx * tx + dz * tz + noise2(u * 0.045 + q * 7, 3) * 7 * smooth(4, 26, Math.abs(u)); const s = (u - off) / (L / 2); if (Math.abs(s) >= 1) return; const wd = w * Math.sqrt(1 - s * s) * (0.8 + 0.3 * noise2(u * 0.12, q)); const t = 1 - smooth(wd * 0.5 - 1.2, wd * 0.5 + 1.2, Math.abs(v0)); H[k] -= t * 26; });
      bridges.push({ x: p[0], z: p[2], tx, tz, len, y0, y1 });
    }); }

  prog(0.94, '播撒种子');
  /* 遮罩：R 步道，G 岩石强制，B 流水/碎石，A 清空植被 */
  const mask = new Uint8Array(N * N * 4);
  for (let k = 0; k < N * N; k++) {
    const i = k % N, j = (k / N) | 0, dx = (H[k + (i < N - 1 ? 1 : 0)] - H[k - (i ? 1 : 0)]) / (2 * TEXEL), dz = (H[k + (j < N - 1 ? N : 0)] - H[k - (j ? N : 0)]) / (2 * TEXEL), sl = Math.hypot(dx, dz);
    const rocky = Math.max(clamp(rockM[k]), smooth(0.62, 1.05, sl)) * lerp(1, 0.75, smooth(600, 760, H[k]));
    mask[k * 4] = trail[k] * 255; mask[k * 4 + 1] = clamp(rocky) * 255; mask[k * 4 + 2] = clamp(Math.log2(1 + flow[k]) / 9) * 255; mask[k * 4 + 3] = clamp(clear[k]) * 255; }
  for (const c of CAMPS) if (!c.wall) { c.y = at(c.x, c.z); each(c.x, c.z, c.r * 1.8, (k, x, z) => { const d = Math.hypot(x - c.x, z - c.z); mask[k * 4 + 3] = Math.max(mask[k * 4 + 3], 255 * (1 - smooth(c.r * 0.9, c.r * 1.7, d))); mask[k * 4] = Math.max(mask[k * 4], 190 * (1 - smooth(1, c.r * 0.6, d + noise2(x * 0.3, z * 0.3) * 2))); }); }
  const det = genDetail();
  postMessage({ type: 'near', H, mask, detA: det.a, detB: det.b, legs, walls: wallsOut, bridges, camps: CAMPS, summitY: at(SUMMIT.x, SUMMIT.z) }, [H.buffer, mask.buffer, det.a.buffer, det.b.buffer]);
}

onmessage = (e) => { if (e.data === 'far') genFar(); else genNear(); };
