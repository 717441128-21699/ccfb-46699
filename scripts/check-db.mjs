import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
const db = new DatabaseSync('server/data/tea.db');
const q = (s) => db.prepare(s).all();
console.log('日期数:', q('SELECT COUNT(DISTINCT work_date) n FROM weigh_records')[0].n);
console.log('按品级(非剔除):');
console.table(q("SELECT grade, COUNT(*) c, ROUND(SUM(weight_jin),0) jin FROM weigh_records WHERE status <> 'excluded' GROUP BY grade"));
console.log('高山/低山(计酬口径):');
console.table(q(`SELECT zone, COUNT(*) baskets, ROUND(SUM(weight_jin),0) jin, ROUND(SUM(amount),0) amt
  FROM weigh_records
  WHERE status='normal' AND COALESCE(dup_resolution,'')<>'exclude'
    AND NOT(dup_flag=1 AND dup_resolution IS NULL)
  GROUP BY zone`));
console.log('待核对重复:', q('SELECT COUNT(*) n FROM weigh_records WHERE dup_flag=1 AND dup_resolution IS NULL')[0].n);
console.log('退回数:', q("SELECT reject_reason, COUNT(*) c FROM weigh_records WHERE status='rejected' GROUP BY reject_reason"));
console.log('申诉状态:', q('SELECT status, COUNT(*) c FROM appeals GROUP BY status'));
console.log('CG-0001 记录:', q("SELECT COUNT(*) n, ROUND(SUM(amount),2) amt FROM weigh_records r JOIN pickers p ON p.id=r.picker_id WHERE p.badge_no='CG-0001' AND r.status='normal'")[0]);
console.log('CG-0001 申诉:');
console.table(q("SELECT a.appeal_no, a.target_type, a.status, substr(a.content,1,30) c FROM appeals a JOIN pickers p ON p.id=a.picker_id WHERE p.badge_no='CG-0001'"));
console.log('照片文件数:', fs.readdirSync('server/uploads/photos').length);
console.log('工价 2026-03-20:', q("SELECT grade, price_per_jin FROM price_rules WHERE work_date='2026-03-20'"));
console.log('用户角色:', q('SELECT role, COUNT(*) c FROM users GROUP BY role'));
console.log('批次:', q('SELECT status, COUNT(*) c FROM batches GROUP BY status'));
