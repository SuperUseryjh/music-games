import type { Palette } from '../types';
import { V, ensureStars } from '../core/view';

/** 背景：三段渐变 + 上浮星点 + 中心径向光晕（雨爱关再加斜雨）。 */
export function drawBackground(p: Palette, t: number, pulse: number) {
  const ctx = V.ctx;
  const { W, H, S } = V;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, p.s1);
  g.addColorStop(0.58, p.s2);
  g.addColorStop(1, p.s3);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  ensureStars();
  const stars = V.stars!;
  ctx.save();
  for (let i = 0; i < stars.length; i++) {
    const st = stars[i];
    const y = (st.y * H + t * st.sp * 7) % H;
    ctx.globalAlpha = st.a * (0.6 + 0.4 * Math.sin(t * 1.6 + i));
    ctx.fillStyle = '#fff';
    ctx.fillRect(st.x * W, y, st.r * S + 0.5, st.r * S + 0.5);
  }
  ctx.globalAlpha = 1;
  const rg = ctx.createRadialGradient(W / 2, H * 0.5, 0, W / 2, H * 0.5, Math.max(W, H) * 0.7);
  rg.addColorStop(0, p.ac);
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = 0.055 + 0.05 * pulse;
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 1;
  ctx.restore();

  if (p.rain) {
    ctx.save();
    ctx.strokeStyle = 'rgba(175,215,255,.17)';
    ctx.lineWidth = 1.1 * S;
    for (let r = 0; r < 80; r++) {
      const rx = ((r * 137.5 + t * (70 + (r % 4) * 22)) % (W + 160)) - 80;
      const ry = ((r * 211.3 + t * (360 + (r % 5) * 45)) % (H + 160)) - 80;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 7 * S, ry + 20 * S);
      ctx.stroke();
    }
    ctx.restore();
  }
}
