"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.appealsRouter = void 0;
const express_1 = require("express");
const db_1 = require("../db");
const auth_1 = require("../auth");
const services_1 = require("../services");
const corrections_1 = require("../corrections");
exports.appealsRouter = (0, express_1.Router)();
function shapeAppeal(a) {
    return {
        id: a.id,
        appealNo: a.appeal_no,
        pickerId: a.picker_id,
        pickerBadge: a.picker_badge,
        pickerName: a.picker_name,
        recordId: a.record_id,
        targetType: a.target_type,
        content: a.content,
        expectedValue: a.expected_value,
        photo: (0, services_1.photoUrl)(a.photo_path),
        status: a.status,
        reply: a.reply,
        reviewerId: a.reviewer_id,
        handledByName: a.handled_by_name,
        createdAt: a.created_at,
        handledAt: a.handled_at,
        record: a.rec_id ? {
            id: a.rec_id,
            workDate: a.rec_work_date,
            createdAt: a.rec_created_at,
            basketNo: a.rec_basket_no,
            weightJin: a.rec_weight,
            grade: a.rec_grade,
            gradeName: a.rec_grade_name,
            status: a.rec_status,
            rejectReason: a.rec_reject_reason,
            rejectPhoto: (0, services_1.photoUrl)(a.rec_reject_photo),
            amount: a.rec_amount,
        } : null,
    };
}
const APPEAL_SELECT = `
  SELECT a.*, p.badge_no AS picker_badge, p.name AS picker_name,
         r.id AS rec_id, r.work_date AS rec_work_date, r.created_at AS rec_created_at, r.basket_no AS rec_basket_no,
         r.weight_jin AS rec_weight, r.grade AS rec_grade, r.status AS rec_status,
         r.reject_reason AS rec_reject_reason, r.reject_photo AS rec_reject_photo, r.amount AS rec_amount,
         (SELECT name FROM (SELECT grade, name FROM (SELECT 'special' AS grade, '特级' AS name UNION ALL SELECT 'bud1','一芽一叶' UNION ALL SELECT 'bud2','一芽两叶' UNION ALL SELECT 'duijia','对夹叶')) WHERE grade=r.grade) AS rec_grade_name
  FROM appeals a
  JOIN pickers p ON p.id = a.picker_id
  LEFT JOIN weigh_records r ON r.id = a.record_id
`;
/** 采茶工：我的申诉列表 */
exports.appealsRouter.get('/mine', auth_1.authRequired, (0, auth_1.requireRole)('picker'), (req, res) => {
    const items = (0, db_1.all)(`${APPEAL_SELECT} WHERE a.picker_id=? ORDER BY a.id DESC`, [req.user.pickerId]);
    res.json({ items: items.map(shapeAppeal) });
});
/** 采茶工：提交申诉（可带照片 dataURL） */
exports.appealsRouter.post('/', auth_1.authRequired, (0, auth_1.requireRole)('picker'), (req, res) => {
    const b = req.body || {};
    const pickerId = req.user.pickerId;
    const targetType = ['weight', 'grade', 'reject', 'batch', 'other'].includes(b.targetType) ? b.targetType : 'other';
    const content = String(b.content || '').trim();
    if (content.length < 5) {
        res.status(400).json({ error: '请填写至少 5 个字的申诉说明' });
        return;
    }
    let recordId = null;
    if (b.recordId) {
        const r = (0, db_1.get)('SELECT id, picker_id FROM weigh_records WHERE id=?', [Number(b.recordId)]);
        if (!r || r.picker_id !== pickerId) {
            res.status(404).json({ error: '关联记录不存在或不属于当前工牌' });
            return;
        }
        recordId = r.id;
    }
    let photoPath = null;
    if (b.photoData) {
        try {
            photoPath = (0, services_1.saveDataUriPhoto)(String(b.photoData));
        }
        catch (e) {
            res.status(400).json({ error: e.message });
            return;
        }
    }
    else if (b.photoPath) {
        photoPath = String(b.photoPath);
    }
    const d = (0, db_1.nowLocal)().slice(0, 10).replace(/-/g, '');
    const seq = (0, db_1.get)("SELECT COUNT(*) AS n FROM appeals WHERE appeal_no LIKE ?", [`AP${d}-%`]).n + 1;
    const appealNo = `AP${d}-${String(seq).padStart(3, '0')}`;
    const info = (0, db_1.run)(`INSERT INTO appeals (appeal_no, picker_id, record_id, target_type, content, expected_value, photo_path, status)
     VALUES (?,?,?,?,?,?,?, 'pending')`, [appealNo, pickerId, recordId, targetType, content.slice(0, 1000), b.expectedValue ? String(b.expectedValue).slice(0, 200) : null, photoPath]);
    const a = (0, db_1.get)(`${APPEAL_SELECT} WHERE a.id=?`, [Number(info.lastInsertRowid)]);
    res.status(201).json({ ok: true, appeal: shapeAppeal(a) });
});
/** 管理端/收青员：申诉列表 */
exports.appealsRouter.get('/', auth_1.authRequired, (0, auth_1.requireRole)('admin', 'clerk'), (req, res) => {
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(100, Number(req.query.pageSize || 50));
    const where = [];
    const params = [];
    if (req.query.status && req.query.status !== 'all') {
        where.push('a.status=?');
        params.push(String(req.query.status));
    }
    else if (!req.query.status) {
        where.push("a.status='pending'");
    }
    if (req.query.type) {
        where.push('a.target_type=?');
        params.push(String(req.query.type));
    }
    if (req.query.q) {
        where.push('(p.name LIKE ? OR p.badge_no LIKE ? OR a.appeal_no LIKE ?)');
        const kw = `%${String(req.query.q)}%`;
        params.push(kw, kw, kw);
    }
    const wsql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (0, db_1.get)(`SELECT COUNT(*) AS n FROM appeals a JOIN pickers p ON p.id=a.picker_id ${wsql}`, params).n;
    const pendingTotal = (0, db_1.get)("SELECT COUNT(*) AS n FROM appeals WHERE status='pending'").n;
    const rows = (0, db_1.all)(`${APPEAL_SELECT} ${wsql} ORDER BY CASE a.status WHEN 'pending' THEN 0 ELSE 1 END, a.id DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
    res.json({ items: rows.map(shapeAppeal), total, pendingTotal, page, pageSize });
});
/** 处理申诉：可同时提交改账（重量/品级/撤销退回），所有动作留痕 */
exports.appealsRouter.post('/:id/handle', auth_1.authRequired, (0, auth_1.requireRole)('admin', 'clerk'), (req, res) => {
    const id = Number(req.params.id);
    const a = (0, db_1.get)('SELECT * FROM appeals WHERE id=?', [id]);
    if (!a) {
        res.status(404).json({ error: '申诉不存在' });
        return;
    }
    if (a.status !== 'pending') {
        res.status(400).json({ error: '该申诉已处理' });
        return;
    }
    const b = req.body || {};
    const reply = String(b.reply || '').trim();
    if (!reply) {
        res.status(400).json({ error: '请填写核对结论/回复说明' });
        return;
    }
    let corrected = null;
    if (b.correction && a.record_id) {
        const c = b.correction;
        const patch = {};
        if (c.weightJin != null && c.weightJin !== '')
            patch.weight = Number(c.weightJin);
        if (c.grade)
            patch.grade = String(c.grade);
        if (c.restoreReject)
            patch.restoreReject = true;
        if (Object.keys(patch).length) {
            try {
                corrected = (0, corrections_1.correctRecord)(a.record_id, patch, `申诉 ${a.appeal_no} 核对改账：${reply}`, {
                    id: req.user.uid, name: req.user.name, role: req.user.role,
                });
            }
            catch (e) {
                res.status(400).json({ error: `改账失败：${e.message}` });
                return;
            }
        }
    }
    const decision = corrected ? 'adjusted' : (b.decision === 'approved' ? 'approved' : 'rejected');
    (0, db_1.run)(`UPDATE appeals SET status=?, reply=?, reviewer_id=?, handled_at=datetime('now','localtime'), handled_by_name=? WHERE id=?`, [decision, reply.slice(0, 1000), req.user.uid, req.user.name, id]);
    // 申诉处理本身也写审计（改账细节已由 correctRecord 记录）
    (0, db_1.addAudit)({
        action: 'appeal_handle', entityType: 'appeal', entityId: String(id),
        actorUserId: req.user.uid, actorName: req.user.name, actorRole: req.user.role,
        workDate: (0, db_1.nowLocal)().slice(0, 10),
        before: { appeal_no: a.appeal_no, status: 'pending' },
        after: { appeal_no: a.appeal_no, status: decision, reply, corrected: !!corrected },
        reason: reply,
    });
    const fresh = (0, db_1.get)(`${APPEAL_SELECT} WHERE a.id=?`, [id]);
    res.json({ ok: true, appeal: shapeAppeal(fresh), corrected: corrected?.record ? corrected.record : null });
});
/** 单条申诉详情（含完整记录） */
exports.appealsRouter.get('/:id', auth_1.authRequired, (req, res) => {
    const a = (0, db_1.get)(`${APPEAL_SELECT} WHERE a.id=?`, [Number(req.params.id)]);
    if (!a) {
        res.status(404).json({ error: '申诉不存在' });
        return;
    }
    // 采茶工只能看自己的
    if (req.user.role === 'picker' && a.picker_id !== req.user.pickerId) {
        res.status(403).json({ error: '无权查看' });
        return;
    }
    const shaped = shapeAppeal(a);
    res.json({ appeal: a.record_id ? { ...shaped, recordFull: (0, services_1.fetchRecordById)(a.record_id) } : shaped });
});
