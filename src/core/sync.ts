/** 云端账号与进度同步：mg-api.special-games.fun（独立子域，不与平台其它服务混用）。
 *  鉴权同时走 Cookie（.special-games.fun）和 localStorage 里的 Bearer token，
 *  后者兜底本地调试 / 第三方 Cookie 被拦的情况。 */
import { save, persist } from './storage';
import { apiJson, getToken, setToken } from './api';

const GAME = 'beatline';

export interface CloudUser {
  id: number;
  username: string;
  loginCount: number;
}

export type SyncKind = 'push' | 'pull' | 'auth' | 'error';

export interface SyncRecord {
  t: number;
  kind: SyncKind;
  text: string;
}

const LOG_KEY = 'beatline_synclog_v1';
const LOG_MAX = 24;

export const cloud = {
  user: null as CloudUser | null,
  busy: false,
  error: '',
  note: '',
  lastSync: 0,
  log: [] as SyncRecord[]
};

function loadLog() {
  try {
    const raw = JSON.parse(localStorage.getItem(LOG_KEY) || '[]');
    if (Array.isArray(raw)) cloud.log = raw.slice(0, LOG_MAX);
  } catch {
    cloud.log = [];
  }
}

loadLog();

/** 同步记录只保留最近 24 条，写进 localStorage，刷新页面后仍在。 */
function record(kind: SyncKind, text: string) {
  cloud.log.unshift({ t: Date.now(), kind, text });
  if (cloud.log.length > LOG_MAX) cloud.log.length = LOG_MAX;
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(cloud.log));
  } catch {
    /* 隐私模式忽略 */
  }
}

type ToastTone = 'busy' | 'ok' | 'err';
let toastFn: ((text: string, tone: ToastTone) => void) | null = null;

export function onToast(fn: (text: string, tone: ToastTone) => void) {
  toastFn = fn;
}

function toast(text: string, tone: ToastTone) {
  if (toastFn) toastFn(text, tone);
}

const bestCount = () => Object.keys(save.best).length;

type Listener = () => void;
const listeners: Listener[] = [];

export function onCloudChange(fn: Listener) {
  listeners.push(fn);
}

function emit() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* 单个界面回调出错不影响同步 */
    }
  }
}

/** 会话恢复：带 token 或 Cookie 都能识别。 */
export async function restoreSession() {
  if (!getToken()) {
    cloud.user = null;
    emit();
    return;
  }
  try {
    const r = await apiJson<{ authenticated: boolean; user?: CloudUser }>('/api/me');
    cloud.user = r.authenticated && r.user ? r.user : null;
    if (!cloud.user) setToken('');
  } catch {
    cloud.user = null;
  }
  emit();
  if (cloud.user) await pull(false);
}

export async function login(username: string, password: string, mode: 'login' | 'register') {
  cloud.busy = true;
  cloud.error = '';
  emit();
  toast(mode === 'register' ? '正在创建账号…' : '正在登录…', 'busy');
  try {
    const r = await apiJson<{ user: CloudUser; token?: string }>(
      mode === 'register' ? '/api/auth/register' : '/api/auth/login',
      { method: 'POST', body: { username, password } }
    );
    cloud.user = r.user;
    if (r.token) setToken(r.token);
    record('auth', (mode === 'register' ? '注册并登录 ' : '登录 ') + r.user.username);
    cloud.note = '登录成功，正在同步成绩…';
    cloud.busy = false;
    emit();
    toast('正在同步成绩…', 'busy');
    await pull(false);
    await pushNow(false);
    toast('已登录 · 成绩已同步', 'ok');
    return true;
  } catch (err) {
    cloud.busy = false;
    cloud.error = (err as Error).message;
    record('error', '登录失败：' + cloud.error);
    emit();
    toast(cloud.error, 'err');
    return false;
  }
}

export async function logout() {
  try {
    await apiJson('/api/auth/logout', { method: 'POST' });
  } catch {
    /* 离线也允许本地退出 */
  }
  setToken('');
  cloud.user = null;
  cloud.note = '已退出，云端存档仍保留';
  cloud.error = '';
  record('auth', '退出登录');
  emit();
  toast('已退出登录', 'ok');
}

