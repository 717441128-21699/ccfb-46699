import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth-context';
import { api } from '../api';
import { useToast, Loading, ErrorBox } from '../components/ui';
import { GRADES, fmtDate } from '../grading';

interface PriceMap { [code: string]: number }
interface AuditItem { id: number; action: string; entity_type: string; entity_id?: string | null; actor_name?: string; work_date?: string; reason?: string; before: any; after: any; created_at: string }

const ACTION_LABEL: Record<string, string> = {
  price_update: '工价调整', price_auto_init: '工价初始化', settings_update: '判级设置',
};

export default function PricingPage() {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === 'admin';

  const [businessDate, setBusinessDate] = useState('');
  const [date, setDate] = useState('');
  const [prices, setPrices] = useState<PriceMap>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [thDrafts, setThDrafts] = useState({ special_threshold: '60', bud1_min_ratio: '35', bud2_min_ratio: '40' });
  const [audits, setAudits] = useState<AuditItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  const loadAll = async (d?: string) => {
    setLoading(true); setErr('');
    try {
      const meta = await api.get<any>('/api/meta');
      const bd = meta.businessDate;
      setBusinessDate(bd);
      const target = d || date || bd;
      setDate(target);
      setSettings(meta.settings || {});
      setThDrafts({
        special_threshold: String(Math.round(Number(meta.settings?.special_threshold ?? 0.6) * 100)),
        bud1_min_ratio: String(Math.round(Number(meta.settings?.bud1_min_ratio ?? 0.35) * 100)),
        bud2_min_ratio: String(Math.round(Number(meta.settings?.bud2_min_ratio ?? 0.4) * 100)),
      });
      const pr = await api.get<{ prices: PriceMap }>(`/api/prices?date=${target}`);
      setPrices(pr.prices);
      setDrafts(Object.fromEntries(GRADES.map((g) => [g.code, String(pr.prices[g.code] ?? 0)])));
      const au = await api.get<{ items: AuditItem[] }>('/api/audit?entityType=price_rule&pageSize=15');
      setAudits(au.items);
    } catch (e: any) { setErr(e.message); } finally { setLoading(false); }
  };

  useEffect(() => { void loadAll(); /* eslint-disable-next-line */ }, []);

  const dirty = useMemo(() => GRADES.some((g) => drafts[g.code] !== String(prices[g.code] ?? '')), [drafts, prices]);

  const savePrices = async () => {
    const p: PriceMap = {};
    for (const g of GRADES) {
      const v = Number(drafts[g.code]);
      if (!Number.isFinite(v) || v < 0 || v > 10000) { toast(`「${g.name}」工价无效`, 'err'); return; }
      p[g.code] = Math.round(v * 100) / 100;
    }
    setSaving(true);
    try {
      await api.put(`/api/prices/${date}`, { prices: p, reason: reason || `工价设置页调整 ${date} 品级工价` });
      toast(`${fmtDate(date)} 工价已保存，结算与查账按新工价核算`, 'ok');
      setPrices(p); setDrafts(Object.fromEntries(GRADES.map((g) => [g.code, String(p[g.code])]))); setReason('');
      const au = await api.get<{ items: AuditItem[] }>('/api/audit?entityType=price_rule&pageSize=15');
      setAudits(au.items);
      window.dispatchEvent(new Event('tea-data-changed'));
    } catch (e: any) { toast(e.message, 'err'); } finally { setSaving(false); }
  };

  const saveSettings = async () => {
    const payload: Record<string, string> = {};
    for (const [k, label] of [['special_threshold', '特级比例'], ['bud1_min_ratio', '一芽一叶比例'], ['bud2_min_ratio', '一芽两叶比例']] as const) {
      const pct = Number(thDrafts[k]);
      if (!Number.isFinite(pct) || pct < 1 || pct > 100) { toast(`${label}阈值应在 1~100 之间（百分比）`, 'err'); return; }
      payload[k] = String(Math.round(pct) / 100);
    }
    if (Number(payload.special_threshold) <= Number(payload.bud1_min_ratio)) {
      toast('特级阈值应高于一芽一叶级阈值', 'err'); return;
    }
    setSavingSettings(true);
    try {
      const r = await api.put<{ settings: Record<string, string> }>('/api/settings', { ...payload, reason: '调整抽把判级比例阈值' });
      setSettings(r.settings);
      toast('判级阈值已保存，收青平板下次拉取后生效（离线时用本机缓存）', 'ok');
    } catch (e: any) { toast(e.message, 'err'); } finally { setSavingSettings(false); }
  };

  if (loading) return <div className="page"><Loading /></div>;
  if (err) return <div className="page"><ErrorBox message={err} onRetry={() => void loadAll()} /></div>;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>💰 工价设置</h1>
          <div className="desc">按采茶日期设置各品级采摘工价（元/斤）；当天结算与采茶工查账均按所选日期的工价核算，每次改价留痕</div>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="small muted">业务赛季日期：{businessDate}</span>
          <input type="date" className="input" style={{ width: 'auto' }} value={date} max={businessDate || undefined}
            onChange={(e) => { setDate(e.target.value); void loadAll(e.target.value); }} />
        </div>
      </div>

      {!isAdmin && (
        <div className="login-error" style={{ marginBottom: 16 }}>当前为收青员账号，工价仅厂部管理员可修改；以下为只读视图。</div>
      )}

      <div className="price-grid" style={{ marginBottom: 18 }}>
        {GRADES.map((g) => (
          <div className="price-card" key={g.code} style={{ ['--gc' as any]: g.color }}>
            <div className="pc-head"><span className="dot" style={{ background: g.color, width: 12, height: 12 }} />{g.name}
              <span className="badge" style={{ background: g.bg, color: g.color, marginLeft: 'auto' }}>{g.short}</span>
            </div>
            <div className="pc-desc">{g.desc}</div>
            <div className="price-input-row">
              <input className="input" inputMode="decimal" disabled={!isAdmin}
                value={drafts[g.code] ?? ''}
                onChange={(e) => setDrafts((d) => ({ ...d, [g.code]: e.target.value.replace(/[^\d.]/g, '') }))} />
              <span className="yuan">元 / 斤</span>
            </div>
            {prices[g.code] != null && Number(drafts[g.code]) !== prices[g.code] && (
              <div className="small" style={{ color: 'var(--warn)', marginTop: 6 }}>当前已生效：{prices[g.code]} 元/斤</div>
            )}
          </div>
        ))}
      </div>

      {isAdmin && (
        <div className="card card-pad" style={{ marginBottom: 18 }}>
          <div className="card-title"><span className="icon">⚙️</span>保存当日工价</div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div className="field" style={{ marginBottom: 0, flex: '1 1 280px' }}>
              <label>调整原因（写入审计痕迹，可选）</label>
              <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="如：明前特级芽叶品质好，上调特级工价" />
            </div>
            <button className="btn btn-primary btn-lg" disabled={saving || !dirty} onClick={() => void savePrices()}>
              {saving ? '保存中…' : dirty ? `保存 ${fmtDate(date)} 工价` : '工价未改动'}
            </button>
          </div>
        </div>
      )}

      <div className="collect-grid" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.2fr)' }}>
        <section className="card card-pad">
          <div className="card-title"><span className="icon">🌿</span>判级比例阈值</div>
          <p className="small muted" style={{ marginBottom: 14 }}>收青员抽一把数芽叶，系统按以下比例给出建议品级；收青员仍可人工改判（记录为人工改判），事后更正走申诉/核对并留痕。</p>
          {([
            ['special_threshold', '特级线：一芽一叶占比 ≥', '%（达到即判特级）'],
            ['bud1_min_ratio', '一芽一叶级：一芽一叶占比 ≥', '%（且为最多）'],
            ['bud2_min_ratio', '一芽两叶级：一芽两叶占比 ≥', '%（或为最多）'],
          ] as const).map(([k, label, suffix]) => (
            <div className="field" key={k}>
              <label>{label}</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input className="input" type="number" min={1} max={100} disabled={!isAdmin} style={{ width: 120 }}
                  value={thDrafts[k]} onChange={(e) => setThDrafts((d) => ({ ...d, [k]: e.target.value }))} />
                <span className="muted small">{suffix}</span>
              </div>
            </div>
          ))}
          {isAdmin && <button className="btn btn-green" disabled={savingSettings} onClick={() => void saveSettings()}>{savingSettings ? '保存中…' : '保存判级设置'}</button>}
        </section>

        <section className="card card-pad">
          <div className="card-title"><span className="icon">🧾</span>最近工价/设置变更痕迹</div>
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>时间</th><th>动作</th><th>日期/对象</th><th>操作人</th><th>原因与前后值</th></tr></thead>
              <tbody>
                {audits.map((a) => (
                  <tr key={a.id}>
                    <td className="small nowrap">{a.created_at}</td>
                    <td><span className="badge badge-blue">{ACTION_LABEL[a.action] || a.action}</span></td>
                    <td className="small">{a.work_date || a.entity_id}</td>
                    <td className="small">{a.actor_name || '系统'}</td>
                    <td className="small">
                      <div>{a.reason}</div>
                      {a.before && a.after && a.action === 'price_update' && (
                        <details><summary className="muted" style={{ cursor: 'pointer' }}>查看前后值</summary>
                          <div className="audit-json">before: {JSON.stringify(a.before)}\nafter:  {JSON.stringify(a.after)}</div>
                        </details>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
