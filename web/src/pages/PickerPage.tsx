import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth-context';
import { api, fileToDataUrl, compressImage } from '../api';
import { useToast, Modal } from '../components/ui';
import { GRADES, GRADE_MAP, REJECT_REASONS, fmtJin, fmtMoney, fmtTime, fmtDate } from '../grading';

interface Rec {
  id: number; workDate: string; createdAt: string; basketNo?: string | null;
  weightJin: number; grade: string; gradeName: string; gradeColor: string;
  pricePerJin: number; amount: number; currentPrice: number; currentAmount: number;
  status: string; dupFlag: boolean; dupResolution: string | null;
  rejectReason?: string | null; rejectDetail?: string | null; rejectPhoto?: string | null;
  sample?: { c1: number; c2: number; c3: number; total: number; ratioC1: number | null };
  corrected?: boolean; payable: boolean;
}
interface DayGrade { jin: number; amount: number; baskets: number; price: number }
interface Day { date: string; grades: Record<string, DayGrade>; totalJin: number; totalAmount: number; baskets: number; rejected: number; rejectJin: number; pendingJin: number; pendingAmount: number }
interface Overview {
  profile: { id: number; badgeNo: string; name: string; phone?: string; village?: string; gardenName?: string; zone: string };
  totals: { totalJin: number; totalAmount: number; basketCount: number; rejectedCount: number; rejectJin: number; pendingJin: number; pendingAmount: number; appealTotal: number; appealPending: number };
  daily: Day[]; records: Rec[];
}
interface MyAppeal {
  id: number; appealNo: string; targetType: string; content: string; expectedValue?: string | null;
  photo?: string | null; status: string; reply?: string | null; handledByName?: string | null; createdAt: string;
  record?: { id: number; workDate: string; basketNo?: string | null; weightJin: number; gradeName: string; status: string; rejectReason?: string | null } | null;
}

type View = 'account' | 'rejects' | 'appeals';

const APPEAL_TYPES = [
  { code: 'weight', label: '重量对不上' },
  { code: 'grade', label: '品级判低了' },
  { code: 'reject', label: '对退回有异议' },
  { code: 'batch', label: '疑似重复称重' },
  { code: 'other', label: '其他问题' },
];
const APPEAL_STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: '待厂里处理', cls: 'badge-yellow' },
  approved: { label: '已核准', cls: 'badge-green' },
  adjusted: { label: '已改账', cls: 'badge-blue' },
  rejected: { label: '已回复', cls: 'badge-gray' },
};

export default function PickerPage() {
  const { user, login, logout } = useAuth();
  if (!user) return <PickerLogin onLogin={login} />;
  if (user.role !== 'picker') {
    return (
      <div className="login-wrap">
        <div className="card card-pad" style={{ maxWidth: 420, textAlign: 'center' }}>
          <div style={{ fontSize: 44 }}>📱</div>
          <h2 style={{ margin: '10px 0 6px' }}>采茶工查账端</h2>
          <p className="muted small" style={{ marginBottom: 18 }}>当前登录账号「{user.name}」是{user.role === 'admin' ? '厂部管理员' : '收青员'}。请退出后用采茶工工牌号（如 CG-0001，密码 123456）登录查看自己的账目。</p>
          <button className="btn btn-primary btn-block" onClick={logout}>退出当前账号</button>
        </div>
      </div>
    );
  }
  return <PickerDashboard key={user.id} />;
}

