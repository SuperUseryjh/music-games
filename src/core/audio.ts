import { assetUrl, clamp, round4 } from '../util';
import { save, persist, pitchLock } from './storage';
import { G } from './runtime';
import { P_RAIN } from '../data/rain';

/* 拐弯旋律音的音量系数：默认比旧版大 40%，只作用于 lead 层。
   ?notevol= 调过的值会存进存档，手动与自动演示共用同一个系数。 */
export let NOTE_VOL = 1.4;
{
  const m = location.search.match(/[?&]notevol=([\d.]+)/);
  if (m) {
    NOTE_VOL = clamp(parseFloat(m[1]), 0, 3);
    save.noteVol = NOTE_VOL;
    persist();
  } else if (typeof save.noteVol === 'number' && isFinite(save.noteVol)) {
    NOTE_VOL = clamp(save.noteVol, 0, 3);
  }
}

export const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

export function levelDur(L: { segs: number[]; tpb: number; bpm: number }) {
  let t = 0;
  for (let i = 0; i < L.segs.length; i++) t += L.segs[i];
  return Math.round(t / ((L.tpb * L.bpm) / 60));
}

/** 合成器 + 背景音播放。所有节点都挂在 master 上，方便统一静音。 */
export const Audio_ = {
  ctx: null as AudioContext | null,
  master: null as GainNode | null,
  music: null as GainNode | null,
  melody: null as GainNode | null,
  sfx: null as GainNode | null,
  probe: null as AnalyserNode | null,
  musicProbe: null as AnalyserNode | null,
  melodyProbe: null as AnalyserNode | null,
  noise: null as AudioBuffer | null,
  enabled: true,

  init() {
    if (this.ctx) return;
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) {
      this.enabled = false;
      return;
    }
    try {
      this.ctx = new AC();
    } catch {
      this.enabled = false;
      return;
    }
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = this.enabled ? 0.6 : 0;
    this.probe = c.createAnalyser();
    this.probe.fftSize = 2048;
    this.master.connect(this.probe);
    this.probe.connect(c.destination);
    this.music = c.createGain();
    this.music.gain.value = 0.9;
    this.musicProbe = c.createAnalyser();
    this.musicProbe.fftSize = 2048;
    this.music.connect(this.musicProbe);
    this.musicProbe.connect(this.master);
    this.melody = c.createGain();
    this.melody.gain.value = 1.15;
    this.melodyProbe = c.createAnalyser();
    this.melodyProbe.fftSize = 2048;
    this.melody.connect(this.melodyProbe);
    this.melodyProbe.connect(this.master);
    this.sfx = c.createGain();
    this.sfx.gain.value = 0.45;
    this.sfx.connect(this.master);
    const buf = c.createBuffer(1, Math.floor(c.sampleRate), c.sampleRate);
    const dat = buf.getChannelData(0);
    for (let i = 0; i < dat.length; i++) dat[i] = Math.random() * 2 - 1;
    this.noise = buf;
  },

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        this.ctx.resume();
      } catch {
        /* 某些浏览器在无手势时拒绝恢复 */
      }
    }
  },

  setEnabled(v: boolean) {
    this.enabled = v;
    if (this.master) this.master.gain.value = v ? 0.6 : 0;
  },

  env(g: GainNode, t: number, peak: number, dec: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
  },

  tone(t: number, f: number, type: OscillatorType, peak: number, dec: number, dest?: AudioNode | null, slide?: number) {
    if (!this.ctx) return;
    const c = this.ctx;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + dec);
    this.env(g, t, peak, dec);
    o.connect(g);
    g.connect(dest || this.sfx!);
    o.start(t);
    o.stop(t + dec + 0.03);
  },

  nz(
    t: number,
    peak: number,
    dec: number,
    freq: number,
    q?: number,
    type?: BiquadFilterType,
    dest?: AudioNode | null
  ) {
    if (!this.ctx) return;
    const c = this.ctx;
    const s = c.createBufferSource();
    const f = c.createBiquadFilter();
    const g = c.createGain();
    s.buffer = this.noise;
    f.type = type || 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q || 1;
    this.env(g, t, peak, dec);
    s.connect(f);
    f.connect(g);
    g.connect(dest || this.music!);
    s.start(t);
    s.stop(t + dec + 0.02);
  },

  kick(t: number) {
    if (!this.ctx) return;
    this.tone(t, 150, 'sine', 0.9, 0.2, this.music, 46);
  },

  snare(t: number) {
    this.nz(t, 0.42, 0.15, 1900, 0.8);
  },

  hat(t: number, v: number) {
    this.nz(t, 0.16 * v, 0.045, 7600, 0.7, 'highpass');
  },

  bass(t: number, f: number, dec: number) {
    this.tone(t, f, 'triangle', 0.24, dec, this.music);
  },

  /** vol 可选：逐音符音量包络（低音压低 / 结尾淡出）；不传时恒为 1。 */
  lead(t: number, f: number, dec: number, vol?: number) {
    const g = typeof vol === 'number' && isFinite(vol) ? vol : 1;
    this.tone(t, f, 'sine', 0.34 * NOTE_VOL * g, dec, this.melody);
    this.tone(t, f * 2, 'triangle', 0.12 * NOTE_VOL * g, dec * 0.8, this.melody);
    this.tone(t, f * 3, 'sine', 0.045 * NOTE_VOL * g, dec * 0.55, this.melody);
  },

  cue(t: number) {
    this.tone(t, 1046, 'sine', 0.055, 0.1, this.music);
    this.tone(t, 1568, 'sine', 0.03, 0.09, this.music);
  },

  rain(t: number, dec: number) {
    this.nz(t, 0.025, dec, 5200, 0.4, 'highpass', this.music);
  },

  sfxTurn(gr: string) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = gr === 'PERFECT' ? 988 : gr === 'GOOD' ? 784 : 622;
    this.tone(t, f, 'triangle', 0.07, 0.14);
    this.tone(t, f * 1.5, 'sine', 0.025, 0.1);
  },

  sfxGem() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(t, 1318, 'sine', 0.12, 0.16);
    this.tone(t, 1976, 'sine', 0.05, 0.12);
  },

  sfxWhiff() {
    if (!this.ctx) return;
    this.tone(this.ctx.currentTime, 220, 'sine', 0.05, 0.06);
  },

  sfxDie() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(t, 320, 'sawtooth', 0.2, 0.55, this.sfx, 58);
    this.nz(t, 0.2, 0.4, 700, 0.6, 'lowpass', this.sfx);
  },

  sfxWin() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const a = [523, 659, 784, 1046];
    for (let i = 0; i < a.length; i++) this.tone(t + i * 0.11, a[i], 'triangle', 0.16, 0.4);
  },

  sfxCp() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(t, 660, 'sine', 0.1, 0.2);
    this.tone(t + 0.08, 990, 'sine', 0.1, 0.25);
  },

  sfxFrogJump() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(t, 190, 'sine', 0.16, 0.2, this.sfx, 540);
    this.tone(t + 0.015, 285, 'triangle', 0.06, 0.14, this.sfx, 700);
  }
};