export interface CloudProgress {
  ver?: number;
  updatedAt?: number;
  best?: Record<string, { pct?: number; score?: number }>;
}

/** 合并云端与本地最佳成绩：逐曲取更高的百分比 / 分数。返回是否有变化。 */
function mergeBest(remote: CloudProgress | null): boolean {
  const best = remote && remote.best;
  if (!best || typeof best !== 'object') return false;
  let changed = false;
  for (const key of Object.keys(best)) {
    const r = best[key];
    if (!r) continue;
    const pct = Number(r.pct) || 0;
    const score = Number(r.score) || 0;
    const local = save.best[key] || { pct: 0, score: 0 };
    if (pct > local.pct) {
      local.pct = pct;
      changed = true;
    }
    if (score > local.score) {
      local.score = score;
      changed = true;
    }
    save.best[key] = local;
  }
  if (changed) persist();
  return changed;
}

let afterPull: (() => void) | null = null;
export function setAfterPull(fn: () => void) {
  afterPull = fn;
}

export async function pull(announce: boolean) {
  if (!cloud.user) {
    if (announce) toast('请先登录账号', 'err');
    return false;
  }
  cloud.busy = true;
  cloud.error = '';
  emit();
  if (announce) toast('正在拉取云存档…', 'busy');
  try {
    const r = await apiJson<{ data: CloudProgress | null; updatedAt: number }>('/api/progress/' + GAME);
    const changed = mergeBest(r.data);
    cloud.lastSync = Date.now();
    cloud.note = changed ? '已拉取云端成绩，并合并到本机存档' : '云端没有更新的成绩';
    record('pull', changed ? '拉取云端成绩并合并' : '拉取云端成绩（无更新）');
    cloud.busy = false;
    emit();
    if (changed && afterPull) afterPull();
    if (announce) toast(changed ? '已拉取云端成绩' : '云端没有更新的成绩', 'ok');
    return changed;
  } catch (err) {
    cloud.busy = false;
    cloud.error = (err as Error).message;
    record('error', '拉取失败：' + cloud.error);
    emit();
    if (announce) toast('拉取失败：' + cloud.error, 'err');
    return false;
  }
}

/** 手动「拉取云端存档」按钮。 */
export function pullNow() {
  return pull(true);
}

export async function pushNow(loud = true) {
  if (!cloud.user) {
    if (loud) toast('请先登录账号', 'err');
    return false;
  }
  cloud.busy = true;
  cloud.error = '';
  emit();
  if (loud) toast('正在同步中…', 'busy');
  try {
    const payload: CloudProgress = { ver: 1, updatedAt: Date.now(), best: save.best };
    const r = await apiJson<{ ok: boolean; updatedAt: number }>('/api/progress/' + GAME, {
      method: 'PUT',
      body: { data: payload }
    });
    cloud.lastSync = r.updatedAt * 1000 || Date.now();
    cloud.note = '成绩已同步到云端（' + bestCount() + ' 首）';
    record('push', '上传成绩 ' + bestCount() + ' 首');
    cloud.busy = false;
    emit();
    if (loud) toast('成绩已同步', 'ok');
    return true;
  } catch (err) {
    cloud.busy = false;
    cloud.error = (err as Error).message;
    record('error', '上传失败：' + cloud.error);
    emit();
    if (loud) toast('同步失败：' + cloud.error, 'err');
    return false;
  }
}

let pushTimer = 0;

/** 成绩变动后调用：1.5 秒内多次变动只会发一次请求，静默上传不弹提示。 */
export function queuePush() {
  if (!cloud.user) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => {
    pushTimer = 0;
    void pushNow(false);
  }, 1500);
}

/** 通关结算时调用：立刻上传并提示「正在同步中」。 */
export function syncAfterClear() {
  if (!cloud.user) {
    cloud.note = '未登录 · 本次成绩只保存在本机';
    emit();
    toast('未登录 · 本次成绩只保存在本机', 'busy');
    return;
  }
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = 0;
  void pushNow(true);
}
