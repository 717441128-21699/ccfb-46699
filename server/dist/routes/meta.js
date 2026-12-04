"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.metaRouter = void 0;
const express_1 = require("express");
const db_1 = require("../db");
const auth_1 = require("../auth");
const services_1 = require("../services");
exports.metaRouter = (0, express_1.Router)();
/** 前端初始化元数据：品级定义、设置、茶园、收青点、业务日期、当天工价 */
exports.metaRouter.get('/meta', auth_1.authRequired, (_req, res) => {
    const settings = (0, services_1.getSettings)();
    const bDate = (0, services_1.businessDate)();
    res.json({
        grades: services_1.GRADES,
        settings,
        businessDate: bDate,
        today: new Date().toISOString().slice(0, 10),
        prices: (0, services_1.getPricesForDate)(bDate),
        gardens: (0, db_1.all)(`SELECT g.*,
        (SELECT COUNT(*) FROM pickers p WHERE p.garden_id=g.id) AS picker_count
      FROM gardens g ORDER BY g.id`),
        stations: (0, db_1.all)(`SELECT s.*, u.name AS clerk_name, u.id AS clerk_user_id
      FROM stations s LEFT JOIN users u ON u.station_id=s.id AND u.role='clerk' AND u.active=1
      ORDER BY s.id`),
        seasonDates: (0, db_1.all)('SELECT DISTINCT work_date FROM price_rules ORDER BY work_date').map((r) => r.work_date),
    });
});
/** 收青页扫工牌后查采茶工档案 + 指定日期已交筐数/斤数 */
exports.metaRouter.get('/pickers/by-badge/:badge', auth_1.authRequired, (req, res) => {
    const badge = String(req.params.badge).trim().toUpperCase();
    const date = String(req.query.date || (0, services_1.businessDate)());
    const p = (0, db_1.get)(`SELECT p.*, g.name AS garden_name FROM pickers p
     LEFT JOIN gardens g ON g.id=p.garden_id
     WHERE upper(p.badge_no)=? AND p.active=1`, [badge]);
    if (!p) {
        res.status(404).json({ error: `工牌 ${badge} 未找到采茶工档案` });
        return;
    }
    const stat = (0, db_1.get)(`SELECT COUNT(*) AS baskets, COALESCE(ROUND(SUM(weight_jin),1),0) AS jin,
            COALESCE(ROUND(SUM(amount),2),0) AS amount
     FROM weigh_records
     WHERE picker_id=? AND work_date=? AND status='normal'
       AND COALESCE(dup_resolution,'')<>'exclude'
       AND NOT(dup_flag=1 AND dup_resolution IS NULL)`, [p.id, date]);
    const rejectStat = (0, db_1.get)(`SELECT COUNT(*) AS rejected_baskets FROM weigh_records WHERE picker_id=? AND work_date=? AND status='rejected'`, [p.id, date]);
    res.json({
        picker: {
            id: p.id,
            badgeNo: p.badge_no,
            name: p.name,
            phone: p.phone,
            village: p.village,
            gardenId: p.garden_id,
            gardenName: p.garden_name,
            zone: p.zone,
        },
        date,
        today: { ...stat, ...rejectStat },
    });
});
/** 采茶工全量目录（收青平板首次在线时缓存到本机，离线扫工牌也能解析） */
exports.metaRouter.get('/pickers/directory', auth_1.authRequired, (_req, res) => {
    const items = (0, db_1.all)(`SELECT p.id, p.badge_no AS badgeNo, p.name, p.zone, p.garden_id AS gardenId,
            g.name AS gardenName, p.village
     FROM pickers p LEFT JOIN gardens g ON g.id=p.garden_id
     WHERE p.active=1 ORDER BY p.badge_no`);
    res.json({ items });
});
/** 采茶工简表（工价设置/结算页选择用，管理端） */
exports.metaRouter.get('/pickers', auth_1.authRequired, (req, res) => {
    const q = `%${String(req.query.q || '').trim()}%`;
    const items = (0, db_1.all)(`SELECT p.id, p.badge_no, p.name, p.phone, p.zone, p.village, g.name AS garden_name
     FROM pickers p LEFT JOIN gardens g ON g.id=p.garden_id
     WHERE p.active=1 AND (p.name LIKE ? OR p.badge_no LIKE ? OR p.phone LIKE ?)
     ORDER BY p.badge_no LIMIT 50`, [q, q, q]);
    res.json({ items });
});
