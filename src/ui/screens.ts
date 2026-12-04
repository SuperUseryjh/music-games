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
import { parseBlChart } from '../core/blchart';
import { cloud, login, logout, onCloudChange, onToast, pullNow, pushNow, setAfterPull } from '../core/sync';
import {
  cloudCharts,
  ensureCloudAudio,
  isPulled,
  onCloudChartsChange,
  pullCloudChart,
  refreshCloudCharts
} from '../core/cloudCharts';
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

/* 选中线：列表高度的 34% 处。滚动时经过这条线的那一行被选中（Phigros 手感），
   点击曲目则把它滚到这条线上，而不是「固定某一项」。 */
const ANCHOR = 0.34;

function anchorY(sc: HTMLElement) {
  const r = sc.getBoundingClientRect();
  return r.top + r.height * ANCHOR;
}

/** 首尾留白：让第一首和最后一首都能滚到选中线上，否则两端选不中。 */
export function syncSongPad() {
  const sc = $('songScroller');
  const track = $('songTrack');
  if (!sc || !track) return;
  const card = track.querySelector<HTMLElement>('.songCard');
  if (!card) return;
  const h = card.getBoundingClientRect().height;
  const r = sc.getBoundingClientRect();
  track.style.paddingTop = Math.max(0, Math.round(r.height * ANCHOR - h / 2)) + 'px';
  track.style.paddingBottom = Math.max(0, Math.round(r.height * (1 - ANCHOR) - h / 2)) + 'px';
}

onResize(syncSongPad);

function songCards() {
  const t = $('songTrack');
  return t ? t.querySelectorAll<HTMLElement>('.songCard') : ([] as HTMLElement[]);
}

