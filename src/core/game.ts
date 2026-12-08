import { $, clamp, lerp, nowSec } from '../util';
import { LEVELS } from '../data/levels';
import { G } from './runtime';
import { V, checkSize } from './view';
import { buildLevel } from './levelBuilder';
import { headAt, liftAt, trackLift } from './geometry';
import { save, persist, rate } from './storage';
import { queuePush, syncAfterClear } from './sync';
import { accuracyOf, gradeOf, levelRating, levelTier } from './rating';
import {
  Audio_,
  MONT_SLOW,
  MONTAGEM_SPEED_SCALE,
  activeBacking,
  custom,
  isBackingPlaying,
  midi,
  pauseBackingMedia,
  prepareBacking,
  resumeBackingMedia,
  setPlayRate,
  startBacking,
  startCustom,
  stopBacking,
  stopCustom
} from './audio';
import { burst } from '../render/effects';
import { spawnLyric } from '../render/lyrics';
import { spawnProof } from '../render/proof';
import { showJudge } from '../ui/hud';
import { ensureLevelAssets } from './assets';

/* 手动游玩与自动演示共用这同一个系数（拐弯音由 update 按线头位置触发）。 */

export function elapsed() {
  if (custom.active && custom.src && Audio_.ctx) return Math.max(0, Audio_.ctx.currentTime - custom.startAt);
  return (G.clock.run ? nowSec() : G.clock.pausedAt) - G.clock.t0 - G.clock.acc;
}

export function gameTime() {
  return elapsed();
}

export function currentS() {
  return gameTime() * G.world.speed;
}

function startClock(fromS: number) {
  G.clock.t0 = nowSec() - fromS / G.world.speed;
  G.clock.acc = 0;
  G.clock.run = true;
}

function hasBackingSources() {
  return isBackingPlaying();
}

export function resetRun(from: number) {
  G.s = from;
  G.segIndex = 0;
  G.dir = G.world.L.startDir;
  G.sx0 = 0;
  G.sz0 = 0;
  G.nextTurn = 0;
  G.score = 0;
  G.combo = 0;
  G.maxCombo = 0;
  G.nPerfect = 0;
  G.nGood = 0;
  G.nOk = 0;
  G.gemsGot = 0;
  G.deaths = 0;
  G.cpSnap = null;
  G.cpFlash = 0;
  G.trail = [];
  G.parts = [];
  G.queued = null;
  G.lyricShown = {};
  G.lyricDrops = [];
  G.proofShown = {};
  G.proofCards = [];
  G.proofLog = [];
  for (let i = 0; i < G.world.gems.length; i++) G.world.gems[i].taken = false;
  G.TOL = G.world.speed * (G.world.L.builtin ? 0.17 : 0.25);
}

export function applyMix() {
  if (Audio_.music) Audio_.music.gain.value = G.world.L.oneNotePerTurn ? 0 : 0.9;
  if (Audio_.sfx) Audio_.sfx.gain.value = G.world.L.oneNotePerTurn ? 0.18 : 0.45;
}

export function setLevel(i: number) {
  stopCustom();
  G.li = i;
  G.world = buildLevel(i);
  V.CS = G.world.L.cellScale || 1;
  applyMix();
  if (G.world.L.montagem && MONT_SLOW) {
    G.world.speed *= MONTAGEM_SPEED_SCALE;
    G.world.spb /= MONTAGEM_SPEED_SCALE;
  }
  /* 赛前选择的曲速：轨道推进、节拍与音频播放速率一起缩放。 */
  const playRate = rate();
  setPlayRate(playRate);
  if (playRate !== 1) {
    G.world.speed *= playRate;
    G.world.spb /= playRate;
  }
  G.TOL = Math.min(G.world.speed * 0.25, 2.4);
  custom.buffer = LEVELS[i].buf || null;
  custom.active = !!(LEVELS[i].custom || LEVELS[i].builtin);
  /* 只给当前关卡准备伴奏：未选中的曲目不会发音频请求。 */
  prepareBacking();
  ensureLevelAssets(G.world.L);
  const p = G.world.L.p;
  const root = document.documentElement.style;
  root.setProperty('--ac', p.ac);
  root.setProperty('--ac2', p.ac2);
  root.setProperty('--ac3', p.ac3 || '#5bc6e8');
  root.setProperty('--acFg', p.acFg || '#06212a');
  $('hudLevel').textContent = G.world.L.name;
  const rateEl = $('hudRate');
  if (rateEl) rateEl.textContent = (playRate === 1 ? '1.0' : String(playRate)) + '×';
  const diff = $('hudDiff');
  const tier = levelTier(G.world.L);
  diff.textContent = tier + ' ' + levelRating(G.world.L);
  diff.className = 'hudDiff ' + tier.toLowerCase();
  resetRun(0);
  G.vhead = { x: 0, z: 0, lift: 0 };
  const h = headAt(0);
  G.cam.x = ((h.x - h.z) * V.TW * V.CS) / 2;
  G.cam.y = (-(h.x + h.z) * V.TH * V.CS) / 2;
}

