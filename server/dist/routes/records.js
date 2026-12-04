"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.recordsRouter = void 0;
const express_1 = require("express");
const db_1 = require("../db");
const auth_1 = require("../auth");
const grading_1 = require("../grading");
const services_1 = require("../services");
const corrections_1 = require("../corrections");
const upload_1 = require("../upload");
exports.recordsRouter = (0, express_1.Router)();
function normalizeEventAt(s) {
    if (!s || typeof s !== 'string')
        return null;
    // 接受 YYYY-MM-DDTHH:mm 或 YYYY-MM-DD HH:mm:ss
    const m = s.trim().replace('T', ' ').match(/^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (!m)
        return null;
    return `${m[1]} ${m[2]}:${m[3]}:${m[4] ?? '00'}`;
}
/** 查找疑似同一筐的已存在记录：同采茶工/日期/站点、重量极接近，且筐号相同或 25 分钟内 */
function findDupCandidate(args) {
    return (0, db_1.get)(`SELECT * FROM weigh_records
     WHERE picker_id=? AND work_date=? AND station_id=? AND status <> 'excluded'
       AND ABS(weight_jin - ?) <= 0.1
       AND (
         (? IS NOT NULL AND basket_no = ?)
         OR ABS(julianday(created_at) - julianday(?)) * 24 * 60 <= 25
       )
     ORDER BY id DESC LIMIT 1`, [args.pickerId, args.workDate, args.stationId, args.weight,
        args.basketNo ?? null, args.basketNo ?? null, args.eventAt]);
}
/** 提交前重复筐预检（平板端在填完重量后调用，给出黄色预警） */
exports.recordsRouter.post('/dup-check', auth_1.authRequired, (0, auth_1.requireRole)('admin', 'clerk'), (req, res) => {
    const b = req.body || {};
    const picker = resolvePicker(b.pickerId, b.pickerBadge);
    if (!picker) {
        res.status(404).json({ error: '采茶工不存在' });
        return;
    }
    const date = /^\d{4}-\d{2}-\d{2}$/.test(b.workDate || '') ? b.workDate : null;
    if (!date) {
        res.status(400).json({ error: '缺少工作日期' });
        return;
    }
    const stationId = req.user.role === 'clerk' ? req.user.stationId : Number(b.stationId);
    const eventAt = normalizeEventAt(b.eventAt) || (0, db_1.nowLocal)();
    const cand = findDupCandidate({
        pickerId: picker.id, workDate: date, stationId,
        weight: Number(b.weightJin) || 0, basketNo: b.basketNo || null, eventAt,
    });
    res.json({ candidate: cand ? (0, services_1.shapeRecord)(cand) : null });
});
function resolvePicker(pickerId, badge) {
    if (pickerId) {
        return (0, db_1.get)('SELECT * FROM pickers WHERE id=? AND active=1', [pickerId]);
    }
    if (badge) {
        return (0, db_1.get)('SELECT * FROM pickers WHERE upper(badge_no)=upper(?) AND active=1', [String(badge).trim()]);
    }
    return undefined;
}
/** 拍照/上传照片（在线即时上传；离线队列在有网后走 JSON photoData 兜底） */
exports.recordsRouter.post('/upload/photo', auth_1.authRequired, upload_1.uploadPhoto.single('photo'), (req, res) => {
    if (!req.file) {
        res.status(400).json({ error: '未收到图片' });
        return;
    }
    const rel = `photos/${req.file.filename}`;
    res.json({ path: rel, url: `/uploads/${rel}` });
});
/** 创建一条过秤记录（或退回记录）；client_uuid 保证离线重传幂等 */
exports.recordsRouter.post('/', auth_1.authRequired, (0, auth_1.requireRole)('admin', 'clerk'), (req, res) => {
    const b = (req.body || {});
    const u = req.user;
    // 站点：收青员只能用自己所属收青点；管理员可指定
    let stationId;
    if (u.role === 'clerk')
        stationId = u.stationId;
    else
        stationId = Number(b.stationId);
    const station = (0, db_1.get)('SELECT id FROM stations WHERE id=?', [stationId]);
    if (!station) {
        res.status(400).json({ error: '收青点不存在或未配置' });
        return;
    }
    const picker = resolvePicker(b.pickerId, b.pickerBadge);
    if (!picker) {
        res.status(404).json({ error: '工牌对应的采茶工不存在，请先在厂部建档' });
        return;
    }
    const workDate = /^\d{4}-\d{2}-\d{2}$/.test(b.workDate || '') ? b.workDate : (0, db_1.nowLocal)().slice(0, 10);
    (0, services_1.ensureDaySetup)(workDate, { id: u.uid, name: u.name, role: u.role });
    const weight = Math.round(Number(b.weightJin) * 10) / 10;
    if (!Number.isFinite(weight) || weight <= 0 || weight >= 500) {
        res.status(400).json({ error: '重量无效（应在 0~500 斤之间）' });
        return;
    }
    const sample = {
        c1: Math.max(0, Math.floor(Number(b.sample?.c1 || 0))),
        c2: Math.max(0, Math.floor(Number(b.sample?.c2 || 0))),
        c3: Math.max(0, Math.floor(Number(b.sample?.c3 || 0))),
    };
    const sampleTotal = sample.c1 + sample.c2 + sample.c3;
    const settings = (0, services_1.getSettings)();
    const suggested = (0, grading_1.classifySample)(sample, settings).grade;
    const grade = b.grade && grading_1.GRADE_MAP[b.grade] ? b.grade : suggested;
    const overridden = b.overridden || (b.grade && b.grade !== suggested) ? 1 : 0;
    const ratioC1 = sampleTotal > 0 ? Math.round((sample.c1 / sampleTotal) * 1000) / 1000 : null;
    const prices = (0, services_1.getPricesForDate)(workDate);
    const price = prices[grade];
    const isReject = !!b.reject;
    let rejectReason = null;
    let rejectDetail = null;
    let rejectPhoto = null;
    if (isReject) {
        rejectReason = ['heat_red', 'foreign', 'wet', 'other'].includes(b.reject.reason || '') ? b.reject.reason : 'other';
        rejectDetail = b.reject.detail ? String(b.reject.detail).slice(0, 500) : null;
        rejectPhoto = b.reject.photoPath || null;
        if (b.reject.photoData) {
            try {
                rejectPhoto = (0, services_1.saveDataUriPhoto)(b.reject.photoData);
            }
            catch (e) {
                res.status(400).json({ error: e.message || '照片保存失败' });
                return;
            }
        }
    }
    const zone = b.zone === 'high' || b.zone === 'low' ? b.zone : picker.zone;
    const batchId = (0, services_1.batchIdFor)(workDate, zone);
    const eventAt = normalizeEventAt(b.eventAt) || (0, db_1.nowLocal)();
    const clientUuid = b.clientUuid ? String(b.clientUuid) : null;
    // 幂等：离线队列重试 / 重复点击
    if (clientUuid) {
        const exist = (0, db_1.get)('SELECT * FROM weigh_records WHERE client_uuid=?', [clientUuid]);
        if (exist) {
            res.json({ ok: true, duplicated: true, record: (0, services_1.shapeRecord)(exist) });
            return;
        }
    }
    // 疑似同一筐重复
    let dupFlag = 0;
    let dupOfId = null;
    if (!isReject) {
        const cand = findDupCandidate({
            pickerId: picker.id, workDate, stationId, weight,
            basketNo: b.basketNo ? String(b.basketNo) : null, eventAt,
        });
        if (cand) {
            dupFlag = 1;
            dupOfId = cand.id;
        }
    }
    const amount = isReject ? 0 : Math.round(weight * price * 100) / 100;
    const source = b.source === 'offline' ? 'offline' : 'online';
    const scaleKg = b.scaleRawKg != null && Number.isFinite(Number(b.scaleRawKg)) ? Number(b.scaleRawKg) : null;
    const basketNo = b.basketNo ? String(b.basketNo).slice(0, 40) : null;
    const info = (0, db_1.run)(`INSERT INTO weigh_records
     (client_uuid, work_date, station_id, clerk_id, picker_id, garden_id, zone, basket_no,
      weight_jin, scale_raw_kg, grade, grade_suggested, sample_c1, sample_c2, sample_c3, sample_total,
      ratio_c1, overridden, price_per_jin, amount, batch_id, source, synced_at,
      dup_flag, dup_of_id, status, reject_reason, reject_detail, reject_photo, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
        clientUuid, workDate, stationId, u.uid, picker.id, picker.garden_id, zone, basketNo,
        weight, scaleKg, grade, suggested, sample.c1, sample.c2, sample.c3, sampleTotal,
        ratioC1, overridden, price, amount, batchId, source, (0, db_1.nowLocal)(),
        dupFlag, dupOfId, isReject ? 'rejected' : 'normal',
        rejectReason, rejectDetail, rejectPhoto, eventAt,
    ]);
    const id = Number(info.lastInsertRowid);
    if (source === 'offline') {
        (0, db_1.run)('UPDATE weigh_records SET synced_at=? WHERE id=?', [(0, db_1.nowLocal)(), id]);
    }
    res.status(201).json({ ok: true, record: (0, services_1.fetchRecordById)(id), dup: dupFlag === 1 });
});
/** 记录列表（收青页/管理核对用） */
exports.recordsRouter.get('/', auth_1.authRequired, (req, res) => {
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(200, Number(req.query.pageSize || 50));
    const where = [];
    const params = [];
    const q = req.query;
    if (q.date) {
        where.push('r.work_date=?');
        params.push(String(q.date));
    }
    if (q.stationId) {
        where.push('r.station_id=?');
        params.push(Number(q.stationId));
    }
    if (q.pickerId) {
        where.push('r.picker_id=?');
        params.push(Number(q.pickerId));
    }
    if (q.badge) {
        where.push('p.badge_no LIKE ?');
        params.push(`%${String(q.badge).toUpperCase()}%`);
    }
    if (q.grade) {
        where.push('r.grade=?');
        params.push(String(q.grade));
    }
    if (q.zone) {
        where.push('r.zone=?');
        params.push(String(q.zone));
    }
    if (q.status) {
        where.push('r.status=?');
        params.push(String(q.status));
    }
    if (q.dup === 'pending') {
        where.push('r.dup_flag=1 AND r.dup_resolution IS NULL');
    }
    if (q.dup === 'flagged') {
        where.push('r.dup_flag=1');
    }
    if (q.reject === '1') {
        where.push("r.status='rejected'");
    }
    if (q.q) {
        where.push('(p.name LIKE ? OR p.badge_no LIKE ? OR r.basket_no LIKE ?)');
        const kw = `%${String(q.q)}%`;
        params.push(kw, kw, kw);
    }
    // 收青员默认只看本点
    if (req.user.role === 'clerk' && q.all !== '1') {
        where.push('r.station_id=?');
        params.push(req.user.stationId);
    }
    const wsql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (0, db_1.get)(`SELECT COUNT(*) AS n FROM weigh_records r JOIN pickers p ON p.id=r.picker_id ${wsql}`, params).n;
    const rows = (0, db_1.all)(`${services_1.RECORD_SELECT} ${wsql} ORDER BY r.id DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
    res.json({ items: rows.map(services_1.shapeRecord), total, page, pageSize });
});
exports.recordsRouter.get('/:id', auth_1.authRequired, (req, res) => {
    const rec = (0, services_1.fetchRecordById)(Number(req.params.id));
    if (!rec) {
        res.status(404).json({ error: '记录不存在' });
        return;
    }
    res.json({ record: rec });
});
/** 核对改重/改级（收青员或厂里），全程审计 */
exports.recordsRouter.post('/:id/correct', auth_1.authRequired, (0, auth_1.requireRole)('admin', 'clerk'), (req, res) => {
    const id = Number(req.params.id);
    const b = req.body || {};
    const patch = {};
    if (b.weightJin != null)
        patch.weight = Number(b.weightJin);
    if (b.grade)
        patch.grade = String(b.grade);
    if (b.restoreReject)
        patch.restoreReject = true;
    if (!patch.weight && !patch.grade && !patch.restoreReject) {
        res.status(400).json({ error: '没有需要修改的字段' });
        return;
    }
    const reason = String(b.reason || '人工核对更正');
    try {
        const out = (0, corrections_1.correctRecord)(id, patch, reason, { id: req.user.uid, name: req.user.name, role: req.user.role });
        res.json({ ok: true, ...out });
    }
    catch (e) {
        res.status(400).json({ error: e.message });
    }
});
/** 疑似重复筐结论：keep 确认两条都有效 / exclude 剔除重复条 */
exports.recordsRouter.post('/:id/resolve-dup', auth_1.authRequired, (0, auth_1.requireRole)('admin', 'clerk'), (req, res) => {
    const id = Number(req.params.id);
    const resolution = req.body?.resolution === 'exclude' ? 'exclude' : 'keep';
    const reason = String(req.body?.reason || (resolution === 'exclude' ? '核对确认为同一筐重复称重，剔除' : '核对为不同筐，保留两条'));
    try {
        const out = (0, corrections_1.resolveDuplicate)(id, resolution, reason, { id: req.user.uid, name: req.user.name, role: req.user.role });
        res.json({ ok: true, ...out });
    }
    catch (e) {
        res.status(400).json({ error: e.message });
    }
});