/** 当前选中的曲目 = 离选中线最近的那一行。 */
export function selectedSong() {
  const sc = $('songScroller');
  const cards = songCards();
  if (!sc || !cards.length) return 0;
  const y = anchorY(sc);
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < cards.length; i++) {
    const cr = cards[i].getBoundingClientRect();
    const d = Math.abs((cr.top + cr.bottom) / 2 - y);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

let lastMarked = -1;

function markSong() {
  const k = selectedSong();
  if (k !== lastMarked) {
    lastMarked = k;
    const cards = songCards();
    for (let i = 0; i < cards.length; i++) cards[i].classList.toggle('sel', i === k);
  }
  updatePreview();
}
/** 每首曲子一枚主题纹样：保留折线标识，但让封面不再千篇一律。 */
function themeGlyph(L: LevelDef): string {
  if (L.rain)
    return '<g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M8 5 L5 13"/><path d="M14 7 L11 15"/><path d="M20 4 L17 12"/><path d="M26 8 L23 16"/><path d="M10 18 L7 26"/><path d="M18 20 L15 27"/><path d="M25 19 L22 27"/></g>';
  if (L.pipa)
    return '<g fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 5 v22"/><path d="M14 5 v22"/><path d="M19 5 v22"/><path d="M24 5 v22"/><path d="M6 16 q10 -6 20 0" stroke-width="2.4"/></g>';
  if (L.montagem)
    return '<g fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6 h8 v8 h-8z"/><path d="M18 10 h8 v8 h-8z" opacity=".7"/><path d="M8 20 h7 v6 h-7z" opacity=".5"/><path d="M19 22 h7 v5 h-7z" opacity=".35"/></g>';
  if (L.frog)
    return '<g fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="20" r="5"/><circle cx="21" cy="12" r="4"/><circle cx="23" cy="23" r="3"/></g>';
  if (L.rockHead)
    return '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 24 L11 9 L18 24"/><path d="M15 24 L22 12 L29 24"/></g>';
  if (L.mosquito)
    return '<g fill="none" stroke="currentColor" stroke-width="2"><path d="M5 22 q6 -14 12 0 q6 -14 12 0"/><circle cx="16" cy="8" r="2.4"/></g>';
  if (L.piruwo)
    return '<g fill="none" stroke="currentColor" stroke-width="2"><path d="M21 6 a9 9 0 1 0 0 15 a7 7 0 1 1 0 -15z"/><circle cx="8" cy="9" r="1.3"/><circle cx="11" cy="25" r="1.1"/></g>';
  if (L.meta || L.nsa)
    return '<g fill="none" stroke="currentColor" stroke-width="2"><path d="M16 5 L26 16 L16 27 L6 16z"/><path d="M16 11 L21 16 L16 21 L11 16z" opacity=".7"/></g>';
  return '<g fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="4,22 11,9 18,22 27,9"/></g>';
}

/** 菜单里用最佳准确率折算评级（与结算的 φ/V/S/A/B 同一套观感）。 */
function gradeFromPct(p: number) {
  if (p >= 100) return 'φ';
  if (p >= 96) return 'V';
  if (p >= 92) return 'S';
  if (p >= 85) return 'A';
  if (p >= 70) return 'B';
  if (p > 0) return 'C';
  return '—';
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
      : `${Number(L.bpm).toFixed(0)} BPM · ${levelDur(L)} 秒 · ${L.segs.length - 1} 拐`;
    lv.textContent = L.placeholder ? 'LOCK' : (tier || 'IN') + ' ' + rating;
    if (tier) {
      art.dataset.lv = `${tier} ${rating}`;
      art.className = 'previewArt tier-' + tier.toLowerCase();
    } else {
      art.dataset.lv = 'LOCK';
      art.className = 'previewArt';
    }
    const svg = art.querySelector('svg');
    if (svg) svg.innerHTML = L.placeholder ? '<g fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="14" width="14" height="11" rx="2"/><path d="M12 14v-3a4 4 0 0 1 8 0v3"/></g>' : themeGlyph(L);

    /* 分数条：最佳分数 / 准确率 / 评级 */
    const b = save.best[L.key || String(selectedSong())];
    $('stripScore').textContent = String(b && b.score > 0 ? b.score : 0).padStart(7, '0');
    $('stripAcc').textContent = b && b.pct > 0 ? Math.floor(b.pct) + '%' : '未挑战';
    $('stripGrade').textContent = gradeFromPct(b ? b.pct : 0);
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
  const L = LEVELS[i];
  /* 云端谱面：只有 JSON 缓存时，音频在开局前按需下载。 */
  if (L && L.cloudId && !L.buf && L.cloudMusicSha) {
    showToast('正在下载谱面音频…', 'busy');
    void ensureCloudAudio(L)
      .then(() => {
        setLevel(i);
        beginCountdown(0, false);
      })
      .catch((err) => showToast('音频下载失败：' + (err as Error).message, 'err'));
    return;
  }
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
  /* AUTOPLAY 是赛前开关：勾上后点开始才进入自动演示。 */
  if (autoPlay) {
    startDemo();
    return;
  }
  startLevel(si);
}

/** AUTOPLAY 开关状态（只在本次会话有效）。 */
let autoPlay = false;

function renderAutoPlay() {
  const btn = $('btnDemo');
  if (btn) btn.className = 'mirrorBtn' + (autoPlay ? ' on' : '');
}

function toggleAutoPlay() {
  autoPlay = !autoPlay;
  renderAutoPlay();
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

/** 顶栏「随机」：随机挑一首并滚到中央。 */
function shuffleSelect() {
  const pool: number[] = [];
  for (let i = 0; i < LEVELS.length; i++) if (!LEVELS[i].placeholder) pool.push(i);
  if (!pool.length) return;
  let pick = pool[Math.floor(Math.random() * pool.length)];
  if (pool.length > 1 && pick === selectedSong()) pick = pool[(pool.indexOf(pick) + 1) % pool.length];
  const cards = songCards();
  if (cards[pick]) scrollCardToBand(cards[pick]);
  markSong();
}

/** 把某一首滚到选中线上（点卡片 / 随机 / 直达入口都走这里）。 */
function scrollCardToBand(card: HTMLElement) {
  const sc = $('songScroller');
  if (!sc) return;
  const cr = card.getBoundingClientRect();
  const target = Math.max(0, sc.scrollTop + cr.top + cr.height / 2 - anchorY(sc));
  try {
    sc.scrollTo({ top: target, behavior: 'smooth' });
  } catch {
    sc.scrollTop = target;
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
        '" tabindex="0" role="button" aria-label="敬请期待，暂未开放">' +
        '<div class="songMain"><span class="nm">敬请期待</span>' +
        '<span class="sub">第 7 关 · 筹备中</span></div>' +
        '<div class="songPlate">LOCK</div></div>';
      continue;
    }
    const tier = levelTier(L);
    html +=
      '<div class="songCard" data-i="' +
      i +
      '" tabindex="0" role="button" aria-label="' +
      esc(L.name) +
      '，选中查看详情" style="--ca:' +
      esc(L.p.ac) +
      '">' +
      '<div class="songMain"><span class="nm">' +
      esc(L.name) +
      '</span><span class="sub">' +
      Number(L.bpm).toFixed(0) +
      ' BPM · ' +
      levelDur(L) +
      ' 秒 · ' +
      (L.segs.length - 1) +
      ' 拐' +
      (L.cloudId ? ' · CLOUD' : '') +
      '</span></div>' +
      '<div class="songPlate ' +
      tier.toLowerCase() +
      '"><b>' +
      levelRating(L) +
      '</b><span>' +
      tier +
      '</span></div></div>';
  }
  track.innerHTML = html;
  /* 卡片节点已重建，强制下一次 markSong 重新打选中标记。 */
  lastMarked = -1;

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
  for (let j = 0; j < cards.length; j++) {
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
      /* 点卡片 = 把它滚到选中线上；滚动本身也会改变选中项。 */
      scrollCardToBand(this);
      markSong();
    });
    /* 键盘可操作：聚焦曲卡后回车 / 空格等同点击。 */
    cards[j].addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        (e.currentTarget as HTMLElement).click();
      }
    });
  }

  /* 底部工具栏已经移除，曲目数量改在设置/标题里体现，这里不再写提示。 */
  const hintEl = $('swipeHint');
  if (hintEl) hintEl.textContent = '上下滑动选曲 · 点击卡片选中 · 共 ' + LEVELS.length + ' 首';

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