/* ---------------- 自定义音频（本地选歌 / 内置分析） ---------------- */

export const custom = {
  active: false,
  buffer: null as AudioBuffer | null,
  src: null as AudioBufferSourceNode | null,
  gain: null as GainNode | null,
  index: -1,
  startAt: 0
};

/* ---------------- 原曲叠加层 ---------------- */

export interface BackingLayer {
  buf: AudioBuffer | null;
  /** 用 <audio> 元素播放，才能用 preservesPitch 做到变速不变调。 */
  el: HTMLAudioElement | null;
  elSrc: MediaElementAudioSourceNode | null;
  elConnected?: boolean;
  gain: GainNode | null;
  file?: string;
  playing: boolean;
  pausedByGame: boolean;
  gen: number;
  timer: number;
  on: boolean;
  loop: boolean;
  offset: number;
  vol: number;
  delay?: number;
  startPos?: number;
}

export const MONTAGEM_SPEED_SCALE = 0.8;

/** 赛前选择的曲速：轨道推进与音频播放速率同步缩放（playbackRate 会连带改变音高）。 */
export let PLAY_RATE = 1;
export function setPlayRate(r: number) {
  PLAY_RATE = clamp(r, 0.5, 2);
}

/**
 * 当前关卡「谱面秒」相对真实秒的推进倍率。
 * 直接由 world.speed 与谱面原始速度换算，因此倍速、反乌托邦降难度、
 * 调试里的临时加速都能自动算对：音频与谱面永远同一个时间轴。
 */
