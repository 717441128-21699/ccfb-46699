import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { GRADE_MAP, type GradeCode } from '../grading';
import { subscribeQueue, listQueue } from '../offline/queue';

/* ---------------- Toast ---------------- */
interface ToastItem { id: number; msg: string; type: 'ok' | 'err' | 'warn' | 'info' }
const ToastCtx = createContext<(msg: string, type?: ToastItem['type']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const toast = useCallback((msg: string, type: ToastItem['type'] = 'info') => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs.slice(-3), { id, msg, type }]);
    window.setTimeout(() => setItems((xs) => xs.filter((t) => t.id !== id)), 3800);
  }, []);
  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <div className="toast-wrap">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.type === 'ok' ? 'ok' : t.type === 'err' ? 'err' : t.type === 'warn' ? 'warn' : ''}`}>
            <span>{t.type === 'ok' ? '✅' : t.type === 'err' ? '⚠️' : t.type === 'warn' ? '🔔' : 'ℹ️'}</span>
            <span>{t.msg}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------------- Modal ---------------- */
export function Modal({ open, title, onClose, children, footer, wide }: {
  open: boolean; title: React.ReactNode; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={wide ? { width: 'min(100%, 860px)' } : undefined} role="dialog" aria-modal="true">
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/* ---------------- 品级徽章 ---------------- */
export function GradeTag({ grade, size }: { grade: string; size?: 'sm' | 'md' }) {
  const g = GRADE_MAP[grade as GradeCode];
  if (!g) return <span className="badge badge-gray">{grade}</span>;
  return (
    <span className="badge" style={{ background: g.bg, color: g.color, fontSize: size === 'sm' ? 11.5 : 12.5 }}>
      <span className="dot" style={{ background: g.color }} />{g.name}
    </span>
  );
}

/* ---------------- 在线状态 / 队列数 ---------------- */
export function useOnline(): boolean {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

export function useQueueCount(): { count: number; errorCount: number } {
  const [state, setState] = useState({ count: 0, errorCount: 0 });
  useEffect(() => {
    const refresh = async () => {
      const items = await listQueue();
      setState({ count: items.length, errorCount: items.filter((i) => i.status === 'error').length });
    };
    refresh();
    const unsub = subscribeQueue(refresh);
    const t = setInterval(refresh, 4000);
    return () => { unsub(); clearInterval(t); };
  }, []);
  return state;
}

export function Loading({ text = '加载中…' }: { text?: string }) {
  return <div className="empty"><div className="big">🍃</div><div>{text}</div></div>;
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card card-pad" style={{ borderColor: '#f0c4c4', background: '#fff8f8' }}>
      <div style={{ color: 'var(--danger)', fontWeight: 700, marginBottom: 6 }}>加载失败</div>
      <div className="small muted" style={{ marginBottom: onRetry ? 10 : 0 }}>{message}</div>
      {onRetry && <button className="btn btn-sm btn-danger" onClick={onRetry}>重试</button>}
    </div>
  );
}

export function Empty({ icon = '🍃', text }: { icon?: string; text: string }) {
  return <div className="empty"><div className="big">{icon}</div><div>{text}</div></div>;
}
