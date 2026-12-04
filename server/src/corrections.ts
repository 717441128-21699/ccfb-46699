import { get, run, addAudit } from './db';
import { GRADE_MAP, type GradeCode } from './grading';
import { getPricesForDate, fetchRecordById, type RecordRow } from './services';

export interface CorrectionPatch {
  weight?: number;
  grade?: GradeCode;
  restoreReject?: boolean; // 撤销整筐退回，恢复计酬
}

export interface Actor {
  id: number;
  name: string;
  role: 'admin' | 'clerk' | 'picker' | 'system';
}

/**
 * 统一改账入口：称重页核对改重/改级、申诉处理改账都走这里。
 * 每次修改都把前后值写入 audit_logs（只追加），并刷新 updated_at。
 */
export function correctRecord(recordId: number, patch: CorrectionPatch, reason: string, actor: Actor) {
  const r = get<RecordRow>('SELECT * FROM weigh_records WHERE id=?', [recordId]);
  if (!r) throw new Error('记录不存在');

  const before = {
    weight_jin: r.weight_jin,
    grade: r.grade,
    grade_name: GRADE_MAP[r.grade]?.name,
    price_per_jin: r.price_per_jin,
    amount: r.amount,
    status: r.status,
    reject_reason: r.reject_reason,
    dup_resolution: r.dup_resolution,
  };

  const weight = patch.weight != null ? Math.round(Number(patch.weight) * 10) / 10 : r.weight_jin;
  if (!(weight > 0 && weight < 500)) throw new Error('重量数值不合理');

  let grade: GradeCode = patch.grade ?? r.grade;
  if (patch.grade && !GRADE_MAP[patch.grade]) throw new Error('品级无效');

  let status = r.status;
  if (patch.restoreReject && r.status === 'rejected') status = 'normal';

  // 工价：改级时按当天该级工价重取；否则沿用记录快照价（改重不动单价）
  let price = r.price_per_jin;
  if (patch.grade && patch.grade !== r.grade) {
    price = getPricesForDate(r.work_date)[grade];
  }
  const amount = status === 'normal' ? Math.round(weight * price * 100) / 100 : 0;

  run(
    `UPDATE weigh_records
       SET weight_jin=?, grade=?, price_per_jin=?, amount=?, status=?, updated_at=datetime('now','localtime')
     WHERE id=?`,
    [weight, grade, price, amount, status, recordId],
  );

  addAudit({
    action: 'record_correct', entityType: 'weigh_record', entityId: String(recordId),
    actorUserId: actor.id || null, actorName: actor.name, actorRole: actor.role, workDate: r.work_date,
    before,
    after: { weight_jin: weight, grade, grade_name: GRADE_MAP[grade]?.name, price_per_jin: price, amount, status },
    reason,
  });

  return { before, after: { weight_jin: weight, grade, price_per_jin: price, amount, status }, record: fetchRecordById(recordId)! };
}

/** 重复筐核对结论 */
export function resolveDuplicate(recordId: number, resolution: 'keep' | 'exclude', reason: string, actor: Actor) {
  const r = get<RecordRow>('SELECT * FROM weigh_records WHERE id=?', [recordId]);
  if (!r) throw new Error('记录不存在');
  const before = { dup_flag: r.dup_flag, dup_of_id: r.dup_of_id, dup_resolution: r.dup_resolution, status: r.status };
  const status = resolution === 'exclude' ? 'excluded' : 'normal';
  run(
    `UPDATE weigh_records SET dup_resolution=?, status=?, updated_at=datetime('now','localtime') WHERE id=?`,
    [resolution, status, recordId],
  );
  addAudit({
    action: 'duplicate_resolve', entityType: 'weigh_record', entityId: String(recordId),
    actorUserId: actor.id || null, actorName: actor.name, actorRole: actor.role, workDate: r.work_date,
    before, after: { dup_resolution: resolution, status }, reason,
  });
  return { record: fetchRecordById(recordId)! };
}
