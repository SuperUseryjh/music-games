import { type ChartFile, chartSpeed, sanitizeKey, segsToTurns, turnsToSegs } from '../core/chartFormat';
import { apiJson, apiUpload } from '../core/api';
import { buildBlChart, parseBlChart } from '../core/blchart';
import { cloud, login, logout, onCloudChange, restoreSession } from '../core/sync';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1]
];

const state = {
  name: '',
  key: '',
  bpm: 160,
  tpb: 8,
  phase: 0,
  startDir: 0,
  gemEvery: 12,
  oneNote: true,
  snap: 4,
  click: true,
  turns: [] as number[],
  duration: 60,
  px: 96,
  selected: -1
};

let buffer: AudioBuffer | null = null;
/** 当前载入的音频文件本体；导出 .blchart 与上传云端都要用原始字节。 */
let audioFile: File | null = null;
let ac: AudioContext | null = null;
let lastBeat = -1;
let dragIdx = -1;
const player = new Audio();
player.preload = 'auto';

const wave = $<HTMLCanvasElement>('wave');
const inner = $('inner');
const playhead = $('playhead');
const scrollBox = $('scroll');
const pathCanvas = $<HTMLCanvasElement>('pathCanvas');

function status(text: string) {
  $('status').textContent = text;
}

function audioCtx() {
  if (!ac) ac = new AudioContext();
  if (ac.state === 'suspended') void ac.resume();
  return ac;
}

function ping(freq: number, dur: number, vol: number) {
  try {
    const ctx = audioCtx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'square';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.linearRampToValueAtTime(vol, ctx.currentTime + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + dur + 0.02);
  } catch {
    /* 音频未就绪时静音 */
  }
}

function beatDur() {
  return 60 / state.bpm;
}

function snapTime(t: number) {
  const step = beatDur() / state.snap;
  const v = Math.round((t - state.phase) / step) * step + state.phase;
  return Math.max(0, Math.min(state.duration, v));
}