export function beginCountdown(from: number, restore: boolean) {
  stopCustom();
  G.queued = null;
  G.pendingFrom = from;
  G.countdownT = 0;
  G.countShown = -1;
  G.state = 'countdown';
  if (!restore) resetRun(0);
  $('menu').classList.add('hidden');
  $('pause').classList.add('hidden');
  $('dead').classList.add('hidden');
  $('win').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('count').classList.remove('hidden');
}

export function beginPlay() {
  Audio_.init();
  Audio_.setEnabled(save.sound);
  Audio_.resume();
  applyMix();
  G.state = 'playing';
  $('count').classList.add('hidden');
  /* pendingFrom 是格数，startClock 内部自己除以速度；检查点复活时不能重复除。 */
  startClock(G.pendingFrom);
  G.queued = null;
  /* 从头开始才清空触发标记；检查点续玩保留，避免旧音符与旧字一次性重放。 */
  if (G.pendingFrom <= 0) {
    G.scheduled = {};
    G.lyricShown = {};
    G.lyricDrops = [];
    G.proofShown = {};
    G.proofCards = [];
    G.proofLog = [];
  }
  if (custom.active && custom.buffer) startCustom(G.pendingFrom / G.world.speed);
  const L = G.world.L;
  if (L.rain || L.meta || L.nsa || L.dongnan || L.pipa || L.frog || L.montagem || L.lanqiji || L.piruwo)
    startBacking(G.pendingFrom / G.world.speed);
  G.beatNext = Math.max(0, Math.ceil((gameTime() - G.world.phase) / G.world.spb));
  /* 旋律调度游标：检查点续玩时直接跳到当前时间之后，避免补放前面的音。 */
  const gtNow = Math.max(0, gameTime());
  G.noteNext = 0;
  while (G.noteNext < G.world.turns.length && G.world.turns[G.noteNext].d < gtNow) G.noteNext++;
}

export function pauseGame() {
  if (G.state !== 'playing') return;
  G.state = 'paused';
  G.clock.pausedAt = nowSec();
  G.clock.run = false;
  if ((custom.active || hasBackingSources()) && Audio_.ctx) {
    try {
      Audio_.ctx.suspend();
    } catch {
      /* 挂起失败时保持原样 */
    }
  }
  /* 媒体元素的进度不受 AudioContext 挂起影响，必须单独暂停。 */
  pauseBackingMedia();
  $('pause').classList.remove('hidden');
}

export function resumeGame() {
  if (G.state !== 'paused') return;
  G.clock.acc += nowSec() - G.clock.pausedAt;
  G.clock.run = true;
  G.state = 'playing';
  G.beatNext = Math.max(G.beatNext, Math.ceil((gameTime() - G.world.phase) / G.world.spb));
  $('pause').classList.add('hidden');
  Audio_.resume();
  resumeBackingMedia();
}

/** 自动演奏：在每个拐角自动转向，全程不用点。 */
export function armAudio() {
  const wake = () => {
    const c = Audio_.ctx;
    if (!c) return;
    const was = c.state !== 'running';
    Audio_.resume();
    /* 浏览器挂起过音频时，恢复后把背景音对齐到画面进度，避免音画错位。 */
    const L = G.world && G.world.L;
    if (was && G.state === 'playing' && L && (L.rain || L.meta || L.nsa || L.dongnan || L.pipa || L.frog || L.montagem || L.lanqiji)) {
      const ab = activeBacking();
      if (ab && ab.file) {
        stopBacking();
        startBacking(gameTime());
      }
    }
    $('autoHint').classList.add('hidden');
    document.removeEventListener('pointerdown', wake);
    document.removeEventListener('keydown', wake);
  };
  document.addEventListener('pointerdown', wake);
  document.addEventListener('keydown', wake);
}

