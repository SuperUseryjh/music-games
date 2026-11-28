import { clamp } from '../util';
import { V } from '../core/view';
import { G } from '../core/runtime';
import { PIPA_CHARS } from '../core/assets';

/** 琵琶曲专属：用户提供的 6 张原图卡片常驻屏幕左侧，每 12s 轮换（不随相机移动）。 */
export function drawPipaDeco() {
  if (!PIPA_CHARS.length) return;
  const ctx = V.ctx;
  const { W, H, S } = V;
  const gt = G.state === 'playing' ? G.s / G.world.speed : 0;
  const each = 12;
  const fade = 0.8;
  const k = Math.floor(gt / each) % PIPA_CHARS.length;
  const im = PIPA_CHARS[k];
  if (!im || !im.naturalWidth) return;
  const u = gt % each;
  let al = 1;
  if (u < fade) al = u / fade;
  else if (u > each - fade) al = (each - u) / fade;
  const w = Math.min(W * 0.34, 380 * S);
  const h = (w * im.naturalHeight) / im.naturalWidth;
  const x = 8 * S;
  const y = (H - h) / 2;
  const r = Math.min(14 * S, w * 0.06);
  ctx.save();
  ctx.globalAlpha = clamp(al, 0, 1) * 0.96;
  ctx.shadowColor = 'rgba(0,0,0,.65)';
  ctx.shadowBlur = 18 * S;
  ctx.shadowOffsetY = 4 * S;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
  ctx.fillStyle = '#071a17';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.clip();
  ctx.drawImage(im, x, y, w, h);
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
  ctx.lineWidth = 1.5 * S;
  ctx.strokeStyle = 'rgba(255,214,140,.55)';
  ctx.stroke();
  ctx.restore();
}
