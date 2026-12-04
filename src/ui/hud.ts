import { $, clamp } from '../util';
import { G } from '../core/runtime';
import { gameTime } from '../core/game';

let lastBeat = -1;
let lastPct = -1;
let lastScore = -1;
let lastCombo = -1;
let lastComboShown: boolean | null = null;

/** 顶部进度 / 7 位分数 / 连击（<3 隐藏）/ 节拍脉冲。隔帧调用即可，数值没变就不碰 DOM。 */
export function updateHUD() {
  if (G.state === 'menu') return;
  const pct = Math.round(clamp((G.s / G.world.total) * 100, 0, 100) * 10) / 10;
  if (pct !== lastPct) {
    lastPct = pct;
    $('barFill').style.transform = 'scaleX(' + (pct / 100).toFixed(4) + ')';
  }

  if (G.score !== lastScore) {
    lastScore = G.score;
    $('hudScore').textContent = String(G.score).padStart(7, '0');
  }

  const wrap = $('comboWrap');
  const show = G.combo >= 3;
  if (show !== lastComboShown) {
    lastComboShown = show;
    wrap.classList.toggle('hidden', !show);
  }
  if (show && G.combo !== lastCombo) {
    lastCombo = G.combo;
    $('hudCombo').textContent = String(G.combo);
  }

  /* 节拍脉冲：rAF 里用与音频同一时间基推算拍号，只在换拍时触发一次动画。 */
  const beat = Math.floor(Math.max(0, gameTime() - G.world.phase) / G.world.spb);
  if (beat !== lastBeat && show && G.state === 'playing') {
    lastBeat = beat;
    if (wrap.animate) {
      try {
        wrap.animate(
          [{ transform: 'translateX(-50%) scale(1.1)' }, { transform: 'translateX(-50%) scale(1)' }],
          { duration: 150, easing: 'cubic-bezier(0.16,1,0.3,1)' }
        );
      } catch {
        /* 忽略 */
      }
    }
  }
}

/* 判定动画：用 WAAPI 重播，避免 offsetWidth 强制同步布局（密集拐弯时掉帧）。 */
let judgeAnim: Animation | null = null;

export function showJudge(txt: string, diff: number) {
  const el = $('judge');
  if (!el) return;
  el.textContent = txt + (diff > 0 ? '  · 早' : '  · 晚');
  el.style.color = txt === 'PERFECT' ? '#8ffbe4' : txt === 'GOOD' ? '#ffd88a' : '#c5d6e8';
  if (judgeAnim) {
    try {
      judgeAnim.cancel();
    } catch {
      /* 已结束 */
    }
  }
  if (el.animate) {
    try {
      judgeAnim = el.animate(
        [
          { opacity: 0, transform: 'translate(-50%,-30%) scale(.7)', offset: 0 },
          { opacity: 1, transform: 'translate(-50%,-55%) scale(1.12)', offset: 0.22 },
          { opacity: 1, transform: 'translate(-50%,-62%) scale(1)', offset: 0.7 },
          { opacity: 0, transform: 'translate(-50%,-90%) scale(.95)', offset: 1 }
        ],
        { duration: 550, easing: 'ease-out', fill: 'forwards' }
      );
      return;
    } catch {
      /* 回退到 class 重播 */
    }
  }
  el.className = 'show ' + txt.toLowerCase();
}