export function doTurn(T: number) {
  const t = G.world.turns[G.nextTurn];
  G.sx0 = t.x;
  G.sz0 = t.z;
  G.nextTurn++;
  G.segIndex = G.nextTurn;
  G.dir = (G.world.L.startDir + G.segIndex) % 2;
  if (t.cp) {
    G.cpSnap = {
      s: T,
      sx0: G.sx0,
      sz0: G.sz0,
      segIndex: G.segIndex,
      dir: G.dir,
      nextTurn: G.nextTurn,
      score: G.score,
      combo: G.combo,
      nPerfect: G.nPerfect,
      nGood: G.nGood,
      nOk: G.nOk,
      gemsGot: G.gemsGot
    };
    G.cpFlash = 1;
    Audio_.sfxCp();
  }
}

export function attemptTurn() {
  if (G.state !== 'playing') return;
  Audio_.resume();
  if (G.queued) return;
  if (G.nextTurn >= G.world.turns.length) {
    Audio_.sfxWhiff();
    return;
  }
  const T = G.world.turns[G.nextTurn].d;
  /* 用「按下这一刻」的歌曲时间判定，而不是上一帧缓存的位置：
     掉帧时按键也能按真实时刻算早晚。 */
  const sNow = clamp(currentS(), 0, G.world.total + 3);
  G.s = sNow;
  const diff = T - sNow;
  const ad = Math.abs(diff);
  if (ad > G.TOL) {
    die(diff > 0 ? '转早了' : '转晚了');
    return;
  }
  let gr: string;
  let pts: number;
  if (ad <= G.TOL * 0.3) {
    gr = 'PERFECT';
    pts = 120;
    G.nPerfect++;
  } else if (ad <= G.TOL * 0.65) {
    gr = 'GOOD';
    pts = 80;
    G.nGood++;
  } else {
    gr = 'OK';
    pts = 40;
    G.nOk++;
  }
  G.combo++;
  G.maxCombo = Math.max(G.maxCombo, G.combo);
  G.score += pts + G.combo * 5;
  showJudge(gr, diff);
  if (!G.world.L.oneNotePerTurn) Audio_.sfxTurn(gr);
  burst(gr === 'PERFECT' ? 16 : 9, gr === 'PERFECT' ? G.world.L.p.ac2 : G.world.L.p.ac, 1);
  if (diff > 0.02) G.queued = { T };
  else doTurn(T);
}

export function saveBest(pct: number) {
  const k = G.world.L.key || String(G.li);
  const b = save.best[k] || { pct: 0, score: 0 };
  if (pct > b.pct) b.pct = pct;
  if (G.score > b.score) b.score = G.score;
  save.best[k] = b;
  persist();
  queuePush();
}

const DEBUG = /[?&]debug=1/.test(location.search);

export function die(why: string) {
  /* NOFAIL 只允许在调试页里生效，普通页面永远不会漏判掉轨。 */
  if (G.state !== 'playing' || (G.NOFAIL && DEBUG)) return;
  G.state = 'dying';
  G.dieT = 0;
  G.dyingS = G.s;
  G.reason = why;
  G.deaths++;
  G.shake = 1;
  G.queued = null;
  stopCustom();
  Audio_.sfxDie();
  burst(28, '#ff8a8a', 1.5);
  saveBest(clamp((G.s / G.world.total) * 100, 0, 100));
}

export function showDead() {
  G.state = 'dead';
  $('deadReason').textContent =
    G.reason === '转早了'
      ? '节奏还没到，线条提前拐出了轨道。'
      : G.reason === '转晚了'
        ? '已经越过拐角，来不及回头了。'
        : '漏掉了那个拐角，线条直直冲进了虚空。';
  $('deadPct').textContent = Math.floor(clamp((G.dyingS / G.world.total) * 100, 0, 100)) + '%';
  $('deadScore').textContent = String(G.score);
  $('deadDeaths').textContent = String(G.deaths);
  $('btnCheckpoint').textContent = G.cpSnap ? '从检查点继续' : '从头再试一次';
  $('dead').classList.remove('hidden');
}