/** ?nsa=1 / ?dongnan=1 / ?pipa=1 / ?frog=1 直达入口：选中对应曲目并滚到可见。 */
export function focusSongCard(idx: number, label: string) {
  const sc = $('songScroller');
  const cards = songCards();
  if (!sc || cards.length <= idx) return;
  scrollCardToBand(cards[idx]);
  markSong();
  const hint = $('swipeHint');
  if (hint) hint.textContent = '已定位到 ' + label + ' · 点播放开始';
}

export function syncToggles() {
  $('tgGuide').className = 'tg' + (save.assist ? ' on' : '');
  $('tgSound').className = 'tg' + (save.sound ? ' on' : '');
  $('tgPitch').className = 'tg' + (pitchLock() ? ' on' : '');
  const bv = $('bgmVal');
  if (bv) {
    const o = save.bgmOffset || 0;
    bv.textContent = (o > 0 ? '+' : '') + o.toFixed(2) + 's';
  }
}

function setBgmOffset(v: number) {
  save.bgmOffset = clamp(Math.round(v * 100) / 100, -3, 3);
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

/** 载入制谱器导出的谱面：支持 .blchart（谱面 + 音频打包）或「音频 + .json」多选。 */
function importChartBundle(files: FileList) {
  const st = $('upStatus');
  let audioFile: File | null = null;
  let chartFile: File | null = null;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (/\.(json|blchart)$/i.test(f.name)) chartFile = f;
    else if (f.type.indexOf('audio') === 0 || /\.(mp3|wav|ogg|m4a|flac)$/i.test(f.name)) audioFile = f;
  }
  if (!chartFile) {
    st.textContent = '请选择制谱器导出的 .blchart 或 .json';
    return;
  }
  st.textContent = '正在读取谱面…';
  const reader = new FileReader();
  reader.onload = () => {
    let chart: ChartFile;
    let bundleMusic: { name: string; mime: string; bytes: ArrayBuffer } | null = null;
    try {
      const parsed = parseBlChart(String(reader.result));
      chart = parsed.chart;
      bundleMusic = parsed.music;
    } catch {
      st.textContent = '谱面解析失败';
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
    const decodeBytes = (bytes: ArrayBuffer) => {
      Audio_.init();
      Audio_.setEnabled(save.sound);
      Audio_.resume();
      if (!Audio_.ctx) {
        st.textContent = '当前浏览器不支持 Web Audio，谱面已按静音载入';
        apply(null);
        return;
      }
      Audio_.ctx.decodeAudioData(
        bytes.slice(0),
        (buf) => apply(buf),
        () => {
          st.textContent = '音频解码失败，谱面已按静音载入';
          apply(null);
        }
      );
    };
    if (bundleMusic) {
      decodeBytes(bundleMusic.bytes);
      return;
    }
    if (!audioFile) {
      apply(null);
      return;
    }
    const fr = new FileReader();
    fr.onload = () => decodeBytes(fr.result as ArrayBuffer);
    fr.onerror = () => apply(null);
    fr.readAsArrayBuffer(audioFile);
  };
  reader.readAsText(chartFile);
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
  /* 粗调 ±0.1s，Shift + 点击 ±0.01s，方便把音画压到几毫秒内。 */
  const bgmStep = (e: MouseEvent) => (e.shiftKey ? 0.01 : 0.1);
  $('bgmMinus').addEventListener('click', (e) => setBgmOffset((save.bgmOffset || 0) - bgmStep(e as MouseEvent)));
  $('bgmPlus').addEventListener('click', (e) => setBgmOffset((save.bgmOffset || 0) + bgmStep(e as MouseEvent)));
  $('bgmReset').addEventListener('click', () => setBgmOffset(0));
  bindDiffPills();
  renderDiffPills();

  $('btnStart').addEventListener('click', startSelected);
  $('btnDemo').addEventListener('click', toggleAutoPlay);
  renderAutoPlay();
  $('btnShuffle').addEventListener('click', shuffleSelect);
  $('btnSettings').addEventListener('click', () => openAccount(true));
  $('btnSpeedCancel').addEventListener('click', () => {
    $('speedPanel').classList.add('hidden');
    speedPickIdx = -1;
  });

  $('btnPause').addEventListener('click', pauseGame);
  $('btnResume').addEventListener('click', resumeGame);
  $('btnRestart2').addEventListener('click', () => startLevel(G.li));
  $('btnMenu2').addEventListener('click', backToMenu);
  $('btnCheckpoint').addEventListener('click', retry);
  $('btnRestart').addEventListener('click', () => startLevel(G.li));
  $('btnMenu').addEventListener('click', backToMenu);
  $('btnMenu3').addEventListener('click', backToMenu);
  $('btnReplay').addEventListener('click', () => {
    if (G.AUTOPLAY) startDemo();
    else startLevel(G.li);
  });
  $('btnNext').addEventListener('click', () => {
    let k = G.li;
    for (let g = 0; g < LEVELS.length; g++) {
      k = (k + 1) % LEVELS.length;
      if (!LEVELS[k].placeholder) break;
    }
    startLevel(k);
  });
  bindAccount();
  bindCloud();
}

/* ---------------- 账号 / 云端进度同步 ---------------- */

let accBound = false;

function renderAccount() {
  const card = $('btnAccount');
  if (card) card.classList.toggle('on', !!cloud.user);
  $('pName').textContent = cloud.user ? cloud.user.username : '未登录';
  $('pRank').textContent = cloud.user ? '云存档 · ' + cloud.user.loginCount + ' 次登录' : '点击登录';
  const has = !!cloud.user;
  $('accForm').classList.toggle('hidden', has);
  $('accSigned').classList.toggle('hidden', !has);
  $('accTitle').textContent = '账号与设置';
  if (cloud.user) {
    $('accName').textContent = cloud.user.username;
    const at = cloud.lastSync ? new Date(cloud.lastSync) : null;
    $('accStat').textContent = cloud.busy
      ? '同步中…'
      : (at ? '上次同步 ' + at.toLocaleTimeString('zh-CN', { hour12: false }) + ' · ' : '') +
        '共登录 ' + cloud.user.loginCount + ' 次';
  }
  $('accErr').textContent = cloud.error || cloud.note || '';

  const logEl = $('accLog');
  if (logEl) {
    logEl.innerHTML = cloud.log.length
      ? cloud.log
          .map((r) => {
            const t = new Date(r.t);
            const hh = String(t.getHours()).padStart(2, '0');
            const mm = String(t.getMinutes()).padStart(2, '0');
            const ss = String(t.getSeconds()).padStart(2, '0');
            return '<div class="accLogRow ' + r.kind + '"><span>' + hh + ':' + mm + ':' + ss + '</span>' + esc(r.text) + '</div>';
          })
          .join('')
      : '还没有同步记录';
  }
  renderWinSync();
}

/** 结算页上的同步状态：通关后先显示「正在同步中…」。 */
function renderWinSync() {
  const el = $('winSync');
  if (!el) return;
  if (!cloud.user) {
    el.textContent = '未登录 · 本次成绩只保存在本机';
    el.dataset.tone = 'dim';
    return;
  }
  if (cloud.busy) {
    el.textContent = '正在同步中…';
    el.dataset.tone = 'busy';
    return;
  }
  if (cloud.error) {
    el.textContent = '同步失败：' + cloud.error + '（可到账号面板手动上传）';
    el.dataset.tone = 'err';
    return;
  }
  if (cloud.lastSync) {
    el.textContent = '成绩已同步 · ' + new Date(cloud.lastSync).toLocaleTimeString('zh-CN', { hour12: false });
    el.dataset.tone = 'ok';
    return;
  }
  el.textContent = '等待同步';
  el.dataset.tone = 'dim';
}

let toastTimer = 0;

function showToast(text: string, tone: string) {
  const el = $('syncToast');
  if (!el || !text) return;
  el.textContent = text;
  el.dataset.tone = tone;
  el.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.add('hidden'), tone === 'busy' ? 2600 : 2200);
}

