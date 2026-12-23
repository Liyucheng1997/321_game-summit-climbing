/* 登山者网格生成 */
import { bakeClimber } from './bake.js';
onmessage = () => { const c = bakeClimber(); postMessage({ type: 'climber', ...c }, [c.pos.buffer, c.nrm.buffer, c.bi.buffer, c.bw.buffer, c.am.buffer, c.idx.buffer]); };
