// API 客户端与本地会话存储
export interface AuthUser {
  id: number;
  username: string;
  name: string;
  role: 'admin' | 'clerk' | 'picker';
  phone?: string | null;
  stationId?: number | null;
  pickerId?: number | null;
  badgeNo?: string | null;
  pickerName?: string | null;
  gardenId?: number | null;
  gardenName?: string | null;
  zone?: 'high' | 'low' | null;
  stationName?: string | null;
}

const TOKEN_KEY = 'tea_token_v1';
const USER_KEY = 'tea_user_v1';
const DIR_KEY = 'tea_picker_dir_v1';
const META_KEY = 'tea_meta_cache_v1';

export function getToken(): string | null { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } }
export function getUser(): AuthUser | null {
  try { const s = localStorage.getItem(USER_KEY); return s ? JSON.parse(s) : null; } catch { return null; }
}
export function setSession(token: string, user: AuthUser): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}
export function clearSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function getPickerDir(): PickerDirItem[] {
  try { return JSON.parse(localStorage.getItem(DIR_KEY) || '[]'); } catch { return []; }
}
export function setPickerDir(items: PickerDirItem[]): void {
  try { localStorage.setItem(DIR_KEY, JSON.stringify(items)); } catch { /* quota */ }
}
export function getMetaCache(): any | null {
  try { const s = localStorage.getItem(META_KEY); return s ? JSON.parse(s) : null; } catch { return null; }
}
export function setMetaCache(m: any): void {
  try { localStorage.setItem(META_KEY, JSON.stringify(m)); } catch { /* ignore */ }
}

export interface PickerDirItem {
  id: number; badgeNo: string; name: string; gardenName?: string | null; zone: 'high' | 'low';
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export async function request<T = any>(path: string, opts: RequestInit = {}, token?: string | null): Promise<T> {
  const tk = token === undefined ? getToken() : token;
  const headers: Record<string, string> = { ...(opts.headers as Record<string, string> || {}) };
  if (opts.body && !(opts.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  if (tk) headers.Authorization = 'Bearer ' + tk;
  let res: Response;
  try {
    res = await fetch(path, { ...opts, headers });
  } catch (e: any) {
    throw new ApiError(0, '网络不可用，已切换到离线模式');
  }
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  if (!res.ok) {
    if (res.status === 401) {
      // 会话失效：清理（离线队列保留）
      if (path !== '/api/auth/login') clearSession();
      throw new ApiError(401, json?.error || '登录已失效，请重新登录');
    }
    throw new ApiError(res.status, json?.error || `请求失败（${res.status}）`);
  }
  return json as T;
}

export const api = {
  get: <T = any>(path: string) => request<T>(path),
  post: <T = any>(path: string, body?: any) => request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }),
  put: <T = any>(path: string, body?: any) => request<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
};

/** 带鉴权的 CSV 下载（blob） */
export async function downloadCsv(path: string, filename: string): Promise<void> {
  const res = await fetch(path, { headers: { Authorization: 'Bearer ' + getToken() } });
  if (!res.ok) throw new Error('导出失败');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** 读取图片文件为 dataURL（离线队列/申诉照片用） */
export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(new Error('照片读取失败'));
    fr.readAsDataURL(file);
  });
}

/** 压缩图片 dataURL，避免离线队列/请求过大 */
export async function compressImage(dataUrl: string, maxSide = 1280, quality = 0.72): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d');
      if (!ctx) { resolve(dataUrl); return; }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(cv.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
