/** 本地存档：最佳成绩、引导线 / 声音开关、曲速与音高、音乐延迟。 */
export interface BestRecord {
  pct: number;
  score: number;
}

export interface SaveData {
  best: Record<string, BestRecord>;
  assist: boolean;
  sound: boolean;
  bgmOffset: number;
  rate?: number;
  pitchLock?: boolean;
  noteVol?: number;
}

/** 难度位对应的曲速（EZ / HD / IN / AT 四档）。 */
export const PLAY_RATES = [0.75, 1, 1.25, 1.5];

const SAVE_KEY = 'beatline_save_v1';

function load(): SaveData {
  let raw: Partial<SaveData> = {};
  try {
    raw = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') || {};
  } catch {
    raw = {};
  }
  if (!raw.best) raw.best = {};
  if (raw.assist === undefined) raw.assist = true;
  if (raw.sound === undefined) raw.sound = true;
  if (raw.bgmOffset === undefined) raw.bgmOffset = 0;
  return raw as SaveData;
}

export const save: SaveData = load();

/** 当前曲速；非法值一律回落到 1.0。 */
export function rate(): number {
  const r = save.rate;
  return typeof r === 'number' && PLAY_RATES.indexOf(r) >= 0 ? r : 1;
}

/** 变速时是否保持音高（关闭则允许像唱片加速一样变调）。默认保持。 */
export function pitchLock(): boolean {
  return save.pitchLock !== false;
}

export function persist() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    /* 隐私模式下写不进去，忽略 */
  }
}
