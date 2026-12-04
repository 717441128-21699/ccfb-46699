import { Fragment, useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { Loading, Empty } from '../components/ui';

interface Audit {
  id: number; action: string; entity_type: string; entity_id?: string | null;
  actor_name?: string | null; actor_role?: string | null; work_date?: string | null;
  before: any; after: any; reason?: string | null; created_at: string;
}

const ACTIONS = [
  { value: '', label: '全部动作' },
  { value: 'record_correct', label: '记录更正（改重/改级）' },
  { value: 'duplicate_resolve', label: '重复筐核对' },
  { value: 'appeal_handle', label: '申诉处理' },
  { value: 'price_update', label: '工价调整' },
  { value: 'settings_update', label: '判级设置' },
  { value: 'settlement_confirm', label: '结算封批' },
  { value: 'price_auto_init', label: '新日期工价初始化' },
];
const ACTION_COLOR: Record<string, string> = {
  record_correct: 'badge-blue', duplicate_resolve: 'badge-yellow', appeal_handle: 'badge-green',
  price_update: 'badge-orange', settings_update: 'badge-gray', settlement_confirm: 'badge-green',
  price_auto_init: 'badge-gray', system_seed: 'badge-gray',
};
const ACTION_LABEL: Record<string, string> = Object.fromEntries(ACTIONS.map((a) => [a.value, a.label]).filter(([k]) => k));

export default function AuditPage() {
  const [items, setItems] = useState<Audit[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<number | null>(null);
  const pageSize = 40;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.get<{ items: Audit[]; total: number }>(`/api/audit?page=${page}&pageSize=${pageSize}${action ? `&action=${action}` : ''}`);
      setItems(r.items); setTotal(r.total);
    } finally { setLoading(false); }
  }, [page, action]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const on = () => { setPage(1); void load(); };
    window.addEventListener('tea-data-changed', on);
    return () => window.removeEventListener('tea-data-changed', on);
  }, [load]);

  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>🧾 改账痕迹</h1>
          <div className="desc">所有改重量、改品级、重复核对、申诉处理、工价调整、结算封批均只追加记录，不可删除；点开行查看前后值</div>
        </div>
        <select className="select" style={{ width: 240 }} value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
          {ACTIONS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
        </select>
      </div>

      <div className="card card-pad">
        {loading ? <Loading /> : items.length === 0 ? <Empty icon="🧾" text="暂无审计记录" /> : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th style={{ width: 150 }}>时间</th><th>动作</th><th>对象</th><th>操作人</th><th>日期</th><th>原因 / 说明</th><th></th></tr></thead>
              <tbody>
                {items.map((a) => (
                  <Fragment key={a.id}>
                    <tr style={{ cursor: 'pointer' }} onClick={() => setExpanded(expanded === a.id ? null : a.id)}>
                      <td className="small mono">{a.created_at}</td>
                      <td><span className={`badge ${ACTION_COLOR[a.action] || 'badge-gray'}`}>{ACTION_LABEL[a.action] || a.action}</span></td>
                      <td className="small mono">{a.entity_type}{a.entity_id ? ` #${a.entity_id}` : ''}</td>
                      <td className="small">{a.actor_name || '系统'}{a.actor_role ? <span className="muted">（{roleLabel(a.actor_role)}）</span> : ''}</td>
                      <td className="small">{a.work_date || '—'}</td>
                      <td className="small" style={{ maxWidth: 320 }}>{a.reason || '—'}</td>
                      <td className="small muted">{expanded === a.id ? '收起' : '前后值'}</td>
                    </tr>
                    {expanded === a.id && (
                      <tr>
                        <td colSpan={7} style={{ background: 'var(--surface-2)' }}>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                            <div><div className="small muted" style={{ fontWeight: 700, marginBottom: 4 }}>修改前</div><pre className="audit-json" style={{ margin: 0 }}>{JSON.stringify(a.before, null, 2) ?? 'null'}</pre></div>
                            <div><div className="small muted" style={{ fontWeight: 700, marginBottom: 4 }}>修改后</div><pre className="audit-json" style={{ margin: 0 }}>{JSON.stringify(a.after, null, 2) ?? 'null'}</pre></div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 14, flexWrap: 'wrap', gap: 10 }}>
          <span className="small muted">共 {total} 条痕迹</span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button className="btn btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>上一页</button>
            <span className="small num">{page} / {pages}</span>
            <button className="btn btn-sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>下一页</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function roleLabel(r: string) {
  return r === 'admin' ? '厂部' : r === 'clerk' ? '收青员' : r === 'picker' ? '采茶工' : r;
}
