"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.REJECT_REASON_LABELS = exports.PAYABLE_WHERE = exports.RECORD_SELECT = exports.FALLBACK_PRICES = exports.DEFAULT_SETTINGS = exports.GRADE_MAP = exports.GRADES = void 0;
exports.getSettings = getSettings;
exports.businessDate = businessDate;
exports.getPricesForDate = getPricesForDate;
exports.ensureDaySetup = ensureDaySetup;
exports.batchIdFor = batchIdFor;
exports.saveDataUriPhoto = saveDataUriPhoto;
exports.photoUrl = photoUrl;
exports.shapeRecord = shapeRecord;
exports.fetchRecordById = fetchRecordById;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const node_crypto_1 = __importDefault(require("node:crypto"));
const db_1 = require("./db");
const grading_1 = require("./grading");
Object.defineProperty(exports, "GRADES", { enumerable: true, get: function () { return grading_1.GRADES; } });
Object.defineProperty(exports, "GRADE_MAP", { enumerable: true, get: function () { return grading_1.GRADE_MAP; } });
Object.defineProperty(exports, "DEFAULT_SETTINGS", { enumerable: true, get: function () { return grading_1.DEFAULT_SETTINGS; } });
const paths_1 = require("./paths");
/** 非赛季日期（如演示当天）首次录入时自动补的标准工价 */
exports.FALLBACK_PRICES = {
    special: 12,
    bud1: 7,
    bud2: 3.5,
    duijia: 2,
};
function getSettings() {
    const rows = (0, db_1.all)('SELECT key, value FROM settings');
    return { ...grading_1.DEFAULT_SETTINGS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
}
/** 当前业务日期：播种赛季里最近一个有工价的日期（前端各页默认选它） */
function businessDate() {
    const r = (0, db_1.get)('SELECT MAX(work_date) AS d FROM price_rules');
    return r?.d ?? new Date().toISOString().slice(0, 10);
}
function getPricesForDate(date) {
    const rows = (0, db_1.all)('SELECT grade, price_per_jin FROM price_rules WHERE work_date=?', [date]);
    const out = { ...exports.FALLBACK_PRICES };
    for (const r of rows)
        out[r.grade] = r.price_per_jin;
    return out;
}
/** 保证某业务日期有工价和两个片区批次（现场临时选了赛季外日期也能称） */
function ensureDaySetup(date, actor) {
    const cnt = (0, db_1.get)('SELECT COUNT(*) AS n FROM price_rules WHERE work_date=?', [date]).n;
    if (cnt < 4) {
        for (const g of grading_1.GRADES) {
            (0, db_1.run)(`INSERT OR IGNORE INTO price_rules (work_date, grade, price_per_jin, updated_by) VALUES (?,?,?,?)`, [date, g.code, exports.FALLBACK_PRICES[g.code], actor?.name ?? 'system']);
        }
        (0, db_1.addAudit)({
            action: 'price_auto_init', entityType: 'price_rule', entityId: date,
            actorUserId: actor?.id ?? null, actorName: actor?.name ?? '系统', actorRole: actor?.role ?? 'system',
            workDate: date, after: { prices: exports.FALLBACK_PRICES }, reason: '新业务日期尚无工价，按默认工价模板初始化',
        });
    }
    for (const zone of ['high', 'low']) {
        const batchNo = `PC${date.replace(/-/g, '')}-${zone === 'high' ? 'H' : 'L'}`;
        (0, db_1.run)(`INSERT OR IGNORE INTO batches (batch_no, work_date, zone, product_name, status) VALUES (?,?,?,?, 'open')`, [batchNo, date, zone, `${zone === 'high' ? '高山' : '低山'}鲜叶批`]);
    }
}
function batchIdFor(date, zone) {
    const b = (0, db_1.get)('SELECT id FROM batches WHERE work_date=? AND zone=?', [date, zone]);
    if (b)
        return b.id;
    ensureDaySetup(date);
    return (0, db_1.get)('SELECT id FROM batches WHERE work_date=? AND zone=?', [date, zone]).id;
}
/** 把 data:image/...;base64,xxx 照片落盘，返回相对 uploads 的路径 */
function saveDataUriPhoto(dataUri) {
    const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/s.exec(dataUri);
    if (!m)
        return null;
    const ext = m[1] === 'jpeg' ? 'jpg' : m[1] === 'jpg' ? 'jpg' : m[1];
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 12 * 1024 * 1024)
        throw new Error('照片过大（上限 12MB）');
    node_fs_1.default.mkdirSync(paths_1.PHOTO_DIR, { recursive: true });
    const file = `photo-${Date.now()}-${node_crypto_1.default.randomBytes(5).toString('hex')}.${ext}`;
    node_fs_1.default.writeFileSync(node_path_1.default.join(paths_1.PHOTO_DIR, file), buf);
    return `photos/${file}`;
}
function photoUrl(p) {
    return p ? `/uploads/${p.replace(/^\/?uploads\//, '')}` : null;
}
exports.RECORD_SELECT = `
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
function shapeRecord(r) {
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
        gradeName: grading_1.GRADE_MAP[r.grade]?.name ?? r.grade,
        gradeShort: grading_1.GRADE_MAP[r.grade]?.short ?? r.grade,
        gradeColor: grading_1.GRADE_MAP[r.grade]?.color ?? '#666',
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
function fetchRecordById(id) {
    const r = (0, db_1.get)(`${exports.RECORD_SELECT} WHERE r.id=?`, [id]);
    return r ? shapeRecord(r) : null;
}
/** 计酬口径 SQL 片段（与 grading.PAYABLE_SQL 一致，这里带 r 别名） */
exports.PAYABLE_WHERE = `
  r.status = 'normal'
  AND COALESCE(r.dup_resolution,'') <> 'exclude'
  AND NOT (r.dup_flag = 1 AND r.dup_resolution IS NULL)
`;
exports.REJECT_REASON_LABELS = {
    heat_red: '发热发红',
    foreign: '混有异物',
    wet: '雨水过重/湿叶',
    other: '品质不达标',
};
