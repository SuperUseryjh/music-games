import { $, clamp, esc } from '../util';
import { LEVELS } from '../data/levels';
import { G } from '../core/runtime';
import { onResize } from '../core/view';
import { save, persist, rate, pitchLock } from '../core/storage';
import { levelRating, levelTier } from '../core/rating';
import {
  Audio_,
  MONT_SLOW,
  MONTAGEM_SPEED_SCALE,
  analyseBuffer,
  custom,
  levelDur,
  setMontSlow,
  stopCustom
} from '../core/audio';
import { armAudio, beginCountdown, pauseGame, resumeGame, retry, setLevel } from '../core/game';
import { chartToLevel, type ChartFile } from '../core/chartFormat';
import type { LevelDef } from '../types';

export function backToMenu() {
  stopCustom();
  G.queued = null;
  G.state = 'menu';
  G.clock.run = false;
  G.AUTOPLAY = false;
  G.NOFAIL = false;
  $('autoHint').classList.add('hidden');
  $('pause').classList.add('hidden');
  $('dead').classList.add('hidden');
  $('win').classList.add('hidden');
  $('hud').classList.add('hidden');
  $('count').classList.add('hidden');
  $('menu').classList.remove('hidden');
  renderLevelList();
}

/* 竖屏划动选歌：一张卡一首，scroll-snap 切歌；只有一首时给弹性回弹反馈。
   首尾留白：scroll-snap-align:center 要求卡中心对齐容器中心，若列表上下没有留白，
   第 1 张需要负 scrollTop、最后一张需要超过最大 scrollTop，snap 点不可达。 */
export function syncSongPad() {
  const sc = $('songScroller');
  const track = $('songTrack');
  if (!sc || !track) return;
  const card = track.querySelector('.songCard');
  if (!card) return;
  const pad = Math.max(0, Math.round((sc.clientHeight - card.getBoundingClientRect().height) / 2));
  track.style.paddingTop = pad + 'px';
  track.style.paddingBottom = pad + 'px';
}

onResize(syncSongPad);

function songCards() {
  const t = $('songTrack');
  return t ? t.querySelectorAll<HTMLElement>('.songCard') : ([] as HTMLElement[]);
}

export function selectedSong() {
  const sc = $('songScroller');
  const cards = songCards();
  if (!sc || !cards.length) return 0;
  const r = sc.getBoundingClientRect();
  const mid = r.top + r.height / 2;
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < cards.length; i++) {
    const cr = cards[i].getBoundingClientRect();
    const d = Math.abs((cr.top + cr.bottom) / 2 - mid);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

function markSong() {
  const k = selectedSong();
  const cards = songCards();
  for (let i = 0; i < cards.length; i++) cards[i].classList.toggle('sel', i === k);
  updatePreview();
}

/** 选中歌曲的封面 / 元信息同步到右侧预览与整屏模糊背景。 */
let previewFrame = 0;
function updatePreview() {
  if (previewFrame) return;
  previewFrame = requestAnimationFrame(() => {
    previewFrame = 0;
    const L = LEVELS[selectedSong()];
    if (!L) return;
    const art = $('previewArt');
    const bg = $('menuBg');
    const name = $('previewName');
    const meta = $('previewMeta');
    const best = $('previewBest');
    const lv = $('previewLv');
    const tier = L.placeholder ? null : levelTier(L);
    const rating = L.placeholder ? 0 : levelRating(L);
    for (const el of [art, bg]) {
      el.style.setProperty('--ca', L.placeholder ? '#2b2d36' : L.p.ac);
      el.style.setProperty('--cb', L.placeholder ? '#14151b' : L.p.ac2);
    }
    name.textContent = L.placeholder ? '敬请期待' : L.name;
    meta.textContent = L.placeholder
      ? '第7关 · 筹备中'
      : `${Number(L.bpm).toFixed(0)} BPM · 约 ${levelDur(L)} 秒 · ${L.segs.length - 1} 拐\n${
          L.lyrics ? '逐字歌词' : '纯旋律 · 无伴奏'
        }`;
    lv.textContent = L.placeholder ? 'LOCK' : 'Lv.' + rating;
    if (tier) {
      art.dataset.lv = `${tier} ${rating}`;
      art.className = 'previewArt tier-' + tier.toLowerCase();
    } else {
      art.dataset.lv = 'LOCK';
      art.className = 'previewArt';
    }
    const b = save.best[L.key || String(selectedSong())];
    best.textContent = b && b.pct > 0 ? `最佳 ${Math.floor(b.pct)}% · ${b.score}` : '最佳 —';
  });
}

/** EZ / HD / IN / AT 四个难度位同时映射到曲速，选择即写入存档。 */
export function renderDiffPills() {
  const box = $('diffPills');
  if (!box) return;
  const cur = rate();
  const pills = box.querySelectorAll<HTMLElement>('.diffPill');
  for (let i = 0; i < pills.length; i++) {
    const r = parseFloat(pills[i].getAttribute('data-rate') || '1');
    pills[i].classList.toggle('on', Math.abs(r - cur) < 0.001);
  }
}

function bindDiffPills() {
  const box = $('diffPills');
  if (!box || box.dataset.bound) return;
  box.dataset.bound = '1';
  box.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('.diffPill');
    if (!btn) return;
    save.rate = parseFloat(btn.getAttribute('data-rate') || '1');
    persist();
    renderDiffPills();
  });
}