export function retry() {
  G.AUTOPLAY = false;
  G.NOFAIL = false;
  let from = 0;
  if (G.cpSnap) {
    const c = G.cpSnap;
    G.s = c.s;
    G.sx0 = c.sx0;
    G.sz0 = c.sz0;
    G.segIndex = c.segIndex;
    G.dir = c.dir;
    G.nextTurn = c.nextTurn;
    G.score = c.score;
    G.combo = c.combo;
    G.nPerfect = c.nPerfect;
    G.nGood = c.nGood;
    G.nOk = c.nOk;
    for (let i = 0; i < G.world.gems.length; i++) G.world.gems[i].taken = G.world.gems[i].d <= c.s;
    G.gemsGot = 0;
    for (let j = 0; j < G.world.gems.length; j++) if (G.world.gems[j].taken) G.gemsGot++;
    G.trail = [];
    G.parts = [];
    G.lyricDrops = [];
    from = c.s;
    G.lyricShown = {};
    for (let lk = 0; lk < G.world.turns.length; lk++) {
      if (G.world.turns[lk].d <= c.s) G.lyricShown['l' + lk] = 1;
    }
    G.proofCards = [];
    G.proofLog = [];
    G.proofShown = {};
    if (G.world.L.proof) {
      const pe = G.world.L.proofEvery || 16;
      for (let pk = 0; pk < G.world.turns.length; pk += pe) {
        if (G.world.turns[pk].d <= c.s) G.proofShown['p' + pk / pe] = 1;
      }
    }
    const hh = headAt(c.s);
    G.vhead.x = hh.x;
    G.vhead.z = hh.z;
    G.vhead.lift = G.world.L.frog ? trackLift(c.s) : 0;
    G.cam.x = ((hh.x - hh.z) * V.TW) / 2;
    G.cam.y = (-(hh.x + hh.z) * V.TH) / 2 - (G.world.L.frog ? trackLift(c.s) : 0);
    beginCountdown(from, true);
  } else {
    setLevel(G.li);
    beginCountdown(0, false);
  }
}

export function win() {
  if (G.state !== 'playing') return;
  G.state = 'won';
  G.winT = 0;
  G.s = G.world.total;
  G.queued = null;
  stopCustom();
  G.score += 1000 + Math.round((600 * G.nPerfect) / Math.max(1, G.nPerfect + G.nGood + G.nOk));
  Audio_.sfxWin();
  burst(46, G.world.L.p.ac2, 2);
  saveBest(100);
}

export function showWin() {
  G.state = 'win';
  const totalTurns = G.world.turns.length;
  const perfect = G.nPerfect;
  const good = G.nGood;
  const bad = G.nOk;
  const miss = Math.max(0, totalTurns - perfect - good - bad);
  const acc = accuracyOf(perfect, good, bad, miss);
  const grade = gradeOf(acc, perfect, good, bad, miss);
  const L = G.world.L;

  $('winGrade').textContent = grade;
  $('winScore').textContent = String(G.score).padStart(7, '0');
  $('winDetail').textContent = L.name + ' · ' + Number(L.bpm).toFixed(1) + ' BPM · 失误 ' + G.deaths + ' 次';
  $('winAcc').textContent = acc.toFixed(2) + '%';
  $('winPerfect').textContent = String(perfect);
  $('winGood').textContent = String(good);
  $('winBad').textContent = String(bad);
  $('winMiss').textContent = String(miss);
  $('winCombo').textContent = String(G.maxCombo);
  $('winGem').textContent = G.gemsGot + '/' + G.world.gems.length;
  $('winRate').textContent = (rate() === 1 ? '1.0' : String(rate())) + '×';

  const art = $('winArt');
  art.style.setProperty('--ca', L.p.ac);
  art.style.setProperty('--cb', L.p.ac2);
  art.dataset.lv = levelTier(L) + ' ' + levelRating(L);

  $('btnNext').textContent = G.li < LEVELS.length - 1 ? '下一乐章' : '回到第一乐章';
  $('win').classList.remove('hidden');
  /* 通关即上传：结算页会先显示「正在同步中…」，成功/失败都写在按钮上方。 */
  syncAfterClear();
}

const BAND = /[?&]band=1/.test(location.search);

