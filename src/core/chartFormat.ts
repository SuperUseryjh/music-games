import type { LevelDef, Palette } from '../types';

/** 制谱器（editor.html）导出的谱面文件格式。 */
export interface ChartFile {
  format?: string;
  name?: string;
  key?: string;
  bpm: number;
  tpb?: number;
  phase?: number;
  startDir?: number;
  gemEvery?: number;
  oneNotePerTurn?: boolean;
  /** 每段格数；segs.length = 拐角数 + 1 */
  segs: number[];
  /** 每个拐角的绝对时间（秒，仅用于节拍视觉 / 再次编辑） */
  turnTimes?: number[];
  notes?: number[] | null;
  decs?: number[];
  gains?: number[];
  palette?: Partial<Palette>;
}

const DEFAULT_PALETTE: Palette = {
  s1: '#080d1c',
  s2: '#101a38',
  s3: '#1d1533',
  ac: '#22d3ee',
  ac2: '#f472b6',
  ac3: '#9aa4c8',
  acFg: '#08080d',
  t1: '#1c2542',
  t2: '#131a2f',
  side1: '#2a3554',
  side2: '#141a2c',
  edge: '#5b6b96',
  line: '#e9fbff',
  glow: '#7be7ff',
  star: '#cfe8ff'
};

export function chartSpeed(bpm: number, tpb: number) {
  return (tpb * bpm) / 60;
}

function round4(v: number) {
  return Math.round(v * 10000) / 10000;
}

/** 拐角时间（秒）→ 游戏真正使用的分段长度；对累计格数取整，不会产生误差累积。
 *  末尾总会补一段尾巴（默认半拍），因为 segs.length 必须等于拐角数 + 1。 */
export function turnsToSegs(turns: number[], bpm: number, tpb: number, tailCells?: number) {
  const speed = chartSpeed(bpm, tpb);
  const segs: number[] = [];
  const turnTimes: number[] = [];
  let cum = 0;
  for (const t of turns) {
    const cell = Math.max(cum + 1, Math.round(t * speed));
    segs.push(cell - cum);
    cum = cell;
    turnTimes.push(round4(cum / speed));
  }
  segs.push(Math.max(1, Math.round(tailCells === undefined ? tpb / 2 : tailCells)));
  cum += segs[segs.length - 1];
  return { segs, turnTimes, speed, totalCells: cum };
}

/** 分段长度 → 拐角绝对时间（秒）。 */
export function segsToTurns(segs: number[], bpm: number, tpb: number) {
  const speed = chartSpeed(bpm, tpb);
  let cum = 0;
  const out: number[] = [];
  for (let i = 0; i < segs.length - 1; i++) {
    cum += segs[i];
    out.push(round4(cum / speed));
  }
  return out;
}

export function sanitizeKey(v: string) {
  return (
    String(v || '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'custom'
  );
}

/** 把谱面 JSON 变成游戏可直接运行的 LevelDef（音频由调用方提供）。 */
export function chartToLevel(chart: ChartFile, buf: AudioBuffer | null, fallbackName = '自制谱面'): LevelDef {
  const bpm = Number(chart.bpm) || 120;
  const tpb = Number(chart.tpb) || 8;
  let segs = Array.isArray(chart.segs) ? chart.segs.map((n) => Math.max(1, Math.round(Number(n) || 1))) : [];
  let turnTimes = Array.isArray(chart.turnTimes) ? chart.turnTimes.map(Number) : [];
  const name = String(chart.name || fallbackName);
  if (turnTimes.length && (!segs.length || segs.length !== turnTimes.length + 1)) {
    const conv = turnsToSegs(turnTimes, bpm, tpb);
    segs = conv.segs;
    turnTimes = conv.turnTimes;
  }
  if (!segs.length) segs = [tpb];
  if (!turnTimes.length) turnTimes = segsToTurns(segs, bpm, tpb);
  return {
    key: sanitizeKey(chart.key || name),
    name,
    tag: `CUSTOM / ${bpm} BPM / ${segs.length - 1} TURNS`,
    bpm,
    tpb,
    phase: Number(chart.phase) || 0,
    startDir: chart.startDir === 1 ? 1 : 0,
    p: { ...DEFAULT_PALETTE, ...(chart.palette || {}) },
    segs,
    gaps: [],
    root: 57,
    shuffle: false,
    oneNotePerTurn: chart.oneNotePerTurn !== false,
    notes: chart.notes && chart.notes.length ? chart.notes : null,
    decs: chart.decs || undefined,
    gains: chart.gains || undefined,
    turnTimes,
    gemEvery: Number(chart.gemEvery) || 12,
    prog: [],
    sc: [],
    kick: [],
    snare: [],
    custom: true,
    builtin: false,
    buf
  };
}