function hitTurn(x: number) {
  let best = -1;
  let bestD = 7;
  for (let i = 0; i < state.turns.length; i++) {
    const d = Math.abs(state.turns[i] * state.px - x);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function addTurn(t: number) {
  const minGap = 0.5 / chartSpeed(state.bpm, state.tpb);
  for (const old of state.turns) if (Math.abs(old - t) < minGap) return;
  state.turns.push(t);
  state.turns.sort((a, b) => a - b);
  state.selected = state.turns.indexOf(t);
  redrawAll();
}

function deleteSelected() {
  if (state.selected < 0 || state.selected >= state.turns.length) return;
  state.turns.splice(state.selected, 1);
  state.selected = Math.min(state.selected, state.turns.length - 1);
  redrawAll();
}

/* ---------------- 绘制 ---------------- */

function drawTimeline() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(scrollBox.clientWidth - 2, Math.ceil(state.duration * state.px) + 40);
  const h = 220;
  wave.width = Math.round(w * dpr);
  wave.height = Math.round(h * dpr);
  wave.style.width = w + 'px';
  wave.style.height = h + 'px';
  inner.style.width = w + 'px';
  const g = wave.getContext('2d');
  if (!g) return;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);

  /* 背景 */
  g.fillStyle = '#08080e';
  g.fillRect(0, 0, w, h);

  /* 节拍网格 */
  const beat = beatDur();
  const sub = beat / state.snap;
  const totalBeats = Math.ceil(state.duration / beat) + 8;
  for (let b = -4; b < totalBeats; b++) {
    const t = state.phase + b * beat;
    if (t < 0 || t > state.duration) continue;
    const x = t * state.px;
    g.strokeStyle = b % 4 === 0 ? 'rgba(255,255,255,.13)' : 'rgba(255,255,255,.055)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(Math.round(x) + 0.5, 0);
    g.lineTo(Math.round(x) + 0.5, h);
    g.stroke();
    if (b % 4 === 0) {
      g.fillStyle = 'rgba(255,255,255,.28)';
      g.font = '9px "SF Mono", Consolas, monospace';
      g.fillText(String(b), Math.round(x) + 3, 12);
    }
    for (let s = 1; s < state.snap; s++) {
      const ts = t + s * sub;
      if (ts < 0 || ts > state.duration) continue;
      const xs = ts * state.px;
      g.strokeStyle = 'rgba(255,255,255,.025)';
      g.beginPath();
      g.moveTo(Math.round(xs) + 0.5, 22);
      g.lineTo(Math.round(xs) + 0.5, h);
      g.stroke();
    }
  }

  /* 波形 */
  if (buffer) {
    const data = buffer.getChannelData(0);
    const sr = buffer.sampleRate;
    const mid = 122;
    const amp = 46;
    g.strokeStyle = 'rgba(110, 214, 255, .5)';
    g.lineWidth = 1;
    g.beginPath();
    for (let x = 0; x < w; x++) {
      const t0 = x / state.px;
      const t1 = (x + 1) / state.px;
      if (t1 > buffer.duration) break;
      const i0 = Math.max(0, Math.floor(t0 * sr));
      const i1 = Math.min(data.length, Math.floor(t1 * sr));
      let mn = 0;
      let mx = 0;
      const stride = Math.max(1, Math.floor((i1 - i0) / 24));
      for (let i = i0; i < i1; i += stride) {
        const v = data[i];
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
      g.moveTo(x + 0.5, mid + mn * amp);
      g.lineTo(x + 0.5, mid + mx * amp + 0.6);
    }
    g.stroke();
    /* 中线 */
    g.strokeStyle = 'rgba(255,255,255,.07)';
    g.beginPath();
    g.moveTo(0, mid + 0.5);
    g.lineTo(w, mid + 0.5);
    g.stroke();
  } else {
    g.fillStyle = 'rgba(255,255,255,.22)';
    g.font = '11px "SF Mono", Consolas, monospace';
    g.fillText('未载入音频（仍可先排拐角，再补音频）', 14, 122);
  }

  /* 拐角标记 */
  for (let i = 0; i < state.turns.length; i++) {
    const x = state.turns[i] * state.px;
    const sel = i === state.selected;
    g.strokeStyle = sel ? '#22d3ee' : 'rgba(255,255,255,.3)';
    g.lineWidth = sel ? 2 : 1;
    g.beginPath();
    g.moveTo(Math.round(x) + 0.5, 18);
    g.lineTo(Math.round(x) + 0.5, h);
    g.stroke();
    g.fillStyle = sel ? '#22d3ee' : '#f472b6';
    g.beginPath();
    g.moveTo(x, 18);
    g.lineTo(x - 5, 9);
    g.lineTo(x + 5, 9);
    g.closePath();
    g.fill();
    if (sel) {
      g.fillStyle = '#22d3ee';
      g.font = '10px "SF Mono", Consolas, monospace';
      g.fillText(state.turns[i].toFixed(3) + 's', x + 8, 34);
    }
  }
  updatePlayhead();
}

function drawPath() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const box = pathCanvas.parentElement as HTMLElement;
  const w = Math.max(120, box.clientWidth);
  const h = Math.max(90, box.clientHeight);
  pathCanvas.width = Math.round(w * dpr);
  pathCanvas.height = Math.round(h * dpr);
  pathCanvas.style.width = w + 'px';
  pathCanvas.style.height = h + 'px';
  const g = pathCanvas.getContext('2d');
  if (!g) return;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);

  const { segs, totalCells } = turnsToSegs(state.turns, state.bpm, state.tpb);
  const pts: { x: number; z: number }[] = [{ x: 0, z: 0 }];
  let x = 0;
  let z = 0;
  for (let i = 0; i < segs.length; i++) {
    const dir = (state.startDir + i) % 2;
    x += DIRS[dir][0] * segs[i];
    z += DIRS[dir][1] * segs[i];
    pts.push({ x, z });
  }
  let minX = 0;
  let maxX = 0;
  let minZ = 0;
  let maxZ = 0;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  const pad = 22;
  const sx = (w - pad * 2) / Math.max(1, maxX - minX);
  const sz = (h - pad * 2) / Math.max(1, maxZ - minZ);
  const sc = Math.min(sx, sz);
  const ox = pad + (w - pad * 2 - (maxX - minX) * sc) / 2;
  const oz = pad + (h - pad * 2 - (maxZ - minZ) * sc) / 2;

  g.strokeStyle = 'rgba(110, 214, 255, .85)';
  g.lineWidth = 2;
  g.lineJoin = 'round';
  g.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const px = ox + (pts[i].x - minX) * sc;
    const py = oz + (pts[i].z - minZ) * sc;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.stroke();

  /* 拐角点 */
  g.fillStyle = '#f472b6';
  for (let i = 1; i < pts.length - 1; i++) {
    g.beginPath();
    g.arc(ox + (pts[i].x - minX) * sc, oz + (pts[i].z - minZ) * sc, 2.4, 0, Math.PI * 2);
    g.fill();
  }
  /* 起点 / 终点 */
  const p0 = pts[0];
  const pe = pts[pts.length - 1];
  g.fillStyle = '#22d3ee';
  g.beginPath();
  g.arc(ox + (p0.x - minX) * sc, oz + (p0.z - minZ) * sc, 4, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(ox + (pe.x - minX) * sc, oz + (pe.z - minZ) * sc, 4, 0, Math.PI * 2);
  g.fill();

  const speed = chartSpeed(state.bpm, state.tpb);
  $('stats').textContent =
    state.turns.length + ' 拐 · ' + segs.length + ' 段\n' + totalCells + ' 格 · 约 ' + (totalCells / speed).toFixed(2) + ' 秒';
  $('chartInfo').textContent =
    'BPM ' + state.bpm + ' · TPB ' + state.tpb + '\n' +
    '速度 ' + speed.toFixed(2) + ' 格/秒\n' +
    '拐角 ' + state.turns.length + ' · 段 ' + segs.length + '\n' +
    '总格 ' + totalCells + ' · 时长 ' + (totalCells / speed).toFixed(2) + 's\n' +
    '最后一段 ' + (segs.length ? segs[segs.length - 1] : 0) + ' 格';
}

