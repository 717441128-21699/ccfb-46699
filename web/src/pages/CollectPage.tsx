import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth-context';
import { api, getMetaCache, setMetaCache, getPickerDir, setPickerDir, fileToDataUrl, compressImage, type PickerDirItem } from '../api';
import { useToast, useOnline, Modal, GradeTag, Empty } from '../components/ui';
import { GRADES, GRADE_MAP, classifySample, REJECT_REASONS, fmtJin, fmtTime, uid, type GradeCode } from '../grading';
import { useScale } from '../scale/useScale';
import { enqueue, listQueue, removeQueueItem, flushQueue, subscribeQueue, type QueueItem } from '../offline/queue';

interface PickerInfo {
  id: number; badgeNo: string; name: string; phone?: string; village?: string;
  gardenId?: number | null; gardenName?: string | null; zone: 'high' | 'low';
}
interface Rec {
  id: number; pickerBadge: string; pickerName: string; stationName?: string; clerkName?: string;
  workDate: string; createdAt: string; basketNo?: string | null; weightJin: number;
  grade: GradeCode; gradeName: string; gradeColor: string; amount: number; pricePerJin: number;
  status: string; dupFlag: boolean; dupResolution: string | null; dupOfId?: number | null;
  rejectReason?: string | null; rejectDetail?: string | null; rejectPhoto?: string | null;
  sample?: { c1: number; c2: number; c3: number; total: number; ratioC1: number | null };
  corrected?: boolean; source?: string;
}

