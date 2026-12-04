import { Router } from 'express';
import { all, get, run, addAudit } from '../db';
import { authRequired, requireRole, type AuthedRequest } from '../auth';
import { GRADES, getSettings, getPricesForDate } from '../services';

export const pricesRouter = Router();

/** 工价列表：不带 date 返回所有日期（按日期倒序）；带 date 返回当天四品级 */
pricesRouter.get('/prices', authRequired, (req, res) => {
  const date = req.query.date as string | undefined;
  if (date) {
    const rows = all<any>('SELECT grade, price_per_jin, updated_at, updated_by FROM price_rules WHERE work_date=?', [date]);
    const map: Record<string, number> = {};
    for (const g of GRADES) map[g.code] = getPricesForDate(date)[g.code];
    res.json({ date, prices: map, rows });
    return;
  }
  const dates = all<{ work_date: string; n: number }>(
    `SELECT work_date, COUNT(*) AS n FROM price_rules GROUP BY work_date ORDER BY work_date DESC`,
  );
  const items = dates.map((d) => {
    const prices = getPricesForDate(d.work_date);
    return { date: d.work_date, prices };
  });
  res.json({ items });
});

/** 设置（判级阈值等） */
pricesRouter.get('/settings', authRequired, (_req, res) => {
  res.json({ settings: getSettings(), grades: GRADES });
});

pricesRouter.put('/settings', authRequired, requireRole('admin'), (req: AuthedRequest, res) => {
  const body = req.body || {};
  const allowed = ['special_threshold', 'bud1_min_ratio', 'bud2_min_ratio', 'factory_name', 'season_name'];
  const before = getSettings();
  const after: Record<string, string> = {};
  for (const k of allowed) {
    if (body[k] != null) {
      const v = String(body[k]);
      if (k.endsWith('threshold') || k.endsWith('ratio')) {
        const num = Number(v);
        if (!(num >= 0 && num <= 1)) {
          res.status(400).json({ error: `比例 ${k} 必须在 0~1 之间` });
          return;
        }
      }
      run(`INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?,?,datetime('now','localtime'),?)
           ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=datetime('now','localtime'), updated_by=excluded.updated_by`,
        [k, v, req.user!.name]);
      after[k] = v;
    }
  }
  addAudit({
    action: 'settings_update', entityType: 'setting', entityId: 'grading',
    actorUserId: req.user!.uid, actorName: req.user!.name, actorRole: req.user!.role,
    before: { special_threshold: before.special_threshold, bud1_min_ratio: before.bud1_min_ratio, bud2_min_ratio: before.bud2_min_ratio },
    after, reason: body.reason ? String(body.reason) : '调整判级比例阈值',
  });
  res.json({ ok: true, settings: getSettings() });
});

/**
 * 设置某天的品级工价（管理员）。
 * body: { date: 'YYYY-MM-DD', prices: { special: 15, bud1: 9, bud2: 3.5, duijia: 2 }, reason? }
 * 已产生的记录保留记账时快照；之后新过秤/改级按新价。审计留存前后值。
 */
pricesRouter.put('/prices/:date', authRequired, requireRole('admin'), (req: AuthedRequest, res) => {
  const date = String(req.params.date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    res.status(400).json({ error: '日期格式应为 YYYY-MM-DD' });
    return;
  }
  const prices = req.body?.prices || {};
  const reason = req.body?.reason ? String(req.body.reason) : '工价设置页调整当日品级工价';
  const before: Record<string, number> = {};
  const after: Record<string, number> = {};
  for (const g of GRADES) {
    const v = prices[g.code];
    if (v == null || Number.isNaN(Number(v)) || Number(v) < 0 || Number(v) > 100000) {
      res.status(400).json({ error: `品级「${g.name}」工价无效` });
      return;
    }
    const old = get<{ price_per_jin: number }>('SELECT price_per_jin FROM price_rules WHERE work_date=? AND grade=?', [date, g.code]);
    before[g.code] = old?.price_per_jin ?? getPricesForDate(date)[g.code];
    after[g.code] = Math.round(Number(v) * 100) / 100;
    run(
      `INSERT INTO price_rules (work_date, grade, price_per_jin, updated_at, updated_by)
       VALUES (?,?,?,datetime('now','localtime'),?)
       ON CONFLICT(work_date, grade) DO UPDATE SET price_per_jin=excluded.price_per_jin,
         updated_at=datetime('now','localtime'), updated_by=excluded.updated_by`,
      [date, g.code, after[g.code], req.user!.name],
    );
  }
  addAudit({
    action: 'price_update', entityType: 'price_rule', entityId: date, workDate: date,
    actorUserId: req.user!.uid, actorName: req.user!.name, actorRole: req.user!.role,
    before, after, reason,
  });
  res.json({ ok: true, date, prices: after });
});

/** 审计痕迹查询（改账/改价/申诉处理/封批等只追加日志） */
pricesRouter.get('/audit', authRequired, (req, res) => {
  const page = Math.max(1, Number(req.query.page || 1));
  const pageSize = Math.min(100, Number(req.query.pageSize || 30));
  const entityType = req.query.entityType as string | undefined;
  const action = req.query.action as string | undefined;
  const where: string[] = [];
  const params: unknown[] = [];
  if (entityType) { where.push('entity_type=?'); params.push(entityType); }
  if (action) { where.push('action=?'); params.push(action); }
  const wsql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = get<{ n: number }>(`SELECT COUNT(*) AS n FROM audit_logs ${wsql}`, params)!.n;
  const items = all<any>(
    `SELECT * FROM audit_logs ${wsql} ORDER BY id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  ).map((a) => ({
    ...a,
    before: a.before_json ? safeJson(a.before_json) : null,
    after: a.after_json ? safeJson(a.after_json) : null,
  }));
  res.json({ items, total, page, pageSize });
});

function safeJson(s: string) {
  try { return JSON.parse(s); } catch { return s; }
}
