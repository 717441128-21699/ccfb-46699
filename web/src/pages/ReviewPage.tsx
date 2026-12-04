import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useToast, Loading, Empty, Modal, GradeTag } from '../components/ui';
import { GRADES, GRADE_MAP, REJECT_REASONS, fmtJin, fmtTime } from '../grading';

interface AppealRec {
  id: number; workDate: string; createdAt?: string | null; basketNo?: string | null; weightJin: number; grade: string;
  gradeName: string; status: string; rejectReason?: string | null; rejectPhoto?: string | null; amount: number;
}
interface Appeal {
  id: number; appealNo: string; pickerBadge: string; pickerName: string; recordId: number | null;
  targetType: string; content: string; expectedValue?: string | null; photo?: string | null;
  status: string; reply?: string | null; handledByName?: string | null; createdAt: string; handledAt?: string | null;
  record: AppealRec | null;
}
interface Rec { id: number; pickerBadge: string; pickerName: string; createdAt: string; basketNo?: string | null; weightJin: number; grade: string; gradeName: string; dupOfId?: number | null; stationName?: string }

const TYPE_LABEL: Record<string, { label: string; cls: string }> = {
  weight: { label: '重量异议', cls: 'badge-blue' },
  grade: { label: '品级异议', cls: 'badge-orange' },
  reject: { label: '退回异议', cls: 'badge-red' },
  batch: { label: '重复/批次', cls: 'badge-yellow' },
  other: { label: '其他咨询', cls: 'badge-gray' },
};
const STATUS_LABEL: Record<string, { label: string; cls: string }> = {
  pending: { label: '待处理', cls: 'badge-yellow' },
  approved: { label: '已核准', cls: 'badge-green' },
  adjusted: { label: '已改账', cls: 'badge-blue' },
  rejected: { label: '已驳回', cls: 'badge-gray' },
};
const QUICK_REPLY = [
  '已调阅电子秤原始读数与平板提交记录核对，数据一致，维持原记录。',
  '已会同收青员现场重新抽把复核，按判级标准重新定级并补算工钱，改动已留痕。',
  '核对属实，已更正重量/品级，工钱按当天工价重新核算。',
  '复核现场照片与实物，符合整筐退回标准，维持退回决定，照片已存档。',
];

