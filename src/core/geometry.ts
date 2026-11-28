import { DIRS } from '../util';
import { G } from './runtime';
import { V } from './view';

/* 《小跳蛙》台阶高度与跳跃弧调参：改这两个数即可。 */
export const FROG_STEP = 28;
export const FROG_HOP = 0.85;

/** 赛道高度：纯阶梯。拐角格子与「转弯前」的轨道齐平，过了拐角才抬高一级。 */
export function trackLift(dist: number): number {
  const w = G.world;
  if (w && w.L.frog && w.jumpD && w.jumpD.length) {
    const step = FROG_STEP * V.S;
    let l = 0;
    for (let j = 0; j < w.jumpD.length; j++) if (dist > w.jumpD[j].d) l += step;
    return l;
  }
  return liftAt(dist);
}

/** 线头高度 = 轨道阶梯 + 一次跳跃弧：在拐角处起跳，冲到比下一段轨道更高处再落下。 */
export function liftAt(dist: number): number {
  const w = G.world;
  if (w && w.L.frog && w.jumpD && w.jumpD.length) {
    let l = trackLift(dist);
    const step = FROG_STEP * V.S;
    for (let j = 0; j < w.jumpD.length; j++) {
      const u = dist - w.jumpD[j].d;
      if (u > 0 && u < 1) l += step * FROG_HOP * Math.sin(Math.PI * u);
    }
    return l;
  }
  let l = 0;
  for (let i = 0; i < w.gapD.length; i++) {
    const g = w.gapD[i];
    const t = (dist - g.d + 0.62) / 1.24;
    if (t > 0 && t < 1) l += 32 * V.S * Math.sin(Math.PI * t);
  }
  if (w.jumpD) {
    for (let j = 0; j < w.jumpD.length; j++) {
      const jp = w.jumpD[j];
      const u = (dist - jp.d + jp.half) / (jp.half * 2);
      if (u > 0 && u < 1) l += jp.amp * V.S * Math.sin(Math.PI * u);
    }
  }
  return l;
}

/** 当前段内按已走格数插值出线头所在格子。 */
export function headAt(dist: number) {
  const dd = Math.max(0, dist - G.world.cum[G.segIndex]);
  return { x: G.sx0 + DIRS[G.dir][0] * dd, z: G.sz0 + DIRS[G.dir][1] * dd };
}