/* ---------------- 采茶工登录 ---------------- */
function PickerLogin({ onLogin }: { onLogin: (u: string, p: string) => Promise<any> }) {
  const toast = useToast();
  const [badge, setBadge] = useState('');
  const [pw, setPw] = useState('123456');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (b?: string, p?: string) => {
    const u = (b || badge).trim(); const password = p || pw;
    if (!u || !password) { setErr('请输入工牌号和密码'); return; }
    setLoading(true); setErr('');
    try { await onLogin(u, password); toast('登录成功', 'ok'); }
    catch (e: any) { setErr(e.message || '登录失败'); } finally { setLoading(false); }
  };
  return (
    <div className="login-wrap">
      <div className="phone-shell" style={{ boxShadow: 'var(--shadow-lg)', borderRadius: 22, overflow: 'hidden', minHeight: 'auto', width: 'min(100%, 420px)' }}>
        <div className="phone-hero" style={{ paddingBottom: 26 }}>
          <div className="ph-top">
            <span className="avatar">🍃</span>
            <div>
              <div className="ph-name">采茶工查账</div>
              <div className="ph-meta">云雾岭茶厂 · 春茶季</div>
            </div>
          </div>
        </div>
        <div className="card card-pad" style={{ margin: '-20px 14px 18px', position: 'relative' }}>
          <h2 style={{ fontSize: 19, marginBottom: 4 }}>工牌登录</h2>
          <p className="muted small" style={{ marginBottom: 14 }}>用工牌号登录，查看每一筐记录、每天斤数工钱与退回照片</p>
          {err && <div className="login-error">⚠️ {err}</div>}
          <div className="field"><label>工牌号</label>
            <input className="input input-lg" style={{ fontSize: 18 }} placeholder="如 CG-0001" value={badge} onChange={(e) => setBadge(e.target.value.toUpperCase())} onKeyDown={(e) => e.key === 'Enter' && void submit()} />
          </div>
          <div className="field"><label>密码</label>
            <input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void submit()} />
          </div>
          <button className="btn btn-primary btn-lg btn-block" disabled={loading} onClick={() => void submit()}>{loading ? '登录中…' : '查看我的账目'}</button>
          <button className="btn btn-ghost btn-block btn-sm" style={{ marginTop: 8 }} onClick={() => void submit('CG-0001', '123456')}>使用演示工牌 CG-0001 一键体验</button>
          <p className="small muted" style={{ marginTop: 12 }}>演示数据包含 268 名采茶工；正式使用时密码由厂部发放。</p>
        </div>
      </div>
    </div>
  );
}