function chartRate(): number {
  const L = G.world && G.world.L;
  if (!L) return PLAY_RATE;
  const base = (L.tpb * L.bpm) / 60;
  return base > 0 ? G.world.speed / base : PLAY_RATE;
}

export let MONT_SLOW = false;
try {
  MONT_SLOW = !!JSON.parse(localStorage.getItem('beatline_montSlow') || 'false');
} catch {
  MONT_SLOW = false;
}

export function setMontSlow(v: boolean) {
  MONT_SLOW = v;
}

/* offset 的单位是「音频应比关卡晚多少秒」的负值：
   音频 0s 要落在第几格 / 第几拐，就把它换算成秒后取负。
   meta = 首段 2 格 / 5.8333 格每秒；dongnan = turnTimes[0]；
   pipa / frog = -startCell * cellSec；montagem = 音频对齐偏移；
   lanqiji = -startCell * cellSec。 */
export const backing: BackingLayer = { buf: null, el: null, elSrc: null, playing: false, pausedByGame: false, gen: 0, timer: 0, gain: null, on: true, loop: false, offset: -0.1, vol: 0.4 };
export const metaBacking: BackingLayer = {
  buf: null,
  el: null,
  elSrc: null,
  playing: false,
  pausedByGame: false,
  gen: 0,
  timer: 0,
  gain: null,
  on: true,
  loop: false,
  offset: -(2 / (2 * 175 / 60)),
  vol: 0.28
};
export const nsaBacking: BackingLayer = { buf: null, el: null, elSrc: null, playing: false, pausedByGame: false, gen: 0, timer: 0, gain: null, on: true, loop: false, offset: 0, vol: 0.5 };
export const dongnanBacking: BackingLayer = {
  buf: null,
  el: null,
  elSrc: null,
  playing: false,
  pausedByGame: false,
  gen: 0,
  timer: 0,
  gain: null,
  on: true,
  loop: false,
  offset: -0.5976,
  vol: 0.85
};
export const pipaBacking: BackingLayer = {
  buf: null,
  el: null,
  elSrc: null,
  playing: false,
  pausedByGame: false,
  gen: 0,
  timer: 0,
  gain: null,
  on: true,
  loop: false,
  offset: -0.4619,
  vol: 0.85
};
export const frogBacking: BackingLayer = {
  buf: null,
  el: null,
  elSrc: null,
  playing: false,
  pausedByGame: false,
  gen: 0,
  timer: 0,
  gain: null,
  on: true,
  loop: false,
  offset: -0.2308,
  vol: 0.85
};
export const montagemBacking: BackingLayer = {
  buf: null,
  el: null,
  elSrc: null,
  playing: false,
  pausedByGame: false,
  gen: 0,
  timer: 0,
  gain: null,
  on: true,
  loop: false,
  offset: -0.25,
  vol: 0.85
};
export const montagemSlowBacking: BackingLayer = {
  buf: null,
  el: null,
  elSrc: null,
  playing: false,
  pausedByGame: false,
  gen: 0,
  timer: 0,
  gain: null,
  on: true,
  loop: false,
  offset: -0.25 / MONTAGEM_SPEED_SCALE,
  vol: 0.85
};
export const lanqijiBacking: BackingLayer = {
  buf: null,
  el: null,
  elSrc: null,
  playing: false,
  pausedByGame: false,
  gen: 0,
  timer: 0,
  gain: null,
  on: true,
  loop: false,
  offset: -(2 * 0.143506),
  vol: 0.85
};

/** 《譬如我》：谱面按原曲时间轴生成，偏移为 0。 */
export const piruwoBacking: BackingLayer = {
  buf: null,
  el: null,
  elSrc: null,
  playing: false,
  pausedByGame: false,
  gen: 0,
  timer: 0,
  gain: null,
  on: true,
  loop: false,
  offset: 0,
  vol: 0.85
};