function openAccount(on: boolean) {
  $('account').classList.toggle('hidden', !on);
  if (on) renderAccount();
}

function submitAuth(mode: 'login' | 'register') {
  const u = $<HTMLInputElement>('accUser').value.trim();
  const p = $<HTMLInputElement>('accPass').value;
  cloud.error = '';
  cloud.note = '';
  if (!u || !p) {
    cloud.error = '请填写用户名和密码';
    renderAccount();
    return;
  }
  void login(u, p, mode).then((ok) => {
    if (ok) $<HTMLInputElement>('accPass').value = '';
    renderAccount();
    renderLevelList();
  });
}

function bindAccount() {
  if (accBound) return;
  accBound = true;
  onCloudChange(renderAccount);
  onToast(showToast);
  /* 云端合并完成绩后刷新选歌卡片上的「最佳」 */
  setAfterPull(() => renderLevelList());
  $('btnAccount').addEventListener('click', () => openAccount(true));
  $('btnAccClose').addEventListener('click', () => openAccount(false));
  $('btnAccLogin').addEventListener('click', () => submitAuth('login'));
  $('btnAccRegister').addEventListener('click', () => submitAuth('register'));
  $('btnAccPush').addEventListener('click', () => void pushNow());
  $('btnAccPull').addEventListener('click', () => void pullNow());
  $('btnAccLogout').addEventListener('click', () => void logout());
  $('accPass').addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter') submitAuth('login');
  });
  renderAccount();
}