/* ---------------- 查账主界面 ---------------- */
function PickerDashboard() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const [ov, setOv] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [view, setView] = useState<View>('account');
  const [date, setDate] = useState('');
  const [ appeals, setAppeals] = useState<MyAppeal[]>([]);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [appealModal, setAppealModal] = useState<{ open: boolean; rec: Rec | null; type: string; content: string; expected: string; photo: string | null }>({ open: false, rec: null, type: 'weight', content: '', expected: '', photo: null });
  const [submitting, setSubmitting] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try {
      const o = await api.get<Overview>('/api/picker/overview');
      setOv(o);
      setDate((d) => d || o.daily[0]?.date || '');
      const a = await api.get<{ items: MyAppeal[] }>('/api/appeals/mine');
      setAppeals(a.items);
    } catch (e: any) { setErr(e.message); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const day = useMemo(() => ov?.daily.find((d) => d.date === date) ?? null, [ov, date]);
  const dayRecs = useMemo(
    () => ov?.records.filter((r) => r.workDate === date).slice().reverse() ?? [],
    [ov, date],
  );
  const rejectRecs = useMemo(() => ov?.records.filter((r) => r.status === 'rejected') ?? [], [ov]);
  const maxGradeJin = useMemo(() => Math.max(1, ...GRADES.map((g) => day?.grades[g.code]?.jin || 0)), [day]);

  const openAppeal = (rec: Rec | null, type?: string) => {
    const t = type || (rec?.status === 'rejected' ? 'reject' : 'weight');
    const preset = rec
      ? t === 'reject'
        ? `对 ${rec.workDate} 筐号 ${rec.basketNo || ''} 的退回有异议：${rec.rejectDetail || '认为鲜叶没有达到整筐退回标准'}，请厂里复核。`
        : t === 'grade'
          ? `${rec.workDate} 筐号 ${rec.basketNo || ''}（${rec.gradeName}，${fmtJin(rec.weightJin)}斤）我认为品级定低了，请重新抽把判级。`
          : `${rec.workDate} 筐号 ${rec.basketNo || ''} 记录重量 ${fmtJin(rec.weightJin)} 斤，与我自己复称的数量对不上，请核对秤和记录。`
      : '';
    setAppealModal({ open: true, rec, type: t, content: preset, expected: '', photo: null });
  };

  const pickAppealPhoto = async (f: File | undefined) => {
    if (!f) return;
    try {
      const data = await compressImage(await fileToDataUrl(f), 1000, 0.7);
      setAppealModal((m) => ({ ...m, photo: data }));
    } catch { toast('照片读取失败', 'err'); }
  };

  const submitAppeal = async () => {
    if (appealModal.content.trim().length < 5) { toast('请填写至少 5 个字的申诉说明', 'warn'); return; }
    setSubmitting(true);
    try {
      await api.post('/api/appeals', {
        targetType: appealModal.type,
        recordId: appealModal.rec?.id || null,
        content: appealModal.content.trim(),
        expectedValue: appealModal.expected || undefined,
        photoData: appealModal.photo || undefined,
      });
      toast('申诉已提交，收青员和厂里核对后会在这里回复', 'ok');
      setAppealModal((m) => ({ ...m, open: false }));
      const a = await api.get<{ items: MyAppeal[] }>('/api/appeals/mine');
      setAppeals(a.items);
      void load();
    } catch (e: any) { toast(e.message, 'err'); } finally { setSubmitting(false); }
  };

  if (loading) return <div className="phone-shell"><div className="empty" style={{ paddingTop: 120 }}><div className="big">🍃</div><div>正在加载你的账目…</div></div></div>;
  if (err || !ov) return <div className="phone-shell"><div className="card card-pad" style={{ margin: 20 }}>加载失败：{err}<button className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={() => void load()}>重试</button></div></div>;

  return (
    <div className="phone-shell">
      <div className="phone-hero">
        <div className="ph-top">
          <span className="avatar">{ov.profile.name.slice(0, 1)}</span>
          <div>
            <div className="ph-name">{ov.profile.name} <span style={{ fontSize: 12, opacity: .85 }}>{ov.profile.badgeNo}</span></div>
            <div className="ph-meta">{ov.profile.gardenName || '茶园'} · {ov.profile.zone === 'high' ? '高山片区' : '低山片区'}{ov.profile.village ? ` · ${ov.profile.village}` : ''}</div>
          </div>
          <button className="phone-logout" onClick={logout}>退出</button>
        </div>
      </div>

      <div className="phone-stats">
        <div className="phone-stat hl">
          <div><div className="l">💰 本季累计工钱（按当日工价）</div><div className="v num">¥{fmtMoney(ov.totals.totalAmount)}</div></div>
          <div style={{ textAlign: 'right' }}>
            <div className="l">累计鲜叶</div>
            <div style={{ fontSize: 20, fontWeight: 800 }} className="num">{fmtJin(ov.totals.totalJin)}<span style={{ fontSize: 12 }}> 斤</span></div>
          </div>
        </div>
        <div className="phone-stat"><div className="l">有效筐数</div><div className="v num">{ov.totals.basketCount}<span style={{ fontSize: 12 }}> 筐</span></div></div>
        <div className="phone-stat"><div className="l">整筐退回</div><div className="v num" style={{ color: ov.totals.rejectedCount ? 'var(--danger)' : undefined }}>{ov.totals.rejectedCount}<span style={{ fontSize: 12 }}> 筐</span></div></div>
        {ov.totals.appealPending > 0 && (
          <div className="phone-stat" style={{ gridColumn: '1 / -1', background: '#fffdf6', borderColor: '#f0d9a8' }}>
            <div className="l">📝 我的申诉</div>
            <div style={{ fontWeight: 700, marginTop: 2 }}>{ov.totals.appealPending} 条待厂里处理 · 共 {ov.totals.appealTotal} 条</div>
          </div>
        )}
        {ov.totals.pendingJin > 0 && (
          <div className="phone-stat" style={{ gridColumn: '1 / -1', background: '#fffdf6', borderColor: '#f0d9a8' }}>
            <div className="l">🔁 疑似重复待核对（暂未计酬）</div>
            <div style={{ fontWeight: 700, marginTop: 2 }}>{fmtJin(ov.totals.pendingJin)} 斤 · 约 ¥{fmtMoney(ov.totals.pendingAmount)}，核对后多退少补</div>
          </div>
        )}
      </div>

      {view === 'account' && (
        <>
          <div className="phone-section">
            <h3>📅 选择日期</h3>
            <div className="date-strip">
              {ov.daily.map((d) => (
                <button key={d.date} className={`dchip ${date === d.date ? 'active' : ''}`} onClick={() => setDate(d.date)}>
                  <div className="dd">{d.date.slice(5).replace('-', '/')}</div>
                  <div className="dw num">{fmtJin(d.totalJin)}斤</div>
                </button>
              ))}
            </div>
          </div>

          <div className="phone-section">
            <h3>🌿 {fmtDate(date)} 各级斤数与工钱</h3>
            <div className="card card-pad" style={{ padding: '6px 16px' }}>
              {day ? GRADES.map((g) => {
                const gd = day.grades[g.code];
                if (!gd || gd.jin <= 0) return null;
                return (
                  <div className="grade-row" key={g.code}>
                    <span className="dot" style={{ background: g.color, width: 10, height: 10 }} />
                    <div className="gname" style={{ color: g.color }}>{g.name}<span className="small muted" style={{ fontWeight: 500 }}>{gd.price}元/斤</span></div>
                    <div className="gbar"><i style={{ width: `${(gd.jin / maxGradeJin * 100).toFixed(1)}%`, background: g.color }} /></div>
                    <div className="gval"><div className="j num">{fmtJin(gd.jin)}斤</div><div className="a num">¥{fmtMoney(gd.amount)}</div></div>
                  </div>
                );
              }) : <div className="empty" style={{ padding: 20 }}>当天没有记录</div>}
              {day && (
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0 4px', borderTop: '1.5px solid var(--line)', marginTop: 4 }}>
                  <b>当天合计（{day.baskets} 筐）</b>
                  <b style={{ color: 'var(--brand)' }} className="num">{fmtJin(day.totalJin)} 斤 · ¥{fmtMoney(day.totalAmount)}</b>
                </div>
              )}
              {day?.rejected ? <div className="small" style={{ color: 'var(--danger)', marginTop: 6 }}>当天另有 {day.rejected} 筐被退回（{fmtJin(day.rejectJin)} 斤，不计工钱），见「退回」页</div> : null}
              {day?.pendingJin ? <div className="small" style={{ color: 'var(--warn)', marginTop: 6 }}>另有 {fmtJin(day.pendingJin)} 斤疑似重复待核对，暂未计入</div> : null}
            </div>
          </div>

          <div className="phone-section">
            <h3>🧺 当天每一筐记录</h3>
            {dayRecs.length === 0 ? <div className="card"><div className="empty">当天没有筐记录</div></div> : dayRecs.map((r) => <BasketCard key={r.id} r={r} onAppeal={() => openAppeal(r)} onPhoto={setLightbox} />)}
          </div>
        </>
      )}

      {view === 'rejects' && (
        <div className="phone-section">
          <h3>🚫 被退回的筐（原因 + 照片）</h3>
          {rejectRecs.length === 0 ? <div className="card"><div className="empty"><div className="big">🎉</div>本季没有退回记录</div></div> :
            rejectRecs.map((r) => (
              <div className="basket-card rejected" key={r.id}>
                <div className="bc-top">
                  <span className="badge badge-red">{REJECT_REASONS.find((x) => x.code === r.rejectReason)?.label || '整筐退回'}</span>
                  <span className="bc-time">{fmtTime(r.createdAt)}</span>
                  <span className="bc-weight num">{fmtJin(r.weightJin)}斤</span>
                </div>
                <div className="bc-meta">{r.workDate} · 筐号 {r.basketNo || '—'} · {r.gradeName}</div>
                {r.rejectDetail && <div style={{ fontSize: 13, marginTop: 6, color: 'var(--ink-2)' }}>{r.rejectDetail}</div>}
                {r.rejectPhoto && <img className="reject-photo" src={r.rejectPhoto} alt="退回照片" onClick={() => setLightbox(r.rejectPhoto!)} />}
                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  <button className="btn btn-sm btn-danger" onClick={() => openAppeal(r, 'reject')}>对退回有异议，申诉</button>
                  {r.rejectPhoto && <button className="btn btn-sm" onClick={() => setLightbox(r.rejectPhoto!)}>放大照片</button>}
                </div>
              </div>
            ))}
        </div>
      )}

      {view === 'appeals' && (
        <div className="phone-section">
          <h3>📝 我的申诉</h3>
          <button className="btn btn-primary btn-block" style={{ marginBottom: 12 }} onClick={() => openAppeal(null, 'other')}>＋ 发起新申诉</button>
          {appeals.length === 0 ? <div className="card"><div className="empty"><div className="big">📝</div>还没有申诉记录</div></div> : appeals.map((a) => (
            <div className="appeal-card" key={a.id}>
              <div className="ap-top">
                <span className="badge badge-blue">{APPEAL_TYPES.find((t) => t.code === a.targetType)?.label || a.targetType}</span>
                <span className={`badge ${APPEAL_STATUS[a.status]?.cls}`}>{APPEAL_STATUS[a.status]?.label}</span>
                <span className="ap-no" style={{ marginLeft: 'auto' }}>{a.appealNo}</span>
              </div>
              <div className="ap-content">{a.content}</div>
              {a.record && <div className="small muted" style={{ marginTop: 5 }}>关联：{a.record.workDate} 筐号 {a.record.basketNo || '—'} · {fmtJin(a.record.weightJin)}斤 · {a.record.gradeName}</div>}
              {a.photo && <img src={a.photo} alt="申诉照片" style={{ width: 110, height: 80, objectFit: 'cover', borderRadius: 8, marginTop: 8 }} onClick={() => setLightbox(a.photo!)} />}
              {a.reply ? (
                <div className="ap-reply"><b>厂里回复{ a.handledByName ? `（${a.handledByName}）` : '' }：</b>{a.reply}</div>
              ) : <div className="small muted" style={{ marginTop: 8 }}>⏳ 等待收青员/厂里核对处理</div>}
            </div>
          ))}
        </div>
      )}

      <div style={{ height: 14 }} />
      <nav className="phone-tabbar">
        <button className={view === 'account' ? 'active' : ''} onClick={() => setView('account')}><span className="ti">📊</span>我的账目</button>
        <button className={view === 'rejects' ? 'active' : ''} onClick={() => setView('rejects')}><span className="ti">🚫</span>退回记录</button>
        <button className={view === 'appeals' ? 'active' : ''} onClick={() => setView('appeals')}><span className="ti">📝</span>我的申诉{ov.totals.appealPending ? `(${ov.totals.appealPending})` : ''}</button>
      </nav>

      {/* 申诉弹窗 */}
      <Modal open={appealModal.open} title="提交异议申诉" onClose={() => setAppealModal((m) => ({ ...m, open: false }))}
        footer={<>
          <button className="btn" onClick={() => setAppealModal((m) => ({ ...m, open: false }))}>取消</button>
          <button className="btn btn-primary" disabled={submitting} onClick={() => void submitAppeal()}>{submitting ? '提交中…' : '提交申诉'}</button>
        </>}>
        <div className="field">
          <label>异议类型</label>
          <select className="select" value={appealModal.type} onChange={(e) => setAppealModal((m) => ({ ...m, type: e.target.value }))}>
            {APPEAL_TYPES.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
          </select>
        </div>
        {appealModal.rec && (
          <div className="card card-pad" style={{ background: 'var(--surface-2)', marginBottom: 12, padding: 12 }}>
            <div className="small">关联筐记录：{appealModal.rec.workDate} {fmtTime(appealModal.rec.createdAt)} · 筐号 {appealModal.rec.basketNo || '—'}</div>
            <div style={{ fontWeight: 700, marginTop: 4 }}>{appealModal.rec.gradeName} · {fmtJin(appealModal.rec.weightJin)} 斤 · ¥{fmtMoney(appealModal.rec.currentAmount || appealModal.rec.amount)}</div>
          </div>
        )}
        <div className="field">
          <label>情况说明（至少 5 个字）</label>
          <textarea className="textarea" rows={4} value={appealModal.content} onChange={(e) => setAppealModal((m) => ({ ...m, content: e.target.value }))} placeholder="请描述你认为斤数/品级/退回有问题的具体情况…" />
        </div>
        <div className="field">
          <label>你认为正确的数值/品级（可选）</label>
          <input className="input" value={appealModal.expected} onChange={(e) => setAppealModal((m) => ({ ...m, expected: e.target.value }))} placeholder="如：应为 22.5 斤 / 应定一芽一叶" />
        </div>
        <input ref={photoInputRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => void pickAppealPhoto(e.target.files?.[0])} />
        {appealModal.photo ? (
          <div className="photo-preview"><img src={appealModal.photo} alt="申诉照片" /><button type="button" className="remove" onClick={() => setAppealModal((m) => ({ ...m, photo: null }))}>✕</button></div>
        ) : (
          <div className="photo-drop" onClick={() => photoInputRef.current?.click()}><div style={{ fontSize: 26 }}>📷</div><div style={{ fontWeight: 700 }}>添加照片凭证（可选）</div></div>
        )}
      </Modal>

      {lightbox && <div className="lightbox" onClick={() => setLightbox(null)}><button className="close">✕</button><img src={lightbox} alt="凭证大图" /></div>}
    </div>
  );
}

function BasketCard({ r, onAppeal, onPhoto }: { r: Rec; onAppeal: () => void; onPhoto: (url: string) => void }) {
  const rejected = r.status === 'rejected';
  return (
    <div className={`basket-card ${rejected ? 'rejected' : ''}`}>
      <div className="bc-top">
        <span className="bc-time">{fmtTime(r.createdAt)}</span>
        <GradeDot grade={r.grade} name={r.gradeName} />
        {r.corrected && <span className="badge badge-blue">已更正</span>}
        {r.dupFlag && !r.dupResolution && <span className="badge badge-yellow">重复待核对</span>}
        {r.dupResolution === 'exclude' && <span className="badge badge-red">重复剔除</span>}
        <span className="bc-weight num">{fmtJin(r.weightJin)}斤</span>
      </div>
      <div className="bc-meta">
        筐号 {r.basketNo || '—'} · 抽样一芽一叶 {r.sample ? `${r.sample.c1}/${r.sample.total}` : '—'}
        {!rejected && <span className="bc-amt" style={{ marginLeft: 'auto' }}>工钱 ¥{fmtMoney(r.currentAmount || r.amount)}（{r.currentPrice ?? r.pricePerJin}元/斤）</span>}
      </div>
      {rejected && (
        <>
          <div style={{ marginTop: 6 }}><span className="badge badge-red">{REJECT_REASONS.find((x) => x.code === r.rejectReason)?.label || '整筐退回'}</span>
            {r.rejectDetail && <span className="small" style={{ marginLeft: 8 }}>{r.rejectDetail}</span>}
          </div>
          {r.rejectPhoto && <img className="reject-photo" src={r.rejectPhoto} alt="退回照片" onClick={() => onPhoto(r.rejectPhoto!)} />}
        </>
      )}
      <div style={{ marginTop: 8 }}>
        <button className="btn btn-sm" style={rejected ? { color: 'var(--danger)', borderColor: '#f0c4c4' } : undefined} onClick={onAppeal}>
          {rejected ? '对退回申诉' : '有异议？申诉'}
        </button>
      </div>
    </div>
  );
}

function GradeDot({ grade, name }: { grade: string; name: string }) {
  const g = GRADE_MAP[grade as keyof typeof GRADE_MAP];
  return <span className="badge" style={{ background: (g?.color || '#666') + '1a', color: g?.color || '#666' }}><span className="dot" style={{ background: g?.color || '#666' }} />{name}</span>;
}
