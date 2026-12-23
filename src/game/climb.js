/* 逐肢攀爬：四肢各自抓握真实岩点，身体重心由支点求解；握力、重心、绳索保护 */
import * as THREE from 'three';
import { Pose, ARM, LEG } from '../char/climber.js';
import { HOLD } from '../world/wallfn.js';
import { clamp, lerp, damp, smooth, noise2 } from '../core/math.js';
const V3 = THREE.Vector3, v = (x = 0, y = 0, z = 0) => new V3(x, y, z), UPV = v(0, 1, 0);
export const LIMBS = ['LH', 'RH', 'LF', 'RF'];
const IDEAL = { LH: [-0.24, 0.86], RH: [0.24, 0.86], LF: [-0.19, -0.74], RF: [0.19, -0.74] }; // 相对髋部；角色面朝岩壁时左手在 -a 侧
const isH = (l) => l[1] === 'H';

export class Climb {
  constructor(game) { this.g = game; this.on = false; this.pose = new Pose(); this.limb = {}; this.pitons = []; this.events = []; }
  emit(t, d = {}) { this.g.onClimb(t, d); }
  /* ---- 几何辅助 ---- */
  sm(a, h) { const w = this.w; h = clamp(h, 0.05, w.H - 0.75); const o = w.offset(a, h), n = w.normal(a, h, 0.1); return { a, h, o, p: v(...w.world(a, h, o)), n: v(...n), q: clamp(0.20 + n[1] * 1.6, 0.05, 0.85) * (w.ice ? 0.0 : 1) + (w.ice ? 0.62 : 0), hold: null }; }
  hd(H) { return { a: H.a, h: H.h, o: H.o, p: v(...H.g), n: v(...H.z), q: H.q, hold: H }; }
  target(l, c) { // 岩点 → 手腕/脚踝世界坐标
    const n = this.nw, p = c.p.clone(); if (isH(l)) { if (this.w.ice) return p.addScaledVector(UPV, -0.40).addScaledVector(n, 0.17); return p.addScaledVector(UPV, -0.055).addScaledVector(n, 0.062); } return p.addScaledVector(UPV, c.hold ? 0.075 : 0.045).addScaledVector(n, 0.155); }
  /* 开始攀爬 */
  start(w, a, footH) {
    this.w = w; this.nw = v(w.nx, 0, w.nz); this.rw = v(w.rx, 0, w.rz); this.on = true; this.hip = { a, h: Math.max(footH + 0.86, 0.86), o: 0 }; this.leanA = this.leanH = 0; this.move = null; this.manual = null; this.dyno = null; this.shake = null; if (this.keepRope !== w) this.usedPiton = false; this.pitons = this.keepRope === w ? this.pitons : []; this.keepRope = null; this.startA = a; this.t = 0; this.peak = 0; this.hardK = { novice: 1.2, needle: 2, eagle: 2.5, serac: 4 }[w.id] || 1.5;
    for (const l of LIMBS) { const [da, dh] = IDEAL[l]; const ia = a + da, ih = this.hip.h + dh; const c = this.best(l, ia, ih, 0.75) || this.sm(ia, Math.max(0.12, ih)); this.limb[l] = { c, pump: 0, pos: this.target(l, c), w: 1 }; if (c.hold && isH(l)) this.g.walls.chalk(c.hold, 0.75); }
    this.solveBody(1); return true;
  }
  best(l, a, h, R, skip) { let b = null, bs = 1e9; this.w.near(a, h, R, (o) => { if (skip && skip === o) return; const mt = this.used(o, l); const d = Math.hypot(o.a - a, o.h - h); if (d > R) return; const s = d + (mt ? 0.22 : 0) + (1 - o.q) * (isH(l) ? 0.42 : 0.18) + (o.loose && isH(l) ? 0.25 : 0); if (s < bs) { bs = s; b = o; } }); return b ? Object.assign(this.hd(b), { s: bs }) : null; }
  used(o, l) { for (const k of LIMBS) if (k !== l && this.limb[k]?.c.hold === o) return true; return false; }
  /* 给定四肢落点，求髋部位置；返回残差（够不着的程度） */
  fit(C, la = 0, lh = 0) {
    const H = [C.LH, C.RH].filter(Boolean), F = [C.LF, C.RF].filter(Boolean), m = (L, k) => L.reduce((s, c) => s + c[k], 0) / L.length; let a, h; const iceD = this.w.ice ? -0.36 : 0;
    if (F.length && H.length) { a = m(F, 'a') * 0.5 + m(H, 'a') * 0.5; h = lerp(m(F, 'h') + 0.80, m(H, 'h') + iceD - 0.70, 0.5); } else if (H.length) { a = m(H, 'a'); h = m(H, 'h') + iceD - 0.86; } else { a = m(F, 'a'); h = m(F, 'h') + 0.85; } a += la; h += lh; let r = 0;
    for (let i = 0; i < 14; i++) { r = 0; for (const l of LIMBS) { const c = C[l]; if (!c) continue; const hand = isH(l), sx = l[0] === 'L' ? -1 : 1, ax = a + sx * (hand ? 0.17 : 0.08), ay = h + (hand ? 0.48 : -0.03), dx = c.a - ax, dy = c.h + (hand ? iceD : 0.08) - ay, d = Math.hypot(dx, dy, hand ? 0.24 : 0.24), mx = hand ? ARM * 0.985 + 0.09 : LEG * 0.985; if (d > mx) { const e = (d - mx); r = Math.max(r, e); a += dx / d * e * 0.55; h += dy / d * e * 0.55; } if (!hand && d < 0.40) { h += (0.40 - d) * 0.4; } } } return { a, h, r };
  }
  coords() { const C = {}; for (const l of LIMBS) C[l] = this.limb[l].free ? null : this.limb[l].c; return C; }
  /* 方向键：挑选最合适的一只手或脚移动 */
  plan(da, dh) {
    const B = { a: this.hip.a + da * 0.42, h: this.hip.h + dh * 0.42 }; let pick = null, bg = 0.045; const C0 = this.coords();
    for (const l of LIMBS) {
      const L = this.limb[l], cur = L.c, ia = B.a + IDEAL[l][0] + (isH(l) ? da * 0.1 : 0), ih = B.h + IDEAL[l][1] + (isH(l) && dh > 0 ? 0.12 : 0) + (this.w.ice && isH(l) ? 0.34 : 0), e0 = Math.hypot(cur.a - ia, cur.h - ih) + (1 - cur.q) * 0.12; const list = []; const R = isH(l) ? 0.72 : 0.55; this.w.near(ia, ih, R, (o) => { if (o === cur.hold) return; const d = Math.hypot(o.a - ia, o.h - ih); if (d < R) list.push([d + (this.used(o, l) ? (o.t === HOLD.JUG ? 0.08 : 0.2) : 0) + (1 - o.q) * (isH(l) ? 0.30 : 0.12) + (o.loose && isH(l) ? 0.2 : 0), o]); }); list.sort((p, q) => p[0] - q[0]);
      const opts = list.slice(0, 5).map(([s, o]) => [s, this.hd(o)]); if (!isH(l) && ih > 0.1) { const s = this.sm(ia, ih); opts.push([0.20 + (1 - s.q) * 0.22, s]); } if (isH(l)) { const s = this.sm(ia, ih); if (!this.w.ice) s.q = clamp(0.20 + s.n.y * 0.9, 0.12, 0.5); opts.push([this.w.ice ? 0.16 : 0.30 + (1 - s.q) * 0.12, s]); const s2 = this.sm(cur.a * 0.5 + ia * 0.5, cur.h * 0.4 + ih * 0.6); if (!this.w.ice) s2.q = clamp(0.20 + s2.n.y * 0.9, 0.12, 0.5); opts.push([this.w.ice ? 0.22 : 0.36 + (1 - s2.q) * 0.12, s2]); }
      for (const [s, c] of opts) { const prog = (c.a - cur.a) * da + (c.h - cur.h) * dh; if (prog < 0.04) continue; const other = this.limb[(l[0] === 'L' ? 'R' : 'L') + l[1]].c, cross = (l[0] === 'L' ? c.a - other.a : other.a - c.a); if (cross > (isH(l) ? 0.12 : 0.08)) continue; if (!isH(l) && Math.min(this.limb.LH.c.h, this.limb.RH.c.h) - c.h < 0.62) continue; if (isH(l) && c.h - Math.max(this.limb.LF.c.h, this.limb.RF.c.h) < 0.75) continue; const f = this.fit({ ...C0, [l]: c }); if (f.r > 0.035) continue; const gain = e0 - s - (this.last === l ? 0.12 : 0) + prog * 0.18; if (gain > bg) { bg = gain; pick = [l, c]; } }
    } return pick;
  }
  go(l, c, T) { const L = this.limb[l]; this.last = l; const d = L.pos.distanceTo(this.target(l, c)); this.move = { l, c, t: 0, T: T || clamp(0.24 + d * 0.32, 0.3, 0.62) * (isH(l) ? (this.w.ice ? 1.35 : 1) : 0.85) * this.slow, from: L.pos.clone(), to: this.target(l, c) }; L.free = true; if (L.c.hold && L.c.hold.t === 0) {} this.emit(isH(l) ? 'reach' : 'footlift', { l }); }
  land() {
    const m = this.move, L = this.limb[m.l]; L.c = m.c; L.free = false; L.pos.copy(m.to); this.move = null; const h = m.c.hold; if (isH(m.l)) { L.t0 = this.t; if (h && !this.w.ice) this.g.walls.chalk(h, 0.8); this.emit(this.w.ice ? 'axe' : 'grab', { p: m.c.p, q: m.c.q, hold: h }); } else this.emit('foot', { p: m.c.p, ice: this.w.ice });
  }
  handLoad(l) { // 每只手承受的重量份额
    const F = ['LF', 'RF'].filter(k => !this.limb[k].free && !(this.move?.l === k)); let feet = 0; for (const k of F) { const c = this.limb[k].c, under = 1 - smooth(0.15, 0.75, Math.abs(c.a - this.hip.a)); feet += c.q * (0.45 + 0.35 * under); } const st = this.steep(); feet = clamp(feet, 0, 1) * lerp(1, 0.62, st); const nh = ['LH', 'RH'].filter(k => !this.limb[k].free).length || 1; return clamp((1 - feet * 0.86) / nh + st * 0.12, 0.05, 1); }
  steep() { const w = this.w, h = this.hip.h, d = w.offset(this.hip.a, h + 0.5) - w.offset(this.hip.a, Math.max(0, h - 0.7)); return clamp(0.35 + d / 1.2 * 0.6, 0, 1); }
  /* ---- 每帧 ---- */
  update(dt, inp) {
    const g = this.g, P = g.player, w = this.w; this.t += dt; const tired = 1 - P.stamina / 100; this.slow = lerp(1, 1.45, clamp(tired * 0.8 + P.aff.cold / 160 + P.aff.hypoxia / 160)); const D = g.diff;
    // 手动控制单肢：左键=左手 右键=右手，按住 Shift 控制脚
    const man = inp.lmb ? (inp.sprint ? 'LF' : 'LH') : inp.rmb ? (inp.sprint ? 'RF' : 'RH') : null;
    if (man && !this.manual && !this.move && !this.dyno) { const L = this.limb[man], o = this.limb[(man[0] === 'L' ? 'R' : 'L') + man[1]]; if (!o.free) { this.manual = { l: man, a: L.c.a, h: L.c.h, t: 0 }; L.free = true; this.emit('reach', { l: man }); } }
    if (this.manual) {
      const M = this.manual, L = this.limb[M.l]; M.t += dt; const s = 0.0017 * g.S.sens; M.a += (inp.mdx || 0) * s; M.h -= (inp.mdy || 0) * s; const an = isH(M.l) ? [this.hip.a + (M.l[0] === 'L' ? -0.17 : 0.17), this.hip.h + 0.48] : [this.hip.a, this.hip.h - 0.02], R = (isH(M.l) ? ARM + 0.12 + (w.ice ? 0.36 : 0) : LEG); let dx = M.a - an[0], dy = M.h - an[1]; const d = Math.hypot(dx, dy); if (d > R) { M.a = an[0] + dx / d * R; M.h = an[1] + dy / d * R; } M.h = clamp(M.h, 0.08, w.H - 0.3);
      const b = this.best(M.l, M.a, M.h, isH(M.l) ? 0.26 : 0.24); let c = b; if (c) { const f = this.fit({ ...this.coords(), [M.l]: c }); if (f.r > 0.05) c = null; } M.c = c; const fr = this.sm(M.a, M.h); const goal = c ? this.target(M.l, c).addScaledVector(this.nw, 0.05) : this.target(M.l, fr).addScaledVector(this.nw, 0.10); L.pos.lerp(goal, 1 - Math.exp(-14 * dt)); g.walls.glow.value.set(...(c ? c.p.toArray() : fr.p.toArray()), c ? 0.24 : 0);
      if (!(inp.lmb || inp.rmb)) { this.manual = null; let q = c; if (!q && !isH(M.l)) { const f = this.fit({ ...this.coords(), [M.l]: fr }); if (f.r < 0.05) q = fr; } if (q) this.go(M.l, q, 0.14); else this.go(M.l, L.c, 0.25); }
    } else if (!this.move) g.walls.glow.value.w = 0;
    // 方向输入
    const mx = inp.mx, mz = inp.mz, any = Math.abs(mx) + Math.abs(mz) > 0.2; const near = this.hip.h + 1.0 > w.H; this.noWay = null;
    if (!this.manual && !this.move && !this.dyno && any && !inp.jump) {
      const l = Math.hypot(mx, mz), da = mx / l, dh = mz / l; const top = dh > 0.4 && Math.max(this.limb.LH.c.h, this.limb.RH.c.h) > w.H - 1.15; if (top) return this.mantle(null); const lg = dh > 0.4 && this.ledgeAbove(); if (lg) return this.mantle(lg);
      const pk = this.plan(da, dh); if (pk) { this.go(pk[0], pk[1]); this.stuck = 0; } else { this.stuck = (this.stuck || 0) + dt; if (this.stuck > 0.4) this.noWay = [da, dh]; if (dh < -0.5 && this.hip.h < 1.25) return this.exit('ground'); }
    } else if (!any) this.stuck = 0;
    this.leanA = damp(this.leanA, any && (this.manual || this.stuck > 0.1) ? mx * 0.26 : 0, 4, dt); this.leanH = damp(this.leanH, any && (this.manual || this.stuck > 0.1) ? mz * 0.2 : 0, 4, dt);
    // 移动肢体
    if (this.move) { const m = this.move; m.t += dt / m.T; const t = clamp(m.t), e = t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2, L = this.limb[m.l]; if (w.ice && isH(m.l)) { const back = smooth(0, 0.45, t) * (1 - smooth(0.62, 0.95, t)); L.pos.lerpVectors(m.from, m.to, smooth(0, 0.6, t)).addScaledVector(this.nw, back * 0.26).addScaledVector(UPV, back * 0.10); L.swing = back; } else L.pos.lerpVectors(m.from, m.to, e).addScaledVector(this.nw, Math.sin(Math.PI * t) * (isH(m.l) ? 0.09 : 0.13)); if (m.t >= 1) { L.swing = 0; this.land(); } }
    // 蓄力跳
    if (inp.jump && !this.move && !this.manual && !w.ice) { this.dyno = this.dyno || { p: 0 }; this.dyno.p = Math.min(1, this.dyno.p + dt / 0.75); this.dyno.da = damp(this.dyno.da || 0, mx, 8, dt); this.leanH = damp(this.leanH, -0.2, 6, dt); } else if (this.dyno) { const d = this.dyno; this.dyno = null; if (d.p > 0.3) return this.leap(d, mx, mz || 1); }
    // 握力
    const load = this.handLoad(), chalk = P.chalkT > 0 ? 0.55 : 1, resting = !any && !this.move && !this.manual; this.resting = resting; let hot = 0;
    for (const l of ['LH', 'RH']) {
      const L = this.limb[l]; if (L.free) { L.pump = Math.max(0, L.pump - dt * 0.16); continue; } const q = L.c.q * (w.ice ? 1 : 1 - 0.25 * g.weather.wetRock()); const need = load * (1.15 - 0.25 * D.easy) - q * 0.33, bad = this.hardK * chalk * D.drain * lerp(1, 1.5, P.aff.cold / 100) * lerp(1.0, 1.5, clamp(tired * 1.2 - 0.35)); let r = resting ? Math.max(0, need - 0.42) * 0.07 * bad - lerp(0.035, 0.125, 1 - load) : need > 0 ? need * 0.11 * bad : need * 0.2; if (L.c.hold?.t === HOLD.SLOPER && this.t - L.t0 > 3) r += 0.03; L.pump = clamp(L.pump + r * dt, 0, 1); hot = Math.max(hot, L.pump);
      const h = L.c.hold; if (h?.loose) { h.hang = (h.hang || 0) + dt; if (h.hang > 1.7) { g.walls.remove(h); this.emit('crumble', { p: L.c.p }); L.free = true; this.rescue(l); } else if (h.hang > 0.5) L.pos.add(v((Math.random() - 0.5) * 0.004, (Math.random() - 0.5) * 0.004, 0)); }
      if (L.pump >= 1) { this.emit('slip', { l }); L.free = true; L.pump = 0.72; this.rescue(l); }
    } this.hot = hot;
    P.stamina = clamp(P.stamina + (resting ? 3.6 * smooth(0.85, 0.3, load) : -0.35 * D.drain - load * 0.8 * D.drain) * dt, 0, P.maxStamina); if (P.stamina <= 0.01) return this.fall('stamina');
    if (this.limb.LH.free && this.limb.RH.free && !this.dyno && (!this.manual || !isH(this.manual.l)) && !(this.move && isH(this.move.l))) return this.fall('slip');
    // 岩钉
    if (inp.q && !this.move) { if (P.inv.piton > 0) { this.hammer = this.hammer || { t: 0 }; } else this.emit('noPiton'); } if (this.hammer) { const H = this.hammer, k = Math.floor(H.t / 0.42); H.t += dt; if (Math.floor(H.t / 0.42) !== k) this.emit('hammer', { p: this.chestP() }); if (H.t > 1.7) { this.hammer = null; this.place(); } }
    this.peak = Math.max(this.peak, this.hip.h); if (D.auto && this.w.H > 8 && this.hip.h > (this.pitons.length ? this.pitons[this.pitons.length - 1].h + 4.5 : 3.2) && P.inv.piton >= 0 && !this.move) this.place(true);
    this.solveBody(dt); this.animate(dt); P.pos.copy(this.pose.hip).addScaledVector(UPV, -0.92);
  }
  /* 一只手滑脱：若另一只手还在，自动尝试就近重抓 */
  rescue(l) { const L = this.limb[l]; const o = this.limb[l === 'LH' ? 'RH' : 'LH']; this.manual = null; if (o.free) return; const b = this.best(l, L.c.a, L.c.h - 0.15, 0.6, L.c.hold); const c = b && this.fit({ ...this.coords(), [l]: b }).r < 0.05 ? b : null; if (c) { this.move = null; this.go(l, c, 0.28); this.shakeT = 0.5; } else this.fall('slip'); }
  place(auto) { const P = this.g.player, a = this.hip.a + 0.32, h = this.hip.h + 0.42, s = this.sm(a, h); const p = { a, h, p: s.p, n: s.n, auto }; this.pitons.push(p); if (!auto) P.inv.piton--; this.emit('piton', p); }
  chestP() { return this.pose.hip.clone().addScaledVector(UPV, 0.4); }
  ledgeAbove() { const w = this.w; for (const L of w.ledges) { if (!L.big) continue; const u = Math.abs(this.hip.a - L.a) / L.w; if (u < 0.75 && Math.max(this.limb.LH.c.h, this.limb.RH.c.h) > L.h - 0.35 && this.hip.h < L.h) return L; } return null; }
  mantle(L) { const w = this.w; this.on = false; const h = L ? L.h : w.H, a = this.hip.a; const off = L ? w.offset(a, h - 0.3) - 0.85 : w.offset(a, w.H - 0.7) - 1.9; const p = v(...w.world(a, 0, off)); p.y = this.g.world.ground(p.x, p.z, w.y + h + 1.0); this.g.player.startMantle(this.pose, p, this.nw.clone(), !L ? 'top' : 'ledge', w); if (!L) this.pitons = []; else this.keepRope = w; }
  exit(why) { this.on = false; const p = v(...this.w.world(this.hip.a, 0, this.w.offset(this.hip.a, 0.6) + 0.5)); p.y = this.g.world.ground(p.x, p.z, this.w.y + 1.2); this.pitons = []; this.g.player.land(p, Math.atan2(-this.nw.x, -this.nw.z)); this.emit('dismount'); }
  fall(why, vel) { this.on = false; this.g.walls.glow.value.w = 0; const P = this.g.player; const last = this.pitons[this.pitons.length - 1]; P.startFall(this.pose.hip, vel || this.nw.clone().multiplyScalar(1.3), last ? { p: last.p.clone().addScaledVector(this.nw, 0.06), len: Math.max(1.4, last.p.distanceTo(this.pose.hip) + 0.5), w: this.w, pts: this.pitons.map(q => q.p) } : null); this.keepRope = last ? this.w : null; this.emit('fall', { why, roped: !!last }); }
  leap(d, mx, mz) { // 动态跳跃：抛物线飞向目标岩点
    const l = Math.hypot(mx, mz) || 1, da = mx / l, dh = Math.max(mz, 0.35) / l, R = lerp(0.8, 1.9, d.p); const ta = this.hip.a + da * R, th = this.hip.h + 0.75 + dh * R * 0.8; let b = null, bs = 9; this.w.near(ta, th, 0.6, (o) => { const s = Math.hypot(o.a - ta, o.h - th) + (1 - o.q) * 0.5; if (s < bs) { bs = s; b = o; } }); if (!b) { this.emit('dynoNo'); return; } this.g.player.stamina -= 7; const good = d.p > 0.62 && d.p < 0.96; this.on = false; this.g.player.startLeap(this, b, good); this.emit('leap'); }
  catchHold(b, good) { const w = this.w; this.on = true; this.hip = { a: b.a, h: b.h - 0.95, o: 0 }; this.move = null; this.manual = null; this.dyno = null; for (const l of LIMBS) { const [da, dh] = IDEAL[l]; let c; if (isH(l)) { c = l === 'RH' ? this.hd(b) : (this.best(l, b.a - 0.35, b.h, 0.5, b) || this.hd(b)); } else c = this.best(l, b.a + da, b.h - 1.65, 0.4) || this.sm(b.a + da, Math.max(0.2, b.h - 1.6)); this.limb[l] = { c, pump: Math.min(0.85, this.limb[l].pump + (good ? 0.12 : 0.35)), pos: this.target(l, c), t0: this.t }; } this.solveBody(1); this.g.anim.ease(0.18); this.emit('leapOK', { good }); }
  solveBody(dt) { const f = this.fit(this.coords(), this.leanA, this.leanH), k = dt >= 1 ? 1 : 1 - Math.exp(-7.5 * dt); const m = this.move && isH(this.move.l) ? this.move : null; let a = f.a, h = f.h; if (m) { a += (m.c.a - this.hip.a) * 0.16; h += Math.max(0, m.c.h - this.hip.h - 0.7) * 0.24; } this.hip.a = lerp(this.hip.a, a, k); this.hip.h = lerp(this.hip.h, h, k); const w = this.w; let o = -99, oc = -99; for (const da of [-0.17, 0, 0.17]) { for (const dh of [-0.25, 0, 0.18]) o = Math.max(o, w.offset(this.hip.a + da, clamp(this.hip.h + dh, 0, w.H - 0.75))); for (const dh of [0.32, 0.5, 0.68]) oc = Math.max(oc, w.offset(this.hip.a + da, clamp(this.hip.h + dh, 0, w.H - 0.75))); } this.hip.o = lerp(this.hip.o || o + 0.3, o + 0.26, k); this.co = lerp(this.co ?? oc + 0.26, oc + 0.25, k); }
  animate(dt) {
    const p = this.pose, w = this.w, n = this.nw, r = this.rw, H = this.hip, t = this.t; const br = Math.sin(t * lerp(2, 4.5, this.hot || 0)) * 0.006; p.hip.set(...w.world(H.a, H.h + br, H.o)); const lh = this.limb.LH, rh = this.limb.RH;
    const hm = (lh.pos.clone().add(rh.pos)).multiplyScalar(0.5).sub(p.hip); const roll = clamp(hm.dot(r) * 0.55, -0.4, 0.4); const mv = this.move && isH(this.move.l) ? this.move.l : this.manual && isH(this.manual.l) ? this.manual.l : null; this.tw = damp(this.tw || 0, mv ? (mv === 'LH' ? 1 : -1) * 0.30 : 0, 6, dt); this.rl = damp(this.rl || 0, roll, 6, dt);
    const out = (this.co - H.o) / 0.5; const up = UPV.clone().addScaledVector(n, clamp(out, -0.6, 0.9)).addScaledVector(r, this.rl).normalize(); const face = n.clone().negate(); const mk = (up, tw, q) => { const z = face.clone().addScaledVector(up, -face.dot(up)).normalize(), x = v().crossVectors(up, z); _m.makeBasis(x, up, z); q.setFromRotationMatrix(_m); q.multiply(_q.setFromAxisAngle(UPV, tw)); }; mk(up, this.tw * 0.35, p.hipQ); mk(up, this.tw, p.chQ);
    // 头：看向正在移动的手 / 上方路线
    const look = this.move ? this.move.to : this.manual ? this.limb[this.manual.l].pos : lh.pos.clone().lerp(rh.pos, 0.5).addScaledVector(UPV, 0.4); const hp = p.hip.clone().addScaledVector(up, 0.66); const d = look.clone().sub(hp).addScaledVector(n, -0.25).normalize(); const hz = d, hx = v().crossVectors(UPV, hz).normalize(), hu = v().crossVectors(hz, hx); _m.makeBasis(hx, hu, hz); _q.setFromRotationMatrix(_m); p.hdQ.slerp(_q, 1 - Math.exp(-6 * dt));
    const sh = this.hot > 0.6 ? (this.hot - 0.6) * 0.012 : 0;
    for (const l of LIMBS) { const L = this.limb[l], s = l[0], hand = isH(l), T = p[s], x = s === 'L' ? -1 : 1; if (!L.free) L.pos.lerp(this.target(l, L.c), 1 - Math.exp(-20 * dt)); const q = L.pos; if (hand) { T.hand.copy(q); if (sh) T.hand.add(v(noise2(t * 23, x) * sh, noise2(t * 27, x + 5) * sh, 0)); if (this.shakeL === l) {} if (w.ice) { const sw = L.swing || 0; T.hf.copy(n).negate().multiplyScalar(0.92).addScaledVector(UPV, 0.30 + sw * 0.5).normalize(); T.hb.copy(r).multiplyScalar(x).addScaledVector(UPV, 0.1).normalize(); /* 杆身向上，微微后仰 */ T.hf.addScaledVector(UPV, -sw * 0.2).normalize(); } else { T.hf.copy(UPV).multiplyScalar(0.82).addScaledVector(n, -0.55).addScaledVector(r, -x * 0.12).normalize(); T.hb.copy(n).addScaledVector(UPV, 0.45).normalize(); } T.elbow.copy(r).multiplyScalar(x * 0.85).addScaledVector(UPV, -0.75).addScaledVector(n, 0.45); } else { T.foot.copy(q); T.ff.copy(n).negate().addScaledVector(r, x * 0.42).addScaledVector(UPV, w.ice ? 0.06 : -0.10).normalize(); T.fu.copy(UPV).addScaledVector(n, 0.12); T.toe = 0; T.knee.copy(n).multiplyScalar(0.55).addScaledVector(r, x * 0.85).addScaledVector(UPV, 0.45); } }
    if (this.hammer) { const k = Math.abs(Math.sin(this.hammer.t * Math.PI / 0.42)); p.R.hand.copy(p.hip).addScaledVector(r, 0.30 + k * 0.12).addScaledVector(UPV, 0.38 + k * 0.14).addScaledVector(n, 0.02 + k * 0.16); }
    this.g.anim.finish(p, dt);
  }
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
