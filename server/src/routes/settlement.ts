import { Router } from 'express';
import { all, get, run, addAudit } from '../db';
import { authRequired, requireRole, type AuthedRequest } from '../auth';
import { GRADES } from '../grading';
import { businessDate } from '../services';

export const settlementRouter = Router();

/** 所有采茶日期的结算概览（日期选择器用） */
settlementRouter.get('/dates', authRequired, (_req, res) => {
  const agg = all<any>(
    `SELECT r.work_date AS d, r.grade AS grade,
            COUNT(*) AS baskets,
            SUM(r.weight_jin) AS jin,
            SUM(r.weight_jin * COALESCE(pr.price_per_jin, r.price_per_jin)) AS amount
     FROM weigh_records r
     LEFT JOIN price_rules pr ON pr.work_date=r.work_date AND pr.grade=r.grade
     WHERE r.status='normal' AND COALESCE(r.dup_resolution,'')<>'exclude'
       AND NOT (r.dup_flag=1 AND r.dup_resolution IS NULL)
     GROUP BY r.work_date, r.grade`,
  );
  const pend = all<any>(
    `SELECT work_date AS d, COUNT(*) AS n, COALESCE(SUM(weight_jin),0) AS jin
     FROM weigh_records WHERE dup_flag=1 AND dup_resolution IS NULL AND status='normal'
     GROUP BY work_date`,
  );
  const batches = all<any>(`SELECT work_date AS d,
      SUM(CASE WHEN status='sealed' THEN 1 ELSE 0 END) AS sealed, COUNT(*) AS total
    FROM batches GROUP BY work_date`);
  const pendMap = new Map(pend.map((p) => [p.d, p]));
  const batchMap = new Map(batches.map((b) => [b.d, b]));
  const map = new Map<string, any>();
  for (const a of agg) {
    if (!map.has(a.d)) map.set(a.d, { date: a.d, totalJin: 0, totalAmount: 0, baskets: 0 });
    const m = map.get(a.d)!;
    m.totalJin += a.jin; m.totalAmount += a.amount; m.baskets += a.baskets;
  }
  const items = [...map.values()].sort((a, b) => (a.date < b.date ? 1 : -1)).map((m) => ({
    date: m.date,
    totalJin: Math.round(m.totalJin * 10) / 10,
    totalAmount: Math.round(m.totalAmount * 100) / 100,
    baskets: m.baskets,
    dupPending: pendMap.get(m.date)?.n ?? 0,
    dupPendingJin: Math.round((pendMap.get(m.date)?.jin ?? 0) * 10) / 10,
    sealedBatches: batchMap.get(m.date)?.sealed ?? 0,
    batchTotal: batchMap.get(m.date)?.total ?? 0,
  }));
  res.json({ items, businessDate: businessDate() });
});

