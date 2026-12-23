/* 入口：画质、生成、装配与主循环 */
import * as THREE from 'three';
import { generate } from './core/gen.js';
import { Gfx } from './render/gfx.js';
import { makeTextures } from './render/textures.js';
import { Terrain } from './world/terrain.js';
import { Nature } from './world/nature.js';
import { Walls } from './world/walls.js';
import { World, Weather } from './world/world.js';
import { makeWater } from './world/water.js';
import { Climber } from './char/climber.js';
import { Game } from './game/game.js';
const Q = new URLSearchParams(location.search), $ = (i) => document.getElementById(i), tick = () => new Promise(r => setTimeout(r));
const PRESET = {
  low: { px: 1, scale: 0.62, shadow: 1024, vol: 0.34, steps: 20, rays: 0, ao: false, grass: 0.18, trees: 14000, rocks: 2600, lod0: 22, lod1: 90, leaf: 16, tex: 512 },
  medium: { px: 1, scale: 0.8, shadow: 1536, vol: 0.4, steps: 28, rays: 1, ao: true, grass: 0.42, trees: 20000, rocks: 4000, lod0: 32, lod1: 130, leaf: 8, tex: 1024 },
  high: { px: 1.25, scale: 0.9, shadow: 2048, vol: 0.5, steps: 40, rays: 1, ao: true, grass: 0.8, trees: 28000, rocks: 5600, lod0: 44, lod1: 180, leaf: 8, tex: 1024 },
  ultra: { px: 2, scale: 1, shadow: 3072, vol: 0.6, steps: 56, rays: 1, ao: true, grass: 1, trees: 34000, rocks: 7000, lod0: 60, lod1: 240, leaf: 8, tex: 1024 },
};
const TIPS = ['停下来站稳，双手就会慢慢恢复。', '沾着镁粉的岩点，前人都从那里过。', '褐红色的石头是松的，别在上面久留。', '日出前后，山谷里会起雾。', '在半空岩台上睡一晚，第二天早上会看见不一样的山。', '滑坠时按住空格，用冰镐制动。'];
async function boot() {
  const bar = $('ldB').firstElementChild, txt = $('ldT'); $('ldI').textContent = TIPS[Math.random() * TIPS.length | 0]; const prog = (p, t) => { bar.style.width = p * 100 + '%'; if (t) txt.textContent = t; };
  let st = {}; try { st = JSON.parse(localStorage.getItem('summit_save_v2'))?.settings || {}; } catch (e) { /* 无存档 */ } const gfx = new Gfx($('c')); if (!gfx.r.capabilities.isWebGL2 || !gfx.r.extensions.get('EXT_color_buffer_float')) throw new Error('需要支持 WebGL2 浮点渲染的显卡与浏览器'); gfx.r.extensions.get('OES_texture_float_linear');
  const gl = gfx.r.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'), gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ''; const auto = /RTX|RX [67]\d|Apple M|Radeon Pro|Arc/i.test(gpu) ? 'high' : /GTX|RX|NVIDIA/i.test(gpu) ? 'medium' : 'low'; const want = Q.get('q') || st.quality || 'auto'; const q0 = PRESET[want] || PRESET[auto]; Object.assign(gfx.q, { ao: q0.ao, vol: q0.vol, steps: q0.steps, shadow: q0.shadow, rays: q0.rays }); gfx.buildShadows();
  let np = 0; const pf = generate('far'), pc = generate('climber'), pn = generate('near', 'near', (p) => { np = Math.max(np, p.p || 0); prog(0.05 + np * 0.55, p.t); }); prog(0.04, '调配岩石与积雪'); await makeTextures(gfx, q0.tex, tick);
  const [n, f] = await Promise.all([pn, pf]); prog(0.64, '打磨岩壁'); const T = new Terrain(gfx, n, f.H); T.leaf = q0.leaf; gfx.scene.add(T.mesh); gfx.casters.push(T.mesh); const wm = await generate('walls', n.walls); await tick(); prog(0.74, '播种森林'); const nat = new Nature(gfx, T, q0); await nat.build(tick); gfx.casters.push(...nat.casters); const walls = new Walls(gfx, n.walls, wm.out); gfx.casters.push(...walls.casters); await tick(); prog(0.84, '搭起帐篷'); const world = new World(gfx, T, nat, walls, n); world.build(); gfx.water.add(makeWater(gfx)); await tick(); prog(0.9, '系好鞋带'); const climber = new Climber(gfx, await pc); const weather = new Weather(gfx);
  gfx.onShadowPass = (i) => { if (i < 0) { T.select(gfx.cam, T.fr); nat.fill(gfx.cam, T.fr, -1); } else { T.select(gfx.cam, null, [22, 110, 520][i]); nat.fill(gfx.cam, null, i, [26, 110, 430][i]); } };
  const G = window.G = new Game({ gfx, T, nat, walls, world, climber, weather, settings: { quality: 'auto' } }); G.THREE = THREE; G.gpu = gpu; let dyn = 1, ema = 16; const size = () => { const p = PRESET[G.S.quality] || PRESET[auto]; gfx.scale = clampN(p.scale * dyn, 0.4, 1); gfx.resize(innerWidth, innerHeight, Math.min(devicePixelRatio || 1, p.px)); }; const clampN = (x, a, b) => Math.max(a, Math.min(b, x)); G.setQuality = (k) => { const p = PRESET[k] || PRESET[auto]; const sh = gfx.q.shadow !== p.shadow; Object.assign(gfx.q, { ao: p.ao, vol: p.vol, steps: p.steps, shadow: p.shadow, rays: p.rays }); if (sh) gfx.buildShadows(); dyn = 1; size(); }; addEventListener('resize', size); size();
  G.draw = (dt) => { const c = gfx.cam; gfx.sky.update(c.position.y, weather.over, smoothN(420, 700, c.position.y)); T.update(c); walls.update(c); T.select(c, T.fr); nat.fill(c, T.fr, -1); { const p = G.player.pos; if (G._pp && G._pp.distanceTo(p) < 2) gfx.pd.subVectors(p, G._pp); else gfx.pd.set(0, 0, 0); (G._pp || (G._pp = new THREE.Vector3())).copy(p); } gfx.render(dt); if (G.snap) G.shot(); }; const smoothN = (a, b, x) => { const t = clampN((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  G.tick = (dt) => { G.frame(dt); G.draw(dt); }; prog(0.95, '等待日出'); for (let i = 0; i < 3; i++) { G.tick(0.016); await tick(); } prog(1); $('load').classList.remove('on'); document.body.classList.remove('booting');
  let last = performance.now(), adj = 0; const loop = () => { requestAnimationFrame(loop); const t = performance.now(), raw = t - last; last = t; if (G.manual) return; G.tick(Math.min(0.05, raw / 1000)); if (raw < 200 && !document.hidden) { ema += (raw - ema) * 0.04; adj += raw; if (adj > 2500 && G.S.quality === 'auto' && !Q.has('q')) { adj = 0; const o = dyn; if (ema > 22) dyn = Math.max(0.55, dyn * 0.88); else if (ema < 13 && dyn < 1) dyn = Math.min(1, dyn * 1.06); if (Math.abs(o - dyn) > 0.02) size(); } } G.ms = ema; }; loop(); window.ready = true;
}
boot().catch((e) => { console.error(e); $('ldT').textContent = '启动失败：' + (e.message || e); });
