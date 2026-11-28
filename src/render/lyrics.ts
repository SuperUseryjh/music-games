import { nowSec } from '../util';
import { V, project } from '../core/view';
import { G } from '../core/runtime';

export interface LyricDrop {
  x: number;
  z: number;
  side: number;
  text: string;
  t0: number;
  ox?: number;
  qx?: number;
}

/** 逐字歌词：到拐角才从天上掉下来，落在拐角「外侧」的空地，不压轨道。 */
export function spawnLyric(i: number, txt: string | null | undefined) {
  if (!txt) return;
  const t = G.world.turns[i];
  if (!t) return;
  const side = (G.world.L.startDir + i) % 2 === 0 ? 1 : -1;
  G.lyricDrops.push({ x: t.x, z: t.z, side, text: String(txt), t0: G.frameT || nowSec() });
  if (G.lyricDrops.length > 8) G.lyricDrops.shift();
}

export function drawLyrics(t: number) {
  const ctx = V.ctx;
  const { W, H, S } = V;
  if (!G.lyricDrops.length) return;
  const FALL = 0.52;
  const HOLD = 1.25;
  const FADE = 0.45;
  const LIFE = FALL + HOLD + FADE;
  const keep: LyricDrop[] = [];
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < G.lyricDrops.length; i++) {
    const d = G.lyricDrops[i];
    const age = t - d.t0;
    if (age >= LIFE) continue;
    keep.push(d);
    if (age < 0) continue;
    const q = project(d.x, d.z, 0);
    const ty = q.y - 4 * S;
    /* 菱形半宽 34*S，字半宽约 19*S；侧移 72*S 让字内边缘仍在轨道之外。
       相机移动后若屏幕边缘放不下，就整个字不画，绝不 clamp 回轨道上。 */
    const ox = q.x + d.side * 72 * S;
    if (ox < 46 * S || ox > W - 46 * S) continue;
    d.ox = ox;
    d.qx = q.x;
    let y = ty;
    let a = 1;
    let sc = 1;
    let rot = 0;
    if (age < FALL) {
      const u = age / FALL;
      const e = 1 - Math.pow(1 - u, 3);
      y = ty - H * 0.82 * (1 - e);
      a = Math.min(1, u * 4);
      sc = 1.35 - 0.35 * e;
      rot = (1 - e) * -0.18;
    } else if (age > FALL + HOLD) {
      const v = (age - FALL - HOLD) / FADE;
      a = 1 - v;
      y = ty - v * 46 * S;
      sc = 1 + v * 0.12;
    }
    const fs = Math.round(38 * S * (d.text.length > 2 ? 0.68 : 1));
    /* 落定后拉一条极淡的短线连回拐角，线段完全在菱形之外，不遮轨道。 */
    if (age >= FALL * 0.75 && Math.abs(ox - q.x) > 50 * S) {
      ctx.save();
      ctx.globalAlpha = a * 0.22;
      ctx.strokeStyle = G.world.L.p.ac;
      ctx.lineWidth = 1.2 * S;
      ctx.beginPath();
      ctx.moveTo(q.x + d.side * 36 * S, ty);
      ctx.lineTo(ox - d.side * 22 * S, ty);
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.translate(ox, y);
    ctx.rotate(rot);
    ctx.scale(sc, sc);
    ctx.globalAlpha = a;
    ctx.font = '800 ' + fs + 'px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
    ctx.lineWidth = 5 * S;
    ctx.strokeStyle = 'rgba(3,10,22,.88)';
    ctx.strokeText(d.text, 0, 0);
    ctx.shadowColor = G.world.L.p.ac;
    ctx.shadowBlur = 18 * S;
    ctx.fillStyle = '#fff';
    ctx.fillText(d.text, 0, 0);
    ctx.restore();
  }
  ctx.restore();
  G.lyricDrops = keep;
}
