import { V } from '../core/view';

/** 等距菱形（瓦片 / 宝石 / 线头共用）。 */
export function diamond(px: number, py: number, w: number, h: number) {
  const ctx = V.ctx;
  ctx.beginPath();
  ctx.moveTo(px, py - h / 2);
  ctx.lineTo(px + w / 2, py);
  ctx.lineTo(px, py + h / 2);
  ctx.lineTo(px - w / 2, py);
  ctx.closePath();
}