export const ALL_BACKINGS = [
  backing,
  metaBacking,
  nsaBacking,
  dongnanBacking,
  pipaBacking,
  frogBacking,
  montagemBacking,
  montagemSlowBacking,
  lanqijiBacking,
  piruwoBacking
];

/* URL 参数微调（与旧版一致）：
   ?nobg=1 关闭全部原曲；?bgvol= ?metavol= ?nsavol= ?dnvol= ?pipavol= ?frogvol= ?montvol= ?lanvol=
   ?bgoffset= ?metaoffset= ?nsaoffset= ?dnoffset= ?pipaoffset= ?frogoffset= ?montoffset= ?lanoffset=
   ?bgloop=1 ?metabgloop=1 ?montfast=1 ?montslow=1 */
export function applyAudioParams() {
  const q = location.search;
  let m: RegExpMatchArray | null;
  if (/[?&]nobg=1/.test(q)) for (const b of ALL_BACKINGS) b.on = false;
  if ((m = q.match(/[?&]nsavol=([\d.]+)/))) nsaBacking.vol = clamp(parseFloat(m[1]), 0, 1);
  if ((m = q.match(/[?&]nsaoffset=(-?[\d.]+)/))) nsaBacking.offset = clamp(parseFloat(m[1]), -5, 5);
  if ((m = q.match(/[?&]dnvol=([\d.]+)/))) dongnanBacking.vol = clamp(parseFloat(m[1]), 0, 1);
  if ((m = q.match(/[?&]dnoffset=(-?[\d.]+)/))) dongnanBacking.offset = clamp(parseFloat(m[1]), -5, 5);
  if ((m = q.match(/[?&]pipavol=([\d.]+)/))) pipaBacking.vol = clamp(parseFloat(m[1]), 0, 1);
  if ((m = q.match(/[?&]pipaoffset=(-?[\d.]+)/))) pipaBacking.offset = clamp(parseFloat(m[1]), -5, 5);
  if ((m = q.match(/[?&]frogvol=([\d.]+)/))) frogBacking.vol = clamp(parseFloat(m[1]), 0, 1);
  if ((m = q.match(/[?&]frogoffset=(-?[\d.]+)/))) frogBacking.offset = clamp(parseFloat(m[1]), -5, 5);
  if ((m = q.match(/[?&]montvol=([\d.]+)/))) {
    montagemBacking.vol = clamp(parseFloat(m[1]), 0, 1);
    montagemSlowBacking.vol = montagemBacking.vol;
  }
  if ((m = q.match(/[?&]lanvol=([\d.]+)/))) lanqijiBacking.vol = clamp(parseFloat(m[1]), 0, 1);
  if ((m = q.match(/[?&]lanoffset=(-?[\d.]+)/))) lanqijiBacking.offset = clamp(parseFloat(m[1]), -5, 5);
  if ((m = q.match(/[?&]montoffset=(-?[\d.]+)/))) {
    montagemBacking.offset = clamp(parseFloat(m[1]), -5, 5);
    montagemSlowBacking.offset = montagemBacking.offset / MONTAGEM_SPEED_SCALE;
  }
  if (/[?&]montfast=1/.test(q)) MONT_SLOW = false;
  if (/[?&]montslow=1/.test(q)) MONT_SLOW = true;
  backing.loop = /[?&]bgloop=1/.test(q);
  if ((m = q.match(/[?&]bgvol=([\d.]+)/))) backing.vol = clamp(parseFloat(m[1]), 0, 1);
  if ((m = q.match(/[?&]bgoffset=(-?[\d.]+)/))) backing.offset = clamp(parseFloat(m[1]), -5, 5);
  if ((m = q.match(/[?&]metavol=([\d.]+)/))) metaBacking.vol = clamp(parseFloat(m[1]), 0, 1);
  if ((m = q.match(/[?&]metaoffset=(-?[\d.]+)/))) metaBacking.offset = clamp(parseFloat(m[1]), -5, 5);
  metaBacking.loop = /[?&]metabgloop=1/.test(q);
}

