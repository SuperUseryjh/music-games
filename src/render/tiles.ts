import { TAU, clamp } from '../util';
import type { Palette } from '../types';
import { V, project } from '../core/view';
import { G } from '../core/runtime';
import { trackLift } from '../core/geometry';
import { diamond } from './shapes';
import { save } from '../core/storage';

/** 画出全部可见瓦片：立体侧面 + 顶面 + 检查点 / 终点 / 引导箭头 / 荷叶 / 宝石。 */
export function drawTiles(p: Palette, t: number, pulse: number) {
  const ctx = V.ctx;
  const { W, H, S, TW, TH, DEP, CS } = V;
  const L = G.world.L;
  const cullX = TW * CS * 3;
  const cullY = TH * CS * 6;
  const list = G.world.list;

  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    const cl = L.frog && c.pd !== undefined ? trackLift(c.pd) : 0;
    const pr = project(c.x, c.z, cl);
    if (pr.x < -cullX || pr.x > W + cullX || pr.y < -cullY || pr.y > H + cullY) continue;

    if (c.gap) {
      ctx.save();
      ctx.setLineDash([5 * S, 5 * S]);
      ctx.strokeStyle = 'rgba(255,120,150,.28)';
      ctx.lineWidth = 1.3 * S;
      diamond(pr.x, pr.y + DEP * CS * 0.5, TW * CS * 0.82, TH * CS * 0.82);
      ctx.stroke();
      ctx.restore();
      continue;
    }

    const bx = pr.x;
    const lx = pr.x - (TW * CS) / 2;
    const rx = pr.x + (TW * CS) / 2;
    const bottom = pr.y + (TH * CS) / 2;

    ctx.beginPath();
    ctx.moveTo(rx, pr.y);
    ctx.lineTo(bx, bottom);
    ctx.lineTo(bx, bottom + DEP * CS);
    ctx.lineTo(rx, pr.y + DEP * CS);
    ctx.closePath();
    ctx.fillStyle = p.side1;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(bx, bottom);
    ctx.lineTo(lx, pr.y);
    ctx.lineTo(lx, pr.y + DEP * CS);
    ctx.lineTo(bx, bottom + DEP * CS);
    ctx.closePath();
    ctx.fillStyle = p.side2;
    ctx.fill();

    const near = clamp(1 - (Math.abs(pr.x - W / 2) / W + Math.abs(pr.y - H * 0.6) / H) * 1.4, 0, 1);
    diamond(pr.x, pr.y, TW * CS, TH * CS);
    const gr = ctx.createLinearGradient(
      pr.x - (TW * CS) / 2,
      pr.y - (TH * CS) / 2,
      pr.x + (TW * CS) / 2,
      pr.y + (TH * CS) / 2
    );
    gr.addColorStop(0, p.t2);
    gr.addColorStop(1, p.t1);
    ctx.fillStyle = gr;
    ctx.fill();
    ctx.strokeStyle = p.edge;
    ctx.globalAlpha = 0.3 + 0.45 * near + 0.2 * pulse;
    ctx.lineWidth = 1.1 * S;
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (c.cp) {
      ctx.save();
      ctx.strokeStyle = p.ac2;
      ctx.lineWidth = 2.4 * S;
      ctx.shadowColor = p.ac2;
      ctx.shadowBlur = 14 * S;
      ctx.globalAlpha = 0.65 + 0.35 * Math.sin(t * 4);
      diamond(pr.x, pr.y, TW * CS * 0.62, TH * CS * 0.62);
      ctx.stroke();
      ctx.restore();
    }

    if (c.goal) {
      ctx.save();
      ctx.shadowColor = p.ac2;
      ctx.shadowBlur = 22 * S;
      ctx.fillStyle = p.ac2;
      ctx.font = '700 ' + 22 * S + 'px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('♛', pr.x, pr.y - 14 * S);
      ctx.restore();
    }

    if (c.corner && save.assist && c.arrow >= 0) {
      ctx.save();
      ctx.translate(pr.x, pr.y);
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = p.ac;
      ctx.lineWidth = 2 * S;
      const a = c.arrow === 0 ? 0 : Math.PI;
      const cx = Math.cos(a) * 7 * S;
      const cy = Math.sin(a) * 4 * S;
      ctx.beginPath();
      ctx.moveTo(-cx * 0.6, -cy * 0.6);
      ctx.lineTo(cx, cy);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx - Math.cos(a - 0.6) * 6 * S, cy - Math.sin(a - 0.6) * 4 * S);
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx - Math.cos(a + 0.6) * 6 * S, cy - Math.sin(a + 0.6) * 4 * S);
      ctx.stroke();
      ctx.restore();
    }

    if (c.frogJump) {
      const fr = TW * CS * 0.36;
      const er = TH * CS * 0.3;
      const ly = pr.y - 2 * S;
      ctx.save();
      ctx.shadowColor = p.ac;
      ctx.shadowBlur = 12 * S;
      ctx.fillStyle = 'rgba(70,190,105,.92)';
      ctx.beginPath();
      ctx.ellipse(pr.x, ly, fr, er, 0, 0, TAU);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = p.ac;
      ctx.lineWidth = 1.4 * S;
      ctx.stroke();
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.moveTo(pr.x, ly);
      ctx.lineTo(pr.x + fr * 0.88, ly - er * 0.55);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(235,255,240,.9)';
      ctx.beginPath();
      ctx.arc(pr.x - fr * 0.34, ly - er * 0.34, 2.2 * S, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    if (c.gem && !c.gem.taken) {
      const gy = pr.y - 12 * S - 4 * S * Math.sin(t * 3 + c.gem.d);
      ctx.save();
      ctx.shadowColor = p.ac2;
      ctx.shadowBlur = 16 * S;
      ctx.fillStyle = p.ac2;
      ctx.beginPath();
      ctx.moveTo(pr.x, gy - 7 * S);
      ctx.lineTo(pr.x + 5 * S, gy);
      ctx.lineTo(pr.x, gy + 7 * S);
      ctx.lineTo(pr.x - 5 * S, gy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.beginPath();
      ctx.moveTo(pr.x, gy - 7 * S);
      ctx.lineTo(pr.x, gy);
      ctx.lineTo(pr.x - 5 * S, gy);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
}