/* ---------------- 云端谱面 ---------------- */

let cloudBound = false;

function fmtSize(bytes?: number | null) {
  if (!bytes) return '';
  const mb = bytes / 1024 / 1024;
  return mb >= 1 ? mb.toFixed(1) + 'MB' : Math.round(bytes / 1024) + 'KB';
}

function renderCloudList() {
  const box = $('cloudList');
  if (!box) return;
  const note = $('cloudNote');
  if (cloudCharts.loading && !cloudCharts.items.length) {
    box.textContent = '正在加载云端谱面…';
  } else if (cloudCharts.error) {
    box.innerHTML = '<div class="cloudMeta">加载失败：' + esc(cloudCharts.error) + '</div>';
  } else if (!cloudCharts.items.length) {
    box.innerHTML = '<div class="cloudMeta">云端还没有谱面，去制谱器上传一份吧。</div>';
  } else {
    box.innerHTML = cloudCharts.items
      .map((it) => {
        const done = isPulled(it.id);
        const pulling = cloudCharts.pulling === it.id;
        const meta = [
          '@' + (it.author || '匿名'),
          Math.round(Number(it.bpm) || 0) + ' BPM',
          it.turns + ' 拐',
          Math.round(Number(it.duration) || 0) + ' 秒',
          it.musicName ? '音频 ' + fmtSize(it.musicSize) : '无音频'
        ].join(' · ');
        return (
          '<div class="cloudItem' +
          (done ? ' done' : '') +
          '" data-id="' +
          it.id +
          '"><div class="cloudMain"><div class="cloudTitle">' +
          esc(it.title) +
          '</div><div class="cloudMeta">' +
          esc(meta) +
          '</div></div><button class="btn sm ' +
          (done ? 'ghost' : 'primary') +
          '" data-act="pull">' +
          (pulling ? '拉取中…' : done ? '重新拉取' : '拉取') +
          '</button></div>'
        );
      })
      .join('');
  }
  if (note) note.textContent = cloudCharts.error || cloudCharts.note || '';
}