export function stopCustom() {
  if (custom.src) {
    try {
      custom.src.stop();
    } catch {
      /* 已停止 */
    }
    try {
      custom.src.disconnect();
    } catch {
      /* 已断开 */
    }
    custom.src = null;
  }
  stopBacking();
  if (Audio_.ctx && Audio_.ctx.state === 'suspended') Audio_.resume();
}

export function startCustom(offset: number) {
  stopCustom();
  if (!custom.active || !custom.buffer || !Audio_.ctx) return;
  const c = Audio_.ctx;
  if (!custom.gain) {
    custom.gain = c.createGain();
    custom.gain.gain.value = 0.9;
    custom.gain.connect(Audio_.master!);
  }
  const maxPos = Math.max(0, custom.buffer.duration - 0.05);
  const gameOff = clamp(offset, 0, maxPos);
  const rate = chartRate();
  const pos = clamp(gameOff * rate, 0, maxPos);
  const src = c.createBufferSource();
  src.buffer = custom.buffer;
  src.playbackRate.value = rate;
  src.connect(custom.gain);
  custom.src = src;
  /* gameOff 是关卡秒数，音频位置按倍速换算，保证音画同步。 */
  custom.startAt = c.currentTime - gameOff;
  try {
    src.start(0, pos);
  } catch {
    custom.src = null;
  }
}

export function activeBacking(): BackingLayer | null {
  const L = G.world && G.world.L;
  if (!L) return null;
  if (L.rain) return backing;
  if (L.meta) return metaBacking;
  if (L.nsa) return nsaBacking;
  if (L.dongnan) return dongnanBacking;
  if (L.pipa) return pipaBacking;
  if (L.frog) return frogBacking;
  if (L.montagem) return MONT_SLOW ? montagemSlowBacking : montagemBacking;
  if (L.lanqiji) return lanqijiBacking;
  if (L.piruwo) return piruwoBacking;
  return null;
}

function stopBackingLayer(b: BackingLayer) {
  b.gen++;
  b.playing = false;
  b.pausedByGame = false;
  if (b.timer) {
    clearTimeout(b.timer);
    b.timer = 0;
  }
  if (b.el) {
    try {
      b.el.pause();
    } catch {
      /* 忽略 */
    }
    try {
      b.el.currentTime = 0;
    } catch {
      /* 元数据未就绪时 seek 会抛错 */
    }
  }
}

export function stopBacking() {
  for (const b of ALL_BACKINGS) stopBackingLayer(b);
}

function setPreservesPitch(el: HTMLAudioElement, lock: boolean) {
  const anyEl = el as HTMLAudioElement & { webkitPreservesPitch?: boolean; mozPreservesPitch?: boolean };
  anyEl.preservesPitch = lock;
  anyEl.webkitPreservesPitch = lock;
  anyEl.mozPreservesPitch = lock;
}

function mediaReady(el: HTMLAudioElement): Promise<void> {
  if (el.readyState >= 1) return Promise.resolve();
  return new Promise((res) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      el.removeEventListener('loadedmetadata', finish);
      res();
    };
    el.addEventListener('loadedmetadata', finish);
    /* 元数据迟迟不来时也放行：play() 本身会再尝试加载。 */
    setTimeout(finish, 8000);
  });
}

/** 用 MediaElementSource 把 <audio> 接进现有音量链路（每个元素只能接一次）。 */
function ensureMedia(b: BackingLayer): HTMLAudioElement | null {
  if (!b.file) return null;
  if (!b.el) {
    const el = new Audio();
    el.preload = 'auto';
    el.src = assetUrl('audio/' + b.file);
    b.el = el;
  }
  if (!b.elSrc && Audio_.ctx) {
    try {
      b.elSrc = Audio_.ctx.createMediaElementSource(b.el);
    } catch {
      b.elSrc = null;
    }
  }
  return b.el;
}

/** 每个 MediaElementSource 只接一次 gain。 */
function connectMedia(b: BackingLayer) {
  if (b.elSrc && b.gain && !b.elConnected) {
    b.elSrc.connect(b.gain);
    b.elConnected = true;
  }
}