function scheduleMusic() {
  const gt = gameTime();
  const L = G.world.L;
  const ph = G.world.phase;
  if (!Audio_.ctx || !Audio_.enabled) {
    G.beatNext = Math.max(G.beatNext, Math.ceil((gt - ph) / G.world.spb));
    return;
  }
  while (ph + G.beatNext * G.world.spb < gt + 0.22) {
    const b = G.beatNext;
    G.beatNext++;
    if (G.scheduled[b]) continue;
    G.scheduled[b] = 1;
    const when = Audio_.ctx.currentTime + Math.max(0.002, ph + b * G.world.spb - gt);
    if (!L.custom && (!L.oneNotePerTurn || BAND)) {
      const q = b % 4;
      const off2 = L.shuffle ? (G.world.spb * 2) / 3 : G.world.spb / 2;
      if (L.kick.indexOf(q) >= 0) Audio_.kick(when);
      if (L.snare.indexOf(q) >= 0) Audio_.snare(when);
      Audio_.hat(when, 0.45);
      Audio_.hat(when + off2, 0.24);
      const ci = Math.floor(b / 4) % L.prog.length;
      if (q === 0) Audio_.bass(when, midi(L.root + L.prog[ci] - 12), G.world.spb * 1.6);
      if (!L.oneNotePerTurn)
        for (let j = 0; j < 2; j++) {
          const nt = L.notes
            ? L.notes[(b * 2 + j) % L.notes.length]
            : L.root + L.prog[ci] + 12 + L.sc[(b * 2 + j) % L.sc.length];
          if (nt > 0) Audio_.lead(when + (j ? off2 : 0), midi(nt), 0.2);
        }
      if (L.rain) Audio_.rain(when, G.world.spb);
    }
    if (G.world.turnBeats[b] && !L.builtin && !L.oneNotePerTurn) Audio_.cue(when);
  }
}

