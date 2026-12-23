/* 岩壁网格生成 */
import { meshWall } from './wallfn.js';
onmessage = (e) => { const out = e.data.map(w => meshWall(w, w.W > 60 ? 0.2 : 0.15)), tr = []; out.forEach(c => c.forEach(q => tr.push(q.P.buffer, q.N.buffer))); postMessage({ type: 'walls', out }, tr); };
