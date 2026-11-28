import { $, clamp } from '../util';
import { G } from './runtime';

export interface Star {
  x: number;
  y: number;
  r: number;
  a: number;
  sp: number;
}

/** 画布与投影参数。TW / TH / DEP / S 会随窗口尺寸重算。 */
export const V = {
  cv: null as unknown as HTMLCanvasElement,
  ctx: null as unknown as CanvasRenderingContext2D,
  W: 0,
  H: 0,
  DPR: 1,
  S: 1,
  CS: 1,
  TW: 68,
  TH: 34,
  DEP: 16,
  stars: null as Star[] | null
};

const resizeHooks: (() => void)[] = [];

/** 尺寸变化后需要跟着重排的 UI（选歌列表留白等）在这里登记。 */
export function onResize(fn: () => void) {
  resizeHooks.push(fn);
}

export function initView() {
  V.cv = $<HTMLCanvasElement>('cv');
  V.ctx = V.cv.getContext('2d', { alpha: false })!;
}

export function resize(w: number, h: number) {
  V.W = w;
  V.H = h;
  V.DPR = Math.min(2, window.devicePixelRatio || 1);
  V.cv.width = Math.max(1, Math.floor(w * V.DPR));
  V.cv.height = Math.max(1, Math.floor(h * V.DPR));
  V.cv.style.width = w + 'px';
  V.cv.style.height = h + 'px';
  V.ctx.setTransform(V.DPR, 0, 0, V.DPR, 0, 0);
  V.S = clamp(Math.min(w, h) / 680, 0.5, 1.7);
  V.TW = 68 * V.S;
  V.TH = 34 * V.S;
  V.DEP = 16 * V.S;
  V.stars = null;
  for (const fn of resizeHooks) fn();
}

export function ensureStars() {
  if (V.stars) return;
  V.stars = [];
  for (let i = 0; i < 110; i++)
    V.stars.push({
      x: Math.random(),
      y: Math.random(),
      r: Math.random() * 1.5 + 0.3,
      a: Math.random() * 0.6 + 0.15,
      sp: Math.random() * 0.5 + 0.2
    });
}

export function checkSize() {
  const w = window.innerWidth || document.documentElement.clientWidth || 320;
  const h = window.innerHeight || document.documentElement.clientHeight || 240;
  if (w !== V.W || h !== V.H) resize(w, h);
}

/** 等距投影：世界坐标 (x,z) + 高度 -> 屏幕坐标。 */
export function project(x: number, z: number, lift?: number) {
  const { W, H, TW, TH, CS } = V;
  return {
    x: W / 2 + ((x - z) * TW * CS) / 2 - G.cam.x,
    y: H * 0.62 - ((x + z) * TH * CS) / 2 - (lift || 0) - G.cam.y
  };
}