export function startBacking(off: number) {
  stopBacking();
  const b = activeBacking();
  if (!b || !b.on || !b.buf || !Audio_.ctx) return;
  const c = Audio_.ctx;
  if (!b.gain) {
    b.gain = c.createGain();
    b.gain.connect(Audio_.master!);
  }
  b.gain.gain.value = b.vol;
  const rate = chartRate();
  const el = ensureMedia(b);
  if (!el || !b.gain) return;
  connectMedia(b);
  b.playing = true;
  b.gen++;
  const token = b.gen;
  el.loop = b.loop;
  el.playbackRate = rate;
  setPreservesPitch(el, pitchLock());

  const dur = b.buf.duration;
  const begin = () => {
    if (token !== b.gen || !b.playing) return;
    /* 媒体元素按谱面倍率前进：位置 = 倍率 × 游戏秒 + 谱面偏移（偏移本身是谱面秒，不再乘倍率）。 */
    let pos = off * rate + b.offset + (save.bgmOffset || 0);
    let delay = 0;
    if (pos < 0) {
      delay = -pos / rate;
      pos = 0;
    }
    b.delay = delay;
    const launch = () => {
      if (token !== b.gen || !b.playing) return;
      /* 用当前游戏时间重新换算位置，抵消 setTimeout 的抖动。 */
      const p = clamp(rate * gameTimeRef() + b.offset + (save.bgmOffset || 0), 0, Math.max(0, dur - 0.05));
      try {
        el.currentTime = p;
      } catch {
        /* 元数据未就绪 */
      }
      b.startPos = p;
      const p2 = el.play();
      if (p2 && p2.catch) p2.catch(() => {});
    };
    if (delay > 0) b.timer = setTimeout(launch, delay * 1000) as unknown as number;
    else launch();
  };

  if (el.readyState >= 1) begin();
  else mediaReady(el).then(begin);
}

/** 暂停 / 恢复时同步媒体元素（AudioContext 挂起并不会停止元素自身的进度）。 */
export function pauseBackingMedia() {
  for (const b of ALL_BACKINGS) {
    if (!b.playing) continue;
    if (b.timer) {
      clearTimeout(b.timer);
      b.timer = 0;
    }
    if (b.el && !b.el.paused) {
      b.el.pause();
      b.pausedByGame = true;
    }
  }
}

export function resumeBackingMedia() {
  for (const b of ALL_BACKINGS) {
    if (!b.playing || !b.el) continue;
    b.pausedByGame = false;
    const dur = b.el.duration;
    const maxPos = isFinite(dur) && dur > 0 ? Math.max(0, dur - 0.05) : Number.MAX_VALUE;
    const rate = chartRate();
    const p = clamp(rate * gameTimeRef() + b.offset + (save.bgmOffset || 0), 0, maxPos);
    if (b.el.playbackRate !== rate) b.el.playbackRate = rate;
    try {
      b.el.currentTime = p;
    } catch {
      /* 忽略 */
    }
    b.startPos = p;
    const p2 = b.el.play();
    if (p2 && p2.catch) p2.catch(() => {});
  }
}

export function isBackingPlaying() {
  return ALL_BACKINGS.some((b) => b.playing);
}

function audioArrayBuffer(file: string): Promise<ArrayBuffer> | null {
  if (typeof fetch !== 'function') return null;
  return fetch(assetUrl('audio/' + file)).then((r) => {
    if (!r.ok) throw new Error('no audio');
    /* 开发服务器对不存在的文件会回退成 index.html（200 / text-html），
       这里按 content-type 过滤，避免把 HTML 当音频解码。 */
    const ct = r.headers.get('content-type') || '';
    if (ct.indexOf('audio') < 0 && ct.indexOf('octet-stream') < 0) throw new Error('not audio');
    return r.arrayBuffer();
  });
}

function decodeBacking(getAB: Promise<ArrayBuffer> | null): Promise<AudioBuffer> {
  if (!getAB) return Promise.reject(new Error('no audio'));
  Audio_.init();
  if (!Audio_.ctx) return Promise.reject(new Error('no webaudio'));
  return getAB.then(
    (ab) =>
      new Promise<AudioBuffer>((res, rej) => {
        try {
          Audio_.ctx!.decodeAudioData(ab, res, rej);
        } catch (e) {
          rej(e);
        }
      })
  );
}

