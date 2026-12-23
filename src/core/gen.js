/* 后台生成 + IndexedDB 缓存：键为各生成器源码哈希，第二次进游戏秒开 */
import terrainSrc from '../world/gen.worker.js?worker';
import wallsSrc from '../world/walls.worker.js?worker';
import climberSrc from '../char/bake.worker.js?worker';
const SRC = { far: terrainSrc, near: terrainSrc, walls: wallsSrc, climber: climberSrc };
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
const idb = () => new Promise((res, rej) => { const q = indexedDB.open('summit-cache', 1); q.onupgradeneeded = () => q.result.createObjectStore('w'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
function run(kind, arg, onP) { return new Promise((res, rej) => { const w = new Worker(URL.createObjectURL(new Blob([SRC[kind]], { type: 'text/javascript' }))); w.onmessage = (e) => { if (e.data.type === 'progress') onP?.(e.data); else { res(e.data); w.terminate(); } }; w.onerror = (e) => rej(new Error('生成器出错：' + e.message)); w.postMessage(arg); }); }
export async function generate(kind, arg = kind, onP) {
  const key = hash(SRC[kind] + (kind === 'walls' ? JSON.stringify(arg) : '')); let db;
  try { db = await idb(); const v = await new Promise((r, j) => { const q = db.transaction('w').objectStore('w').get(kind); q.onsuccess = () => r(q.result); q.onerror = j; }); if (v && v.key === key) { onP?.({ p: 1 }); return v.data; } } catch (e) { /* 隐私模式等：直接生成 */ }
  const data = await run(kind, arg, onP); try { if (db) db.transaction('w', 'readwrite').objectStore('w').put({ key, data }, kind); } catch (e) { /* 存不下就算了 */ } return data;
}