function toastComing() {
  const el = $('swipeHint');
  if (!el) return;
  const old = el.textContent;
  const txt = '第7关筹备中 · 敬请期待';
  el.textContent = txt;
  setTimeout(() => {
    if (el.textContent === txt) el.textContent = old;
  }, 2200);
}

let speedPickIdx = -1;

export function openSpeedPick(idx: number) {
  speedPickIdx = idx;
  const box = $('speedOpts');
  if (!box) return;
  const sc = Math.round(MONTAGEM_SPEED_SCALE * 100) / 100;
  box.innerHTML =
    '<button class="speedOpt' +
    (!MONT_SLOW ? ' cur' : '') +
    '" id="optFast">' +
    '<b>原版 · 1.0&times;</b><span>完整节奏，约 149 秒 · 更有挑战</span></button>' +
    '<button class="speedOpt' +
    (MONT_SLOW ? ' cur' : '') +
    '" id="optSlow">' +
    '<b>降低难度 · ' +
    sc +
    '&times;</b><span>拐点不变，节奏放慢更好上手，约 186 秒</span></button>';
  $('optFast').addEventListener('click', () => chooseSpeed(false));
  $('optSlow').addEventListener('click', () => chooseSpeed(true));
  $('speedPanel').classList.remove('hidden');
}

function chooseSpeed(slow: boolean) {
  setMontSlow(!!slow);
  try {
    localStorage.setItem('beatline_montSlow', MONT_SLOW ? 'true' : 'false');
  } catch {
    /* 隐私模式忽略 */
  }
  $('speedPanel').classList.add('hidden');
  let i = speedPickIdx;
  speedPickIdx = -1;
  if (i < 0) for (let q = 0; q < LEVELS.length; q++) if (LEVELS[q] && LEVELS[q].key === 'montagem') { i = q; break; }
  if (i < 0) i = LEVELS.length - 1;
  clearRunFlags();
  Audio_.init();
  Audio_.setEnabled(save.sound);
  Audio_.resume();
  setLevel(i);
  beginCountdown(0, false);
}

/** 手动开局：清掉调试 / 演示态，保证这一局一定会正常判负。 */
function clearRunFlags() {
  G.AUTOPLAY = false;
  G.NOFAIL = false;
}

function startLevel(i: number) {
  clearRunFlags();
  Audio_.init();
  Audio_.setEnabled(save.sound);
  Audio_.resume();
  setLevel(i);
  beginCountdown(0, false);
}

export function startSelected() {
  const si = selectedSong();
  if (LEVELS[si] && LEVELS[si].placeholder) {
    toastComing();
    return;
  }
  if (LEVELS[si] && LEVELS[si].montagem) {
    openSpeedPick(si);
    return;
  }
  startLevel(si);
}

export function startDemo() {
  G.AUTOPLAY = true;
  Audio_.init();
  Audio_.setEnabled(save.sound);
  Audio_.resume();
  setLevel(selectedSong());
  beginCountdown(0, false);
  if (Audio_.ctx && Audio_.ctx.state !== 'running') {
    $('autoHint').classList.remove('hidden');
    armAudio();
  }
}