function redrawAll() {
  drawTimeline();
  drawPath();
}

function updatePlayhead() {
  const t = player.currentTime || 0;
  playhead.style.left = Math.max(0, t * state.px) + 'px';
  $('timeNow').textContent = t.toFixed(3);
}

function layout() {
  $('timeTotal').textContent = state.duration.toFixed(3);
  drawTimeline();
  drawPath();
}

/* ---------------- 文件 ---------------- */

async function loadAudioFile(file: File) {
  status('解码中：' + file.name);
  player.pause();
  $('btnPlay').textContent = '▶ 播放';
  audioFile = file;
  const url = URL.createObjectURL(file);
  player.src = url;
  try {
    const ab = await file.arrayBuffer();
    buffer = await audioCtx().decodeAudioData(ab);
    state.duration = buffer.duration;
  } catch {
    buffer = null;
    await new Promise<void>((resolve) => {
      if (player.readyState >= 1) resolve();
      else player.addEventListener('loadedmetadata', () => resolve(), { once: true });
    });
    state.duration = Number.isFinite(player.duration) ? player.duration : 0;
  }
  if (!state.name) {
    state.name = file.name.replace(/\.[^.]+$/, '');
    state.key = sanitizeKey(state.name);
    syncFields();
  }
  status('已载入 ' + file.name + ' · ' + state.duration.toFixed(2) + 's');
  layout();
}

function applyChart(j: ChartFile) {
  state.bpm = Number(j.bpm) || 160;
  state.tpb = Number(j.tpb) || 8;
  state.phase = Number(j.phase) || 0;
  state.startDir = j.startDir === 1 ? 1 : 0;
  state.gemEvery = Number(j.gemEvery) || 12;
  state.oneNote = j.oneNotePerTurn !== false;
  state.name = String(j.name || state.name || '自制谱面');
  state.key = sanitizeKey(String(j.key || state.name));
  if (Array.isArray(j.turnTimes) && j.turnTimes.length) {
    state.turns = j.turnTimes.map(Number).sort((a, b) => a - b);
  } else if (Array.isArray(j.segs) && j.segs.length) {
    state.turns = segsToTurns(j.segs.map(Number), state.bpm, state.tpb);
  }
  state.selected = -1;
  state.duration = Math.max(state.duration, state.turns.length ? state.turns[state.turns.length - 1] + 4 : state.duration);
  syncFields();
  layout();
  status('已载入谱面 · ' + state.turns.length + ' 拐');
}

