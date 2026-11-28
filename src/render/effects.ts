import { TAU, clamp } from '../util';
import { V, project } from '../core/view';
import { G } from '../core/runtime';

/** 拐弯 / 吃宝石 / 死亡时的粒子爆点。 */
export function burst(n: number, col?: string, pow?: number) {
  const color = col || G.world.L.p.ac;
  const p = project(G.vhead.x, G.vhead.z, G.vhead.lift);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU;
    const sp = (Math.random() * 0.8 + 0.3) * (pow || 1) * 90 * V.S;
    G.parts.push({
      x: p.x,
      y: p.y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - 30 * V.S,
      life: 1,
      col: color,
      sz: Math.random() * 3 + 1.5 * V.S
    });
  }
}

export function drawParts() {
  const ctx = V.ctx;
  ctx.save();
  for (let i = 0; i < G.parts.length; i++) {
    const q = G.parts[i];
    ctx.globalAlpha = clamp(q.life, 0, 1);
    ctx.fillStyle = q.col;
    ctx.fillRect(q.x - q.sz / 2, q.y - q.sz / 2, q.sz, q.sz);
  }
  ctx.restore();
}