export function renderLevelList() {
  const track = $('songTrack');
  if (!track) return;
  let html = '';
  for (let i = 0; i < LEVELS.length; i++) {
    const L = LEVELS[i];
    if (L.placeholder) {
      html +=
        '<div class="songCard locked" data-i="' +
        i +
        '">' +
        '<span class="no">' +
        String(i + 1).padStart(2, '0') +
        ' / COMING SOON</span>' +
        '<span class="nm">敬请期待</span>' +
        '<span class="meta">第7关 · 筹备中 · 先玩第8关吧</span>' +
        '<span class="cardTier">LOCK</span></div>';
      continue;
    }
    const tier = levelTier(L);
    html +=
      '<div class="songCard" data-i="' +
      i +
      '" style="--ca:' +
      esc(L.p.ac) +
      '">' +
      '<span class="no">' +
      String(i + 1).padStart(2, '0') +
      ' / ' +
      esc(L.tag || '') +
      '</span>' +
      '<span class="nm">' +
      esc(L.name) +
      '</span>' +
      '<span class="meta">' +
      Number(L.bpm).toFixed(0) +
      ' BPM · 约 ' +
      levelDur(L) +
      ' 秒 · ' +
      (L.segs.length - 1) +
      ' 拐 · ' +
      (L.lyrics ? '逐字歌词' : '纯旋律') +
      '</span>' +
      '<span class="cardTier ' +
      tier.toLowerCase() +
      '">' +
      tier +
      '<b>' +
      levelRating(L) +
      '</b></span></div>';
  }
  track.innerHTML = html;

  const sc = $('songScroller') as HTMLElement & {
    __songBound?: boolean;
    __swipeState?: { x: number; y: number; moved: boolean };
    __swipeBound?: boolean;
  };
  if (sc && !sc.__songBound) {
    sc.__songBound = true;
    sc.addEventListener('scroll', markSong, { passive: true });
  }
  syncSongPad();
  markSong();
  renderDiffPills();

  /* 手机上滑动列表时，部分 WebView 仍给起始卡片派发 click，造成「滑一下却直接进关」。
     记录触摸位移，滑动过的那次 click 直接丢弃；纯点击不受影响。 */
  if (sc && !sc.__swipeState) {
    sc.__swipeState = { x: 0, y: 0, moved: false };
    const sw = sc.__swipeState;
    sc.addEventListener(
      'touchstart',
      (e) => {
        const t = e.touches[0];
        if (!t) return;
        sw.x = t.clientX;
        sw.y = t.clientY;
        sw.moved = false;
      },
      { passive: true }
    );
    sc.addEventListener(
      'touchmove',
      (e) => {
        const t = e.touches[0];
        if (!t) return;
        if (Math.abs(t.clientX - sw.x) > 10 || Math.abs(t.clientY - sw.y) > 10) sw.moved = true;
      },
      { passive: true }
    );
  }

  const cards = track.querySelectorAll<HTMLElement>('.songCard');
  for (let j = 0; j < cards.length; j++)
    cards[j].addEventListener('click', function (this: HTMLElement) {
      if (sc && sc.__swipeState && sc.__swipeState.moved) {
        sc.__swipeState.moved = false;
        return;
      }
      Audio_.init();
      Audio_.setEnabled(save.sound);
      Audio_.resume();
      const pi = parseInt(this.getAttribute('data-i') || '0', 10);
      if (LEVELS[pi] && LEVELS[pi].placeholder) {
        toastComing();
        return;
      }
      if (LEVELS[pi] && LEVELS[pi].montagem) {
        openSpeedPick(pi);
        return;
      }
      clearRunFlags();
      setLevel(pi);
      beginCountdown(0, false);
    });

  $('swipeHint').textContent =
    LEVELS.length > 1 ? '上下滑动选歌 · 共 ' + LEVELS.length + ' 首' : '仅此一首 · 上下滑动试试';

  const card = cards[0];
  if (LEVELS.length < 2 && sc && card && !sc.__swipeBound) {
    sc.__swipeBound = true;
    let sy = 0;
    sc.addEventListener(
      'touchstart',
      (e) => {
        sy = e.touches[0].clientY;
      },
      { passive: true }
    );
    sc.addEventListener(
      'touchmove',
      (e) => {
        const dy = clamp(e.touches[0].clientY - sy, -90, 90);
        card.style.transition = 'none';
        card.style.transform = 'translateY(' + dy * 0.35 + 'px) scale(1.02)';
      },
      { passive: true }
    );
    sc.addEventListener(
      'touchend',
      () => {
        card.style.transition = 'transform .22s cubic-bezier(.2,1.4,.4,1)';
        card.style.transform = '';
      },
      { passive: true }
    );
  }
}

