export const TAU = Math.PI * 2;

/** 赛道只有两个方向：横（+x）与纵（+z）。 */
export const DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1]
];

export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export const round2 = (v: number) => Math.round(v * 100) / 100;

export const round4 = (v: number) => Math.round(v * 10000) / 10000;

export const nowSec = () => performance.now() / 1000;

export function esc(x: unknown) {
  return String(x).replace(/[&<>"']/g, (c) => {
    switch (c) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

/** 静态资源前缀（audio / images 放在 public 下）。 */
export const assetUrl = (path: string) => `${import.meta.env.BASE_URL}${path}`;