async function loadChartFile(file: File) {
  try {
    const text = await file.text();
    const parsed = parseBlChart(text);
    applyChart(parsed.chart);
    if (parsed.music) {
      const f = new File([parsed.music.bytes], parsed.music.name, { type: parsed.music.mime });
      await loadAudioFile(f);
      status('已载入 .blchart · ' + state.turns.length + ' 拐 · 含音频');
    }
  } catch (e) {
    status('载入失败：' + (e as Error).message);
  }
}

function chartData(): ChartFile {
  const { segs, turnTimes } = turnsToSegs(state.turns, state.bpm, state.tpb);
  return {
    format: 'beatline-chart@1',
    name: state.name || '自制谱面',
    key: sanitizeKey(state.key || state.name),
    bpm: state.bpm,
    tpb: state.tpb,
    phase: state.phase,
    startDir: state.startDir,
    gemEvery: state.gemEvery,
    oneNotePerTurn: state.oneNote,
    segs,
    turnTimes
  };
}

function download(filename: string, text: string, mime: string) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function saveBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------------- 云端：账号 / 我的谱面 / 推送 / 删除 ---------------- */

interface MyChart {
  id: number;
  title: string;
  bpm: number;
  turns: number;
  duration: number;
  musicName?: string | null;
  musicSize?: number | null;
  updatedAt: number;
}

let myCharts: MyChart[] = [];
let selectedChartId = 0;
let lastUserId = 0;

