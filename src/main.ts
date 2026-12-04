import './styles/style.css';

import { G } from './core/runtime';
import { checkSize, initView } from './core/view';
import { bindGameInput, gameTime, setLevel, update } from './core/game';
import { applyAudioParams, bindGameTime, loadBacking } from './core/audio';
import { render } from './render/renderer';
import { updateHUD } from './ui/hud';
import {
  backToMenu,
  bindUI,
  focusSongCard,
  startDemo,
  syncToggles
} from './ui/screens';
import { installDebug } from './dev/debug';
import { restoreSession } from './core/sync';
import { restoreCloudCharts } from './core/cloudCharts';

let lastPaint = 0;

function loop(ts: number) {
  const dt = Math.min(0.05, (ts - G.lastT) / 1000 || 0.016);
  G.lastT = ts;
  G.frameT = ts / 1000;
  update(dt);
  /* 暂停时保留最后一帧；选歌界面降到 30FPS，把帧预算留给打歌。 */
  if (G.state !== 'paused' && (G.state !== 'menu' || ts - lastPaint >= 33)) {
    render(ts / 1000);
    lastPaint = ts;
  }
  G.frame++;
  if (G.frame % 2 === 0) updateHUD();
  requestAnimationFrame(loop);
}

function boot() {
  initView();
  applyAudioParams();
  bindGameTime(gameTime);
  bindGameInput();
  bindUI();

  setLevel(0);
  /* 上次拉取过的云端谱面先放回列表（音频等开玩时再下载）。 */
  restoreCloudCharts();
  /* 开局先回到选歌界面：清掉静态标记里可能残留的弹层（结算 / 死亡 / HUD）。 */
  backToMenu();
  syncToggles();
  loadBacking();
  checkSize();

  if (/[?&]auto=1/.test(location.search)) startDemo();

  /* ?nsa=1 / ?dongnan=1 / ?pipa=1 / ?frog=1：只把选歌滚到对应卡片并标出，
     仍要玩家点一下卡片才开始——保留用户手势，音频才不会被浏览器拦下。 */
  const mm = /[?&](nsa|dongnan|pipa|frog)=1/.exec(location.search);
  if (mm) {
    const idx = mm[1] === 'frog' ? 5 : mm[1] === 'pipa' ? 4 : mm[1] === 'dongnan' ? 3 : 2;
    const label = mm[1] === 'frog' ? '06 小跳蛙' : mm[1] === 'pipa' ? '05 琵琶曲' : mm[1] === 'dongnan' ? '04 东南苦行山' : '03 NEVER SEE ME AGAIN';
    setTimeout(() => focusSongCard(idx, label), 150);
  }

  installDebug();

  /* 有登录态就静默恢复会话并拉一次云端成绩，失败也不打扰玩家。 */
  void restoreSession();

  requestAnimationFrame((t) => {
    G.lastT = t;
    requestAnimationFrame(loop);
  });
}

boot();
