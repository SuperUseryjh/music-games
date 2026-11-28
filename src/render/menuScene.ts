import { DIRS, lerp } from '../util';
import type { Palette } from '../types';
import { V } from '../core/view';
import { LEVELS } from '../data/levels';
import { diamond } from './shapes';

/** 开始界面：直接画真实关卡的前几段轨道，即「游戏开头」。 */
export function drawMenuScene(p: Palette, t: number) {
  const ctx = V.ctx;
  const { W, H, S, TW, TH } = V;
  const pts: { x: number; z: number; d?: number }[] = [];
  let x = 0;
  let z = 0;
  let d = 0;
  const segs = LEVELS[0] && LEVELS[0].segs ? LEVELS[0].segs.slice(0, 8) : [5, 4, 6, 4, 5, 4, 6, 5];
  pts.push({ x: 0, z: 0 });
  for (let i = 0; i < segs.length; i++) {
    const dir = i % 2;
    const dx = DIRS[dir][0];
    const dz = DIRS[dir][1];
    for (let k = 0; k < segs[i]; k++) {
      x += dx;
      z += dz;
      d++;
      pts.push({ x, z, d });
    }
  }
  const last = pts[pts.length - 1];
  const cc = { x: last.x / 2 - last.z / 2, y: -(last.x + last.z) / 2 };
  const camx = (cc.x * TW) / 2 + Math.sin(t * 0.25) * 20 * S;
  const camy = (cc.y * TH) / 2 + Math.sin(t * 0.32) * 14 * S;
  function pr(o: { x: number; z: number }) {
    return { x: W / 2 + ((o.x - o.z) * TW) / 2 - camx, y: H * 0.52 - ((o.x + o.z) * TH) / 2 - camy };
  }

  const q0 = pr(pts[0]);
  ctx.save();
  ctx.strokeStyle = p.ac;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = 0.1;
  ctx.lineWidth = 22 * S;
  ctx.shadowColor = p.ac;
  ctx.shadowBlur = 30 * S;
  ctx.beginPath();
  ctx.moveTo(q0.x, q0.y);
  for (let a = 1; a < pts.length; a++) {
    const qa = pr(pts[a]);
    ctx.lineTo(qa.x, qa.y);
  }
  ctx.stroke();
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 3 * S;
  ctx.shadowBlur = 12 * S;
  ctx.beginPath();
  ctx.moveTo(q0.x, q0.y);
  for (let b = 1; b < pts.length; b++) {
    const qb = pr(pts[b]);
    ctx.lineTo(qb.x, qb.y);
  }
  ctx.stroke();
  for (let c = 0; c < pts.length; c++) {
    const qp = pr(pts[c]);
    ctx.globalAlpha = 0.25 + 0.2 * Math.sin(t * 2 + c * 0.6);
    ctx.fillStyle = p.ac;
    diamond(qp.x, qp.y, 7 * S, 4 * S);
    ctx.fill();
  }
  const idx = (t * 3) % (pts.length - 1);
  const fi = Math.floor(idx);
  const fr = idx - fi;
  const A = pr(pts[fi]);
  const B = pr(pts[Math.min(fi + 1, pts.length - 1)]);
  const hx = lerp(A.x, B.x, fr);
  const hy = lerp(A.y, B.y, fr);
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 30 * S;
  ctx.shadowColor = p.ac2;
  ctx.fillStyle = '#fff';
  diamond(hx, hy, 15 * S, 10 * S);
  ctx.fill();
  ctx.restore();
}
