import { $ } from '../util';
import type { LevelDef } from '../types';
import { LEVELS } from '../data/levels';
import { G } from '../core/runtime';
import { V } from '../core/view';
import { FROG_HOP, FROG_STEP, liftAt, trackLift } from '../core/geometry';
import {
  Audio_,
  NOTE_VOL,
  PLAY_RATE,
  activeBacking,
  analyseBuffer,
  backing,
  custom,
  dongnanBacking,
  frogBacking,
  lanqijiBacking,
  levelDur,
  MONT_SLOW,
  MONTAGEM_SPEED_SCALE,
  metaBacking,
  montagemBacking,
  montagemSlowBacking,
  nsaBacking,
  pipaBacking
} from '../core/audio';
import { beginCountdown, gameTime, handleTap, setLevel } from '../core/game';
import { save, pitchLock } from '../core/storage';
import { ROCK_IMG } from '../core/assets';
import { glyphClip, ltxBlock, spawnProof } from '../render/proof';

declare global {
  interface Window {
    /* 只在 ?debug=1 下存在，供自动化脚本调用 */
    __BL?: Record<string, (...args: any[]) => any>;
  }
}

const BAND = /[?&]band=1/.test(location.search);

/** ?debug=1 时挂一份只读探针到 window.__BL，供自动化测试调用。 */
export function installDebug() {
  if (!/[?&]debug=1/.test(location.search)) return;

  window.__BL = {
    get: () => ({
      state: G.state,
      s: G.s,
      nextTurn: G.nextTurn,
      total: G.world.total,
      speed: G.world.speed,
      TOL: G.TOL,
      T: G.nextTurn < G.world.turns.length ? G.world.turns[G.nextTurn].d : null,
      score: G.score,
      deaths: G.deaths,
      gems: G.gemsGot,
      combo: G.combo,
      level: G.li,
      levels: LEVELS.length,
      custom: custom.active,
      auto: G.AUTOPLAY,
      phase: G.world.phase,
      spb: G.world.spb,
      cpS: G.cpSnap ? G.cpSnap.s : null
    }),
    frogJump: () => {
      const jd = G.world.jumpD || [];
      const first = jd[0];
      return {
        count: jd.length,
        first: first ? { d: first.d, half: +first.half.toFixed(3), amp: first.amp, idx: first.idx } : null,
        peak: first ? +liftAt(first.d).toFixed(2) : 0,
        edge: first ? +liftAt(first.d + first.half).toFixed(2) : 0,
        cellMarked: jd.length ? !!G.world.cells[jd[0].x + ',' + jd[0].z].frogJump : false,
        cur: {
          s: +G.s.toFixed(2),
          target: +liftAt(G.s).toFixed(2),
          head: +G.vhead.lift.toFixed(2),
          trailLift: G.trail.length ? +G.trail[G.trail.length - 1].lift.toFixed(2) : 0
        }
      };
    },
    hopInfo: () => {
      const jd = G.world.jumpD || [];
      let structure = null;
      if (jd.length > 1) {
        const a = jd[1];
        structure = {
          cornerTrack: +trackLift(a.d).toFixed(2),
          beforeCorner: +trackLift(a.d - 0.9).toFixed(2),
          afterCorner: +trackLift(a.d + 0.9).toFixed(2),
          stepA: +FROG_STEP.toFixed(2),
          hop: +FROG_HOP.toFixed(2),
          cornerEqualsBefore: Math.abs(trackLift(a.d) - trackLift(a.d - 0.9)) < 0.01,
          afterHigherByStep: Math.abs(trackLift(a.d + 0.9) - trackLift(a.d) - FROG_STEP * V.S) < 0.01
        };
      }
      let inHop = false;
      for (let i = 0; i < jd.length; i++) {
        const u = G.s - jd[i].d;
        if (u > 0 && u < 1) inHop = true;
      }
      return {
        structure,
        cur: {
          s: +G.s.toFixed(2),
          track: +trackLift(G.s).toFixed(2),
          head: +G.vhead.lift.toFixed(2),
          hopPhase: inHop ? 'hop' : 'outside'
        }
      };
    },
    timing: () => {
      const o = [];
      const tt = G.world.L.turnTimes || [];
      for (let i = 0; i < G.world.turns.length; i++) {
        const t = G.world.turns[i].d / G.world.speed;
        o.push({
          t: +t.toFixed(4),
          beat: +((t - G.world.phase) / G.world.spb).toFixed(3),
          ref: tt[i] === undefined ? null : +tt[i].toFixed(4),
          dev: tt[i] === undefined ? null : +Math.abs(t - tt[i]).toFixed(4)
        });
      }
      return o;
    },
    tap: handleTap,
    /* 倍速下的音画对齐自检：元素当前位置 vs 由游戏时间推出来的期望位置。 */
    audioSync: () => {
      const b = activeBacking();
      if (!b) return null;
      const el = b.el;
      const gt = gameTime();
      return {
        rate: PLAY_RATE,
        offset: b.offset,
        gameTime: +gt.toFixed(3),
        el: el ? +el.currentTime.toFixed(3) : null,
        expected: +(PLAY_RATE * gt + b.offset + (save.bgmOffset || 0)).toFixed(3),
        paused: el ? el.paused : null,
        ready: el ? el.readyState : null,
        playing: b.playing
      };
    },
    initAudio: () => {
      Audio_.init();
      Audio_.setEnabled(save.sound);
      Audio_.resume();
    },
    noFail: (v: boolean) => {
      G.NOFAIL = !!v;
    },
    checkpoint: () => ({
      enabled: true,
      hasSnapshot: !!G.cpSnap,
      button: $('btnCheckpoint').textContent,
      cards: $('songTrack').querySelectorAll('.songCard').length
    }),
    lyrics: () => {
      const L = G.world.L.lyrics || [];
      return {
        total: L.length,
        words: L.filter((x) => !!x).length,
        shown: Object.keys(G.lyricShown).length,
        drops: G.lyricDrops.length,
        offsets: G.lyricDrops.map((d) => (d.ox === undefined ? null : Math.round(d.ox - d.qx!))),
        head: L.slice(0, 8),
        tail: L.slice(-8)
      };
    },
    proof: () => {
      const L = G.world.L.proof || [];
      return {
        total: L.length,
        every: G.world.L.proofEvery || 16,
        shown: Object.keys(G.proofShown).length,
        cards: G.proofCards.length,
        log: G.proofLog.slice(),
        head: L.slice(0, 3),
        tail: L.slice(-2)
      };
    },
    proofLayout: () => {
      const L = G.world.L.proof || [];
      const fs = Math.max(20, Math.min(44, V.W * 0.045));
      const out = [];
      let overhang = 0;
      let clipSafe = true;
      for (let i = 0; i < L.length; i++) {
        const B = ltxBlock(L[i], fs);
        let bad = 0;
        let raised = 0;
        for (let k = 0; k < B.ops.length; k++) {
          const o = B.ops[k];
          if (o.t === 'g' && (o.ch === '^' || o.ch === '_')) bad++;
          if (o.t === 'g' && o.fs < fs * 0.75) raised++;
          if (o.t !== 'g') continue;
          const l = o.left || 0;
          const r = o.right == null ? o.w : o.right;
          const cl = glyphClip(o, 1, 1);
          if (l > 0.5 || r > o.w + 0.5) overhang++;
          if (o.x + cl.dx > o.x - l + 0.01 || o.x + cl.dx + cl.w < o.x + r - 0.01) clipSafe = false;
        }
        out.push({
          i,
          src: L[i],
          atoms: B.ops.length,
          bad,
          raised,
          bars: B.bars,
          w: Math.round(B.w),
          h: Math.round(B.h),
          collide: B.collide,
          overlap: B.overlap,
          unknown: B.unknown
        });
      }
      return { W: V.W, H: V.H, fs, margin: V.W * 0.035, sideW: V.W * 0.42, steps: out, overhang, clipSafe };
    },
    proofShow: (step: number) => {
      const L = G.world.L.proof || [];
      G.proofCards = [];
      G.proofLog = [];
      G.proofShown = {};
      for (let i = 0; i < L.length; i++) G.proofShown['p' + i] = 1;
      if (step >= 0 && step < L.length) spawnProof(step, L[step]);
      return G.proofCards.length;
    },
    music: () => ({
      turns: G.world.turns.length,
      notes: (G.world.L.notes || []).length,
      cs: V.CS,
      oneNote: !!G.world.L.oneNotePerTurn,
      ctx: !!Audio_.ctx,
      sound: save.sound,
      band: BAND,
      noteVol: NOTE_VOL,
      scheduledNotes: Object.keys(G.scheduled).filter((k) => k.charAt(0) === 'n').length,
      master: Audio_.master ? Audio_.master.gain.value : null,
      musicGain: Audio_.music ? Audio_.music.gain.value : null,
      melodyGain: Audio_.melody ? Audio_.melody.gain.value : null,
      sfxGain: Audio_.sfx ? Audio_.sfx.gain.value : null,
      backing: !!backing.buf,
      backingPlaying: !!backing.playing,
      backingDur: backing.buf ? +backing.buf.duration.toFixed(2) : 0,
      backingVol: backing.gain ? backing.gain.gain.value : null,
      backingOffset: backing.offset,
      rate: PLAY_RATE,
      pitchLock: pitchLock(),
      metaBacking: !!metaBacking.buf,
      metaBackingPlaying: !!metaBacking.playing,
      metaBackingDur: metaBacking.buf ? +metaBacking.buf.duration.toFixed(2) : 0,
      metaBackingVol: metaBacking.gain ? metaBacking.gain.gain.value : null,
      metaBackingOffset: metaBacking.offset,
      metaBackingDelay: metaBacking.delay || 0,
      metaBackingStartPos: metaBacking.startPos || 0,
      nsaBacking: !!nsaBacking.buf,
      nsaBackingPlaying: !!nsaBacking.playing,
      nsaBackingDur: nsaBacking.buf ? +nsaBacking.buf.duration.toFixed(2) : 0,
      nsaBackingVol: nsaBacking.gain ? nsaBacking.gain.gain.value : null,
      nsaBackingOffset: nsaBacking.offset,
      dongnanBacking: !!dongnanBacking.buf,
      dongnanBackingPlaying: !!dongnanBacking.playing,
      dongnanBackingDur: dongnanBacking.buf ? +dongnanBacking.buf.duration.toFixed(2) : 0,
      dongnanBackingVol: dongnanBacking.gain ? dongnanBacking.gain.gain.value : null,
      dongnanBackingOffset: dongnanBacking.offset,
      dongnanBackingDelay: dongnanBacking.delay || 0,
      dongnanBackingStartPos: dongnanBacking.startPos || 0,
      pipaBacking: !!pipaBacking.buf,
      pipaBackingPlaying: !!pipaBacking.playing,
      pipaBackingDur: pipaBacking.buf ? +pipaBacking.buf.duration.toFixed(2) : 0,
      pipaBackingVol: pipaBacking.gain ? pipaBacking.gain.gain.value : null,
      pipaBackingOffset: pipaBacking.offset,
      pipaBackingDelay: pipaBacking.delay || 0,
      pipaBackingStartPos: pipaBacking.startPos || 0,
      frogBacking: !!frogBacking.buf,
      frogBackingPlaying: !!frogBacking.playing,
      frogBackingDur: frogBacking.buf ? +frogBacking.buf.duration.toFixed(2) : 0,
      frogBackingVol: frogBacking.gain ? frogBacking.gain.gain.value : null,
      frogBackingOffset: frogBacking.offset,
      frogBackingDelay: frogBacking.delay || 0,
      frogBackingStartPos: frogBacking.startPos || 0,
      montagemBacking: !!montagemBacking.buf,
      montagemBackingPlaying: !!montagemBacking.playing,
      montagemBackingDur: montagemBacking.buf ? +montagemBacking.buf.duration.toFixed(2) : 0,
      montagemBackingVol: montagemBacking.gain ? montagemBacking.gain.gain.value : null,
      montagemBackingOffset: montagemBacking.offset,
      montagemBackingDelay: montagemBacking.delay || 0,
      montagemBackingStartPos: montagemBacking.startPos || 0,
      montagemSlowBacking: !!montagemSlowBacking.buf,
      montagemSlowBackingPlaying: !!montagemSlowBacking.playing,
      montagemSlowBackingDur: montagemSlowBacking.buf ? +montagemSlowBacking.buf.duration.toFixed(2) : 0,
      montSlow: MONT_SLOW,
      speedScale: MONTAGEM_SPEED_SCALE,
      bgmOffset: save.bgmOffset || 0,
      lanqijiBacking: !!lanqijiBacking.buf,
      lanqijiBackingPlaying: !!lanqijiBacking.playing,
      lanqijiBackingDur: lanqijiBacking.buf ? +lanqijiBacking.buf.duration.toFixed(2) : 0,
      lanqijiBackingOffset: lanqijiBacking.offset
    }),
    probe: () => {
      if (!Audio_.probe) return null;
      const lv = (an: AnalyserNode) => {
        const a = new Float32Array(an.fftSize);
        an.getFloatTimeDomainData(a);
        let sq = 0;
        let pk = 0;
        for (let i = 0; i < a.length; i++) {
          const v = a[i];
          sq += v * v;
          if (Math.abs(v) > pk) pk = Math.abs(v);
        }
        return { rms: Math.sqrt(sq / a.length), peak: pk };
      };
      return {
        mix: lv(Audio_.probe),
        music: lv(Audio_.musicProbe!),
        melody: lv(Audio_.melodyProbe!),
        state: Audio_.ctx!.state,
        t: Audio_.ctx!.currentTime
      };
    },
    rock: () => (ROCK_IMG ? { w: ROCK_IMG.naturalWidth, h: ROCK_IMG.naturalHeight, complete: ROCK_IMG.complete } : null),
    info: () =>
      LEVELS.map((L, i) => ({
        i,
        key: L.key,
        name: L.name,
        builtin: !!L.builtin,
        bpm: L.bpm,
        segs: L.segs.length,
        dur: levelDur(L),
        rock: !!L.rockHead
      })),
    level: (i: number, k?: number) => {
      setLevel(i);
      if (k) {
        G.world.speed *= k;
        G.world.spb /= k;
        G.TOL = Math.min(G.world.speed * 0.25, 2.4);
      }
      beginCountdown(0, false);
    },
    fakeAudio: (bpm: number, dur: number) => {
      Audio_.init();
      Audio_.resume();
      if (!Audio_.ctx) return -1;
      const c = Audio_.ctx;
      const sr = c.sampleRate;
      const n = Math.floor(dur * sr);
      const buf = c.createBuffer(1, n, sr);
      const d = buf.getChannelData(0);
      const spb = 60 / bpm;
      for (let b = 0; b < dur / spb; b++) {
        const st = Math.floor(b * spb * sr);
        const len = Math.floor(0.06 * sr);
        for (let j = 0; j < len && st + j < n; j++)
          d[st + j] = 0.85 * Math.sin((2 * Math.PI * 90 * j) / sr) * Math.exp(-j / (0.014 * sr));
      }
      const L = analyseBuffer(buf, 'test-rain.mp3') as LevelDef | null;
      if (!L) return -1;
      L.buf = buf;
      custom.buffer = buf;
      if (custom.index >= 0) LEVELS[custom.index] = L;
      else {
        custom.index = LEVELS.length;
        LEVELS.push(L);
      }
      return custom.index;
    }
  };
}
