import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { all, get, run, addAudit } from './db';
import { GRADES, GRADE_MAP, DEFAULT_SETTINGS, type GradeCode } from './grading';
import { PHOTO_DIR } from './paths';

export { GRADES, GRADE_MAP, DEFAULT_SETTINGS };

/** 非赛季日期（如演示当天）首次录入时自动补的标准工价 */
export const FALLBACK_PRICES: Record<GradeCode, number> = {
  special: 12,
  bud1: 7,
  bud2: 3.5,
  duijia: 2,
};

export function getSettings(): Record<string, string> {
  const rows = all<{ key: string; value: string }>('SELECT key, value FROM settings');
  return { ...DEFAULT_SETTINGS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
}

/** 当前业务日期：播种赛季里最近一个有工价的日期（前端各页默认选它） */
export function businessDate(): string {
  const r = get<{ d: string | null }>('SELECT MAX(work_date) AS d FROM price_rules');
  return r?.d ?? new Date().toISOString().slice(0, 10);
}

export function getPricesForDate(date: string): Record<GradeCode, number> {
  const rows = all<{ grade: string; price_per_jin: number }>(
    'SELECT grade, price_per_jin FROM price_rules WHERE work_date=?',
    [date],
  );
  const out = { ...FALLBACK_PRICES } as Record<GradeCode, number>;
  for (const r of rows) out[r.grade as GradeCode] = r.price_per_jin;
  return out;
}

/** 保证某业务日期有工价和两个片区批次（现场临时选了赛季外日期也能称） */
export function ensureDaySetup(date: string, actor?: { id?: number; name?: string; role?: string }): void {
  const cnt = get<{ n: number }>('SELECT COUNT(*) AS n FROM price_rules WHERE work_date=?', [date])!.n;
  if (cnt < 4) {
    for (const g of GRADES) {
      run(
        `INSERT OR IGNORE INTO price_rules (work_date, grade, price_per_jin, updated_by) VALUES (?,?,?,?)`,
        [date, g.code, FALLBACK_PRICES[g.code], actor?.name ?? 'system'],
      );
    }
    addAudit({
      action: 'price_auto_init', entityType: 'price_rule', entityId: date,
      actorUserId: actor?.id ?? null, actorName: actor?.name ?? '系统', actorRole: actor?.role ?? 'system',
      workDate: date, after: { prices: FALLBACK_PRICES }, reason: '新业务日期尚无工价，按默认工价模板初始化',
    });
  }
  for (const zone of ['high', 'low'] as const) {
    const batchNo = `PC${date.replace(/-/g, '')}-${zone === 'high' ? 'H' : 'L'}`;
    run(
      `INSERT OR IGNORE INTO batches (batch_no, work_date, zone, product_name, status) VALUES (?,?,?,?, 'open')`,
      [batchNo, date, zone, `${zone === 'high' ? '高山' : '低山'}鲜叶批`],
    );
  }
}

export function batchIdFor(date: string, zone: 'high' | 'low'): number {
  const b = get<{ id: number }>('SELECT id FROM batches WHERE work_date=? AND zone=?', [date, zone]);
  if (b) return b.id;
  ensureDaySetup(date);
  return get<{ id: number }>('SELECT id FROM batches WHERE work_date=? AND zone=?', [date, zone])!.id;
}

/** 把 data:image/...;base64,xxx 照片落盘，返回相对 uploads 的路径 */
export function saveDataUriPhoto(dataUri: string): string | null {
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/s.exec(dataUri);
  if (!m) return null;
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1] === 'jpg' ? 'jpg' : m[1];
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 12 * 1024 * 1024) throw new Error('照片过大（上限 12MB）');
  fs.mkdirSync(PHOTO_DIR, { recursive: true });
  const file = `photo-${Date.now()}-${crypto.randomBytes(5).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(PHOTO_DIR, file), buf);
  return `photos/${file}`;
}

export function photoUrl(p: string | null | undefined): string | null {
  return p ? `/uploads/${p.replace(/^\/?uploads\//, '')}` : null;
}

export interface RecordRow extends Row {
  id: number;
  client_uuid: string | null;
  work_date: string;
  station_id: number;
  clerk_id: number;
  picker_id: number;
  garden_id: number | null;
  zone: 'high' | 'low';
  basket_no: string | null;
  weight_jin: number;
  scale_raw_kg: number | null;
  grade: GradeCode;
  grade_suggested: GradeCode | null;
  sample_c1: number;
  sample_c2: number;
  sample_c3: number;
  sample_total: number;
  ratio_c1: number | null;
  overridden: number;
  price_per_jin: number;
  amount: number;
  batch_id: number | null;
  source: 'online' | 'offline';
  synced_at: string | null;
  dup_flag: number;
  dup_of_id: number | null;
  dup_resolution: 'keep' | 'exclude' | null;
  status: 'normal' | 'rejected' | 'excluded';
  reject_reason: string | null;
  reject_detail: string | null;
  reject_photo: string | null;
  created_at: string;
  updated_at: string | null;
}

type Row = Record<string, any>;

export const RECORD_SELECT = `
  SELECT r.*,
         p.badge_no AS picker_badge, p.name AS picker_name, p.phone AS picker_phone,
         p.village AS picker_village,
         g.name AS garden_name,
         s.name AS station_name, s.code AS station_code,
         u.name AS clerk_name,
         b.batch_no AS batch_no
  FROM weigh_records r
  JOIN pickers p ON p.id = r.picker_id
  JOIN stations s ON s.id = r.station_id
  JOIN users u ON u.id = r.clerk_id
  LEFT JOIN gardens g ON g.id = r.garden_id
  LEFT JOIN batches b ON b.id = r.batch_id
`;

export function shapeRecord(r: RecordRow) {
  return {
    id: r.id,
    clientUuid: r.client_uuid,
    workDate: r.work_date,
    stationId: r.station_id,
    stationName: r.station_name,
    stationCode: r.station_code,
    clerkId: r.clerk_id,
    clerkName: r.clerk_name,
    pickerId: r.picker_id,
    pickerBadge: r.picker_badge,
    pickerName: r.picker_name,
    pickerPhone: r.picker_phone,
    pickerVillage: r.picker_village,
    gardenId: r.garden_id,
    gardenName: r.garden_name,
    zone: r.zone,
    basketNo: r.basket_no,
    weightJin: r.weight_jin,
    scaleRawKg: r.scale_raw_kg,
    grade: r.grade,
    gradeName: GRADE_MAP[r.grade]?.name ?? r.grade,
    gradeShort: GRADE_MAP[r.grade]?.short ?? r.grade,
    gradeColor: GRADE_MAP[r.grade]?.color ?? '#666',
    gradeSuggested: r.grade_suggested,
    sample: { c1: r.sample_c1, c2: r.sample_c2, c3: r.sample_c3, total: r.sample_total, ratioC1: r.ratio_c1 },
    overridden: !!r.overridden,
    pricePerJin: r.price_per_jin,
    amount: r.amount,
    batchId: r.batch_id,
    batchNo: r.batch_no,
    source: r.source,
    syncedAt: r.synced_at,
    dupFlag: !!r.dup_flag,
    dupOfId: r.dup_of_id,
    dupResolution: r.dup_resolution,
    status: r.status,
    rejectReason: r.reject_reason,
    rejectDetail: r.reject_detail,
    rejectPhoto: photoUrl(r.reject_photo),
    rejectPhotoPath: r.reject_photo,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    corrected: !!r.updated_at,
  };
}

export function fetchRecordById(id: number): ReturnType<typeof shapeRecord> | null {
  const r = get<RecordRow>(`${RECORD_SELECT} WHERE r.id=?`, [id]);
  return r ? shapeRecord(r) : null;
}

/** 计酬口径 SQL 片段（与 grading.PAYABLE_SQL 一致，这里带 r 别名） */
export const PAYABLE_WHERE = `
  r.status = 'normal'
  AND COALESCE(r.dup_resolution,'') <> 'exclude'
  AND NOT (r.dup_flag = 1 AND r.dup_resolution IS NULL)
`;

export const REJECT_REASON_LABELS: Record<string, string> = {
  heat_red: '发热发红',
  foreign: '混有异物',
  wet: '雨水过重/湿叶',
  other: '品质不达标',
};
