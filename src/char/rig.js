/* 骨架定义（绑定姿势，米制，面朝 +z）。所有骨骼在世界空间直接求解，绑定旋转为单位四元数。 */
const s35 = Math.sin(35 * Math.PI / 180), c35 = Math.cos(35 * Math.PI / 180);
export const UP = 0.285, LO = 0.262, TH = 0.425, SH = 0.42;
const L = (x) => ({ clav: [0.035 * x, 1.425, 0], arm: [0.178 * x, 1.42, -0.012], fore: [(0.178 + UP * c35) * x, 1.42 - UP * s35, -0.012], hand: [(0.178 + (UP + LO) * c35) * x, 1.42 - (UP + LO) * s35, -0.012], thigh: [0.092 * x, 0.925, 0], shin: [0.1 * x, 0.5, 0.012], foot: [0.104 * x, 0.082, -0.015], toe: [0.108 * x, 0.03, 0.115] });
export const J = { hips: [0, 0.95, 0], spine: [0, 1.08, -0.004], chest: [0, 1.25, -0.012], neck: [0, 1.475, -0.005], head: [0, 1.555, 0.012], L: L(1), R: L(-1) };
export const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'clavL', 'armL', 'foreL', 'handL', 'clavR', 'armR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'toeL', 'thighR', 'shinR', 'footR', 'toeR'];
export const BI = Object.fromEntries(BONES.map((b, i) => [b, i]));
export const BIND = BONES.map(b => { const m = b.match(/^(clav|arm|fore|hand|thigh|shin|foot|toe)([LR])$/); return m ? J[m[2]][m[1]] : J[b]; });
export const ADIR = [c35, -s35, 0];
