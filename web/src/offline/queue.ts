// 离线称重队列：IndexedDB 持久化待传记录，有网/上线/定时自动补传，clientUuid 幂等
import { api, getToken } from '../api';

export interface QueueItem {
  id: string; // 同时作为 clientUuid
  payload: any;
  createdAt: number;
  status: 'pending' | 'error';
  error?: string;
}

const DB_NAME = 'tea-collect-db';
const STORE = 'queue';
let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then((db) => new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

export async function enqueue(item: Omit<QueueItem, 'createdAt' | 'status'> & Partial<Pick<QueueItem, 'status' | 'error'>>): Promise<QueueItem> {
  const full: QueueItem = { createdAt: Date.now(), status: 'pending', ...item };
  await tx('readwrite', (s) => s.put(full));
  emitChange();
  void flushQueue();
  return full;
}

export async function listQueue(): Promise<QueueItem[]> {
  const all = await tx<QueueItem[]>('readonly', (s) => s.getAll() as IDBRequest<QueueItem[]>);
  return (all || []).sort((a, b) => a.createdAt - b.createdAt);
}

export async function removeQueueItem(id: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(id));
  emitChange();
}

export async function clearQueue(): Promise<void> {
  await tx('readwrite', (s) => s.clear());
  emitChange();
}

// ---- 变更订阅（React 用）----
type Listener = () => void;
const listeners = new Set<Listener>();
export function subscribeQueue(fn: Listener): () => void { listeners.add(fn); return () => listeners.delete(fn); }
function emitChange() { listeners.forEach((l) => l()); }

let flushing = false;

/** 逐条补传；网络错误保留，4xx 标记 error 供人工处理，401 暂停等重新登录 */
export async function flushQueue(): Promise<{ sent: number; failed: number }> {
  if (flushing) return { sent: 0, failed: 0 };
  if (!getToken()) return { sent: 0, failed: 0 };
  flushing = true;
  let sent = 0, failed = 0;
  try {
    const items = await listQueue();
    for (const item of items) {
      try {
        await api.post('/api/records', { ...item.payload, clientUuid: item.id });
        await removeQueueItem(item.id);
        sent += 1;
      } catch (e: any) {
        if (e?.status === 0) break; // 仍离线，等下次
        if (e?.status === 401) break; // 登录失效
        // 4xx 业务错误：标记，避免死循环
        failed += 1;
        const updated: QueueItem = { ...item, status: 'error', error: e.message || '提交失败' };
        await tx('readwrite', (s) => s.put(updated));
        emitChange();
      }
    }
  } finally {
    flushing = false;
    emitChange();
  }
  return { sent, failed };
}

/** 启动全局同步引擎：上线即传 + 每 20 秒巡检 */
export function startSyncEngine(): void {
  window.addEventListener('online', () => { void flushQueue(); });
  window.addEventListener('focus', () => { void flushQueue(); });
  setInterval(() => { if (navigator.onLine) void flushQueue(); }, 20000);
  // 启动后稍等再试一次
  setTimeout(() => void flushQueue(), 1500);
}
