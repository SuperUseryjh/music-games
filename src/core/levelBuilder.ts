import { DIRS, clamp } from '../util';
import { LEVELS } from '../data/levels';
import { trackLift } from './geometry';
import type { Cell, Jump, PathPoint, Turn, World } from '../types';

/** 把一份谱面展开成格子赛道：路径、拐角、检查点、宝石、裂缝 / 跳板、节拍表。 */
export function buildLevel(li: number): World {
  const L = LEVELS[li];
  const cells: Record<string, Cell> = {};
  const list: Cell[] = [];
  const pathList: PathPoint[] = [];
  const cum: number[] = [0];
  const turns: Turn[] = [];
  const gems: World['gems'] = [];
  const gapD: World['gapD'] = [];
  const jumpD: Jump[] = [];
  let x = 0;
  let z = 0;
  let dist = 0;

  function cell(cx: number, cz: number) {
    const k = cx + ',' + cz;
    if (!cells[k]) {
      cells[k] = { x: cx, z: cz, pd: dist, corner: false, arrow: -1, cp: false, goal: false, gap: false, gem: null };
      list.push(cells[k]);
    }
    return cells[k];
  }

  cell(0, 0);
  for (let i = 0; i < L.segs.length; i++) {
    const dir = (L.startDir + i) % 2;
    const dx = DIRS[dir][0];
    const dz = DIRS[dir][1];
    for (let k = 0; k < L.segs[i]; k++) {
      x += dx;
      z += dz;
      dist++;
      const c = cell(x, z);
      pathList.push({ x, z, d: dist, c });
    }
    cum.push(dist);
    if (i < L.segs.length - 1) {
      const cc = cell(x, z);
      cc.corner = true;
      cc.arrow = (L.startDir + i + 1) % 2;
      cc.cp = L.oneNotePerTurn ? i % 12 === 11 : i % 4 === 3;
      turns.push({ d: dist, x, z, cp: cc.cp });
    } else {
      cell(x, z).goal = true;
    }
  }

  /* 《小跳蛙》专属：每个拐角生成一片「荷叶跳板」，线头过弯时沿弧线跃起。
     弧宽按相邻拐角距离收窄，密集连拐也不会把多段抬升叠加成悬浮；跳跃高度随前后步长变化。 */
  if (L.frog) {
    for (let fj = 0; fj < turns.length; fj++) {
      const ft = turns[fj];
      const pd = fj > 0 ? turns[fj - 1].d : 0;
      const nd = fj < turns.length - 1 ? turns[fj + 1].d : dist;
      const half = clamp(Math.min((ft.d - pd) * 0.44, (nd - ft.d) * 0.44, 0.6), 0.16, 0.6);
      const amp = clamp(24 + (nd - pd) * 1.5, 26, 40);
      const jp: Jump = { d: ft.d, x: ft.x, z: ft.z, half, amp, idx: fj };
      jumpD.push(jp);
      const fcell = cells[ft.x + ',' + ft.z];
      if (fcell) fcell.frogJump = jp;
    }
  }

  for (let g = 0; g < L.gaps.length; g++) {
    const si = L.gaps[g][0];
    const off = L.gaps[g][1];
    if (si >= cum.length - 1) continue;
    const gd = cum[si] + off;
    if (gd < 2 || gd >= dist) continue;
    const pc = pathList[gd - 1];
    if (pc && !pc.c.corner) {
      pc.c.gap = true;
      gapD.push({ d: gd, x: pc.x, z: pc.z });
    }
  }

  const ge = L.gemEvery || 3;
  for (let n = 2; n < dist; n++) {
    const pl = pathList[n - 1];
    if (n % ge === 0 && !pl.c.corner && !pl.c.gap && !pl.c.goal) {
      const gem = { d: n, x: pl.x, z: pl.z, taken: false };
      gems.push(gem);
      pl.c.gem = gem;
    }
  }

  const phase = L.phase || 0;
  const spb = 60 / L.bpm;
  const turnBeats: Record<number, number> = {};
  if (L.turnTimes) {
    for (let u = 0; u < L.turnTimes.length; u++) turnBeats[Math.round((L.turnTimes[u] - phase) / spb)] = 1;
  } else {
    for (let t = 0; t < turns.length; t++) turnBeats[Math.round(turns[t].d / L.tpb)] = 1;
  }

  list.sort((a, b) => b.x + b.z - (a.x + a.z));

  /* 小跳蛙的抬升只跟格子位置有关：一次性算好，渲染时直接取。 */
  if (L.frog) {
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.pd !== undefined) c.lift = trackLift(c.pd);
    }
  }

  return {
    L,
    li,
    cells,
    list,
    pathList,
    cum,
    turns,
    gems,
    gapD,
    jumpD,
    turnBeats,
    total: dist,
    speed: (L.tpb * L.bpm) / 60,
    spb,
    phase
  };
}