/** 游戏时钟由 game.ts 注入，避免 audio <-> game 循环依赖。 */
let gameTimeRef: () => number = () => 0;
export function bindGameTime(fn: () => number) {
  gameTimeRef = fn;
}

/** 该起播时补播当前关的原曲（音频解码晚于开局的场景）。 */
export function maybeStartBacking(b: BackingLayer) {
  if (G.state !== 'playing' || !G.world || b !== activeBacking() || !b.buf || b.playing) return;
  startBacking(gameTimeRef());
}

const BACKING_FILES: [BackingLayer, string][] = [
  [backing, 'rain.mp3'],
  [metaBacking, 'meta.mp3'],
  [nsaBacking, 'nsa_bg.mp3'],
  [dongnanBacking, 'dongnan_bg.mp3'],
  [pipaBacking, 'pipa_bg.mp3'],
  [frogBacking, 'frog_bg.mp3'],
  [montagemBacking, 'montagem_bg.mp3'],
  [montagemSlowBacking, 'montagem_bg_slow.mp3'],
  [lanqijiBacking, 'lanqiji_bg.mp3'],
  [piruwoBacking, 'piruwo_bg.mp3']
];

/** 背景音缺失时静默跳过：没有 public/audio 也能正常游玩（只是没有原曲）。 */
export function loadBacking() {
  for (const [layer, file] of BACKING_FILES) {
    layer.file = file;
    decodeBacking(audioArrayBuffer(file))
      .then((buf) => {
        layer.buf = buf;
        maybeStartBacking(layer);
      })
      .catch(() => {
        /* 没有这份音轨 */
      });
  }
}