function fmtTime(ts: number) {
  if (!ts) return '—';
  const d = new Date(ts * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function renderMyCharts() {
  const box = $('myList');
  if (!cloud.user) {
    box.textContent = '登录后在这里管理已推送的谱面';
    return;
  }
  if (!myCharts.length) {
    box.textContent = '还没有推送过谱面 · 点右上角「推送为新谱面」';
    return;
  }
  box.innerHTML = myCharts
    .map((c) => {
      const meta = [
        '#' + c.id,
        Math.round(Number(c.bpm) || 0) + ' BPM',
        c.turns + ' 拐',
        c.musicName ? '含音频' : '无音频',
        fmtTime(c.updatedAt)
      ].join(' · ');
      return (
        '<div class="myRow' +
        (c.id === selectedChartId ? ' sel' : '') +
        '" data-id="' +
        c.id +
        '"><b>' +
        c.title.replace(/[<>&"]/g, '') +
        '</b><span>' +
        meta +
        '</span></div>'
      );
    })
    .join('');
  const rows = box.querySelectorAll<HTMLElement>('.myRow');
  for (let i = 0; i < rows.length; i++)
    rows[i].addEventListener('click', () => {
      selectedChartId = Number(rows[i].getAttribute('data-id')) || 0;
      renderMyCharts();
    });
}

async function loadMyCharts(selectId = 0) {
  if (!cloud.user) {
    myCharts = [];
    selectedChartId = 0;
    renderMyCharts();
    return;
  }
  try {
    const r = await apiJson<{ charts: MyChart[] }>('/api/charts?mine=1');
    myCharts = Array.isArray(r.charts) ? r.charts : [];
    if (selectId) selectedChartId = selectId;
    /* 不自动选中：覆盖 / 删除都必须由用户明确点选，避免误覆盖 */
    else if (!myCharts.some((c) => c.id === selectedChartId)) selectedChartId = 0;
  } catch (e) {
    myCharts = [];
    status('读取我的谱面失败：' + (e as Error).message);
  }
  renderMyCharts();
}

function syncAccUI() {
  const on = !!cloud.user;
  const line = $('accLine');
  line.textContent = on ? '已登录 · ' + cloud.user!.username + ' · 可推送谱面' : '未登录 · 登录后可推送谱面';
  line.className = 'accLine' + (on ? ' on' : '');
  $('accForm').classList.toggle('hidden', on);
  $('accSigned').classList.toggle('hidden', !on);
  const uid = cloud.user ? cloud.user.id : 0;
  if (uid !== lastUserId) {
    lastUserId = uid;
    void loadMyCharts();
  }
}

async function doAuth(mode: 'login' | 'register') {
  const u = $<HTMLInputElement>('accUser').value.trim();
  const p = $<HTMLInputElement>('accPass').value;
  if (!u || !p) {
    status('请填写用户名和密码');
    return;
  }
  status(mode === 'register' ? '正在注册…' : '正在登录…');
  const ok = await login(u, p, mode);
  if (ok) {
    $<HTMLInputElement>('accPass').value = '';
    status('已登录 · ' + (cloud.user ? cloud.user.username : ''));
  } else {
    status('登录失败：' + (cloud.error || '未知错误'));
  }
  syncAccUI();
}

async function exportBlChart() {
  const data = chartData();
  if (!state.turns.length) {
    status('还没有拐角，先排一下谱面');
    return;
  }
  let audio: { name: string; mime: string; bytes: ArrayBuffer } | null = null;
  if (audioFile) {
    status('正在打包音频…');
    try {
      audio = {
        name: audioFile.name,
        mime: audioFile.type || 'audio/mpeg',
        bytes: await audioFile.arrayBuffer()
      };
    } catch {
      audio = null;
    }
  }
  saveBlob((data.key || 'chart') + '.blchart', buildBlChart(data, audio));
  status(audio ? '已导出 .blchart（含音频）' : '已导出 .blchart（无音频）');
}

/** mode=new 推送成新谱面；mode=update 覆盖「我的云端谱面」里选中的那张。 */
async function pushChart(mode: 'new' | 'update') {
  if (!cloud.user) {
    status('请先在左侧登录账号');
    return;
  }
  const data = chartData();
  if (!state.turns.length) {
    status('还没有拐角，先排一下谱面');
    return;
  }
  if (mode === 'update' && !selectedChartId) {
    status('先在「我的云端谱面」里点选一张要覆盖的谱面');
    return;
  }
  try {
    let musicSha: string | null = null;
    if (audioFile) {
      status('上传音乐中…（相同音频会自动复用）');
      const up = await apiUpload<{ sha256: string; dedup: boolean }>(
        '/api/music?name=' + encodeURIComponent(audioFile.name),
        audioFile,
        audioFile.type || 'audio/mpeg'
      );
      musicSha = up.sha256;
      status(up.dedup ? '云端已有相同音频，直接复用' : '音乐上传完成');
    }
    status(mode === 'update' ? '覆盖谱面中…' : '推送谱面中…');
    const body = { title: data.name, musicSha, chart: data };
    const res =
      mode === 'update'
        ? await apiJson<{ id: number; title: string }>('/api/charts/' + selectedChartId, { method: 'PUT', body })
        : await apiJson<{ id: number; title: string }>('/api/charts', { method: 'POST', body });
    status(
      (mode === 'update' ? '已覆盖云端谱面 #' : '已推送新谱面 #') +
        res.id +
        ' · ' +
        res.title +
        '（游戏里「云端谱面」可见）'
    );
    await loadMyCharts(res.id);
  } catch (e) {
    status('推送失败：' + (e as Error).message);
  }
}

async function deleteSelectedChart() {
  if (!cloud.user) {
    status('请先登录账号');
    return;
  }
  if (!selectedChartId) {
    status('先在「我的云端谱面」里点选一张要删除的谱面');
    return;
  }
  const target = myCharts.find((c) => c.id === selectedChartId);
  const name = target ? target.title : '#' + selectedChartId;
  if (!window.confirm('删除云端谱面「' + name + '」？删除后无法恢复。')) return;
  try {
    const r = await apiJson<{ musicRemoved?: boolean }>('/api/charts/' + selectedChartId, { method: 'DELETE' });
    status('已删除「' + name + '」' + (r && r.musicRemoved ? ' · 音频已无引用，一并清理' : ''));
    selectedChartId = 0;
    await loadMyCharts();
  } catch (e) {
    status('删除失败：' + (e as Error).message);
  }
}

function bindAccountUI() {
  onCloudChange(syncAccUI);
  $('btnAccLogin').addEventListener('click', () => void doAuth('login'));
  $('btnAccRegister').addEventListener('click', () => void doAuth('register'));
  $('btnAccLogout').addEventListener('click', () => void logout().then(syncAccUI));
  $('accPass').addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter') void doAuth('login');
  });
  $('btnMyRefresh').addEventListener('click', () => void loadMyCharts());
  $('btnPushSelected').addEventListener('click', () => void pushChart('update'));
  $('btnDeleteSelected').addEventListener('click', () => void deleteSelectedChart());
  syncAccUI();
  void restoreSession();
}

/* ---------------- 交互 ---------------- */

function syncFields() {
  $<HTMLInputElement>('inName').value = state.name;
  $<HTMLInputElement>('inKey').value = state.key;
  $<HTMLInputElement>('inBpm').value = String(state.bpm);
  $<HTMLInputElement>('inTpb').value = String(state.tpb);
  $<HTMLInputElement>('inPhase').value = String(state.phase);
  $<HTMLSelectElement>('inStartDir').value = String(state.startDir);
  $<HTMLInputElement>('inGem').value = String(state.gemEvery);
  $<HTMLInputElement>('inOneNote').checked = state.oneNote;
  $<HTMLSelectElement>('inSnap').value = String(state.snap);
}

function bindUI() {
  $<HTMLInputElement>('fileAudio').addEventListener('change', (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) void loadAudioFile(f);
  });
  $<HTMLInputElement>('fileChart').addEventListener('change', (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) void loadChartFile(f);
  });

  $('btnExportJson').addEventListener('click', () => {
    const data = chartData();
    download((data.key || 'chart') + '.json', JSON.stringify(data, null, 2), 'application/json');
    status('已导出 JSON · ' + data.segs.length + ' 段');
  });
  $('btnExportTs').addEventListener('click', () => {
    const data = chartData();
    const ts =
      '// BEATLINE 谱面 · ' + (data.name || '') + '\n' +
      '// 用法：把 CHART 交给 chartToLevel(chart, audioBuffer) 即可生成关卡\n' +
      'export const CHART = ' + JSON.stringify(data, null, 2) + ' as const;\n' +
      'export default CHART;\n';
    download((data.key || 'chart') + '.ts', ts, 'text/typescript');
    status('已导出 TS');
  });
  $('btnExportBl').addEventListener('click', () => void exportBlChart());
  $('btnUpload').addEventListener('click', () => void pushChart('new'));

  const nameInput = $<HTMLInputElement>('inName');
  nameInput.addEventListener('change', () => {
    const oldKey = sanitizeKey(state.name);
    state.name = nameInput.value.trim();
    if (!state.key || state.key === oldKey) state.key = sanitizeKey(state.name);
    syncFields();
  });
  $<HTMLInputElement>('inKey').addEventListener('change', (e) => {
    state.key = sanitizeKey((e.target as HTMLInputElement).value);
    syncFields();
  });

  const num = (id: string, apply: (v: number) => void, min: number, max: number) => {
    $(id).addEventListener('change', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      apply(Math.max(min, Math.min(max, Number.isFinite(v) ? v : min)));
      syncFields();
      redrawAll();
    });
  };
  num('inBpm', (v) => (state.bpm = v), 30, 400);
  num('inTpb', (v) => (state.tpb = Math.round(v)), 1, 16);
  num('inPhase', (v) => (state.phase = v), -30, 30);
  num('inGem', (v) => (state.gemEvery = Math.max(1, Math.round(v))), 1, 64);

  $<HTMLSelectElement>('inStartDir').addEventListener('change', (e) => {
    state.startDir = Number((e.target as HTMLSelectElement).value) === 1 ? 1 : 0;
    drawPath();
  });
  $<HTMLSelectElement>('inSnap').addEventListener('change', (e) => {
    state.snap = Number((e.target as HTMLSelectElement).value) || 4;
    drawTimeline();
  });
  $<HTMLInputElement>('inOneNote').addEventListener('change', (e) => {
    state.oneNote = (e.target as HTMLInputElement).checked;
  });
  $<HTMLInputElement>('inClick').addEventListener('change', (e) => {
    state.click = (e.target as HTMLInputElement).checked;
  });

  $('btnFillBeats').addEventListener('click', () => {
    const step = beatDur();
    const out: number[] = [];
    for (let t = state.phase > 0 ? state.phase : step; t < state.duration; t += step) out.push(Math.round(t * 1000) / 1000);
    state.turns = out;
    state.selected = -1;
    redrawAll();
    status('已按 1 拍铺满 · ' + out.length + ' 拐');
  });
  $('btnDelete').addEventListener('click', deleteSelected);
  $('btnClear').addEventListener('click', () => {
    state.turns = [];
    state.selected = -1;
    redrawAll();
  });

  $('btnPlay').addEventListener('click', () => {
    if (!player.src) {
      status('先载入音频');
      return;
    }
    audioCtx();
    if (player.paused) {
      void player.play();
      $('btnPlay').textContent = '❚❚ 暂停';
    } else {
      player.pause();
      $('btnPlay').textContent = '▶ 播放';
    }
  });

  $<HTMLInputElement>('zoom').addEventListener('input', (e) => {
    state.px = Number((e.target as HTMLInputElement).value);
    drawTimeline();
  });

  wave.addEventListener('pointerdown', (e) => {
    const r = wave.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    if (y <= 20) {
      player.currentTime = Math.max(0, Math.min(state.duration, x / state.px));
      updatePlayhead();
      return;
    }
    const idx = hitTurn(x);
    if (idx >= 0) {
      state.selected = idx;
      dragIdx = idx;
      wave.setPointerCapture(e.pointerId);
      drawTimeline();
      return;
    }
    addTurn(snapTime(x / state.px));
  });

  wave.addEventListener('pointermove', (e) => {
    if (dragIdx < 0) return;
    const r = wave.getBoundingClientRect();
    const t = snapTime((e.clientX - r.left) / state.px);
    state.turns[dragIdx] = t;
    state.selected = dragIdx;
    drawTimeline();
  });

  const endDrag = () => {
    if (dragIdx < 0) return;
    const dragging = state.turns[dragIdx];
    state.turns.sort((a, b) => a - b);
    state.selected = state.turns.indexOf(dragging);
    dragIdx = -1;
    redrawAll();
  };
  wave.addEventListener('pointerup', endDrag);
  wave.addEventListener('pointercancel', endDrag);

  wave.addEventListener('dblclick', (e) => {
    const r = wave.getBoundingClientRect();
    const idx = hitTurn(e.clientX - r.left);
    if (idx >= 0) {
      state.selected = idx;
      deleteSelected();
    }
  });

  window.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.code === 'Space') {
      e.preventDefault();
      $('btnPlay').click();
    } else if (e.code === 'Delete' || e.code === 'Backspace') {
      e.preventDefault();
      deleteSelected();
    }
  });

  /* 拖拽文件 */
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    const files = e.dataTransfer?.files;
    if (!files) return;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f.type.startsWith('audio/')) void loadAudioFile(f);
      else if (/\.(json|blchart)$/i.test(f.name)) void loadChartFile(f);
    }
  });

  player.addEventListener('ended', () => {
    $('btnPlay').textContent = '▶ 播放';
  });
}

/* ---------------- 主循环 ---------------- */

function frame() {
  updatePlayhead();
  if (!player.paused) {
    const t = player.currentTime;
    if (state.click) {
      const b = Math.floor((t - state.phase) / beatDur());
      if (b !== lastBeat && b >= 0) {
        lastBeat = b;
        ping(b % 4 === 0 ? 1760 : 1320, 0.03, 0.05);
      }
    }
    const x = t * state.px;
    if (x < scrollBox.scrollLeft + 30 || x > scrollBox.scrollLeft + scrollBox.clientWidth - 90) {
      scrollBox.scrollLeft = Math.max(0, x - scrollBox.clientWidth * 0.35);
    }
  }
  requestAnimationFrame(frame);
}

function boot() {
  bindUI();
  bindAccountUI();
  syncFields();
  layout();
  new ResizeObserver(() => drawPath()).observe(pathCanvas.parentElement as HTMLElement);
  requestAnimationFrame(frame);
}

boot();