export function update(dt: number) {
  G.menuT += dt;
  checkSize();

  if (G.state === 'countdown') {
    G.countdownT += dt;
    const n = Math.floor(G.countdownT / 0.6);
    if (n !== G.countShown) {
      G.countShown = n;
      const el = $('count');
      el.textContent = n >= 3 ? 'GO' : String(3 - n);
      el.classList.remove('pulse');
      void el.offsetWidth;
      el.classList.add('pulse');
    }
    if (G.countdownT >= 2.4) beginPlay();
  }

  if (G.state === 'playing') {
    G.s = clamp(currentS(), 0, G.world.total + 3);
    if (G.AUTOPLAY) {
      while (G.nextTurn < G.world.turns.length && G.s >= G.world.turns[G.nextTurn].d)
        doTurn(G.world.turns[G.nextTurn].d);
    }
    if (G.queued && G.s >= G.queued.T) {
      const qT = G.queued.T;
      G.queued = null;
      doTurn(qT);
    }
    for (let i = 0; i < G.world.gems.length; i++) {
      const g = G.world.gems[i];
      if (!g.taken && G.s >= g.d) {
        g.taken = true;
        G.gemsGot++;
        G.score += 50;
        Audio_.sfxGem();
        burst(6, G.world.L.p.ac2, 0.6);
      }
    }
    if (G.nextTurn < G.world.turns.length && G.s > G.world.turns[G.nextTurn].d + G.TOL) die('错过拐角');
    else if (G.s >= G.world.total) win();
    scheduleMusic();

    const NL = G.world.L;
    /* 歌词与音符一样由线头位置触发：走到拐角才落字，与点击无关。 */
    if (NL.lyrics) {
      for (let qi = 0; qi < G.world.turns.length; qi++) {
        if (G.s >= G.world.turns[qi].d && !G.lyricShown['l' + qi]) {
          G.lyricShown['l' + qi] = 1;
          spawnLyric(qi, NL.lyrics[qi]);
        }
      }
    }
    if (NL.proof) {
      const pEvery = NL.proofEvery || 16;
      for (let pi = 0; pi < G.world.turns.length; pi += pEvery) {
        const pStep = pi / pEvery;
        if (pStep >= NL.proof.length) break;
        if (G.s >= G.world.turns[pi].d && !G.proofShown['p' + pStep]) {
          G.proofShown['p' + pStep] = 1;
          spawnProof(pStep, NL.proof[pStep]);
        }
      }
    }
    if (NL.oneNotePerTurn && NL.notes && NL.notes.length && Audio_.ctx && Audio_.enabled) {
      /* 提前一小段窗口按谱面时间调度，避免「过了拐点才排音」和掉帧时挤在同一时刻。 */
      const ctx = Audio_.ctx;
      const gt = gameTime();
      const horizon = gt + 0.25;
      while (G.noteNext < G.world.turns.length && G.world.turns[G.noteNext].d <= horizon) {
        const ni = G.noteNext++;
        if (G.scheduled['n' + ni]) continue;
        G.scheduled['n' + ni] = 1;
        const nn = NL.notes[ni % NL.notes.length];
        if (nn > 0) {
          const when = ctx.currentTime + Math.max(0.001, G.world.turns[ni].d - gt);
          Audio_.lead(when, midi(nn), NL.decs ? NL.decs[ni] : 0.34, NL.gains ? NL.gains[ni] : 1);
        }
      }
    }
    /* 《小跳蛙》：线头跃过每片荷叶时溅起水花并发出起跳声，与旋律拐点同源。 */
    if (G.world.jumpD && G.world.jumpD.length) {
      for (let jf = 0; jf < G.world.jumpD.length; jf++) {
        const jq = G.world.jumpD[jf];
        if (G.s >= jq.d && !G.scheduled['j' + jf]) {
          G.scheduled['j' + jf] = 1;
          if (Audio_.ctx && Audio_.enabled) Audio_.sfxFrogJump();
          burst(9, G.world.L.p.ac, 0.7);
        }
      }
    }
  }

  if (G.state === 'dying') {
    G.dieT += dt;
    if (G.dieT > 0.85) showDead();
  }
  if (G.state === 'won') {
    G.winT += dt;
    if (G.winT > 0.9) showWin();
  }
  if (G.state === 'paused') return;

  const useS = G.state === 'dying' ? G.dyingS : G.s;
  let hp = headAt(useS);
  const lf = liftAt(useS);
  if (G.state === 'menu') hp = { x: 0, z: 0 };
  const f = Math.min(1, dt * 20);
  G.vhead.x = lerp(G.vhead.x, hp.x, f);
  G.vhead.z = lerp(G.vhead.z, hp.z, f);
  /* 《小跳蛙》拐弯极密，lerp 追不上短跳跃弧会让线头悬空；liftAt 本身已是平滑弧，直接精确跟随。 */
  if (G.world.L.frog) G.vhead.lift = lf;
  else G.vhead.lift = lerp(G.vhead.lift, lf, f);
  const tx = ((G.vhead.x - G.vhead.z) * V.TW * V.CS) / 2;
  let ty = (-(G.vhead.x + G.vhead.z) * V.TH * V.CS) / 2;
  /* 《小跳蛙》阶梯上升：镜头跟随轨道阶梯高度（不含跳跃弧），线头跳起时相对画面冲高再落回。 */
  if (G.world && G.world.L.frog) ty -= trackLift(G.s);
  const cf = Math.min(1, dt * 5.5);
  G.cam.x = lerp(G.cam.x, tx, cf);
  G.cam.y = lerp(G.cam.y, ty, cf);

  if (G.state === 'playing' || G.state === 'countdown' || G.state === 'won') {
    G.trail.push({ x: G.vhead.x, z: G.vhead.z, lift: G.vhead.lift });
    if (G.trail.length > 76) G.trail.shift();
  }
  if (G.cpFlash > 0) G.cpFlash = Math.max(0, G.cpFlash - dt * 1.5);
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 2.2);
  for (let p = G.parts.length - 1; p >= 0; p--) {
    const q = G.parts[p];
    q.x += q.vx * dt;
    q.y += q.vy * dt;
    q.vy += 190 * V.S * dt;
    q.life -= dt * 1.7;
    if (q.life <= 0) G.parts.splice(p, 1);
  }
}

export function handleTap() {
  if (G.AUTOPLAY) return;
  if (G.state === 'playing') attemptTurn();
}

/** 画布点击 / 键盘 / 页面隐藏时暂停。 */
export function bindGameInput() {
  const tapEvt = (e: Event) => {
    e.preventDefault();
    handleTap();
  };
  if (window.PointerEvent) V.cv.addEventListener('pointerdown', tapEvt);
  else {
    V.cv.addEventListener('mousedown', tapEvt);
    V.cv.addEventListener('touchstart', tapEvt, { passive: false });
  }
  document.addEventListener('keydown', (e) => {
    /* 长按会重复触发 keydown，不能把一次按键算成多次转身。 */
    if (e.repeat) return;
    const ae = document.activeElement as HTMLElement | null;
    if (ae && ae.tagName === 'BUTTON' && (e.code === 'Enter' || e.code === 'Space') && G.state !== 'playing') return;
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'Enter') {
      if (G.state === 'playing') {
        e.preventDefault();
        handleTap();
      }
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      e.preventDefault();
      if (G.state === 'playing') pauseGame();
      else if (G.state === 'paused') resumeGame();
    }
  });
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && G.state === 'playing') pauseGame();
  });
}
