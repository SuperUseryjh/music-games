/** .blchart：谱面 + 音乐打包成一个文件，方便离线分享 / 再导入。
 *  本质是一份 JSON（音乐以 base64 内嵌），不依赖 zip 库。 */
import type { ChartFile } from './chartFormat';

export interface BlChartMusic {
  name: string;
  mime: string;
  base64: string;
}

export interface BlChartFile {
  format: 'blchart@1';
  createdAt: number;
  chart: ChartFile;
  music: BlChartMusic | null;
}

function toBase64(bytes: ArrayBuffer): string {
  const arr = new Uint8Array(bytes);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < arr.length; i += chunk) {
    const part = arr.subarray(i, i + chunk);
    bin += String.fromCharCode.apply(null, part as unknown as number[]);
  }
  return btoa(bin);
}

function fromBase64(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr.buffer;
}

export function buildBlChart(
  chart: ChartFile,
  audio: { name: string; mime: string; bytes: ArrayBuffer } | null
): Blob {
  const payload: BlChartFile = {
    format: 'blchart@1',
    createdAt: Date.now(),
    chart,
    music: audio
      ? { name: audio.name, mime: audio.mime || 'audio/mpeg', base64: toBase64(audio.bytes) }
      : null
  };
  return new Blob([JSON.stringify(payload)], { type: 'application/json' });
}

/** 解析 .blchart，顺便兼容裸的谱面 JSON（没有 music 字段时当作静音谱面）。 */
export function parseBlChart(text: string): {
  chart: ChartFile;
  music: { name: string; mime: string; bytes: ArrayBuffer } | null;
} {
  const raw = JSON.parse(text) as Partial<BlChartFile> & ChartFile;
  const chart = (raw.chart || raw) as ChartFile;
  if (!chart || typeof chart !== 'object' || !Array.isArray(chart.segs)) {
    throw new Error('文件里没有可用的谱面');
  }
  const m = raw.music;
  const music =
    m && typeof m.base64 === 'string' && m.base64
      ? { name: m.name || 'audio.mp3', mime: m.mime || 'audio/mpeg', bytes: fromBase64(m.base64) }
      : null;
  return { chart, music };
}
