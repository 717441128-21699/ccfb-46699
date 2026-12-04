import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, downloadCsv } from '../api';
import { useAuth } from '../auth-context';
import { useToast, Loading, ErrorBox, Modal } from '../components/ui';
import { GRADES, fmtJin, fmtMoney } from '../grading';

interface GradeRow { grade: string; gradeName: string; color: string; price: number; baskets: number; jin: number; amount: number }
interface BatchGroup { id: number; batchNo: string; zone: 'high' | 'low'; productName: string; status: string; sealedAt: string | null; baskets: number; jin: number; amount: number; grades: GradeRow[] }
interface GardenGroup { zone: string; gardenId: number | null; gardenName: string; baskets: number; jin: number; amount: number }
interface PickerRow { pickerId: number; badgeNo: string; name: string; zone: string; gardenName?: string | null; baskets: number; grades: Record<string, number>; jin: number; amount: number }
interface Settlement {
  date: string; prices: Record<string, number>;
  totals: { baskets: number; totalJin: number; totalAmount: number; pickerCount: number; dupPending: number; dupPendingJin: number; dupPendingAmount: number; rejectedBaskets: number; rejectedJin: number; pendingAppeals: number };
  gradeTotals: GradeRow[]; batchGroups: BatchGroup[]; gardenGroups: GardenGroup[]; pickers: PickerRow[];
}
interface DateItem { date: string; totalJin: number; totalAmount: number; baskets: number; dupPending: number; sealedBatches: number; batchTotal: number }