/** 某日完整结算：工价、批次-品级、茶园-片区、品级合计、采茶工工资表、待核对/退回 */
settlementRouter.get('/', authRequired, (req, res) => {
  const date = String(req.query.date || businessDate());
  const pricesRows = all<any>('SELECT grade, price_per_jin FROM price_rules WHERE work_date=?', [date]);
  const prices: Record<string, number> = {};
  for (const g of GRADES) prices[g.code] = pricesRows.find((r) => r.grade === g.code)?.price_per_jin ?? 0;

  // 计酬明细 CTE（现行工价核算）
  const payable = all<any>(
    `SELECT r.*, COALESCE(pr.price_per_jin, r.price_per_jin) AS cur_price,
            r.weight_jin * COALESCE(pr.price_per_jin, r.price_per_jin) AS cur_amount
     FROM weigh_records r
     LEFT JOIN price_rules pr ON pr.work_date=r.work_date AND pr.grade=r.grade
     WHERE r.work_date=?
       AND r.status='normal'
       AND COALESCE(r.dup_resolution,'') <> 'exclude'
       AND NOT (r.dup_flag=1 AND r.dup_resolution IS NULL)`,
    [date],
  );

  // 品级合计
  const gradeTotals = GRADES.map((g) => {
    const rows = payable.filter((r) => r.grade === g.code);
    return {
      grade: g.code, gradeName: g.name, color: g.color, price: prices[g.code],
      baskets: rows.length,
      jin: Math.round(rows.reduce((s, r) => s + r.weight_jin, 0) * 10) / 10,
      amount: Math.round(rows.reduce((s, r) => s + r.cur_amount, 0) * 100) / 100,
    };
  });
  const totalJin = Math.round(payable.reduce((s, r) => s + r.weight_jin, 0) * 10) / 10;
  const totalAmount = Math.round(payable.reduce((s, r) => s + r.cur_amount, 0) * 100) / 100;

  // 批次（每天每片区一个）× 品级
  const batches = all<any>('SELECT * FROM batches WHERE work_date=? ORDER BY zone', [date]);
  const batchGroups = batches.map((b) => {
    const rows = payable.filter((r) => r.zone === b.zone);
    const grades = GRADES.map((g) => {
      const gr = rows.filter((r) => r.grade === g.code);
      return {
        grade: g.code, gradeName: g.name, color: g.color, price: prices[g.code],
        baskets: gr.length,
        jin: Math.round(gr.reduce((s, r) => s + r.weight_jin, 0) * 10) / 10,
        amount: Math.round(gr.reduce((s, r) => s + r.cur_amount, 0) * 100) / 100,
      };
    }).filter((g) => g.baskets > 0);
    return {
      id: b.id, batchNo: b.batch_no, zone: b.zone, productName: b.product_name,
      status: b.status, sealedAt: b.sealed_at,
      baskets: rows.length,
      jin: Math.round(rows.reduce((s, r) => s + r.weight_jin, 0) * 10) / 10,
      amount: Math.round(rows.reduce((s, r) => s + r.cur_amount, 0) * 100) / 100,
      grades,
    };
  });

  // 茶园 × 高山/低山
  const gardenMap = new Map<string, any>();
  for (const r of payable) {
    const key = `${r.zone}|${r.garden_id ?? 0}`;
    if (!gardenMap.has(key)) gardenMap.set(key, {
      zone: r.zone, gardenId: r.garden_id, gardenName: r.garden_name || '未分配茶园',
      baskets: 0, jin: 0, amount: 0,
    });
    const m = gardenMap.get(key)!;
    m.baskets += 1; m.jin += r.weight_jin; m.amount += r.cur_amount;
  }
  const gardenGroups = [...gardenMap.values()].map((m) => ({
    ...m, jin: Math.round(m.jin * 10) / 10, amount: Math.round(m.amount * 100) / 100,
  })).sort((a, b) => (a.zone === b.zone ? a.gardenName.localeCompare(b.gardenName) : a.zone < b.zone ? -1 : 1));

  // 采茶工工资表
  const pickerMap = new Map<number, any>();
  for (const r of payable) {
    if (!pickerMap.has(r.picker_id)) {
      pickerMap.set(r.picker_id, {
        pickerId: r.picker_id, badgeNo: r.picker_badge, name: r.picker_name,
        zone: r.zone, gardenName: r.garden_name,
        baskets: 0,
        grades: { special: 0, bud1: 0, bud2: 0, duijia: 0 } as Record<string, number>,
        jin: 0, amount: 0,
      });
    }
    const m = pickerMap.get(r.picker_id)!;
    m.baskets += 1;
    m.grades[r.grade] = Math.round((m.grades[r.grade] + r.weight_jin) * 10) / 10;
    m.jin = Math.round((m.jin + r.weight_jin) * 10) / 10;
    m.amount += r.cur_amount;
  }
  const pickers = [...pickerMap.values()]
    .map((m) => ({ ...m, amount: Math.round(m.amount * 100) / 100 }))
    .sort((a, b) => b.amount - a.amount);

  // 待核对重复 / 退回
  const dupPending = get<any>(
    `SELECT COUNT(*) AS n, COALESCE(ROUND(SUM(weight_jin),1),0) AS jin,
            COALESCE(ROUND(SUM(weight_jin*COALESCE((SELECT price_per_jin FROM price_rules pr WHERE pr.work_date=weigh_records.work_date AND pr.grade=weigh_records.grade), price_per_jin)),2),0) AS amount
     FROM weigh_records WHERE work_date=? AND dup_flag=1 AND dup_resolution IS NULL AND status='normal'`,
    [date],
  );
  const rejected = get<any>(
    `SELECT COUNT(*) AS n, COALESCE(ROUND(SUM(weight_jin),1),0) AS jin
     FROM weigh_records WHERE work_date=? AND status='rejected'`,
    [date],
  );

  const pendingAppeals = get<{ n: number }>(`SELECT COUNT(*) AS n FROM appeals WHERE status='pending'`);

  res.json({
    date,
    prices,
    grades: GRADES,
    totals: {
      baskets: payable.length,
      totalJin,
      totalAmount,
      pickerCount: pickers.length,
      dupPending: dupPending.n ?? 0,
      dupPendingJin: dupPending.jin ?? 0,
      dupPendingAmount: dupPending.amount ?? 0,
      rejectedBaskets: rejected.n ?? 0,
      rejectedJin: rejected.jin ?? 0,
      pendingAppeals: pendingAppeals?.n ?? 0,
    },
    gradeTotals,
    batchGroups,
    gardenGroups,
    pickers,
  });
});