/** 对音频做包络 + 频谱通量分析，估 BPM / 相位并从 onset 生成谱面。 */
export function analyseBuffer(buf: AudioBuffer, fname: string): import('../types').LevelDef | null {
  const dur = Math.min(buf.duration, 120);
  if (dur < 8) return null;
  const sr = buf.sampleRate;
  const ch = buf.getChannelData(0);
  const ch2 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : null;
  const HOP = 0.01;
  const n = Math.floor(dur / HOP);
  const env = new Float32Array(n);
  const low = new Float32Array(n);
  const flux = new Float32Array(n);
  const hopSamp = Math.max(1, Math.floor(sr * HOP));
  const sub = Math.max(1, Math.floor(hopSamp / 8));
  const alpha = 1 - Math.exp((-2 * Math.PI * 150) / (sr / sub));
  let lp = 0;
  let i: number, j: number, k: number;
  for (i = 0; i < n; i++) {
    const a0 = i * hopSamp;
    const b0 = Math.min(ch.length, a0 + hopSamp);
    let sum = 0;
    let lsum = 0;
    let cnt = 0;
    for (j = a0; j < b0; j += sub) {
      let v = ch[j];
      if (ch2) v = (v + ch2[j]) * 0.5;
      lp += alpha * (v - lp);
      sum += v * v;
      lsum += lp * lp;
      cnt++;
    }
    env[i] = Math.sqrt(sum / Math.max(1, cnt));
    low[i] = Math.sqrt(lsum / Math.max(1, cnt));
  }
  for (k = 1; k < n; k++) flux[k] = Math.max(0, (low[k] - low[k - 1]) * 2.0 + (env[k] - env[k - 1]) * 0.35);
  const pref = new Float64Array(n + 1);
  for (k = 0; k < n; k++) pref[k + 1] = pref[k] + flux[k];
  const win = Math.max(3, Math.round(0.16 / HOP));
  for (k = 0; k < n; k++) {
    const lo = Math.max(0, k - win);
    const hi = Math.min(n, k + win);
    flux[k] = Math.max(0, flux[k] - (0.7 * (pref[hi] - pref[lo])) / (hi - lo));
  }
  const sm = new Float32Array(n);
  let mx = 0;
  for (k = 0; k < n; k++) {
    sm[k] = (flux[Math.max(0, k - 1)] + flux[k] + flux[Math.min(n - 1, k + 1)]) / 3;
    if (sm[k] > mx) mx = sm[k];
  }
  if (mx <= 0) return null;
  for (k = 0; k < n; k++) flux[k] = sm[k] / mx;
  let mean = 0;
  for (k = 0; k < n; k++) mean += flux[k];
  mean /= n;
  let bestS = -1;
  let bestT = 0.4;
  let bestAng = 0;
  for (let bpm = 100; bpm <= 180; bpm += 0.1) {
    const T = 60 / bpm;
    let re = 0;
    let im = 0;
    let curRe = 1;
    let curIm = 0;
    const stRe = Math.cos((2 * Math.PI * HOP) / T);
    const stIm = Math.sin((2 * Math.PI * HOP) / T);
    for (k = 0; k < n; k++) {
      const w = flux[k] - mean;
      if (w > 0) {
        re += w * curRe;
        im += w * curIm;
      }
      const nr = curRe * stRe - curIm * stIm;
      const ni = curRe * stIm + curIm * stRe;
      curRe = nr;
      curIm = ni;
    }
    const sc = re * re + im * im;
    if (sc > bestS) {
      bestS = sc;
      bestT = T;
      bestAng = Math.atan2(im, re);
    }
  }
  const T = bestT;
  const bpm = 60 / T;
  const phase = ((bestAng / (2 * Math.PI)) * T + T) % T;
  const tpb = 8;
  const speed = tpb / T;
  const cands: { s: number; t: number }[] = [];
  for (let g = phase; g < dur - 0.35; g += T) {
    if (g < 0.9) continue;
    const i0 = Math.max(0, Math.floor((g - 0.075) / HOP));
    const i1 = Math.min(n - 1, Math.floor((g + 0.075) / HOP));
    let bs = -1;
    let bt = g;
    for (k = i0; k <= i1; k++)
      if (flux[k] > bs) {
        bs = flux[k];
        bt = k * HOP;
      }
    cands.push({ s: bs, t: bt });
  }
  cands.sort((a, b) => b.s - a.s);
  const chosen: { s: number; t: number }[] = [];
  const minGap = 1.5 * T;
  for (k = 0; k < cands.length && chosen.length < 64; k++) {
    const c = cands[k];
    let ok = true;
    for (j = 0; j < chosen.length; j++)
      if (Math.abs(c.t - chosen[j].t) < minGap) {
        ok = false;
        break;
      }
    if (ok) chosen.push(c);
  }
  chosen.sort((a, b) => a.t - b.t);
  const times: number[] = [];
  for (k = 0; k < chosen.length; k++) times.push(chosen[k].t);
  let q = 0;
  while (q < times.length - 1) {
    if (times[q + 1] - times[q] > 5 * T) {
      const kk = Math.round((times[q] + 2 * T - phase) / T);
      const nt = phase + kk * T;
      if (times[q] + 0.4 * T < nt && nt < times[q + 1] - 0.4 * T) times.splice(q + 1, 0, nt);
    }
    q++;
  }
  const segs: number[] = [];
  let prev = 0;
  const turnTimes: number[] = [];
  for (k = 0; k < times.length; k++) {
    const d = Math.round((times[k] - prev) * speed);
    if (d < 2) continue;
    segs.push(d);
    prev += d / speed;
    turnTimes.push(round4(prev));
  }
  segs.push(Math.max(2, Math.round((dur - prev) * speed)));
  if (segs.length < 4) return null;
  let nm = fname.replace(/\.[^.]+$/, '');
  if (nm.length > 12) nm = nm.slice(0, 12) + '…';
  return {
    key: 'custom',
    name: '自定义 · ' + nm,
    tag: 'MY MUSIC',
    bpm,
    tpb,
    phase: round4(phase),
    startDir: 0,
    p: P_RAIN,
    segs,
    turnTimes,
    gaps: [],
    gemEvery: Math.max(3, Math.round(speed * 0.9)),
    root: 64,
    oneNotePerTurn: false,
    prog: [0, -4, -5, -2],
    sc: [0, 2, 4, 7, 11],
    kick: [0, 2],
    snare: [1, 3],
    custom: true
  };
}
