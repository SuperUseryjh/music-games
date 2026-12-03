/** 云端谱面：浏览 mg-api 上别人上传的谱面，拉取谱面 + 音乐到本地游玩。
 *  谱面 JSON 会存进 localStorage（下次打开仍在列表里），音频按需下载。 */
import { apiJson, apiBinary } from './api';
import { chartToLevel, type ChartFile } from './chartFormat';
import { LEVELS } from '../data/levels';
import { Audio_, custom } from './audio';
import type { LevelDef } from '../types';

export interface CloudChartItem {
  id: number;
  title: string;
  author: string;
  key: string;
  bpm: number;
  turns: number;
  duration: number;
  musicSha: string | null;
  musicName?: string | null;
  musicSize?: number | null;
  createdAt: number;
}

interface SavedChart {
  item: CloudChartItem;
  chart: ChartFile;
}

const STORE_KEY = 'beatline_cloud_charts_v1';

export const cloudCharts = {
  items: [] as CloudChartItem[],
  loading: false,
  pulling: 0,
  error: '',
  note: ''
};

type Listener = () => void;
const listeners: Listener[] = [];

export function onCloudChartsChange(fn: Listener) {
  listeners.push(fn);
}

function emit() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* 单个界面回调出错不影响列表 */
    }
  }
}

function readSaved(): SavedChart[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
    return Array.isArray(raw) ? (raw as SavedChart[]) : [];
  } catch {
    return [];
  }
}

function writeSaved(list: SavedChart[]) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(-30)));
  } catch {
    /* 配额不够就只保留内存里的关卡 */
  }
}

function storeChart(item: CloudChartItem, chart: ChartFile) {
  const list = readSaved().filter((s) => s.item.id !== item.id);
  list.push({ item, chart });
  writeSaved(list);
}

export function isPulled(id: number) {
  return LEVELS.some((L) => L.cloudId === id);
}

/** 把云端谱面塞进 LEVELS；同一个 id 覆盖旧关卡，避免重复卡片。 */
function addLevel(item: CloudChartItem, chart: ChartFile, buf: AudioBuffer | null): LevelDef {
  const L = chartToLevel(chart, buf, item.title);
  L.name = item.title;
  L.cloudId = item.id;
  L.cloudMusicSha = item.musicSha || undefined;
  L.cloudAuthor = item.author;
  L.tag = 'CLOUD / ' + (item.author || '匿名') + ' / ' + Math.round(Number(item.bpm) || 0) + ' BPM / ' + item.turns + ' TURNS';
  const idx = LEVELS.findIndex((x) => x.cloudId === item.id);
  if (idx >= 0) LEVELS[idx] = L;
  else LEVELS.push(L);
  return L;
}

/** 启动时把上次拉取过的谱面放回选歌列表（音频等开玩时再下载）。 */
export function restoreCloudCharts() {
  for (const s of readSaved()) {
    if (!s || !s.item || !s.chart) continue;
    addLevel(s.item, s.chart, null);
  }
}

export async function refreshCloudCharts() {
  cloudCharts.loading = true;
  cloudCharts.error = '';
  emit();
  try {
    const r = await apiJson<{ charts: CloudChartItem[] }>('/api/charts');
    cloudCharts.items = Array.isArray(r.charts) ? r.charts : [];
    cloudCharts.note = cloudCharts.items.length ? '' : '云端还没有人上传谱面';
  } catch (err) {
    cloudCharts.error = (err as Error).message;
  }
  cloudCharts.loading = false;
  emit();
}

async function fetchMusic(sha: string): Promise<AudioBuffer> {
  const bytes = await apiBinary('/api/music/' + sha);
  Audio_.init();
  const ctx = Audio_.ctx;
  if (!ctx) throw new Error('当前浏览器不支持 Web Audio，无法播放云端音频');
  return await ctx.decodeAudioData(bytes);
}

/** 拉取谱面（含音乐）；返回关卡在 LEVELS 中的下标。 */
export async function pullCloudChart(item: CloudChartItem): Promise<number> {
  cloudCharts.pulling = item.id;
  cloudCharts.error = '';
  emit();
  try {
    const detail = await apiJson<{ chart: ChartFile; musicSha: string | null }>('/api/charts/' + item.id);
    let buf: AudioBuffer | null = null;
    if (detail.musicSha) buf = await fetchMusic(detail.musicSha);
    const L = addLevel(item, detail.chart, buf);
    storeChart(item, detail.chart);
    const idx = LEVELS.indexOf(L);
    if (buf) {
      custom.buffer = buf;
      custom.index = idx;
    }
    cloudCharts.note = '已拉取《' + item.title + '》' + (buf ? '（含音频）' : '（无音频）');
    return idx;
  } catch (err) {
    cloudCharts.error = (err as Error).message;
    return -1;
  } finally {
    cloudCharts.pulling = 0;
    emit();
  }
}

/** 老关卡只有谱面没有音频时，开局前把音乐补下来。 */
export async function ensureCloudAudio(L: LevelDef): Promise<void> {
  if (L.buf || !L.cloudMusicSha) return;
  L.buf = await fetchMusic(L.cloudMusicSha);
}
