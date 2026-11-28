import type { LevelDef } from '../types';

export type Tier = 'EZ' | 'HD' | 'IN' | 'AT';

/** 按拐角数量折算展示用定级（1–16）。 */
export function levelRating(L: LevelDef): number {
  const turns = Math.max(1, L.segs.length - 1);
  return Math.min(16, Math.max(1, Math.round(2.4 + Math.log2(turns) * 1.55)));
}

export function levelTier(L: LevelDef): Tier {
  const lv = levelRating(L);
  if (lv <= 9) return 'EZ';
  if (lv <= 12) return 'HD';
  if (lv <= 15) return 'IN';
  return 'AT';
}

/** Phigros 风格准确率：Perfect 1.0 / Good 0.65 / Bad 0.3 / Miss 0。 */
export function accuracyOf(perfect: number, good: number, bad: number, miss: number) {
  const total = perfect + good + bad + miss;
  if (!total) return 0;
  return ((perfect + good * 0.65 + bad * 0.3) / total) * 100;
}

/** 评级：全 Perfect 给 φ，其余按准确率。 */
export function gradeOf(acc: number, perfect: number, good: number, bad: number, miss: number) {
  if (perfect > 0 && good === 0 && bad === 0 && miss === 0) return 'φ';
  if (acc >= 96) return 'V';
  if (acc >= 92) return 'S';
  if (acc >= 88) return 'A';
  if (acc >= 80) return 'B';
  return 'C';
}