export default function SettlementPage() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const isAdmin = user?.role === 'admin';

  const [dates, setDates] = useState<DateItem[]>([]);
  const [date, setDate] = useState('');
  const [data, setData] = useState<Settlement | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmReason, setConfirmReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [exporting, setExporting] = useState(false);

  const loadDates = useCallback(async () => {
    const r = await api.get<{ items: DateItem[]; businessDate: string }>('/api/settlement/dates');
    setDates(r.items);
    setDate((d) => d || r.businessDate || r.items[0]?.date || '');
  }, []);

  const load = useCallback(async (d: string) => {
    if (!d) return;
    setLoading(true); setErr('');
    try { setData(await api.get<Settlement>(`/api/settlement?date=${d}`)); }
    catch (e: any) { setErr(e.message); } finally { setLoading(false); }
  }, []);

  useEffect(() => { void loadDates(); }, [loadDates]);
  useEffect(() => { if (date) void load(date); }, [date, load]);
  useEffect(() => {
    const on = () => { void loadDates(); if (date) void load(date); };
    window.addEventListener('tea-data-changed', on);
    return () => window.removeEventListener('tea-data-changed', on);
  }, [date, load, loadDates]);

  const filteredPickers = useMemo(() => {
    if (!data) return [];
    const kw = q.trim().toUpperCase();
    const rows = kw ? data.pickers.filter((p) => p.name.includes(q.trim()) || p.badgeNo.toUpperCase().includes(kw)) : data.pickers;
    return showAll || kw ? rows : rows.slice(0, 80);
  }, [data, q, showAll]);

  const doExport = async () => {
    setExporting(true);
    try { await downloadCsv(`/api/settlement/export.csv?date=${date}`, `工钱结算_${date}.csv`); toast('CSV 已导出，可用 Excel 打开', 'ok'); }
    catch (e: any) { toast(e.message || '导出失败', 'err'); } finally { setExporting(false); }
  };

  const doConfirm = async () => {
    setConfirming(true);
    try {
      const r = await api.post<{ ok: boolean; sealedBatches: number }>('/api/settlement/confirm', { date, reason: confirmReason || '当日收青、品级、工价、申诉核对完成，确认结算并封批' });
      toast(`已确认 ${date} 结算，封批 ${r.sealedBatches} 个批次，痕迹已留存`, 'ok');
      setConfirmOpen(false); setConfirmReason('');
      await loadDates(); void load(date);
      window.dispatchEvent(new Event('tea-data-changed'));
    } catch (e: any) { toast(e.message, 'err'); } finally { setConfirming(false); }
  };

  if (loading && !data) return <div className="page"><Loading text="正在汇总当日结算…" /></div>;
  if (err && !data) return <div className="page"><ErrorBox message={err} onRetry={() => void load(date)} /></div>;
  const t = data?.totals;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>📊 结算汇总</h1>
          <div className="desc">每天各品级鲜叶总重按制茶批次归集，同茶园高山/低山分开记录；工钱按当天品级工价核算</div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn" disabled={exporting} onClick={() => void doExport()}>⬇️ 导出当日工资 CSV</button>
          {isAdmin && <button className="btn btn-primary" onClick={() => setConfirmOpen(true)}>✓ 确认当日结算 / 封批</button>}
        </div>
      </div>

      {/* 日期条 */}
      <div className="card card-pad" style={{ marginBottom: 16 }}>
        <div className="date-strip" style={{ margin: 0 }}>
          {dates.map((d) => (
            <button key={d.date} className={`dchip ${date === d.date ? 'active' : ''}`}
              style={{ border: '1.5px solid var(--line)', background: date === d.date ? 'var(--brand)' : '#fff', color: date === d.date ? '#fff' : 'var(--ink)' }}
              onClick={() => setDate(d.date)}>
              <div className="dd">{d.date.slice(5).replace('-', '/')}</div>
              <div className="dw">{fmtMoney(d.totalAmount).replace('.00', '')}元{d.dupPending ? ` · 疑${d.dupPending}` : ''}</div>
            </button>
          ))}
          <input type="date" className="input" style={{ width: 150, flex: 'none', padding: '8px 10px' }} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </div>
      </div>

      {t && (
        <div className="stat-grid" style={{ marginBottom: 16 }}>
          <div className="stat accent"><div className="label">当日工钱总额</div><div className="value">¥{fmtMoney(t.totalAmount)}</div></div>
          <div className="stat"><div className="label">计酬鲜叶</div><div className="value">{fmtJin(t.totalJin)}<span className="unit">斤</span></div></div>
          <div className="stat"><div className="label">有效筐数</div><div className="value">{t.baskets}<span className="unit">筐</span></div></div>
          <div className="stat"><div className="label">采茶工人数</div><div className="value">{t.pickerCount}<span className="unit">人</span></div></div>
          <div className="stat warn"><div className="label">⚠️ 疑似重复待核对</div><div className="value">{t.dupPending}<span className="unit">条 / {fmtJin(t.dupPendingJin)}斤</span></div></div>
          <div className="stat danger"><div className="label">🚫 整筐退回</div><div className="value">{t.rejectedBaskets}<span className="unit">筐 / {fmtJin(t.rejectedJin)}斤</span></div></div>
        </div>
      )}

      {(t?.dupPending || t?.pendingAppeals) ? (
        <div className="card card-pad" style={{ marginBottom: 16, borderColor: '#f0d9a8', background: '#fffdf6', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 22 }}>🔔</span>
          <div style={{ flex: 1, minWidth: 220 }}>
            <b>有待处理事项：</b>
            {t?.dupPending ? ` ${t.dupPending} 条疑似重复称重未核对（暂未计酬，涉及 ${fmtJin(t.dupPendingJin)} 斤 / ¥${fmtMoney(t.dupPendingAmount)}）；` : ''}
            {t?.pendingAppeals ? ` 全厂 ${t.pendingAppeals} 条采茶工申诉待处理。` : ''}
          </div>
          <button className="btn btn-warn btn-sm" onClick={() => navigate('/review')}>去核对处理 →</button>
        </div>
      ) : null}

      <div className="collect-grid" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.15fr)' }}>
        <div className="collect-col">
          {/* 品级合计 */}
          <section className="card card-pad" style={{ marginBottom: 16 }}>
            <div className="card-title"><span className="icon">🌿</span>各品级总重与工钱（按当天工价）</div>
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th>品级</th><th className="num">工价(元/斤)</th><th className="num">筐数</th><th className="num">总重(斤)</th><th className="num">工钱(元)</th></tr></thead>
                <tbody>
                  {data?.gradeTotals.map((g) => (
                    <tr key={g.grade}>
                      <td><span className="badge" style={{ background: g.color + '1a', color: g.color }}><span className="dot" style={{ background: g.color }} />{g.gradeName}</span></td>
                      <td className="num">{g.price}</td>
                      <td className="num">{g.baskets}</td>
                      <td className="num"><b>{fmtJin(g.jin)}</b></td>
                      <td className="num" style={{ color: 'var(--brand)', fontWeight: 800 }}>{fmtMoney(g.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 茶园 × 片区 */}
          <section className="card card-pad">
            <div className="card-title"><span className="icon">⛰️</span>茶园 · 高山/低山分开记</div>
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th>片区</th><th>茶园</th><th className="num">筐数</th><th className="num">斤数</th><th className="num">工钱(元)</th></tr></thead>
                <tbody>
                  {data?.gardenGroups.map((g, i) => (
                    <tr key={i}>
                      <td><span className={`badge ${g.zone === 'high' ? 'badge-blue' : 'badge-green'}`}>{g.zone === 'high' ? '高山' : '低山'}</span></td>
                      <td>{g.gardenName}</td>
                      <td className="num">{g.baskets}</td>
                      <td className="num"><b>{fmtJin(g.jin)}</b></td>
                      <td className="num">{fmtMoney(g.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <div className="collect-col">
          {/* 批次 */}
          <section className="card card-pad">
            <div className="card-title"><span className="icon">🏭</span>当日制茶批次（按片区）</div>
            {data?.batchGroups.map((b) => (
              <div className="batch-card" key={b.id} style={{ marginBottom: 12 }}>
                <div className="batch-head">
                  <span className="bn">{b.batchNo}</span>
                  <span className={`badge ${b.zone === 'high' ? 'badge-blue' : 'badge-green'}`}>{b.zone === 'high' ? '高山片区' : '低山片区'}</span>
                  <span className="bmeta">{b.productName}</span>
                  <span style={{ marginLeft: 'auto' }}>
                    {b.status === 'sealed' ? <span className="badge badge-gray">🔒 已封批 {b.sealedAt?.slice(11, 16)}</span> : <span className="badge badge-yellow">● 收青中</span>}
                  </span>
                </div>
                <div className="table-wrap">
                  <table className="tbl" style={{ minWidth: 420 }}>
                    <thead><tr><th>品级</th><th className="num">斤数</th><th className="num">工钱</th></tr></thead>
                    <tbody>
                      {b.grades.map((g) => (
                        <tr key={g.grade}>
                          <td><span className="badge" style={{ background: g.color + '1a', color: g.color }}>{g.gradeName}</span></td>
                          <td className="num">{fmtJin(g.jin)}</td>
                          <td className="num">{fmtMoney(g.amount)}</td>
                        </tr>
                      ))}
                      <tr style={{ fontWeight: 800, background: 'var(--surface-2)' }}>
                        <td>合计</td><td className="num">{fmtJin(b.jin)} 斤</td><td className="num" style={{ color: 'var(--brand)' }}>{fmtMoney(b.amount)} 元</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </section>
        </div>
      </div>

      {/* 采茶工工资表 */}
      <section className="card card-pad" style={{ marginTop: 16 }}>
        <div className="card-title"><span className="icon">👥</span>采茶工当日工资表
          <span className="spacer" />
          <input className="input" style={{ width: 200 }} placeholder="搜姓名 / 工牌号" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="table-wrap">
          <table className="tbl">
            <thead><tr>
              <th>工牌号</th><th>姓名</th><th>茶园/片区</th>
              {GRADES.map((g) => <th className="num" key={g.code}>{g.name}斤</th>)}
              <th className="num">总斤数</th><th className="num">工钱(元)</th>
            </tr></thead>
            <tbody>
              {filteredPickers.map((p) => (
                <tr key={p.pickerId}>
                  <td className="mono">{p.badgeNo}</td>
                  <td style={{ fontWeight: 700 }}>{p.name}</td>
                  <td className="small">{p.gardenName || '—'} · {p.zone === 'high' ? '高山' : '低山'}</td>
                  {GRADES.map((g) => <td className="num" key={g.code}>{fmtJin(p.grades[g.code] || 0)}</td>)}
                  <td className="num"><b>{fmtJin(p.jin)}</b></td>
                  <td className="num" style={{ color: 'var(--brand)', fontWeight: 800 }}>{fmtMoney(p.amount)}</td>
                </tr>
              ))}
              {filteredPickers.length === 0 && <tr><td colSpan={10}><EmptyInline text="没有匹配的采茶工" /></td></tr>}
            </tbody>
          </table>
        </div>
        {!q && data && data.pickers.length > 80 && !showAll && (
          <div style={{ textAlign: 'center', marginTop: 12 }}>
            <button className="btn" onClick={() => setShowAll(true)}>显示全部 {data.pickers.length} 人</button>
          </div>
        )}
      </section>

      <Modal open={confirmOpen} title="确认当日结算并封批" onClose={() => setConfirmOpen(false)}
        footer={<>
          <button className="btn" onClick={() => setConfirmOpen(false)}>取消</button>
          <button className="btn btn-primary" disabled={confirming} onClick={() => void doConfirm()}>{confirming ? '处理中…' : '确认结算并封批'}</button>
        </>}>
        <p style={{ marginBottom: 12 }}>将对 <b>{date}</b> 的 {t?.baskets} 筐、{fmtJin(t?.totalJin)} 斤鲜叶、{t?.pickerCount} 名采茶工完成结算：</p>
        <div className="stat-grid" style={{ gridTemplateColumns: '1fr 1fr', marginBottom: 12 }}>
          <div className="stat"><div className="label">工钱总额</div><div className="value" style={{ fontSize: 20 }}>¥{fmtMoney(t?.totalAmount)}</div></div>
          <div className="stat"><div className="label">退回 / 待核对</div><div className="value" style={{ fontSize: 20 }}>{t?.rejectedBaskets} / {t?.dupPending}</div></div>
        </div>
        {(t?.dupPending || t?.pendingAppeals) && <p className="small" style={{ color: 'var(--warn)', marginBottom: 10 }}>⚠️ 仍有未处理的重复核对/申诉，这些条目暂未计酬；确认后可继续在核对页处理并重新结算。</p>}
        <div className="field" style={{ marginBottom: 0 }}>
          <label>结算备注（写入审计痕迹）</label>
          <textarea className="textarea" value={confirmReason} onChange={(e) => setConfirmReason(e.target.value)} placeholder="如：当日收青汇总核对无误，封批入库制茶" />
        </div>
      </Modal>
    </div>
  );
}

function EmptyInline({ text }: { text: string }) {
  return <div className="empty" style={{ padding: 24 }}><div>{text}</div></div>;
}
