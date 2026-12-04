/** 关卡配色：背景三段渐变、轨道明暗面、线 / 光晕 / 星点。 */
export interface Palette {
  s1: string;
  s2: string;
  s3: string;
  ac: string;
  ac2: string;
  ac3?: string;
  acFg?: string;
  t1: string;
  t2: string;
  side1: string;
  side2: string;
  edge: string;
  line: string;
  glow: string;
  star: string;
  rain?: boolean;
}

/** 一份谱面：每段格数 + 音高 + 发声时长（可选时间轴 / 逐音音量）。 */
export interface ScoreData {
  segs: number[];
  midi: number[];
  dec: number[];
  turnTimes?: number[];
  gain?: number[];
  cellSec?: number;
  startCell?: number;
  audioOffset?: number;
  speedScale?: number;
  bpmFast?: number;
  bpmEasy?: number;
}

/** 关卡定义。整条赛道 = 交替的横 / 纵段，每个拐角对应一个旋律音。 */
export interface LevelDef {
  key: string;
  name: string;
  tag: string;
  bpm: number;
  tpb: number;
  phase?: number;
  startDir: number;
  p: Palette;
  segs: number[];
  gaps: number[][];
  root: number;
  shuffle?: boolean;
  oneNotePerTurn: boolean;
  notes?: number[] | null;
  lyrics?: (string | null)[] | null;
  decs?: number[];
  turnTimes?: number[];
  gains?: number[];
  gemEvery: number;
  prog: number[];
  sc: number[];
  kick: number[];
  snare: number[];
  rain?: boolean;
  meta?: boolean;
  nsa?: boolean;
  dongnan?: boolean;
  pipa?: boolean;
  frog?: boolean;
  montagem?: boolean;
  lanqiji?: boolean;
  piruwo?: boolean;
  rockHead?: boolean;
  mosquito?: boolean;
  proof?: string[][];
  proofEvery?: number;
  placeholder?: boolean;
  custom?: boolean;
  builtin?: boolean;
  buf?: AudioBuffer | null;
  cellScale?: number;
  /** 云端谱面：来源 id / 音频 sha / 作者，仅用于按需下载与展示。 */
  cloudId?: number;
  cloudMusicSha?: string;
  cloudAuthor?: string;
}

export interface Gem {
  d: number;
  x: number;
  z: number;
  taken: boolean;
}

/** 《小跳蛙》每个拐角的荷叶跳板。 */
export interface Jump {
  d: number;
  x: number;
  z: number;
  half: number;
  amp: number;
  idx: number;
}

export interface Cell {
  x: number;
  z: number;
  pd: number;
  corner: boolean;
  arrow: number;
  cp: boolean;
  goal: boolean;
  gap: boolean;
  gem: Gem | null;
  frogJump?: Jump | null;
  /** 《小跳蛙》每格预计算的抬升量（避免每帧重复查跳点）。 */
  lift?: number;
}

export interface Turn {
  d: number;
  x: number;
  z: number;
  cp: boolean;
}

export interface PathPoint {
  x: number;
  z: number;
  d: number;
  c: Cell;
}

export interface World {
  L: LevelDef;
  li: number;
  cells: Record<string, Cell>;
  list: Cell[];
  pathList: PathPoint[];
  cum: number[];
  turns: Turn[];
  gems: Gem[];
  gapD: { d: number; x: number; z: number }[];
  jumpD: Jump[];
  turnBeats: Record<number, number>;
  total: number;
  speed: number;
  spb: number;
  phase: number;
}
