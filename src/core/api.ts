/** mg-api 底层封装：游戏与制谱器共用同一个 token key，登录态因此天然同步。 */
export const API_BASE = 'https://mg-api.special-games.fun';

const TOKEN_KEY = 'beatline_token_v1';

export function getToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setToken(v: string) {
  try {
    if (v) localStorage.setItem(TOKEN_KEY, v);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* 隐私模式忽略 */
  }
}

interface ApiInit {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

function baseHeaders(): Record<string, string> {
  const h: Record<string, string> = {};
  const t = getToken();
  if (t) h.authorization = 'Bearer ' + t;
  return h;
}

async function toError(res: Response): Promise<Error> {
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  const msg =
    payload && typeof payload === 'object' && typeof (payload as { error?: string }).error === 'string'
      ? (payload as { error: string }).error
      : '云端返回 ' + res.status;
  return new Error(msg);
}

/** 普通 JSON 请求：GET / POST / PUT / DELETE。 */
export async function apiJson<T>(path: string, init?: ApiInit): Promise<T> {
  const headers = baseHeaders();
  if (init && init.body !== undefined) headers['content-type'] = 'application/json';
  if (init && init.headers) Object.assign(headers, init.headers);
  let res: Response;
  try {
    res = await fetch(API_BASE + path, {
      method: (init && init.method) || 'GET',
      credentials: 'include',
      headers,
      body: init && init.body !== undefined ? JSON.stringify(init.body) : undefined
    });
  } catch {
    throw new Error('无法连接云端，检查网络后再试');
  }
  if (!res.ok) throw await toError(res);
  try {
    return (await res.json()) as T;
  } catch {
    return null as T;
  }
}

/** 二进制上传（音乐）：body 直接是文件内容。 */
export async function apiUpload<T>(path: string, body: Blob, contentType: string): Promise<T> {
  const headers = baseHeaders();
  headers['content-type'] = contentType || 'application/octet-stream';
  let res: Response;
  try {
    res = await fetch(API_BASE + path, { method: 'POST', credentials: 'include', headers, body });
  } catch {
    throw new Error('无法连接云端，检查网络后再试');
  }
  if (!res.ok) throw await toError(res);
  return (await res.json()) as T;
}

/** 二进制下载（音乐）：拿到 ArrayBuffer 后交给 decodeAudioData。 */
export async function apiBinary(path: string): Promise<ArrayBuffer> {
  let res: Response;
  try {
    res = await fetch(API_BASE + path, { credentials: 'include', headers: baseHeaders() });
  } catch {
    throw new Error('无法连接云端，检查网络后再试');
  }
  if (!res.ok) throw await toError(res);
  return await res.arrayBuffer();
}
