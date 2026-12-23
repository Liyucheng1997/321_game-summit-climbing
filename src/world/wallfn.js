/* 岩壁形体函数：worker 用它生成网格，主线程用它做攀爬、站立与碰撞查询。
   局部坐标：a 沿岩壁向右，h 向上，off 向外（离开岩体为正）。岩体 = { off < offset(a,h) } */
import { clamp, lerp, smooth, noise2, fbm2, voronoi2, mulberry, hash2, TAU } from '../core/math.js';
export const HOLD = { JUG: 0, EDGE: 1, CRIMP: 2, SLOPER: 3, FLAKE: 4, ICE: 5 };
export const HOLD_NAME = ['大把手', '岩棱', '指力边', '斜面点', '岩片', '冰窝'];
export const TOP = 9, BOT = 4;

export class WallFn {
  constructor(def) {
    Object.assign(this, def); this.s = def.id.length * 13.7 + def.x * 0.13; this.ice = def.style === 'ice'; const r = mulberry(Math.floor(this.s * 1000));
    // 岩架：高度、深度、水平范围
    this.ledges = []; let h = 5 + r() * 2; while (h < this.H - 3) { const big = this.ledge && Math.abs(h - this.ledge) < 5; if (!big) for (let k = 0; k < (this.W > 60 ? 4 : 2); k++) this.ledges.push({ h: h + (r() - 0.5) * 3, a: (r() - 0.5) * this.W * 0.85, w: 4 + r() * 9, d: 0.28 + r() * 0.5, t: (r() - 0.5) * 0.1 }); h += 5 + r() * 4; }
    if (this.ledge) this.ledges.push({ h: this.ledge, a: 2, w: 13, d: 3.3, t: 0, big: true });
    this.cracks = []; if (!this.ice) for (let k = 0; k < this.W / 9; k++) this.cracks.push({ a: (r() - 0.5) * this.W * 0.86, s: r() * 50, w: 0.10 + r() * 0.16, d: 0.16 + r() * 0.24 });
    this._v = [0, 0, 0];
  }
  world(a, h, off) { return [this.x + this.rx * a + this.nx * off, this.y + h, this.z + this.rz * a + this.nz * off]; }
  local(x, y, z) { const dx = x - this.x, dz = z - this.z; return [dx * this.rx + dz * this.rz, y - this.y, dx * this.nx + dz * this.nz]; }
  offset(a, h) {
    const s = this.s, H = this.H, hc = Math.min(h, H); let d = -this.lean * Math.max(-3, hc);
    if (this.ice) {
      const w = a + noise2(a * 0.12 + s, hc * 0.05) * 3, col = Math.abs(Math.sin(w * 0.62 + noise2(hc * 0.07, s) * 1.6)); d += Math.pow(col, 0.6) * 1.05 - 0.3; const w2 = a * 2.6 + noise2(a * 0.5 + s, hc * 0.18) * 2.2; d += Math.pow(Math.abs(Math.sin(w2)), 0.7) * 0.2;
      d += fbm2(a * 0.11 + s, hc * 0.09, 3) * 1.5; const b = hc / 6.5 + noise2(a * 0.09, s) * 1.2, f = b - Math.floor(b); d += Math.pow(f, 2.2) * 0.75 * (0.4 + 0.6 * smooth(-0.3, 0.3, noise2(a * 0.13 + 7, Math.floor(b) * 3.1 + s))); d += noise2(a * 1.3, hc * 0.7 + s) * 0.09 + noise2(a * 3.5, hc * 2.4 + s) * 0.03;
    } else {
      const w = a + fbm2(a * 0.05 + s, hc * 0.035, 3) * 7, p = w / 13, f = Math.abs(p - Math.floor(p) - 0.42) * 2; d += (f - 0.5) * 2.3; d += fbm2(a * 0.045 + 3, hc * 0.05 + s, 4) * 2.6;
      const v = voronoi2(a * 0.24 + noise2(hc * 0.2, s) * 0.4, hc * 0.17 + noise2(a * 0.2, s) * 0.4, 0, 3 + (s | 0), this._v), id = v[2], q1 = Math.cos(id * 40) * (v[0] - 0.4), e1 = v[1]; d += (id - 0.5) * 0.62 * smooth(0, 0.26, e1) + q1 * 0.6;
      const u = voronoi2(a * 0.85, hc * 0.62 + a * 0.2, 0, 9 + (s | 0), this._v); d += (u[2] - 0.5) * 0.20 * smooth(0, 0.30, u[1]) + (0.4 - u[0]) * 0.1;
      const t = voronoi2(a * 2.6 + 4, hc * 2.1, 0, 21, this._v); d += (t[2] - 0.5) * 0.06 * smooth(0, 0.4, t[1]); d += noise2(a * 1.7, hc * 1.7 + s) * 0.05;
      for (const c of this.cracks) { const ca = c.a + noise2(hc * 0.08, c.s) * 3 + noise2(hc * 0.4, c.s) * 0.35, x = Math.abs(a - ca); if (x < c.w * 2) d -= c.d * (1 - smooth(c.w * 0.4, c.w * 1.6, x)) * smooth(-0.35, 0, noise2(hc * 0.06 + 9, c.s) + 0.1); }
    }
    for (const L of this.ledges) { const u = Math.abs(a - L.a) / L.w; if (u > 1) continue; const k = 1 - smooth(0.6, 1, u), hl = L.h + (a - L.a) * L.t + (L.big ? 0 : noise2(a * 0.5, L.h) * 0.25), y = hc - hl; const D = L.d * k; if (L.big) { if (y >= 0) { const tg = this._big(L) - D * Math.min(1, y / 0.5) + noise2(a * 0.8, y * 6) * 0.05 * Math.min(1, y * 4); d = lerp(d, y < 0.55 ? tg : Math.min(d, tg), (1 - smooth(5, 11, y)) * smooth(0, 0.35, k)); } d = lerp(d, Math.max(d, this._big(L)), y < 0 ? smooth(-2.4, -0.4, y) * k : 0); } else if (y > 0) d -= D * smooth(0, 0.14, y) * (1 - smooth(1.2, 4.5, y)); else d += D * 0.55 * smooth(-1.7, -0.05, y); }
    d -= smooth(this.W / 2 - 7, this.W / 2 + 2, Math.abs(a)) * 9; if (h < 0) d += Math.min(1.2, -h * 0.3);
    return d;
  }
  _big(L) { return -this.lean * L.h + 1.0; }
  /* 网格参数化：h 超过 H 后翻过岩沿伸到台顶 */
  point(a, h) { const H = this.H; if (h <= H - 0.7) return this.world(a, h, this.offset(a, h)); const k = h - (H - 0.7), o = this.offset(a, H - 0.7), t = clamp(k / 1.5), y = H - 0.7 + 0.75 * Math.sin(t * Math.PI / 2) - Math.max(0, k - 1.5) * 0.10 + noise2(a * 0.5, k * 0.5 + 3) * 0.16 * t, b = (1 - Math.cos(t * Math.PI / 2)) * 0.95 + Math.max(0, k - 1.5); return this.world(a, y, o - b); }
  normal(a, h, e = 0.07) { const dx = (this.offset(a + e, h) - this.offset(a - e, h)) / (2 * e), dy = (this.offset(a, h + e) - this.offset(a, h - e)) / (2 * e), l = Math.hypot(1, dx, dy); return [(this.nx - this.rx * dx) / l, -dy / l, (this.nz - this.rz * dx) / l]; }
  topY(a) { return this.H + 0.05; }
  /* 站立面：从 h0 向下找第一处岩体表面；返回局部高度或 null */
  floor(a, off, h0) {
    if (Math.abs(a) > this.W / 2 + 1 || off > 6 || off < -this.lean * this.H - TOP) return null; const H = this.H;
    const oT = this.offset(a, H - 0.7); if (off < oT - 0.1 && h0 >= H - 1.2) { const k = Math.max(0, oT - off - 0.95); return H + 0.05 - k * 0.10; }
    let h = Math.min(h0, H - 0.05); const lo = h0 - 7; this.solid = false; if (this.offset(a, h) >= off) { let k = 0; for (k = 0.1; k <= 0.5; k += 0.1) if (h + k < H && this.offset(a, h + k) < off) break; if (k > 0.5) { this.solid = true; return h0 - 0.62; } h += k; } for (; h > lo; h -= 0.12) if (this.offset(a, h) >= off) { let u = h, v = h + 0.12; for (let i = 0; i < 5; i++) { const m = (u + v) / 2; if (this.offset(a, m) >= off) u = m; else v = m; } return u; } return null;
  }
  buildHolds() {
    const r = mulberry(Math.floor(this.s * 77) + 5), out = [], half = this.W / 2 - 7.5, H = this.H; const cell = new Map(); this.grid = cell;
    const add = (a, h, t, sz, main) => { if (h < 0.35 || h > H - 0.25 || Math.abs(a) > half) return null; const k = Math.floor(a) + ',' + Math.floor(h); for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const o of cell.get((Math.floor(a) + i) + ',' + (Math.floor(h) + j)) || []) if (Math.hypot(o.a - a, o.h - h) < 0.21) return o; const q = [1, 0.8, 0.55, 0.42, 0.72, 0.8][t] * (0.9 + r() * 0.2); const p = { i: out.length, a, h, t, s: sz, q, rot: (r() - 0.5) * (t === 4 ? 1.1 : 0.35), v: r(), main: !!main, loose: false }; const o = this.offset(a, h); p.o = o; p.p = this.world(a, h, o); p.n = this.normal(a, h, 0.12); out.push(p); (cell.get(k) || cell.set(k, []).get(k)).push(p); return p; };
    const hard = { novice: 0, needle: 0.4, eagle: 0.42, serac: 0.35 }[this.id] ?? 0.3; const starts = { eagle: [-24, 0, 20], novice: [-7, 0], serac: [-9, 1], needle: [-4, 2] }[this.id] || [0]; this.routes = [];
    starts.forEach((a0, ri) => { let a = a0, h = 0.75, drift = 0, side = 1; const line = []; const goal = this.ledge ? 2 : a0 * 0.6;
      while (h < H - 0.3) { side = -side; if (r() < 0.12) drift = (r() - 0.5) * 0.5; const pull = clamp(((h < (this.ledge || 0) ? goal : a0 * 0.5) - a) * 0.03, -0.12, 0.12); a += drift * 0.35 + pull; a = clamp(a, -half + 2, half - 2); const rest = Math.floor(h / 6.5) !== Math.floor((h - 0.45) / 6.5); const t = this.ice ? HOLD.ICE : rest ? HOLD.JUG : r() < 0.42 - hard * 0.3 ? HOLD.EDGE : r() < 0.5 ? HOLD.FLAKE : r() < 0.35 + hard ? HOLD.CRIMP : r() < 0.3 ? HOLD.SLOPER : HOLD.EDGE; const p = add(a + side * (0.2 + r() * 0.16), h, t, rest ? 0.16 : 0.085 + r() * 0.05, true); if (p) line.push(p); if (r() < 0.55 - hard * 0.4) add(a - side * (0.25 + r() * 0.3), h + r() * 0.2, this.ice ? HOLD.ICE : r() < 0.5 ? HOLD.EDGE : HOLD.CRIMP, 0.07 + r() * 0.05); h += 0.30 + r() * 0.17; }
      this.routes.push(line); });
    const n = this.W * H * (this.ice ? 2.6 : 2.7 - hard); for (let i = 0; i < n; i++) { const a = (r() * 2 - 1) * half, h = 0.4 + (i < n * 0.12 ? r() * 4 : r() * (H - 1)), m = smooth(-0.55, 0.15, noise2(a * 0.09 + this.s, h * 0.09)) * 0.85 + 0.15; if (r() > m) continue; const x = r(); const p = add(a, h, this.ice ? HOLD.ICE : x < 0.1 ? 0 : x < 0.4 ? 1 : x < 0.7 ? 2 : x < 0.85 ? 3 : 4, 0.06 + r() * 0.08); if (p && !p.main && !this.ice && r() < 0.03 + hard * 0.05) p.loose = true; }
    for (const L of this.ledges) for (let u = -0.7; u < 0.7; u += 0.45 / L.w) if (r() < 0.8) add(L.a + u * L.w, L.h + u * L.w * L.t - 0.03, this.ice ? 5 : r() < 0.5 ? 0 : 1, 0.11, false);
    this.holds = out; return out;
  }
  near(a, h, R, fn) { const i0 = Math.floor(a - R), i1 = Math.floor(a + R), j0 = Math.floor(h - R), j1 = Math.floor(h + R); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const l = this.grid.get(i + ',' + j); if (l) for (const o of l) if (!o.gone) fn(o); } }
}
/* worker 端：分块网格 */
export function meshWall(def, step) {
  const w = new WallFn(def), chunks = [], C = 32, W2 = def.W / 2 + 2, nx = Math.ceil(2 * W2 / step), ny = Math.ceil((def.H + TOP + BOT) / step);
  for (let cj = 0; cj < ny; cj += C) for (let ci = 0; ci < nx; ci += C) {
    const mx = Math.min(C, nx - ci), my = Math.min(C, ny - cj), P = new Float32Array((mx + 1) * (my + 1) * 3), N = new Float32Array(P.length); let k = 0; const e = step * 0.6;
    for (let j = 0; j <= my; j++) for (let i = 0; i <= mx; i++) { const a = -W2 + (ci + i) * step, h = -BOT + (cj + j) * step, p = w.point(a, h), px = w.point(a + e, h), py = w.point(a, h + e); const ax = px[0] - p[0], ay = px[1] - p[1], az = px[2] - p[2], bx = py[0] - p[0], by = py[1] - p[1], bz = py[2] - p[2]; let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const l = Math.hypot(nx, ny, nz) || 1; P[k] = p[0]; P[k + 1] = p[1]; P[k + 2] = p[2]; N[k] = nx / l; N[k + 1] = ny / l; N[k + 2] = nz / l; k += 3; }
    chunks.push({ P, N, mx, my });
  } return chunks;
}
