/* 数学与噪声工具（主线程与生成器 worker 共用） */
export const TAU = Math.PI * 2, DEG = Math.PI / 180;
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const wrapAngle = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
export const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function hash2(x, y, s = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function hash3(x, y, z, s = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647) ^ Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/* 梯度噪声：2D/3D，约 [-1,1] */
const PERM = new Uint8Array(512), G2X = new Float32Array(256), G2Y = new Float32Array(256), G3 = new Float32Array(768);
{
  const r = mulberry(9176); const p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
  for (let i = 0; i < 256; i++) {
    const a = i / 256 * TAU; G2X[i] = Math.cos(a); G2Y[i] = Math.sin(a);
    const z = r() * 2 - 1, b = r() * TAU, q = Math.sqrt(1 - z * z); G3[i * 3] = q * Math.cos(b); G3[i * 3 + 1] = q * Math.sin(b); G3[i * 3 + 2] = z;
  }
}
export function noise2(x, y) {
  const fx = Math.floor(x), fy = Math.floor(y), X = fx & 255, Y = fy & 255; x -= fx; y -= fy;
  const u = x * x * x * (x * (x * 6 - 15) + 10), v = y * y * y * (y * (y * 6 - 15) + 10);
  const A = PERM[X] + Y, B = PERM[X + 1] + Y;
  const a = PERM[A], b = PERM[B], c = PERM[A + 1], d = PERM[B + 1];
  const n00 = G2X[a] * x + G2Y[a] * y, n10 = G2X[b] * (x - 1) + G2Y[b] * y, n01 = G2X[c] * x + G2Y[c] * (y - 1), n11 = G2X[d] * (x - 1) + G2Y[d] * (y - 1);
  const p = n00 + (n10 - n00) * u; return (p + (n01 + (n11 - n01) * u - p) * v) * 1.5;
}
export function noise3(x, y, z) {
  const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z), X = fx & 255, Y = fy & 255, Z = fz & 255; x -= fx; y -= fy; z -= fz;
  const u = x * x * x * (x * (x * 6 - 15) + 10), v = y * y * y * (y * (y * 6 - 15) + 10), w = z * z * z * (z * (z * 6 - 15) + 10);
  const A = PERM[X] + Y, AA = PERM[A & 511] + Z, AB = PERM[(A + 1) & 511] + Z, B = PERM[X + 1] + Y, BA = PERM[B & 511] + Z, BB = PERM[(B + 1) & 511] + Z;
  const g = (h, a, b, c) => { h = PERM[h & 511] * 3; return G3[h] * a + G3[h + 1] * b + G3[h + 2] * c; };
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(g(AA, x, y, z), g(BA, x - 1, y, z), u), l(g(AB, x, y - 1, z), g(BB, x - 1, y - 1, z), u), v),
    l(l(g(AA + 1, x, y, z - 1), g(BA + 1, x - 1, y, z - 1), u), l(g(AB + 1, x, y - 1, z - 1), g(BB + 1, x - 1, y - 1, z - 1), u), v), w) * 1.6;
}
export function fbm2(x, y, oct = 4, gain = 0.5) { let s = 0, a = 0.5, n = 0; for (let i = 0; i < oct; i++) { s += a * noise2(x, y); n += a; a *= gain; const t = x * 1.6 - y * 1.2; y = x * 1.2 + y * 1.6 + 7.3; x = t + 3.1; } return s / n; }
export function fbm3(x, y, z, oct = 4, gain = 0.5) { let s = 0, a = 0.5, n = 0; for (let i = 0; i < oct; i++) { s += a * noise3(x, y, z); n += a; a *= gain; x = x * 2.03 + 5.2; y = y * 2.03 + 1.3; z = z * 2.03 + 8.7; } return s / n; }
/* 山脊多重分形，[0,1] */
export function ridged2(x, y, oct = 5, sharp = 2) {
  let s = 0, a = 0.5, n = 0, w = 1;
  for (let i = 0; i < oct; i++) { let v = Math.max(0, 1 - Math.abs(noise2(x, y))); v = Math.pow(v, sharp) * w; w = clamp(v * 1.7); s += v * a; n += a; a *= 0.5; const t = x * 1.6 - y * 1.2; y = x * 1.2 + y * 1.6 + 4.7; x = t + 9.1; }
  return s / n;
}
/* 周期 Voronoi：返回 [F1, F2-F1, 单元随机数] */
export function voronoi2(x, y, per = 0, s = 0, out = [0, 0, 0]) {
  const ix = Math.floor(x), iy = Math.floor(y); let d1 = 9, d2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    let cx = ix + i, cy = iy + j; const px = per ? ((cx % per) + per) % per : cx, py = per ? ((cy % per) + per) % per : cy;
    const dx = cx + hash2(px, py, s) - x, dy = cy + hash2(px, py, s + 17) - y, d = dx * dx + dy * dy;
    if (d < d1) { d2 = d1; d1 = d; id = hash2(px, py, s + 31); } else if (d < d2) d2 = d;
  }
  out[0] = Math.sqrt(d1); out[1] = Math.sqrt(d2) - out[0]; out[2] = id; return out;
}

export class MinHeap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(k, v) { const K = this.k, V = this.v; let i = K.length; K.push(k); V.push(v); while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; } K[i] = k; V[i] = v; }
  pop() { const K = this.k, V = this.v, r = V[0], k = K.pop(), v = V.pop(), n = K.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; } K[i] = k; V[i] = v; } return r; }
}
