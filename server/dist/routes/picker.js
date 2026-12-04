"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.pickerRouter = void 0;
const express_1 = require("express");
const db_1 = require("../db");
const auth_1 = require("../auth");
const grading_1 = require("../grading");
const services_1 = require("../services");
exports.pickerRouter = (0, express_1.Router)();
/**
 * 采茶工手机端查账：档案 + 赛季汇总 + 每日各级斤数/工钱 + 全部筐记录 + 退回记录。
 * 工钱口径：记录重量 × 当天该级【现行工价】（工价调整/申诉改账后自动反映）；
 * 疑似重复待核对条目不进计酬汇总，但在记录列表里带状态展示。
 */
exports.pickerRouter.get('/overview', auth_1.authRequired, (0, auth_1.requireRole)('picker'), (req, res) => {
    const pid = req.user.pickerId;
    const profile = (0, db_1.get)(`SELECT p.*, g.name AS garden_name FROM pickers p LEFT JOIN gardens g ON g.id=p.garden_id WHERE p.id=?`, [pid]);
    if (!profile) {
        res.status(404).json({ error: '采茶工档案不存在' });
        return;
    }
    // 记录 + 当天现行工价核算金额
    const rows = (0, db_1.all)(`SELECT r.*, pr.price_per_jin AS current_price,
            ROUND(r.weight_jin * COALESCE(pr.price_per_jin, r.price_per_jin), 2) AS current_amount,
            p.badge_no AS picker_badge, p.name AS picker_name,
            g.name AS garden_name, s.name AS station_name, u.name AS clerk_name, b.batch_no AS batch_no
     FROM weigh_records r
     JOIN pickers p ON p.id=r.picker_id
     JOIN stations s ON s.id=r.station_id
     JOIN users u ON u.id=r.clerk_id
     LEFT JOIN gardens g ON g.id=r.garden_id
     LEFT JOIN batches b ON b.id=r.batch_id
     LEFT JOIN price_rules pr ON pr.work_date=r.work_date AND pr.grade=r.grade
     WHERE r.picker_id=?
     ORDER BY r.id DESC`, [pid]);
    const isPayable = (r) => r.status === 'normal' &&
        r.dup_resolution !== 'exclude' &&
        !(r.dup_flag === 1 && r.dup_resolution == null);
    const dayMap = new Map();
    const ensureDay = (date) => {
        if (!dayMap.has(date)) {
            const grades = {};
            for (const g of grading_1.GRADES)
                grades[g.code] = { jin: 0, amount: 0, baskets: 0, price: 0 };
            dayMap.set(date, { date, grades, totalJin: 0, totalAmount: 0, baskets: 0, rejected: 0, rejectJin: 0, pendingJin: 0, pendingAmount: 0 });
        }
        return dayMap.get(date);
    };
    let totalJin = 0, totalAmount = 0, basketCount = 0, rejectedCount = 0, rejectJin = 0;
    let pendingJin = 0, pendingAmount = 0;
    for (const r of rows) {
        const day = ensureDay(r.work_date);
        if (r.status === 'rejected') {
            day.rejected += 1;
            day.rejectJin += r.weight_jin;
            rejectedCount += 1;
            rejectJin += r.weight_jin;
            continue;
        }
        if (r.dup_flag === 1 && r.dup_resolution == null) {
            day.pendingJin += r.weight_jin;
            day.pendingAmount += r.current_amount;
            pendingJin += r.weight_jin;
            pendingAmount += r.current_amount;
            continue;
        }
        if (r.dup_resolution === 'exclude' || r.status === 'excluded')
            continue;
        const gd = day.grades[r.grade];
        gd.jin = Math.round((gd.jin + r.weight_jin) * 10) / 10;
        gd.amount = Math.round((gd.amount + r.current_amount) * 100) / 100;
        gd.baskets += 1;
        gd.price = r.current_price ?? r.price_per_jin;
        day.totalJin = Math.round((day.totalJin + r.weight_jin) * 10) / 10;
        day.totalAmount = Math.round((day.totalAmount + r.current_amount) * 100) / 100;
        day.baskets += 1;
        totalJin = Math.round((totalJin + r.weight_jin) * 10) / 10;
        totalAmount = Math.round((totalAmount + r.current_amount) * 100) / 100;
        basketCount += 1;
    }
    const daily = [...dayMap.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
    // 申诉数
    const appealStat = (0, db_1.get)(`SELECT COUNT(*) AS total, SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending FROM appeals WHERE picker_id=?`, [pid]);
    res.json({
        profile: {
            id: profile.id,
            badgeNo: profile.badge_no,
            name: profile.name,
            phone: profile.phone,
            village: profile.village,
            gardenId: profile.garden_id,
            gardenName: profile.garden_name,
            zone: profile.zone,
        },
        totals: {
            totalJin,
            totalAmount: Math.round(totalAmount * 100) / 100,
            basketCount,
            rejectedCount,
            rejectJin: Math.round(rejectJin * 10) / 10,
            pendingJin: Math.round(pendingJin * 10) / 10,
            pendingAmount: Math.round(pendingAmount * 100) / 100,
            appealTotal: appealStat?.total ?? 0,
            appealPending: appealStat?.pending ?? 0,
        },
        daily,
        records: rows.map((r) => ({
            ...(0, services_1.shapeRecord)(r),
            currentAmount: Math.round(r.current_amount * 100) / 100,
            currentPrice: r.current_price ?? r.price_per_jin,
            payable: isPayable(r),
        })),
    });
});