/** ?nsa=1 / ?dongnan=1 / ?pipa=1 / ?frog=1 直达入口：把选歌滚到对应卡片并提示。 */
export function focusSongCard(idx: number, label: string) {
  const sc = $('songScroller');
  const cards = songCards();
  if (!sc || cards.length <= idx) return;
  const cr = cards[idx].getBoundingClientRect();
  const sr = sc.getBoundingClientRect();
  sc.scrollTop += cr.top + cr.height / 2 - (sr.top + sr.height / 2);
  markSong();
  const hint = $('swipeHint');
  if (hint) hint.textContent = '已定位到 ' + label + ' · 点卡片开始';
}

export function syncToggles() {
  $('tgGuide').className = 'tg' + (save.assist ? ' on' : '');
  $('tgSound').className = 'tg' + (save.sound ? ' on' : '');
  $('tgPitch').className = 'tg' + (pitchLock() ? ' on' : '');
  const bv = $('bgmVal');
  if (bv) {
    const o = save.bgmOffset || 0;
    bv.textContent = (o > 0 ? '+' : '') + o.toFixed(1) + 's';
  }
}

function setBgmOffset(v: number) {
  save.bgmOffset = clamp(Math.round(v * 10) / 10, -3, 3);
  persist();
  syncToggles();
}

/** 选歌界面新增 / 更新「本地音频」关卡。 */
function importAudioFile(f: File) {
  const st = $('upStatus');
  st.textContent = '正在分析 ' + f.name + ' …';
  Audio_.init();
  Audio_.setEnabled(save.sound);
  Audio_.resume();
  if (!Audio_.ctx) {
    st.textContent = '当前浏览器不支持 Web Audio，无法分析音频';
    return;
  }
  const fr = new FileReader();
  fr.onload = () => {
    try {
      Audio_.ctx!.decodeAudioData(
        (fr.result as ArrayBuffer).slice(0),
        (buf) => {
          let L: LevelDef | null = null;
          try {
            L = analyseBuffer(buf, f.name);
          } catch (err) {
            st.textContent = '分析失败：' + (err as Error).message;
            return;
          }
          if (!L) {
            st.textContent = '音频太短或无法识别节拍，请换一个文件';
            return;
          }
          L.buf = buf;
          custom.buffer = buf;
          if (custom.index >= 0) LEVELS[custom.index] = L;
          else {
            custom.index = LEVELS.length;
            LEVELS.push(L);
          }
          st.innerHTML =
            '<b>已就绪</b>：' +
            esc(f.name) +
            ' · 估算 ' +
            L.bpm +
            ' BPM · ' +
            L.segs.length +
            ' 段 · 约 ' +
            levelDur(L) +
            ' 秒，点上方新卡片开始。';
          renderLevelList();
        },
        () => {
          st.textContent = '解码失败，请使用 mp3 / wav / m4a / ogg';
        }
      );
    } catch (err) {
      st.textContent = '读取失败：' + (err as Error).message;
    }
  };
  fr.onerror = () => {
    st.textContent = '读取文件失败';
  };
  fr.readAsArrayBuffer(f);
}