export default function ReviewPage() {
  const toast = useToast();
  const [tab, setTab] = useState<'appeals' | 'dups'>('appeals');
  const [filter, setFilter] = useState<'pending' | 'handled'>('pending');
  const [appeals, setAppeals] = useState<Appeal[]>([]);
  const [totalPending, setTotalPending] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Appeal | null>(null);
  const [reply, setReply] = useState('');
  const [newWeight, setNewWeight] = useState('');
  const [newGrade, setNewGrade] = useState('');
  const [restoreReject, setRestoreReject] = useState(false);
  const [handling, setHandling] = useState(false);

  const [dups, setDups] = useState<Rec[]>([]);
  const [dupLoading, setDupLoading] = useState(false);
  const [resolving, setResolving] = useState<number | null>(null);

  const loadAppeals = useCallback(async () => {
    setLoading(true);
    try {
      const status = filter === 'pending' ? 'pending' : 'all';
      const r = await api.get<{ items: Appeal[]; total: number; pendingTotal: number }>(`/api/appeals?status=${status}&pageSize=100`);
      setAppeals(r.items.filter((a) => filter === 'pending' ? a.status === 'pending' : a.status !== 'pending'));
      setTotalPending(r.pendingTotal);
    } catch (e: any) { toast(e.message, 'err'); } finally { setLoading(false); }
  }, [filter, toast]);

  const loadDups = useCallback(async () => {
    setDupLoading(true);
    try {
      const r = await api.get<{ items: Rec[] }>('/api/records?dup=pending&pageSize=100');
      setDups(r.items);
    } catch (e: any) { toast(e.message, 'err'); } finally { setDupLoading(false); }
  }, [toast]);

  useEffect(() => { void loadAppeals(); }, [loadAppeals]);
  useEffect(() => { if (tab === 'dups') void loadDups(); }, [tab, loadDups]);
  useEffect(() => {
    const on = () => { void loadAppeals(); if (tab === 'dups') void loadDups(); };
    window.addEventListener('tea-data-changed', on);
    return () => window.removeEventListener('tea-data-changed', on);
  }, [loadAppeals, loadDups, tab]);

  const openAppeal = (a: Appeal) => {
    setSelected(a);
    setReply(a.status === 'pending' ? '' : a.reply || '');
    setNewWeight(a.record ? String(a.record.weightJin) : '');
    setNewGrade(a.record?.grade || '');
    setRestoreReject(false);
  };

  const submitHandle = async (decision: 'approved' | 'rejected') => {
    if (!selected) return;
    if (!reply.trim()) { toast('请填写核对结论/回复说明（采茶工可见）', 'warn'); return; }
    const correction: any = {};
    if (selected.record && selected.status === 'pending') {
      const w = Number(newWeight);
      if (newWeight !== '' && Number.isFinite(w) && w > 0 && Math.abs(w - selected.record.weightJin) > 0.01) correction.weightJin = Math.round(w * 10) / 10;
      if (newGrade && newGrade !== selected.record.grade) correction.grade = newGrade;
      if (restoreReject && selected.record.status === 'rejected') correction.restoreReject = true;
    }
    setHandling(true);
    try {
      await api.post(`/api/appeals/${selected.id}/handle`, {
        decision, reply: reply.trim(),
        correction: Object.keys(correction).length ? correction : undefined,
      });
      toast(decision === 'rejected' ? '已驳回并回复采茶工' : Object.keys(correction).length ? '核对完成，已改账并回复，痕迹已留存' : '申诉已核准并回复', 'ok');
      setSelected(null);
      window.dispatchEvent(new Event('tea-data-changed'));
      window.dispatchEvent(new Event('tea-appeal-changed'));
      await loadAppeals();
    } catch (e: any) { toast(e.message, 'err'); } finally { setHandling(false); }
  };

  const resolveDup = async (r: Rec, resolution: 'keep' | 'exclude') => {
    setResolving(r.id);
    try {
      await api.post(`/api/records/${r.id}/resolve-dup`, {
        resolution,
        reason: resolution === 'exclude' ? '厂部核对：与原记录同筐号/同采茶工/重量接近，确认为同一筐重复称重，剔除' : '厂部核对：两次为不同筐鲜叶，读数不同，两条均保留',
      });
      toast(resolution === 'exclude' ? '重复条已剔除，工钱不再重复计算' : '已确认两条均有效', 'ok');
      window.dispatchEvent(new Event('tea-data-changed'));
      await loadDups();
    } catch (e: any) { toast(e.message, 'err'); } finally { setResolving(null); }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>📝 申诉与核对</h1>
          <div className="desc">采茶工对重量、品级、退回、重复筐的异议在这里核对处理；收青员与厂里改账的每一步都写入审计痕迹</div>
        </div>
        <div className="tabs">
          <button className={tab === 'appeals' ? 'active' : ''} onClick={() => setTab('appeals')}>申诉工单{totalPending ? `（${totalPending} 待处理）` : ''}</button>
          <button className={tab === 'dups' ? 'active' : ''} onClick={() => setTab('dups')}>重复筐核对</button>
        </div>
      </div>

      {tab === 'appeals' && (
        <>
          <div className="tabs" style={{ marginBottom: 14 }}>
            <button className={filter === 'pending' ? 'active' : ''} onClick={() => setFilter('pending')}>待处理</button>
            <button className={filter === 'handled' ? 'active' : ''} onClick={() => setFilter('handled')}>已处理</button>
          </div>
          {loading ? <Loading /> : appeals.length === 0 ? <div className="card"><Empty icon="🎉" text={filter === 'pending' ? '太棒了，没有待处理申诉' : '还没有已处理申诉'} /></div> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {appeals.map((a) => (
                <div key={a.id} className="card card-pad" style={{ cursor: 'pointer', padding: 14 }} onClick={() => openAppeal(a)}>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span className={`badge ${TYPE_LABEL[a.targetType]?.cls || 'badge-gray'}`}>{TYPE_LABEL[a.targetType]?.label || a.targetType}</span>
                    <span className={`badge ${STATUS_LABEL[a.status]?.cls}`}>{STATUS_LABEL[a.status]?.label || a.status}</span>
                    <b>{a.pickerName}</b><span className="badge badge-gray mono">{a.pickerBadge}</span>
                    <span className="small muted">{a.appealNo} · {fmtTime(a.createdAt)}</span>
                    <span style={{ marginLeft: 'auto' }} className="small">{a.status === 'pending' ? <span className="badge badge-yellow">点击处理 →</span> : <span className="muted">{a.handledByName} 处理</span>}</span>
                  </div>
                  <div style={{ marginTop: 8, fontSize: 14 }}>{a.content}</div>
                  {a.record && (
                    <div className="small muted" style={{ marginTop: 6 }}>
                      关联记录 #{a.record.id}：{a.record.workDate} 筐号 {a.record.basketNo || '—'} · {fmtJin(a.record.weightJin)} 斤 · {a.record.gradeName}
                      {a.record.status === 'rejected' && ` · 退回（${REJECT_REASONS.find((r) => r.code === a.record?.rejectReason)?.label || a.record.rejectReason || ''}）`}
                    </div>
                  )}
                  {a.status !== 'pending' && a.reply && (
                    <div className="appeal-card" style={{ marginTop: 10, marginBottom: 0, background: 'var(--surface-2)' }}>
                      <div className="ap-reply" style={{ marginTop: 0 }}>回复：{a.reply}</div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'dups' && (
        <div className="card card-pad">
          <div className="card-title"><span className="icon">🔁</span>系统标记的疑似同一筐重复称重
            <span className="spacer" /><button className="btn btn-sm" onClick={() => void loadDups()}>刷新</button>
          </div>
          <p className="small muted" style={{ marginBottom: 12 }}>判定规则：同采茶工、同日期、同收青点、重量差 ≤0.1 斤，且筐号相同或提交时间相差 25 分钟内。这些条目在核对前暂不计酬。</p>
          {dupLoading ? <Loading /> : dups.length === 0 ? <Empty icon="✅" text="没有待核对的重复筐" /> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {dups.map((r) => (
                <div key={r.id} className="rec-item flagged" style={{ marginBottom: 0 }}>
                  <div className="rec-grade" style={{ background: GRADE_MAP[r.grade as keyof typeof GRADE_MAP]?.color || '#666' }}>{r.gradeName}</div>
                  <div className="rec-body">
                    <div className="rec-line1"><span className="rec-picker">{r.pickerName}</span><span className="badge badge-gray">{r.pickerBadge}</span><span className="badge badge-yellow">疑似重复</span></div>
                    <div className="rec-meta">{fmtTime(r.createdAt)} · 筐号 {r.basketNo || '—'} · 关联原记录 #{r.dupOfId} · {r.stationName}</div>
                  </div>
                  <div className="rec-right">
                    <div className="rec-w num">{fmtJin(r.weightJin)} 斤</div>
                    <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                      <button className="btn btn-sm btn-danger" disabled={resolving === r.id} onClick={() => void resolveDup(r, 'exclude')}>剔除重复</button>
                      <button className="btn btn-sm btn-green" disabled={resolving === r.id} onClick={() => void resolveDup(r, 'keep')}>保留</button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 申诉处理弹窗 */}
      <Modal open={!!selected} wide title={selected ? `${TYPE_LABEL[selected.targetType]?.label || '申诉'} · ${selected.appealNo}` : ''} onClose={() => setSelected(null)}
        footer={selected?.status === 'pending' ? <>
          <button className="btn" onClick={() => setSelected(null)}>关闭</button>
          <button className="btn btn-danger" disabled={handling} onClick={() => void submitHandle('rejected')}>驳回申诉</button>
          <button className="btn btn-primary" disabled={handling} onClick={() => void submitHandle('approved')}>{handling ? '提交中…' : '提交核对结论'}</button>
        </> : <button className="btn btn-primary" onClick={() => setSelected(null)}>关闭</button>}>
        {selected && (
          <div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              <span className={`badge ${TYPE_LABEL[selected.targetType]?.cls}`}>{TYPE_LABEL[selected.targetType]?.label}</span>
              <span className={`badge ${STATUS_LABEL[selected.status]?.cls}`}>{STATUS_LABEL[selected.status]?.label}</span>
              <b>{selected.pickerName}</b><span className="badge badge-gray mono">{selected.pickerBadge}</span>
              <span className="small muted" style={{ alignSelf: 'center' }}>{selected.createdAt}</span>
            </div>
            <div className="card card-pad" style={{ background: 'var(--surface-2)', marginBottom: 12 }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>采茶工申诉内容</div>
              <div>{selected.content}</div>
              {selected.expectedValue && <div className="small" style={{ marginTop: 6, color: 'var(--brand)' }}>主张：{selected.expectedValue}</div>}
              {selected.photo && <a href={selected.photo} target="_blank" rel="noreferrer"><img src={selected.photo} alt="申诉照片" style={{ maxWidth: 220, maxHeight: 160, borderRadius: 10, marginTop: 8, border: '1px solid var(--line)' }} /></a>}
            </div>

            {selected.record && (
              <div className="card card-pad" style={{ marginBottom: 12 }}>
                <div style={{ fontWeight: 700, marginBottom: 8 }}>关联过秤记录 #{selected.record.id}</div>
                <div className="appeal-detail-grid">
                  <div className="small">日期时间：{selected.record.workDate} · {fmtTime(selected.record.createdAt || '')}</div>
                  <div className="small">筐号：{selected.record.basketNo || '—'}</div>
                  <div className="small">重量：<b className="num">{fmtJin(selected.record.weightJin)} 斤</b></div>
                  <div className="small">定级：<GradeTag grade={selected.record.grade} /></div>
                  <div className="small">状态：{selected.record.status === 'rejected' ? `已退回（${REJECT_REASONS.find((r) => r.code === selected.record?.rejectReason)?.label || selected.record.rejectReason || ''}）` : selected.record.status === 'excluded' ? '已剔除' : '正常计酬'}</div>
                  <div className="small">记账金额：¥{fmtMoney(selected.record.amount)}</div>
                </div>
                {selected.record.rejectPhoto && <a href={selected.record.rejectPhoto} target="_blank" rel="noreferrer"><img src={selected.record.rejectPhoto} alt="退回照片" style={{ width: 180, height: 120, objectFit: 'cover', borderRadius: 10, marginTop: 10, border: '1px solid var(--line)' }} /></a>}
              </div>
            )}

            {selected.status === 'pending' ? (
              <>
                {selected.record && (
                  <div className="card card-pad" style={{ marginBottom: 12, borderColor: '#bfe0c9' }}>
                    <div style={{ fontWeight: 700, marginBottom: 10 }}>核对改账（修改后自动重算工钱并写审计）</div>
                    <div className="appeal-detail-grid">
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label>更正重量（斤，留空不改）</label>
                        <input className="input" inputMode="decimal" value={newWeight} onChange={(e) => setNewWeight(e.target.value.replace(/[^\d.]/g, ''))} />
                      </div>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label>更正品级（不改请选原级）</label>
                        <select className="select" value={newGrade} onChange={(e) => setNewGrade(e.target.value)}>
                          {GRADES.map((g) => <option key={g.code} value={g.code}>{g.name}（{g.short}）</option>)}
                        </select>
                      </div>
                    </div>
                    {selected.record.status === 'rejected' && (
                      <label style={{ display: 'flex', gap: 9, alignItems: 'center', marginTop: 12, fontWeight: 700, color: 'var(--brand)' }}>
                        <input type="checkbox" checked={restoreReject} onChange={(e) => setRestoreReject(e.target.checked)} style={{ width: 18, height: 18, accentColor: 'var(--brand)' }} />
                        申诉成立：撤销整筐退回，按品级恢复计酬
                      </label>
                    )}
                  </div>
                )}
                <div className="field">
                  <label>核对结论 / 回复（采茶工手机端可见，必填）</label>
                  <textarea className="textarea" rows={3} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="说明核对过程与结论…" />
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {QUICK_REPLY.map((q) => <button key={q} type="button" className="chip" style={{ fontSize: 12.5, padding: '5px 11px' }} onClick={() => setReply(q)}>{q.slice(0, 18)}…</button>)}
                </div>
              </>
            ) : (
              <div className="appeal-card" style={{ marginBottom: 0 }}>
                <div className="small muted">处理人：{selected.handledByName || '厂部'} · {selected.handledAt || ''}</div>
                <div className="ap-reply" style={{ marginTop: 8 }}>{selected.reply}</div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function fmtMoney(n: number) { return n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