function nowLocalStr(): string {
  const d = new Date(); const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function mmdd(date: string) { return date.slice(5, 10).replace('-', ''); }

export default function CollectPage() {
  const { user } = useAuth();
  const toast = useToast();
  const online = useOnline();

  const [meta, setMeta] = useState<any>(() => getMetaCache());
  const [date, setDate] = useState<string>(() => getMetaCache()?.businessDate || '2026-04-18');
  const [dayPrices, setDayPrices] = useState<Record<string, number>>(() => getMetaCache()?.prices || {});
  const [stationId, setStationId] = useState<number>(user?.stationId || 0);

  // 工牌
  const [badgeInput, setBadgeInput] = useState('');
  const [picker, setPicker] = useState<PickerInfo | null>(null);
  const [todayStat, setTodayStat] = useState<{ baskets: number; jin: number; amount: number; rejected_baskets: number } | null>(null);
  const badgeInputRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<PickerDirItem[]>(getPickerDir());

  // 重量 / 抽样 / 品级
  const [weightText, setWeightText] = useState('');
  const [c1, setC1] = useState(0);
  const [c2, setC2] = useState(0);
  const [c3, setC3] = useState(0);
  const [gradeOverride, setGradeOverride] = useState<GradeCode | null>(null);
  const [basketNo, setBasketNo] = useState('');
  const seqKey = `tea_basket_seq_${stationId || user?.stationId}_${date}`;

  // 退回
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectReason, setRejectReason] = useState('heat_red');
  const [rejectDetail, setRejectDetail] = useState('');
  const [photoData, setPhotoData] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [queueItems, setQueueItems] = useState<QueueItem[]>([]);
  const [todayRecs, setTodayRecs] = useState<Rec[]>([]);
  const [loadingRecs, setLoadingRecs] = useState(false);
  const [dupModal, setDupModal] = useState<Rec | null>(null);
  const [resolveBusy, setResolveBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const weight = Math.round((parseFloat(weightText) || 0) * 10) / 10;
  const settings = meta?.settings || {};
  const sampleTotal = c1 + c2 + c3;
  const suggested = useMemo(() => classifySample({ c1, c2, c3 }, settings), [c1, c2, c3, settings]);
  const effectiveGrade: GradeCode = gradeOverride ?? (sampleTotal > 0 ? suggested.grade : 'bud2');
  const effectivePrice = dayPrices[effectiveGrade] ?? meta?.prices?.[effectiveGrade] ?? 0;

  const onScaleReading = useCallback((kg: number) => {
    setWeightText(String(Math.round(kg * 2 * 10) / 10));
  }, []);
  const scale = useScale(onScaleReading);

  // 初始化元数据 + 采茶工目录
  useEffect(() => {
    api.get('/api/meta').then((m) => {
      setMeta(m); setMetaCache(m);
      if (!date) setDate(m.businessDate);
      if (!stationId && user?.role === 'admin' && m.stations?.[0]) setStationId(m.stations[0].id);
      if (user?.role === 'clerk' && user.stationId) setStationId(user.stationId);
      return api.get('/api/pickers/directory').then((d: any) => { dirRef.current = d.items; setPickerDir(d.items); });
    }).catch(() => { /* 离线用缓存 */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 日期工价
  useEffect(() => {
    if (!date) return;
    api.get(`/api/prices?date=${date}`).then((r: any) => setDayPrices(r.prices || {})).catch(() => {
      if (meta?.prices) setDayPrices(meta.prices);
    });
  }, [date, meta?.businessDate]); // eslint-disable-line react-hooks/exhaustive-deps

  // 筐号序列号
  useEffect(() => {
    const sid = stationId || user?.stationId || 0;
    const key = `tea_basket_seq_${sid}_${date}`;
    let seq = Number(localStorage.getItem(key) || '9000');
    seq += 1;
    localStorage.setItem(key, String(seq));
    setBasketNo(`K${mmdd(date)}-${String(seq).padStart(4, '0')}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, stationId]);

  // 队列 & 今日记录
  const refreshQueue = useCallback(async () => { setQueueItems(await listQueue()); }, []);
  const loadToday = useCallback(async () => {
    setLoadingRecs(true);
    try {
      const r = await api.get<{ items: Rec[] }>(`/api/records?date=${date}&pageSize=60`);
      setTodayRecs(r.items);
    } catch { setTodayRecs([]); } finally { setLoadingRecs(false); }
  }, [date]);

  useEffect(() => { void refreshQueue(); const unsub = subscribeQueue(() => void refreshQueue()); return unsub; }, [refreshQueue]);
  useEffect(() => { void loadToday(); }, [loadToday]);
  useEffect(() => {
    const onChanged = () => void loadToday();
    window.addEventListener('tea-data-changed', onChanged);
    return () => window.removeEventListener('tea-data-changed', onChanged);
  }, [loadToday]);

  // 自动聚焦工牌框（平板扫码枪即键盘输入）
  useEffect(() => { badgeInputRef.current?.focus(); }, [picker]);

  const resolveBadge = useCallback(async (raw?: string) => {
    const badge = (raw ?? badgeInput).trim().toUpperCase();
    if (!badge) { toast('请扫描或输入采茶工工牌', 'warn'); return; }
    // 先查本地目录（离线可用）
    const local = dirRef.current.find((p) => p.badgeNo.toUpperCase() === badge);
    try {
      const r = await api.get<{ picker: PickerInfo; today: any }>(`/api/pickers/by-badge/${encodeURIComponent(badge)}?date=${date}`);
      setPicker(r.picker); setTodayStat(r.today);
      toast(`已识别：${r.picker.name}（${r.picker.badgeNo}）`, 'ok');
    } catch (e: any) {
      if (local) {
        setPicker({ id: local.id, badgeNo: local.badgeNo, name: local.name, gardenName: local.gardenName, zone: local.zone });
        setTodayStat(null);
        toast(`离线模式：使用本机缓存工牌 ${local.badgeNo}`, 'warn');
      } else {
        toast(e?.message || '工牌未找到，且本机无缓存', 'err');
      }
    }
  }, [badgeInput, date, toast]);

  const onPickPhoto = async (f: File | undefined) => {
    if (!f) return;
    setPhotoBusy(true);
    try {
      const data = await fileToDataUrl(f);
      setPhotoData(await compressImage(data));
    } catch { toast('照片读取失败', 'err'); } finally { setPhotoBusy(false); }
  };

  const resetForm = useCallback((keepPicker: boolean) => {
    setWeightText(''); setC1(0); setC2(0); setC3(0); setGradeOverride(null);
    setRejectMode(false); setRejectReason('heat_red'); setRejectDetail(''); setPhotoData(null);
    if (fileRef.current) fileRef.current.value = '';
    // 下一筐号
    const sid = stationId || user?.stationId || 0;
    const key = `tea_basket_seq_${sid}_${date}`;
    const seq = Number(localStorage.getItem(key) || '9000') + 1;
    localStorage.setItem(key, String(seq));
    setBasketNo(`K${mmdd(date)}-${String(seq).padStart(4, '0')}`);
    if (!keepPicker) { setPicker(null); setTodayStat(null); setBadgeInput(''); }
    setTimeout(() => badgeInputRef.current?.focus(), 50);
  }, [stationId, user, date]);

  const buildPayload = () => ({
    clientUuid: uid(),
    workDate: date,
    stationId: stationId || user?.stationId || 1,
    pickerBadge: picker!.badgeNo,
    zone: picker!.zone,
    weightJin: weight,
    scaleRawKg: scale.reading?.kg ?? Math.round((weight / 2) * 1000) / 1000,
    sample: { c1, c2, c3 },
    grade: effectiveGrade,
    overridden: gradeOverride != null && gradeOverride !== suggested.grade,
    basketNo: basketNo || null,
    eventAt: nowLocalStr(),
    reject: rejectMode ? {
      reason: rejectReason,
      detail: rejectDetail || REJECT_REASONS.find((r) => r.code === rejectReason)?.desc || '',
      photoData: photoData || undefined,
    } : null,
  });

  const submit = async () => {
    if (!picker) { toast('请先扫描采茶工工牌', 'warn'); badgeInputRef.current?.focus(); return; }
    if (!(weight > 0)) { toast('请输入/读取称重重量', 'warn'); return; }
    if (!rejectMode && sampleTotal === 0 && !gradeOverride) { toast('请抽一把数芽叶计数，或直接点选品级', 'warn'); return; }
    if (rejectMode && !photoData) {
      // 退回要求照片；允许无照片但强烈提示？需求要求手机能看照片——强制拍照/选图
      toast('整筐退回必须拍摄或上传现场照片', 'warn');
      fileRef.current?.click();
      return;
    }
    const payload = buildPayload();
    setSubmitting(true);
    try {
      if (navigator.onLine) {
        const r = await api.post<{ ok: boolean; duplicated?: boolean; record: Rec; dup?: boolean }>('/api/records', payload);
        if (r.duplicated) { toast('该记录已提交过（幂等返回）', 'info'); }
        else if (rejectMode) { toast(`退回登记成功：${picker.name} ${fmtJin(weight)}斤（${REJECT_REASONS.find((x) => x.code === rejectReason)?.label}）`, 'ok'); }
        else { toast(`入账成功：${picker.name} · ${effectiveGrade === 'special' ? '特级' : GRADE_MAP[effectiveGrade].name} · ${fmtJin(weight)}斤 · 约 ¥${(weight * effectivePrice).toFixed(1)}`, 'ok'); }
        if (r.dup) setDupModal(r.record);
        window.dispatchEvent(new Event('tea-data-changed'));
        resetForm(true);
        void loadToday();
      } else {
        await enqueue({ id: payload.clientUuid, payload });
        toast('当前离线：记录已保存在平板，有网后自动传回', 'warn');
        resetForm(true);
        void refreshQueue();
      }
    } catch (e: any) {
      if (e?.status === 0) {
        await enqueue({ id: payload.clientUuid, payload });
        toast('网络中断：记录已存入离线队列，恢复后自动上传', 'warn');
        resetForm(true); void refreshQueue();
      } else {
        toast(e.message || '提交失败', 'err');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const manualSync = async () => {
    const r = await flushQueue();
    await refreshQueue();
    if (r.sent) { toast(`已补传 ${r.sent} 条离线记录`, 'ok'); window.dispatchEvent(new Event('tea-data-changed')); void loadToday(); }
    else if (queueItems.some((q) => q.status === 'error')) toast('有记录提交失败，请查看队列中的异常项', 'err');
    else toast('队列已同步，暂无待传记录', 'info');
  };

  const resolveDup = async (rec: Rec, resolution: 'keep' | 'exclude') => {
    setResolveBusy(true);
    try {
      await api.post(`/api/records/${rec.id}/resolve-dup`, { resolution, reason: resolution === 'exclude' ? '收青员现场核对：与同筐号/相近重量记录为同一筐，剔除重复' : '现场核对：确为两筐鲜叶，两条均有效' });
      toast(resolution === 'exclude' ? '已判定重复并剔除该条' : '已确认两条均有效', 'ok');
      setDupModal(null);
      window.dispatchEvent(new Event('tea-data-changed'));
      void loadToday();
    } catch (e: any) { toast(e.message, 'err'); } finally { setResolveBusy(false); }
  };

  const countBtn = (key: 'c1' | 'c2' | 'c3', delta: number) => {
    const setter = key === 'c1' ? setC1 : key === 'c2' ? setC2 : setC3;
    setter((v) => Math.max(0, v + delta));
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>⚖️ 收青称重 <span className="badge badge-green">{user?.role === 'clerk' ? meta?.stations?.find((s: any) => s.id === user.stationId)?.name || '收青点' : '全厂收青'}</span></h1>
          <div className="desc">扫采茶工工牌 → 电子秤称重 → 抽把数芽叶定品级 → 提交入账；断网自动离线保存</div>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          {user?.role === 'admin' && (
            <select className="select" style={{ width: 'auto' }} value={stationId} onChange={(e) => setStationId(Number(e.target.value))}>
              {meta?.stations?.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
          <input type="date" className="input" style={{ width: 'auto' }} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>

      <div className="collect-grid">
        <div className="collect-col">
          {/* 1. 工牌 */}
          <section className="card card-pad">
            <div className="card-title"><span className="icon">🪪</span>第一步 · 扫描采茶工工牌
              <span className="spacer" /><span className="small muted">工牌/扫码枪输入后回车</span>
            </div>
            <div className="badge-scan">
              <input
                ref={badgeInputRef}
                className="input"
                placeholder="扫描或输入工牌号，如 CG-0001"
                value={badgeInput}
                onChange={(e) => setBadgeInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void resolveBadge(); }}
                autoComplete="off"
              />
              <button className="btn btn-primary" onClick={() => void resolveBadge()}>识别</button>
            </div>
            {picker && (
              <div className="picker-card">
                <span className="avatar">{picker.name.slice(0, 1)}</span>
                <div>
                  <div className="pname">{picker.name} <span className="badge badge-gray">{picker.badgeNo}</span></div>
                  <div className="pmeta">{picker.gardenName || '—'} · {picker.zone === 'high' ? '高山片区' : '低山片区'}{picker.village ? ` · ${picker.village}` : ''}</div>
                </div>
                <div className="today">
                  {todayStat ? (<>
                    <div className="v num">{fmtJin(todayStat.jin)} 斤</div>
                    <div className="small muted">今日 {todayStat.baskets} 筐{todayStat.rejected_baskets ? ` · 退 ${todayStat.rejected_baskets}` : ''}</div>
                  </>) : <div className="small muted">离线缓存档案</div>}
                </div>
              </div>
            )}
          </section>

          {/* 2. 称重 */}
          <section className="card card-pad">
            <div className="card-title"><span className="icon">⚖️</span>第二步 · 称重（斤）
              <span className="spacer" />
              {scale.connected && <span className="badge badge-green"><span className="dot" style={{ background: '#15803d' }} />{scale.mode === 'serial' ? '电子秤已连接' : '模拟秤运行中'}</span>}
            </div>
            <div className="scale-display">
              <div className="label">净 重</div>
              <div><span className="weight num">{weight ? weight.toFixed(1) : '0.0'}</span><span className="unit">斤</span></div>
              <div className="kg num">秤读数 {scale.reading ? `${scale.reading.kg.toFixed(3)} kg` : '—'}（1 斤 = 0.5 kg）{scale.reading?.raw ? ` · ${scale.reading.raw}` : ''}</div>
            </div>
            <div className="scale-actions">
              <button className="btn btn-green" disabled={scale.connecting} onClick={() => void scale.connectSerial(9600)}>🔌 连接电子秤（串口）</button>
              {scale.mode === 'sim'
                ? <button className="btn" onClick={scale.stopSim}>■ 停止模拟秤</button>
                : <button className="btn" onClick={scale.startSim}>🧪 使用模拟秤</button>}
              {scale.connected && <button className="btn btn-ghost" onClick={scale.disconnect}>断开秤</button>}
            </div>
            {scale.error && <div className="login-error" style={{ marginTop: 10 }}>⚠️ {scale.error}</div>}
            <div className="small muted" style={{ marginTop: 8 }}>提示：USB 接口的电子秤若以键盘方式输出读数，可直接把光标放在下方重量框，读数会自动录入。</div>
            <div className="weight-manual">
              <button className="stepper-btn" onClick={() => setWeightText(String(Math.max(0, Math.round((weight - 0.5) * 10) / 10)))}>−</button>
              <input className="input" inputMode="decimal" placeholder="手动输入重量（斤）" value={weightText} onChange={(e) => setWeightText(e.target.value.replace(/[^\d.]/g, ''))} />
              <button className="stepper-btn" onClick={() => setWeightText(String(Math.round((weight + 0.5) * 10) / 10))}>＋</button>
            </div>
          </section>

          {/* 3. 判级 */}
          <section className="card card-pad">
            <div className="card-title"><span className="icon">🌿</span>第三步 · 抽一把数芽叶判级
              <span className="spacer" /><span className="small muted">特级阈值：一芽一叶 ≥ {Math.round(Number(settings.special_threshold ?? 0.6) * 100)}%</span>
            </div>
            {([
              { key: 'c1' as const, label: '一芽一叶', desc: '一个芽 + 一片叶（特级依据）', color: 'var(--special)' },
              { key: 'c2' as const, label: '一芽两叶', desc: '一个芽 + 两片叶', color: 'var(--bud2)' },
              { key: 'c3' as const, label: '对夹叶', desc: '两片对生叶、无芽', color: 'var(--duijia)' },
            ]).map((g) => (
              <div className="grade-counter" key={g.key}>
                <div>
                  <div className="g-label"><span className="dot" style={{ background: g.color }} />{g.label}</div>
                  <div className="g-desc">{g.desc}</div>
                </div>
                <button className="count-btn minus" onClick={() => countBtn(g.key, -1)} aria-label={`减少${g.label}`}>−</button>
                <span className="count-val num">{g.key === 'c1' ? c1 : g.key === 'c2' ? c2 : c3}</span>
                <button className="count-btn plus" onClick={() => countBtn(g.key, 1)} aria-label={`增加${g.label}`}>＋</button>
              </div>
            ))}
            <div className="ratio-bar">
              <i style={{ width: `${(suggested.ratioC1 * 100).toFixed(1)}%`, background: 'var(--special)' }} />
              <i style={{ width: `${(suggested.ratioC2 * 100).toFixed(1)}%`, background: 'var(--bud2)' }} />
              <i style={{ width: `${(suggested.ratioC3 * 100).toFixed(1)}%`, background: 'var(--duijia)' }} />
            </div>
            <div className="small muted" style={{ marginBottom: 10 }}>
              抽样共 <b className="num">{sampleTotal}</b> 个芽叶：一芽一叶 {sampleTotal ? (suggested.ratioC1 * 100).toFixed(1) : '0'}% · 一芽两叶 {sampleTotal ? (suggested.ratioC2 * 100).toFixed(1) : '0'}% · 对夹叶 {sampleTotal ? (suggested.ratioC3 * 100).toFixed(1) : '0'}%
              {sampleTotal > 0 && <>　规则建议：<b style={{ color: GRADE_MAP[suggested.grade].color }}>{GRADE_MAP[suggested.grade].short}</b></>}
            </div>
            <div className="grade-pick">
              {GRADES.map((g) => {
                const selected = effectiveGrade === g.code;
                const isSuggest = sampleTotal > 0 && suggested.grade === g.code && gradeOverride == null;
                return (
                  <button
                    key={g.code}
                    type="button"
                    className={`grade-opt ${selected ? 'selected' : ''}`}
                    style={{ ['--gc' as any]: g.color, ['--gb' as any]: g.bg }}
                    onClick={() => setGradeOverride(g.code)}
                  >
                    {isSuggest && <span className="suggest-tag">规则建议</span>}
                    <div className="gn" style={{ color: g.color }}>{g.name}</div>
                    <div className="gp num">{dayPrices[g.code] != null ? `${dayPrices[g.code]} 元/斤` : '—'}</div>
                  </button>
                );
              })}
            </div>
            <div className="field" style={{ marginTop: 12, marginBottom: 0 }}>
              <label>筐号 / 筐标（同一物理筐两次过秤时填相同筐号，系统自动预警重复）</label>
              <input className="input" value={basketNo} onChange={(e) => setBasketNo(e.target.value)} placeholder="如 K0418-9001" />
            </div>
          </section>

          {/* 4. 退回 */}
          <section className="card card-pad">
            <label className="reject-toggle"
              style={rejectMode ? { borderColor: 'var(--danger)', background: 'var(--danger-soft)' } : undefined}>
              <input type="checkbox" checked={rejectMode} onChange={(e) => setRejectMode(e.target.checked)} style={{ width: 20, height: 20, accentColor: 'var(--danger)' }} />
              <div className="rt-text" style={{ flex: 1 }}>
                <b>整筐退回（发热发红 / 异物 / 湿叶等）</b>
                <div>勾选后本筐不计工钱，需选择原因并拍摄照片；采茶工手机端可看到退回原因和照片并申诉</div>
              </div>
            </label>
            {rejectMode && (
              <div style={{ marginTop: 14 }}>
                <div className="reason-chips">
                  {REJECT_REASONS.map((r) => (
                    <button key={r.code} type="button" className={`reason-chip ${rejectReason === r.code ? 'active' : ''}`}
                      style={rejectReason === r.code ? { background: r.color, borderColor: r.color } : {}}
                      onClick={() => setRejectReason(r.code)}>{r.label}</button>
                  ))}
                </div>
                <p className="small muted" style={{ marginBottom: 10 }}>{REJECT_REASONS.find((r) => r.code === rejectReason)?.desc}</p>
                <div className="field">
                  <label>情况说明（可选）</label>
                  <textarea className="textarea" value={rejectDetail} onChange={(e) => setRejectDetail(e.target.value)} placeholder="如：筐底约三分之一叶片红褐发热、有闷味…" />
                </div>
                <input ref={fileRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }}
                  onChange={(e) => void onPickPhoto(e.target.files?.[0])} />
                {photoData ? (
                  <div className="photo-preview">
                    <img src={photoData} alt="退回现场照片" />
                    <button type="button" className="remove" onClick={() => { setPhotoData(null); if (fileRef.current) fileRef.current.value = ''; }}>✕</button>
                  </div>
                ) : (
                  <div className="photo-drop" onClick={() => fileRef.current?.click()}>
                    <div style={{ fontSize: 30 }}>📷</div>
                    <div style={{ fontWeight: 700, marginTop: 4 }}>{photoBusy ? '照片处理中…' : '点击拍照 / 选择现场照片（必传）'}</div>
                    <div className="small">支持手机/平板相机，或选择相册图片</div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 提交条 */}
          <div className="submit-bar">
            <div className="summary">
              <div className="big">
                {picker ? `${picker.name} · ` : '未选工牌'}
                <span style={{ color: GRADE_MAP[effectiveGrade].color }}>{GRADE_MAP[effectiveGrade].name}</span>
                {' · '}<span className="num">{weight ? weight.toFixed(1) : '0.0'} 斤</span>
              </div>
              <div className="sub">
                {rejectMode ? `退回 · ${REJECT_REASONS.find((r) => r.code === rejectReason)?.label}（不计酬）`
                  : `按 ${date} 工价 ${effectivePrice} 元/斤，预估 ¥${(weight * effectivePrice).toFixed(2)} · 筐号 ${basketNo || '—'}`}
              </div>
            </div>
            <button className={`btn ${rejectMode ? 'btn-danger' : 'btn-primary'} btn-lg`} style={{ minWidth: 150 }} disabled={submitting} onClick={() => void submit()}>
              {submitting ? '提交中…' : rejectMode ? '✕ 确认退回登记' : '✓ 确认称重入账'}
            </button>
          </div>
        </div>

        {/* 右栏：队列 + 今日记录 */}
        <div className="collect-col">
          <section className="card card-pad">
            <div className="card-title"><span className="icon">📶</span>离线/待传队列
              <span className="spacer" />
              <button className="btn btn-sm" onClick={() => void manualSync()}>立即同步</button>
            </div>
            {queueItems.length === 0 ? (
              <div className="small muted" style={{ padding: '6px 2px' }}>✅ 队列为空，所有记录均已传回厂里</div>
            ) : (
              <>
                {queueItems.map((q) => (
                  <div className="queue-item" key={q.id}>
                    <span style={{ fontSize: 20 }}>{q.payload?.reject ? '🚫' : '🧺'}</span>
                    <div className="qi-main">
                      <div className="qi-title">
                        {q.payload?.pickerBadge} · {GRADE_MAP[q.payload?.grade as GradeCode]?.name ?? q.payload?.grade} · {q.payload?.weightJin}斤
                        {q.status === 'error' && <span className="badge badge-red" style={{ marginLeft: 6 }}>异常</span>}
                      </div>
                      <div className="small muted">{new Date(q.createdAt).toLocaleTimeString('zh-CN')} 保存{q.error ? ` · ${q.error}` : ' · 等待网络'}</div>
                    </div>
                    {q.status === 'error' && <button className="btn btn-sm btn-danger" onClick={() => void removeQueueItem(q.id).then(refreshQueue)}>删除</button>}
                  </div>
                ))}
              </>
            )}
          </section>

          <section className="card card-pad">
            <div className="card-title"><span className="icon">📋</span>当日过秤记录
              <span className="spacer" /><span className="small muted">{date} · {todayRecs.length} 条</span>
              <button className="btn btn-sm btn-ghost" onClick={() => void loadToday()}>刷新</button>
            </div>
            {loadingRecs ? <div className="small muted">加载中…</div> : todayRecs.length === 0 ? <Empty icon="🧺" text="当天还没有记录" /> : (
              <div style={{ maxHeight: 640, overflowY: 'auto', paddingRight: 4 }}>
                {todayRecs.map((r) => (
                  <div key={r.id} className={`rec-item ${r.status === 'rejected' ? 'rejected' : r.status === 'excluded' ? 'excluded' : r.dupFlag && !r.dupResolution ? 'flagged' : ''}`}>
                    <div className="rec-grade" style={{ background: r.gradeColor }}>{r.gradeName}</div>
                    <div className="rec-body">
                      <div className="rec-line1">
                        <span className="rec-picker">{r.pickerName}</span>
                        <span className="badge badge-gray">{r.pickerBadge}</span>
                        {r.corrected && <span className="badge badge-blue">已更正</span>}
                        {r.source === 'offline' && <span className="badge badge-yellow">离线补传</span>}
                        {r.status === 'rejected' && <span className="badge badge-red">已退回·{REJECT_REASONS.find((x) => x.code === r.rejectReason)?.label ?? r.rejectReason}</span>}
                        {r.status === 'excluded' && <span className="badge badge-red">重复剔除</span>}
                        {r.dupFlag && !r.dupResolution && <span className="badge badge-yellow">疑似重复待核对</span>}
                        {r.dupResolution === 'keep' && <span className="badge badge-green">重复已核实·保留</span>}
                      </div>
                      <div className="rec-meta">
                        {fmtTime(r.createdAt)} · 筐号 {r.basketNo || '—'} · {r.stationName} · 收青员 {r.clerkName}
                        {r.sample?.total ? ` · 抽样 ${r.sample.c1}/${r.sample.total} 一芽一叶` : ''}
                      </div>
                      {r.status === 'rejected' && r.rejectPhoto && (
                        <a href={r.rejectPhoto} target="_blank" rel="noreferrer" style={{ display: 'inline-block', marginTop: 6 }}>
                          <img src={r.rejectPhoto} alt="退回照片" style={{ width: 120, height: 84, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--line)' }} />
                        </a>
                      )}
                      {r.dupFlag && !r.dupResolution && r.status === 'normal' && (
                        <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
                          <button className="btn btn-sm btn-danger" disabled={resolveBusy} onClick={() => void resolveDup(r, 'exclude')}>同一筐·剔除</button>
                          <button className="btn btn-sm btn-green" disabled={resolveBusy} onClick={() => void resolveDup(r, 'keep')}>两筐·保留</button>
                        </div>
                      )}
                    </div>
                    <div className="rec-right">
                      <div className="rec-w num">{fmtJin(r.weightJin)}<span className="small muted"> 斤</span></div>
                      {r.status === 'normal' && <div className="rec-amt num">¥{r.amount.toFixed(2)}</div>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* 疑似重复提交后的核对弹窗 */}
      <Modal open={!!dupModal} title="⚠️ 系统标记：疑似同一筐重复称重" onClose={() => setDupModal(null)}
        footer={<>
          <button className="btn" onClick={() => setDupModal(null)}>稍后在列表核对</button>
          <button className="btn btn-danger" disabled={resolveBusy} onClick={() => dupModal && void resolveDup(dupModal, 'exclude')}>确认为同一筐 · 剔除重复</button>
          <button className="btn btn-green" disabled={resolveBusy} onClick={() => dupModal && void resolveDup(dupModal, 'keep')}>确为两筐 · 保留</button>
        </>}>
        {dupModal && (
          <div>
            <p style={{ marginBottom: 10 }}>刚提交的记录与已有记录在<b>同一采茶工、同一日期、重量 ±0.1 斤、筐号相同或 25 分钟内</b>高度接近：</p>
            <div className="card card-pad" style={{ background: 'var(--surface-2)' }}>
              <div><b>{dupModal.pickerName}（{dupModal.pickerBadge}）</b> · {dupModal.gradeName} · <b className="num">{dupModal.weightJin} 斤</b></div>
              <div className="small muted" style={{ marginTop: 4 }}>记录 #{dupModal.id} · {fmtTime(dupModal.createdAt)} · 筐号 {dupModal.basketNo || '—'} · 收青点 {dupModal.stationName}</div>
              {dupModal.dupOfId && <div className="small" style={{ marginTop: 4, color: 'var(--warn)' }}>关联原记录 #{dupModal.dupOfId}</div>}
            </div>
            <p className="small muted" style={{ marginTop: 10 }}>核对结论会写入改账痕迹；拿不准可先关闭，在下方「当日过秤记录」或厂部「申诉核对」页处理。</p>
          </div>
        )}
      </Modal>
    </div>
  );
}