/** 载入制谱器导出的谱面：可一次多选「音频 + .json」；只有 JSON 时按静音谱面载入。 */
function importChartBundle(files: FileList) {
  const st = $('upStatus');
  let audioFile: File | null = null;
  let jsonFile: File | null = null;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (/\.json$/i.test(f.name)) jsonFile = f;
    else if (f.type.indexOf('audio') === 0 || /\.(mp3|wav|ogg|m4a|flac)$/i.test(f.name)) audioFile = f;
  }
  if (!jsonFile) {
    st.textContent = '请同时选中音频与制谱器导出的 .json（可一次多选）';
    return;
  }
  st.textContent = '正在读取谱面…';
  const reader = new FileReader();
  reader.onload = () => {
    let chart: ChartFile;
    try {
      chart = JSON.parse(String(reader.result)) as ChartFile;
    } catch {
      st.textContent = '谱面 JSON 解析失败';
      return;
    }
    const apply = (buf: AudioBuffer | null) => {
      const L = chartToLevel(chart, buf, audioFile ? audioFile.name.replace(/\.[^.]+$/, '') : '自制谱面');
      L.buf = buf;
      custom.buffer = buf;
      if (custom.index >= 0) LEVELS[custom.index] = L;
      else {
        custom.index = LEVELS.length;
        LEVELS.push(L);
      }
      st.innerHTML =
        '<b>已就绪</b>：' +
        esc(L.name) +
        ' · ' +
        L.segs.length +
        ' 段 · ' +
        (L.turnTimes ? L.turnTimes.length : 0) +
        ' 拐，点上方新卡片开始。';
      renderLevelList();
    };
    if (!audioFile) {
      apply(null);
      return;
    }
    Audio_.init();
    Audio_.setEnabled(save.sound);
    Audio_.resume();
    if (!Audio_.ctx) {
      st.textContent = '当前浏览器不支持 Web Audio，谱面已按静音载入';
      apply(null);
      return;
    }
    const fr = new FileReader();
    fr.onload = () => {
      Audio_.ctx!.decodeAudioData(
        (fr.result as ArrayBuffer).slice(0),
        (buf) => apply(buf),
        () => {
          st.textContent = '音频解码失败，谱面已按静音载入';
          apply(null);
        }
      );
    };
    fr.onerror = () => apply(null);
    fr.readAsArrayBuffer(audioFile);
  };
  reader.readAsText(jsonFile);
}

export function bindUI() {
  $('btnPick').addEventListener('click', () => $<HTMLInputElement>('fileAudio').click());
  $('btnImportChart').addEventListener('click', () => $<HTMLInputElement>('fileChart').click());
  $<HTMLInputElement>('fileChart').addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    if (input.files && input.files.length) importChartBundle(input.files);
    input.value = '';
  });
  $<HTMLInputElement>('fileAudio').addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    const f = input.files && input.files[0];
    if (!f) return;
    importAudioFile(f);
  });
  $('tgGuide').addEventListener('click', () => {
    save.assist = !save.assist;
    persist();
    syncToggles();
  });
  $('tgSound').addEventListener('click', () => {
    save.sound = !save.sound;
    persist();
    Audio_.setEnabled(save.sound);
    syncToggles();
    if (save.sound) Audio_.resume();
  });
  /* 关掉后变速会像唱片加速一样变调，部分玩家专门要听这个版本。 */
  $('tgPitch').addEventListener('click', () => {
    save.pitchLock = !pitchLock();
    persist();
    syncToggles();
  });
  $('bgmMinus').addEventListener('click', () => setBgmOffset((save.bgmOffset || 0) - 0.1));
  $('bgmPlus').addEventListener('click', () => setBgmOffset((save.bgmOffset || 0) + 0.1));
  $('bgmReset').addEventListener('click', () => setBgmOffset(0));
  bindDiffPills();
  renderDiffPills();

  $('btnStart').addEventListener('click', startSelected);
  $('btnDemo').addEventListener('click', startDemo);
  $('btnSpeedCancel').addEventListener('click', () => {
    $('speedPanel').classList.add('hidden');
    speedPickIdx = -1;
  });

  $('btnPause').addEventListener('click', pauseGame);
  $('btnResume').addEventListener('click', resumeGame);
  $('btnRestart2').addEventListener('click', () => {
    clearRunFlags();
    setLevel(G.li);
    beginCountdown(0, false);
  });
  $('btnMenu2').addEventListener('click', backToMenu);
  $('btnCheckpoint').addEventListener('click', retry);
  $('btnRestart').addEventListener('click', () => {
    clearRunFlags();
    setLevel(G.li);
    beginCountdown(0, false);
  });
  $('btnMenu').addEventListener('click', backToMenu);
  $('btnMenu3').addEventListener('click', backToMenu);
  $('btnReplay').addEventListener('click', () => {
    if (G.AUTOPLAY) startDemo();
    else {
      clearRunFlags();
      setLevel(G.li);
      beginCountdown(0, false);
    }
  });
  $('btnNext').addEventListener('click', () => {
    let k = G.li;
    for (let g = 0; g < LEVELS.length; g++) {
      k = (k + 1) % LEVELS.length;
      if (!LEVELS[k].placeholder) break;
    }
    setLevel(k);
    beginCountdown(0, false);
  });
}
