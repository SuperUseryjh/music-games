import { TAU, clamp } from '../util';
import type { Palette } from '../types';
import { V, project } from '../core/view';
import { G } from '../core/runtime';
import { liftAt, trackLift } from '../core/geometry';
import { save } from '../core/storage';

/** 前方引导线 + 下一个拐角的落点圈。 */
export function drawGuide(p: Palette) {
  const ctx = V.ctx;
  const { S, TW, TH, CS } = V;
  if (G.state === 'menu' || G.state === 'dead' || G.state === 'win') return;
  const w = G.world;
  const n = Math.ceil((save.assist ? 18 : 7) / CS);
  const pts = [];
  const start = Math.max(1, Math.ceil(G.s));
  pts.push(project(G.vhead.x, G.vhead.z, G.vhead.lift));
  for (let k = start; k <= Math.min(w.total, Math.ceil(G.s) + n); k++) {
    const c = w.pathList[k - 1];
    if (!c || c.c.gap) continue;
    pts.push(project(c.x, c.z, (w.L.frog ? trackLift : liftAt)(k)));
  }
  if (pts.length > 1) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = p.ac;
    ctx.globalAlpha = save.assist ? 0.14 : 0.09;
    ctx.lineWidth = 13 * S;
    ctx.shadowColor = p.ac;
    ctx.shadowBlur = 18 * S;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
    ctx.globalAlpha = save.assist ? 0.55 : 0.3;
    ctx.lineWidth = 2.2 * S;
    ctx.shadowBlur = 8 * S;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y);
    ctx.stroke();
    ctx.restore();
  }

  if (G.nextTurn < w.turns.length && G.state === 'playing') {
    const tn = w.turns[G.nextTurn];
    const d = tn.d - G.s;
    const pr = project(tn.x, tn.z, w.L.frog ? trackLift(tn.d) : 0);
    const prog = clamp(d / (w.L.tpb * 2), 0, 1);
    const r = TW * (0.32 + prog * 0.85);
    ctx.save();
    ctx.strokeStyle = p.ac2;
    ctx.lineWidth = 2.6 * S;
    ctx.shadowColor = p.ac2;
    ctx.shadowBlur = 18 * S;
    ctx.globalAlpha = clamp(1 - prog * 0.65, 0.25, 1);
    ctx.beginPath();
    ctx.ellipse(pr.x, pr.y, r, (r * TH) / TW, 0, 0, TAU);
    ctx.stroke();
    const g = ctx.createLinearGradient(pr.x, pr.y, pr.x, pr.y - 70 * S);
    g.addColorStop(0, p.ac2);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.18;
    ctx.strokeStyle = g;
    ctx.beginPath();
    ctx.moveTo(pr.x, pr.y);
    ctx.lineTo(pr.x, pr.y - 70 * S);
    ctx.stroke();
    ctx.restore();
  }
}

/** 线头拖尾：外层光晕 + 内层实线。 */
export function drawTrail(p: Palette) {
  const ctx = V.ctx;
  const S = V.S;
  if (G.trail.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const fade = G.state === 'dying' ? clamp(1 - G.dieT / 0.85, 0, 1) : 1;
  ctx.globalAlpha = 0.32 * fade;
  ctx.strokeStyle = p.glow;
  ctx.lineWidth = 15 * S;
  ctx.shadowColor = p.glow;
  ctx.shadowBlur = 24 * S;
  ctx.beginPath();
  for (let i = 0; i < G.trail.length; i++) {
    const q = project(G.trail[i].x, G.trail[i].z, G.trail[i].lift);
    if (i === 0) ctx.moveTo(q.x, q.y);
    else ctx.lineTo(q.x, q.y);
  }
  ctx.stroke();
  ctx.globalAlpha = 0.95 * fade;
  ctx.strokeStyle = p.line;
  ctx.lineWidth = 4.2 * S;
  ctx.shadowBlur = 10 * S;
  ctx.beginPath();
  for (let j = 0; j < G.trail.length; j++) {
    const r = project(G.trail[j].x, G.trail[j].z, G.trail[j].lift);
    if (j === 0) ctx.moveTo(r.x, r.y);
    else ctx.lineTo(r.x, r.y);
  }
  ctx.stroke();
  ctx.restore();
}