function openCloud(on: boolean) {
  $('cloudPanel').classList.toggle('hidden', !on);
  if (on) {
    renderCloudList();
    void refreshCloudCharts();
  }
}

async function pullAndSelect(id: number) {
  const item = cloudCharts.items.find((i) => i.id === id);
  if (!item) return;
  showToast('正在拉取《' + item.title + '》…', 'busy');
  const idx = await pullCloudChart(item);
  renderCloudList();
  if (idx < 0) {
    showToast('拉取失败：' + (cloudCharts.error || '未知错误'), 'err');
    return;
  }
  renderLevelList();
  openCloud(false);
  showToast('已拉取 · 可在选歌列表里玩到', 'ok');
  setTimeout(() => focusSongCard(idx, item.title), 120);
}

function bindCloud() {
  if (cloudBound) return;
  cloudBound = true;
  onCloudChartsChange(renderCloudList);
  $('btnCloud').addEventListener('click', () => openCloud(true));
  $('btnCloudClose').addEventListener('click', () => openCloud(false));
  $('btnCloudRefresh').addEventListener('click', () => void refreshCloudCharts());
  $('cloudList').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-act="pull"]');
    if (!btn) return;
    const host = btn.closest<HTMLElement>('.cloudItem');
    if (!host) return;
    void pullAndSelect(Number(host.getAttribute('data-id')));
  });
  renderCloudList();
}
