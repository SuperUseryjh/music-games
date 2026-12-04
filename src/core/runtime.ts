import type { World } from '../types';
import type { ProofCard, ProofLog } from '../render/proof';
import type { LyricDrop } from '../render/lyrics';

export type GameState = 'menu' | 'countdown' | 'playing' | 'dying' | 'dead' | 'won' | 'win' | 'paused';

export interface Checkpoint {
  s: number;
  sx0: number;
  sz0: number;
  segIndex: number;
  dir: number;
  nextTurn: number;
  score: number;
  combo: number;
  nPerfect: number;
  nGood: number;
  nOk: number;
  gemsGot: number;
}

export interface TrailPoint {
  x: number;
  z: number;
  lift: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  col: string;
  sz: number;
}

export interface Clock {
  t0: number;
  run: boolean;
  pausedAt: number;
  acc: number;
}

/** 一局游戏的运行时状态。所有模块共享这一份可变状态。 */
export const G = {
  world: null as unknown as World,
  li: 0,
  state: 'menu' as GameState,

  s: 0,
  segIndex: 0,
  dir: 0,
  sx0: 0,
  sz0: 0,
  nextTurn: 0,

  score: 0,
  combo: 0,
  maxCombo: 0,
  nPerfect: 0,
  nGood: 0,
  nOk: 0,
  gemsGot: 0,
  deaths: 0,

  cpSnap: null as Checkpoint | null,
  cpFlash: 0,
  TOL: 0.9,

  vhead: { x: 0, z: 0, lift: 0 },
  cam: { x: 0, y: 0 },
  trail: [] as TrailPoint[],
  parts: [] as Particle[],

  dieT: 0,
  winT: 0,
  dyingS: 0,
  shake: 0,
  menuT: 0,
  countdownT: 0,
  pendingFrom: 0,
  countShown: -1,

  beatNext: 0,
  noteNext: 0,
  jumpNext: 0,
  scheduled: {} as Record<string, number>,
  queued: null as { T: number } | null,
  NOFAIL: false,
  lyricShown: {} as Record<string, number>,
  lyricDrops: [] as LyricDrop[],
  AUTOPLAY: false,

  clock: { t0: 0, run: false, pausedAt: 0, acc: 0 } as Clock,
  reason: '',

  lastT: 0,
  frame: 0,
  frameT: 0,

  proofShown: {} as Record<string, number>,
  proofCards: [] as ProofCard[],
  proofLog: [] as ProofLog[]
};