/** 导出当日工资 CSV（Excel 可直接打开，带 BOM） */
settlementRouter.get('/export.csv', authRequired, requireRole('admin', 'clerk'), (req, res) => {
  const date = String(req.query.date || businessDate());
  const rows = all<any>(
    `SELECT p.badge_no, p.name, p.zone, g.name AS garden_name,
            SUM(CASE WHEN r.grade='special' THEN r.weight_jin ELSE 0 END) AS special_jin,
            SUM(CASE WHEN r.grade='bud1' THEN r.weight_jin ELSE 0 END) AS bud1_jin,
            SUM(CASE WHEN r.grade='bud2' THEN r.weight_jin ELSE 0 END) AS bud2_jin,
            SUM(CASE WHEN r.grade='duijia' THEN r.weight_jin ELSE 0 END) AS duijia_jin,
            SUM(r.weight_jin) AS total_jin,
            SUM(r.weight_jin * COALESCE(pr.price_per_jin, r.price_per_jin)) AS amount,
            COUNT(*) AS baskets
     FROM weigh_records r
     JOIN pickers p ON p.id=r.picker_id
     LEFT JOIN gardens g ON g.id=p.garden_id
     LEFT JOIN price_rules pr ON pr.work_date=r.work_date AND pr.grade=r.grade
     WHERE r.work_date=? AND r.status='normal'
       AND COALESCE(r.dup_resolution,'')<>'exclude'
       AND NOT (r.dup_flag=1 AND r.dup_resolution IS NULL)
     GROUP BY r.picker_id ORDER BY amount DESC`,
    [date],
  );
  const header = ['工牌号', '姓名', '片区', '茶园', '特级(斤)', '一芽一叶(斤)', '一芽两叶(斤)', '对夹叶(斤)', '总斤数', '工钱(元)', '筐数'];
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [header.join(',')];
  for (const r of rows) {
    lines.push([
      r.badge_no, r.name, r.zone === 'high' ? '高山' : '低山', r.garden_name || '',
      round1(r.special_jin), round1(r.bud1_jin), round1(r.bud2_jin), round1(r.duijia_jin),
      round1(r.total_jin), round2(r.amount), r.baskets,
    ].map(esc).join(','));
  }
  const csv = '﻿' + lines.join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="settlement-${date}.csv"`);
  res.send(csv);
});

/** 确认当日结算：封批 + 审计留痕 */
settlementRouter.post('/confirm', authRequired, requireRole('admin'), (req: AuthedRequest, res) => {
  const date = String(req.body?.date || businessDate());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { res.status(400).json({ error: '日期无效' }); return; }
  const info = run(
    `UPDATE batches SET status='sealed', sealed_at=datetime('now','localtime')
     WHERE work_date=? AND status='open'`,
    [date],
  );
  const t = get<any>(
    `SELECT COUNT(*) AS baskets, COALESCE(ROUND(SUM(r.weight_jin),1),0) AS jin,
            COALESCE(ROUND(SUM(r.weight_jin*COALESCE(pr.price_per_jin,r.price_per_jin)),2),0) AS amount,
            COUNT(DISTINCT r.picker_id) AS pickers
     FROM weigh_records r LEFT JOIN price_rules pr ON pr.work_date=r.work_date AND pr.grade=r.grade
     WHERE r.work_date=? AND r.status='normal'
       AND COALESCE(r.dup_resolution,'')<>'exclude'
       AND NOT (r.dup_flag=1 AND r.dup_resolution IS NULL)`,
    [date],
  );
  addAudit({
    action: 'settlement_confirm', entityType: 'settlement', entityId: date, workDate: date,
    actorUserId: req.user!.uid, actorName: req.user!.name, actorRole: req.user!.role,
    after: { sealedBatches: Number(info.changes), ...t },
    reason: String(req.body?.reason || '当日收青、品级、工价、申诉核对完成，确认结算并封批'),
  });
  res.json({ ok: true, sealedBatches: Number(info.changes), totals: t });
});

function round1(v: unknown) { return Math.round(Number(v || 0) * 10) / 10; }
function round2(v: unknown) { return Math.round(Number(v || 0) * 100) / 100; }
