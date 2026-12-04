"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.seedAll = seedAll;
exports.seedIfEmpty = seedIfEmpty;
/**
 * 演示数据播种：2026 春茶季（2026-03-20 ~ 2026-04-18，30 个采茶日）
 *  - 3 个茶园 × 高山/低山两片，3 个收青点、3 名收青员、1 名厂里管理员
 *  - 268 名采茶工（工牌 CG-0001..CG-0268，登录密码 123456）
 *  - 每日每品级工价（随季节回落）、每日每片区制茶批次
 *  - 约 1.6~2 万条过秤记录（含抽样芽叶数、定级、秤读数、离线来源）
 *  - 整筐退回（发热发红为主，带 PNG 证据照片）
 *  - 同一筐重复称重场景（待核对 / 已剔除 / 确认保留）
 *  - 采茶工申诉（重量/品级/退回/重复），部分已核对改账并留审计痕迹
 *
 * 幂等：库中已有 pickers 数据且非 force 时直接跳过。
 */
const db_1 = require("./db");
const grading_1 = require("./grading");
const seed_photos_1 = require("./seed-photos");
function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const SURNAMES = ['王', '李', '张', '刘', '陈', '杨', '赵', '黄', '周', '吴', '徐', '孙', '胡', '朱', '高', '林', '何', '郭', '马', '罗', '梁', '宋', '郑', '谢', '韩', '唐', '冯', '于', '董', '萧', '程', '曹', '袁', '邓', '许', '傅', '沈', '曾', '彭', '吕', '苏', '卢', '蒋', '蔡', '贾', '丁', '魏', '薛', '叶', '阎', '余', '潘', '杜', '戴', '夏', '钟', '汪', '田', '任', '姜', '范', '方', '石', '姚', '谭', '廖', '邹', '熊', '金', '陆', '郝', '孔', '白', '崔', '康', '毛', '邱', '秦', '江', '史', '顾', '侯', '邵', '孟', '龙', '万', '段', '雷', '钱', '汤', '尹', '黎', '易', '常', '武', '乔', '贺', '赖', '龚', '文'];
const GIVEN = ['秀兰', '桂英', '春梅', '凤霞', '玉珍', '银花', '巧云', '招娣', '阿香', '翠平', '兰花', '荷花', '菊花', '桂花', '杏花', '桃花', '春燕', '秋菊', '冬英', '夏莲', '小芳', '晓梅', '丽娟', '敏华', '静怡', '雪梅', '红霞', '海燕', '丽华', '玉兰', '淑芬', '桂芳', '秀英', '美玲', '金凤', '银凤', '玉凤', '春生', '德福', '连山', '长青', '树根', '大石', '铁柱', '水牛', '来福', '旺财', '建国', '卫国', '宝山', '石林', '青松', '海涛', '志明', '永强', '国华', '文斌', '学军', '卫东', '向阳', '丰收', '满仓', '谷雨', '清明', '茶根', '茗生', '叶茂', '竹青', '山泉', '望春'];
const VILLAGES = ['云雾村', '九龙村', '白水村', '茶湾村', '竹溪村', '岭头村', '溪口村', '茶山坳'];
const GARDEN_DEFS = [
    { name: '云雾岭茶园', location: '云雾岭海拔 600-900 米', highAlt: 860, lowAlt: 420 },
    { name: '九龙岗茶园', location: '九龙岗坡地', highAlt: 720, lowAlt: 380 },
    { name: '白水洞茶园', location: '白水洞溪谷两岸', highAlt: 650, lowAlt: 300 },
];
const STATION_DEFS = [
    { code: 'ST-YWL', name: '云雾岭收青点', garden: 0, location: '云雾岭茶园半山亭' },
    { code: 'ST-JLG', name: '九龙岗收青点', garden: 1, location: '九龙岗茶厂临时点' },
    { code: 'ST-BSD', name: '白水洞收青点', garden: 2, location: '白水洞溪口榕树下' },
];
const CLERK_DEFS = [
    { username: 'clerk1', name: '李秀兰', station: 0, phone: '13800010001' },
    { username: 'clerk2', name: '王大山', station: 1, phone: '13800010002' },
    { username: 'clerk3', name: '陈桂芳', station: 2, phone: '13800010003' },
];
// 采茶日：2026-03-20 ~ 2026-04-18
function buildDates() {
    const out = [];
    const d = new Date(2026, 2, 20); // 月份 0-based：3月20日
    const end = new Date(2026, 3, 18);
    while (d <= end) {
        const p = (n) => String(n).padStart(2, '0');
        out.push(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`);
        d.setDate(d.getDate() + 1);
    }
    return out;
}
const DATES = buildDates();
const RAINY_DAYS = new Set(['2026-03-27', '2026-04-11']);
// 各品级【采茶工工价】起点(季初) / 终点(季末)，元/斤
// 特级(一芽一叶达标) 与 一芽两叶/对夹叶 相差数倍，符合春茶采摘计酬实际
const PRICE_TREND = {
    special: [15, 8],
    bud1: [9, 5],
    bud2: [3.5, 2],
    duijia: [2, 1],
};
const GRADE_ORDER = ['special', 'bud1', 'bud2', 'duijia'];
function priceFor(dateIdx, grade, rand) {
    const t = dateIdx / (DATES.length - 1);
    const [s, e] = PRICE_TREND[grade];
    let v = s + (e - s) * t;
    // 明前高峰小幅波动
    v *= 1 + (rand() - 0.5) * 0.05;
    // 3/24-3/30 明前特级加价（品质好），与审计记录对应
    const d = DATES[dateIdx];
    if (grade === 'special' && d >= '2026-03-24' && d <= '2026-03-30')
        v *= 1.08;
    // 4/8 一芽两叶集中上量，工价下调，与审计记录对应
    if (grade === 'bud2' && d === '2026-04-08')
        v *= 0.85;
    return Math.round(v * 2) / 2; // 精确到 0.5 元
}
/** 按目标品级生成一把抽样的芽叶计数，使规则判定大致落在目标级 */
function sampleForGrade(target, rand) {
    const N = 30 + Math.floor(rand() * 26); // 一把约 30~55 个芽叶
    let c1 = 0, c2 = 0, c3 = 0;
    const rest = (n, favor) => {
        if (favor === 'c2') {
            c2 = Math.round(n * (0.55 + rand() * 0.3));
            c3 = n - c2;
        }
        else {
            c3 = Math.round(n * (0.55 + rand() * 0.3));
            c2 = n - c3;
        }
    };
    if (target === 'special') {
        c1 = Math.ceil(N * (0.62 + rand() * 0.22)); // 占比 0.62~0.84，过 0.6 阈值
        rest(N - c1, 'c2');
    }
    else if (target === 'bud1') {
        c1 = Math.round(N * (0.38 + rand() * 0.18)); // 0.38~0.56，低于特级线
        rest(N - c1, 'c2');
        if (c2 > c1) {
            const t = c1;
            c1 = c2;
            c2 = t;
        } // 保证一芽一叶最多（多数情况）
    }
    else if (target === 'bud2') {
        c1 = Math.round(N * (0.08 + rand() * 0.2));
        c2 = Math.round(N * (0.42 + rand() * 0.2));
        c3 = N - c1 - c2;
        if (c3 < 0) {
            c3 = 0;
            c2 = N - c1;
        }
    }
    else {
        c3 = Math.round(N * (0.45 + rand() * 0.25));
        c2 = Math.round(N * (0.2 + rand() * 0.2));
        c1 = N - c3 - c2;
        if (c1 < 0) {
            c1 = 0;
            c2 = N - c3;
        }
    }
    return { c1, c2, c3 };
}
function gradeDistribution(dateIdx, rand) {
    const t = dateIdx / (DATES.length - 1);
    // 季初芽叶嫩、特级/一芽一叶多；季末对夹叶多
    const w = {
        special: 0.24 - 0.16 * t,
        bud1: 0.40 - 0.12 * t,
        bud2: 0.28 + 0.12 * t,
        duijia: 0.08 + 0.16 * t,
    };
    const total = w.special + w.bud1 + w.bud2 + w.duijia;
    let x = rand() * total;
    for (const g of GRADE_ORDER) {
        x -= w[g];
        if (x <= 0)
            return g;
    }
    return 'bud2';
}
function seedAll(opts = {}) {
    const existing = (0, db_1.get)('SELECT COUNT(*) AS n FROM pickers');
    if (existing && existing.n > 0 && !opts.force) {
        return { pickers: existing.n, records: 0, rejected: 0, duplicates: 0, appeals: 0, audits: 0, photos: 0, dbPath: '' };
    }
    // force 重置的删库动作由 seed-cli 在独立进程里、导入 db 之前完成；
    // 这里无论是否 force 都清空业务表后重灌（幂等重跑）。
    const rand = mulberry32(20260320);
    const photos = (0, seed_photos_1.writeEvidencePhotos)();
    return (0, db_1.transaction)(() => {
        // ---- 清空（force 重跑）----
        for (const t of ['audit_logs', 'appeals', 'sync_queue_log', 'weigh_records', 'batches', 'price_rules', 'settings', 'users', 'pickers', 'gardens', 'stations']) {
            (0, db_1.run)(`DELETE FROM ${t}`);
        }
        (0, db_1.run)("DELETE FROM sqlite_sequence WHERE name IN ('audit_logs','appeals','weigh_records','batches','price_rules','users','pickers','gardens','stations')");
        // ---- 设置 ----
        for (const [k, v] of Object.entries(grading_1.DEFAULT_SETTINGS)) {
            (0, db_1.run)('INSERT INTO settings (key, value, updated_by) VALUES (?,?,?)', [k, v, 'seed']);
        }
        (0, db_1.run)('INSERT INTO settings (key, value, updated_by) VALUES (?,?,?)', ['factory_name', '云雾岭茶厂', 'seed']);
        (0, db_1.run)('INSERT INTO settings (key, value, updated_by) VALUES (?,?,?)', ['season_name', '2026 春茶季（明前-雨前）', 'seed']);
        // ---- 茶园 / 收青点 / 员工 ----
        const gardenIds = [];
        for (const g of GARDEN_DEFS) {
            const r = (0, db_1.run)('INSERT INTO gardens (name, location) VALUES (?,?)', [g.name, g.location]);
            gardenIds.push(Number(r.lastInsertRowid));
        }
        const stationIds = [];
        const clerkUserIds = [];
        for (const s of STATION_DEFS) {
            const r = (0, db_1.run)('INSERT INTO stations (code, name, zone, location) VALUES (?,?,?,?)', [s.code, s.name, 'high', s.location]);
            stationIds.push(Number(r.lastInsertRowid));
        }
        const adminHash = (0, db_1.hashPassword)('admin123');
        const adminId = Number((0, db_1.run)('INSERT INTO users (username, password_hash, name, role, phone) VALUES (?,?,?,?,?)', ['admin', adminHash, '周建国', 'admin', '13900000001']).lastInsertRowid);
        (0, db_1.addAudit)({ action: 'system_seed', entityType: 'system', actorUserId: adminId, actorName: '周建国', actorRole: 'admin', after: { msg: '春茶季系统初始化' } });
        const clerkHash = (0, db_1.hashPassword)('123456');
        for (const c of CLERK_DEFS) {
            const id = Number((0, db_1.run)('INSERT INTO users (username, password_hash, name, role, station_id, phone) VALUES (?,?,?,?,?,?)', [c.username, clerkHash, c.name, 'clerk', stationIds[c.station], c.phone]).lastInsertRowid);
            clerkUserIds.push(id);
        }
        // ---- 采茶工 268 人 + 登录账号 ----
        const pickers = [];
        const usedNames = new Set();
        const pickerHash = (0, db_1.hashPassword)('123456');
        for (let i = 0; i < 268; i++) {
            const badge = `CG-${String(i + 1).padStart(4, '0')}`;
            let name = '';
            for (let tries = 0; tries < 50; tries++) {
                const cand = SURNAMES[Math.floor(rand() * SURNAMES.length)] + GIVEN[Math.floor(rand() * GIVEN.length)];
                if (!usedNames.has(cand)) {
                    name = cand;
                    usedNames.add(cand);
                    break;
                }
                name = cand + (i + 1);
            }
            const gardenIdx = i % 3;
            const zone = i % 2 === 0 ? 'high' : 'low';
            const phone = `13${String(100000000 + Math.floor(rand() * 899999999))}`.slice(0, 11);
            const village = VILLAGES[Math.floor(rand() * VILLAGES.length)];
            const pid = Number((0, db_1.run)('INSERT INTO pickers (badge_no, name, phone, garden_id, zone, village, hired_season) VALUES (?,?,?,?,?,?,?)', [badge, name, phone, gardenIds[gardenIdx], zone, village, '2026春']).lastInsertRowid);
            (0, db_1.run)('INSERT INTO users (username, password_hash, name, role, picker_id, phone) VALUES (?,?,?,?,?,?)', [badge.toLowerCase(), pickerHash, name, 'picker', pid, phone]);
            pickers.push({ id: pid, badge, name, gardenId: gardenIds[gardenIdx], zone });
        }
        // ---- 每日工价 ----
        const priceMap = new Map();
        for (let di = 0; di < DATES.length; di++) {
            const d = DATES[di];
            const row = {};
            for (const g of GRADE_ORDER) {
                const p = priceFor(di, g, rand);
                row[g] = p;
                (0, db_1.run)('INSERT INTO price_rules (work_date, grade, price_per_jin, updated_by) VALUES (?,?,?,?)', [d, g, p, 'admin']);
            }
            priceMap.set(d, row);
        }
        // 几条改价痕迹（3/24 特级上调 8% 等）
        (0, db_1.addAudit)({
            action: 'price_update', entityType: 'price_rule', entityId: '2026-03-24/special',
            actorUserId: adminId, actorName: '周建国', actorRole: 'admin', workDate: '2026-03-24',
            before: { work_date: '2026-03-24', grade: 'special', price_per_jin: 13.5 },
            after: { work_date: '2026-03-24', grade: 'special', price_per_jin: priceMap.get('2026-03-24').special },
            reason: '明前高山特级芽叶品质好、采摘难度大，按收购预案上调特级采摘工价',
        });
        (0, db_1.addAudit)({
            action: 'price_update', entityType: 'price_rule', entityId: '2026-04-08/bud2',
            actorUserId: adminId, actorName: '周建国', actorRole: 'admin', workDate: '2026-04-08',
            before: { work_date: '2026-04-08', grade: 'bud2', price_per_jin: 2.5 },
            after: { work_date: '2026-04-08', grade: 'bud2', price_per_jin: priceMap.get('2026-04-08').bud2 },
            reason: '雨前一芽两叶集中上量，采摘工价随行就市下调',
        });
        // ---- 批次：每天每片区一个制茶批次 ----
        const batchIdByDateZone = new Map();
        for (const d of DATES) {
            for (const zone of ['high', 'low']) {
                const compact = d.replace(/-/g, '');
                const batchNo = `PC${compact}-${zone === 'high' ? 'H' : 'L'}`;
                const isMingqian = d <= '2026-04-04';
                const r = (0, db_1.run)('INSERT INTO batches (batch_no, work_date, zone, product_name, status, sealed_at) VALUES (?,?,?,?,?,?)', [batchNo, d, zone, `${zone === 'high' ? '高山' : '低山'}${isMingqian ? '明前' : '雨前'}鲜叶批`,
                    d <= '2026-04-14' ? 'sealed' : 'open',
                    d <= '2026-04-14' ? `${d} 18:30:00` : null]);
                batchIdByDateZone.set(`${d}|${zone}`, Number(r.lastInsertRowid));
                if (d <= '2026-04-14') {
                    (0, db_1.addAudit)({
                        action: 'settlement_confirm', entityType: 'batch', entityId: batchNo,
                        actorUserId: adminId, actorName: '周建国', actorRole: 'admin', workDate: d,
                        after: { batch_no: batchNo, zone, status: 'sealed' }, reason: '当日收青汇总核对无误，封批入库制茶',
                    });
                }
            }
        }
        // ---- 过秤记录 ----
        const settings = { ...grading_1.DEFAULT_SETTINGS };
        const records = [];
        const normalRecords = [];
        const rejectedRecords = [];
        let seqCounter = 0;
        const stationDaySeq = new Map();
        const pad = (n) => String(n).padStart(2, '0');
        const fmtTime = (d, h, m, s) => `${d} ${pad(h)}:${pad(m)}:${pad(s)}`;
        for (let di = 0; di < DATES.length; di++) {
            const d = DATES[di];
            const rainy = RAINY_DAYS.has(d);
            const prices = priceMap.get(d);
            for (const p of pickers) {
                // 出工率：晴天 ~88%，雨天 ~30%；加个人差异
                const diligence = 0.75 + ((p.id * 37) % 100) / 100 * 0.25; // 0.75~1.0
                if (rand() > (rainy ? 0.32 : 0.88) * diligence + 0.08)
                    continue;
                const rb = rand();
                const basketN = rb < 0.16 ? 1 : rb < 0.48 ? 2 : rb < 0.78 ? 3 : rb < 0.94 ? 4 : 5;
                const stationId = stationIds[p.gardenId - gardenIds[0]];
                const clerkId = clerkUserIds[p.gardenId - gardenIds[0]];
                for (let k = 0; k < basketN; k++) {
                    seqCounter++;
                    const gradeTarget = gradeDistribution(di, rand);
                    const sample = sampleForGrade(gradeTarget, rand);
                    const sampleTotal = sample.c1 + sample.c2 + sample.c3;
                    const suggested = (0, grading_1.classifySample)(sample, settings).grade;
                    // 10% 左右收青员人工改判（现场经验），其余以规则建议为准
                    let grade = suggested;
                    let overridden = 0;
                    if (rand() < 0.1) {
                        const alternatives = GRADE_ORDER.filter((g) => g !== suggested);
                        grade = alternatives[Math.floor(rand() * alternatives.length)];
                        overridden = 1;
                    }
                    const ratioC1 = sample.c1 / Math.max(1, sample.c1 + sample.c2 + sample.c3);
                    // 重量（斤）：一筐鲜叶常见 7~26 斤，对夹叶筐更满
                    let weight = 7 + rand() * 15 + (grade === 'duijia' ? 3 + rand() * 4 : 0);
                    weight = Math.round(weight * 10) / 10;
                    const scaleKg = Math.round((weight / 2) * (0.992 + rand() * 0.016) * 1000) / 1000;
                    const daySeqKey = `${stationId}|${d}`;
                    const seq = (stationDaySeq.get(daySeqKey) ?? 0) + 1;
                    stationDaySeq.set(daySeqKey, seq);
                    const compact = d.replace(/-/g, '').slice(4); // MMDD
                    const basketNo = `K${compact}-${String(seq).padStart(4, '0')}`;
                    const hour = 7 + Math.floor(rand() * 10); // 7~16 点
                    const minute = Math.floor(rand() * 60);
                    const second = Math.floor(rand() * 60);
                    const createdAt = fmtTime(d, hour, minute, second);
                    // 整筐退回判定：约 3.5%
                    const isReject = rand() < 0.035;
                    const price = prices[grade];
                    const batchId = batchIdByDateZone.get(`${d}|${p.zone}`);
                    if (isReject) {
                        const rr = rand();
                        const reason = rr < 0.72 ? 'heat_red' : rr < 0.84 ? 'foreign' : rr < 0.94 ? 'wet' : 'other';
                        const detailMap = {
                            heat_red: '筐底鲜叶被捂压发热，部分叶片变红褐色、有闷味，按规定整筐退回',
                            foreign: '鲜叶中混有树枝、竹屑及异物，不符合收购标准，整筐退回',
                            wet: '雨水未沥干，鲜叶带水过重，存在霉变风险，整筐退回',
                            other: '鲜叶品质混杂、夹带老叶，达不到收青标准，整筐退回',
                        };
                        const photo = (0, seed_photos_1.photoForReason)(reason, rand);
                        const id = Number((0, db_1.run)(`INSERT INTO weigh_records
               (client_uuid, work_date, station_id, clerk_id, picker_id, garden_id, zone, basket_no,
                weight_jin, scale_raw_kg, grade, grade_suggested, sample_c1, sample_c2, sample_c3, sample_total,
                ratio_c1, overridden, price_per_jin, amount, batch_id, source, synced_at,
                status, reject_reason, reject_detail, reject_photo, created_at)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
                            `seed-r-${seqCounter}`, d, stationId, clerkId, p.id, p.gardenId, p.zone, basketNo,
                            weight, scaleKg, grade, suggested, sample.c1, sample.c2, sample.c3, sample.c1 + sample.c2 + sample.c3,
                            Math.round(ratioC1 * 1000) / 1000, overridden, price, 0, batchId,
                            rand() < 0.14 ? 'offline' : 'online', createdAt,
                            'rejected', reason, detailMap[reason], photo, createdAt,
                        ]).lastInsertRowid);
                        const rec = {
                            id, pickerId: p.id, date: d, stationId, clerkId, gardenId: p.gardenId, zone: p.zone,
                            basketNo, weight, grade, price, amount: 0, status: 'rejected', dupFlag: 0, dupOfId: null,
                            dupResolution: null, createdAt, rejectReason: reason, rejectPhoto: photo,
                            rejectDetail: detailMap[reason], scale_raw_kg: scaleKg,
                            sample_c1: sample.c1, sample_c2: sample.c2, sample_c3: sample.c3, sample_total: sampleTotal,
                            ratio_c1: Math.round(ratioC1 * 1000) / 1000,
                        };
                        records.push(rec);
                        rejectedRecords.push(rec);
                    }
                    else {
                        const amount = Math.round(weight * price * 100) / 100;
                        const offline = rand() < 0.14;
                        const id = Number((0, db_1.run)(`INSERT INTO weigh_records
               (client_uuid, work_date, station_id, clerk_id, picker_id, garden_id, zone, basket_no,
                weight_jin, scale_raw_kg, grade, grade_suggested, sample_c1, sample_c2, sample_c3, sample_total,
                ratio_c1, overridden, price_per_jin, amount, batch_id, source, synced_at, created_at)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
                            `seed-w-${seqCounter}`, d, stationId, clerkId, p.id, p.gardenId, p.zone, basketNo,
                            weight, scaleKg, grade, suggested, sample.c1, sample.c2, sample.c3, sample.c1 + sample.c2 + sample.c3,
                            Math.round(ratioC1 * 1000) / 1000, overridden, price, amount, batchId,
                            offline ? 'offline' : 'online', offline ? createdAt : createdAt, createdAt,
                        ]).lastInsertRowid);
                        const rec = {
                            id, pickerId: p.id, date: d, stationId, clerkId, gardenId: p.gardenId, zone: p.zone,
                            basketNo, weight, grade, price, amount, status: 'normal', dupFlag: 0, dupOfId: null,
                            dupResolution: null, createdAt,
                            scale_raw_kg: scaleKg, sample_c1: sample.c1, sample_c2: sample.c2, sample_c3: sample.c3,
                            sample_total: sampleTotal, ratio_c1: Math.round(ratioC1 * 1000) / 1000,
                        };
                        records.push(rec);
                        normalRecords.push(rec);
                    }
                }
            }
        }
        // ---- 同一筐重复称重场景：复制 34 条 ----
        const dupPool = [...normalRecords];
        // 洗牌
        for (let i = dupPool.length - 1; i > 0; i--) {
            const j = Math.floor(rand() * (i + 1));
            [dupPool[i], dupPool[j]] = [dupPool[j], dupPool[i]];
        }
        const dupCount = 34;
        const dupRows = [];
        for (let i = 0; i < dupCount; i++) {
            const orig = dupPool[i];
            const later = new Date(orig.createdAt.replace(' ', 'T'));
            later.setMinutes(later.getMinutes() + 2 + Math.floor(rand() * 33));
            const createdAt = `${later.getFullYear()}-${pad(later.getMonth() + 1)}-${pad(later.getDate())} ${pad(later.getHours())}:${pad(later.getMinutes())}:${pad(later.getSeconds())}`;
            const w2 = Math.round((orig.weight + (rand() - 0.5) * 0.2) * 10) / 10;
            const amount2 = Math.round(w2 * orig.price * 100) / 100;
            // 前 10 条保持待核对；11-24 判定重复剔除；25-34 确认保留（确为两筐/扫码重复但实物不同）
            let resolution = null;
            let status = 'normal';
            if (i >= 10 && i < 24) {
                resolution = 'exclude';
                status = 'excluded';
            }
            else if (i >= 24) {
                resolution = 'keep';
            }
            const id = Number((0, db_1.run)(`INSERT INTO weigh_records
         (client_uuid, work_date, station_id, clerk_id, picker_id, garden_id, zone, basket_no,
          weight_jin, scale_raw_kg, grade, grade_suggested, sample_c1, sample_c2, sample_c3, sample_total,
          ratio_c1, overridden, price_per_jin, amount, batch_id, source, synced_at,
          dup_flag, dup_of_id, dup_resolution, status, created_at)
         SELECT ?, work_date, station_id, clerk_id, picker_id, garden_id, zone, basket_no,
          ?, scale_raw_kg, grade, grade_suggested, sample_c1, sample_c2, sample_c3, sample_total,
          ratio_c1, overridden, price_per_jin, ?, batch_id, source, synced_at,
          1, ?, ?, ?, ?
         FROM weigh_records WHERE id = ?`, [`seed-dup-${i + 1}`, w2, amount2, orig.id, resolution, status, createdAt, orig.id]).lastInsertRowid);
            const dupRec = {
                id, pickerId: orig.pickerId, date: orig.date, stationId: orig.stationId, clerkId: orig.clerkId,
                gardenId: orig.gardenId, zone: orig.zone, basketNo: orig.basketNo, weight: w2, grade: orig.grade,
                price: orig.price, amount: amount2, status, dupFlag: 1, dupOfId: orig.id, dupResolution: resolution,
                createdAt,
            };
            records.push(dupRec);
            dupRows.push(dupRec);
            if (resolution) {
                const clerkName = CLERK_DEFS.find((c) => c.station === (orig.stationId - stationIds[0]))?.name ?? '收青员';
                (0, db_1.addAudit)({
                    action: 'duplicate_resolve', entityType: 'weigh_record', entityId: String(id),
                    actorUserId: resolution === 'exclude' ? clerkUserIds[orig.stationId - stationIds[0]] : adminId,
                    actorName: resolution === 'exclude' ? clerkName : '周建国',
                    actorRole: resolution === 'exclude' ? 'clerk' : 'admin', workDate: orig.date,
                    before: { dup_flag: 1, dup_resolution: null, status: 'normal', dup_of_id: orig.id, basket_no: orig.basketNo },
                    after: { dup_flag: 1, dup_resolution: resolution, status: resolution === 'exclude' ? 'excluded' : 'normal' },
                    reason: resolution === 'exclude' ? '与同筐号、同采茶工、相近重量的记录核对，确认为同一筐重复过秤，剔除重复条' : '现场核对为两筐鲜叶共用筐标/重量相近，确认为两条有效记录',
                });
            }
        }
        // ---- 申诉 ----
        let appealSeq = 0;
        const appealNo = (date) => `AP${date.replace(/-/g, '')}-${String(++appealSeq).padStart(3, '0')}`;
        const pickerById = new Map(pickers.map((p) => [p.id, p]));
        const nameOf = (pid) => pickerById.get(pid)?.name ?? '采茶工';
        const insertAppeal = (a) => {
            const no = appealNo(a.createdDate);
            const id = Number((0, db_1.run)(`INSERT INTO appeals (appeal_no, picker_id, record_id, target_type, content, expected_value, photo_path,
          status, reply, reviewer_id, created_at, handled_at, handled_by_name)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, [no, a.pickerId, a.recordId, a.targetType, a.content, a.expected ?? null, a.photo ?? null,
                a.status, a.reply ?? null, a.reviewerId ?? null, `${a.createdDate} 19:${pad(10 + appealSeq % 40)}:00`,
                a.handledDate ? `${a.handledDate} 18:${pad(20 + appealSeq % 30)}:00` : null,
                a.reviewerName ?? null]).lastInsertRowid);
            return id;
        };
        const correctRecord = (rec, patch, reason, actor) => {
            const before = { weight_jin: rec.weight, grade: rec.grade, price_per_jin: rec.price, amount: rec.amount, status: rec.status };
            if (patch.weight != null)
                rec.weight = patch.weight;
            if (patch.grade != null) {
                rec.grade = patch.grade;
                rec.price = priceMap.get(rec.date)[patch.grade];
            }
            if (rec.status === 'rejected' && patch.grade != null) {
                // 退回撤销后按新级计酬
                rec.status = 'normal';
            }
            rec.amount = rec.status === 'normal' ? Math.round(rec.weight * rec.price * 100) / 100 : 0;
            (0, db_1.run)(`UPDATE weigh_records SET weight_jin=?, grade=?, price_per_jin=?, amount=?, status=?, updated_at=? WHERE id=?`, [rec.weight, rec.grade, rec.price, rec.amount, rec.status, (0, db_1.nowLocal)(), rec.id]);
            (0, db_1.addAudit)({
                action: 'record_correct', entityType: 'weigh_record', entityId: String(rec.id),
                actorUserId: actor.id, actorName: actor.name, actorRole: actor.role, workDate: rec.date,
                before, after: { weight_jin: rec.weight, grade: rec.grade, price_per_jin: rec.price, amount: rec.amount, status: rec.status },
                reason,
            });
        };
        const handleAppealAudit = (appealId, no, a, decision, reply, actor) => {
            (0, db_1.run)('UPDATE appeals SET status=?, reply=?, reviewer_id=?, handled_at=?, handled_by_name=? WHERE id=?', [decision, reply, actor.id, (0, db_1.nowLocal)(), actor.name, appealId]);
            (0, db_1.addAudit)({
                action: 'appeal_handle', entityType: 'appeal', entityId: String(appealId),
                actorUserId: actor.id, actorName: actor.name, actorRole: actor.role,
                workDate: a.createdDate, before: { appeal_no: no, status: 'pending' },
                after: { appeal_no: no, status: decision, reply }, reason: reply,
            });
        };
        const adminActor = { id: adminId, name: '周建国', role: 'admin' };
        const clerkActor = (rec) => ({ id: rec.clerkId, name: CLERK_DEFS[rec.stationId - stationIds[0]].name, role: 'clerk' });
        // 工具：从某采茶工的记录里取
        const recsOf = (pid) => normalRecords.filter((r) => r.pickerId === pid && !dupRows.some((d) => d.id === r.id));
        const rejOf = (pid) => rejectedRecords.filter((r) => r.pickerId === pid);
        // —— 重点演示账号 CG-0001（picker id=1）：一条待处理重量申诉 + 一张发热退回照片 + 一条已处理改账 ——
        const p1 = pickers[0];
        const p1Recs = recsOf(p1.id);
        if (p1Recs.length) {
            const r0 = p1Recs[Math.floor(p1Recs.length * 0.3)];
            const claimed = Math.round((r0.weight + 3.2) * 10) / 10;
            const aid = insertAppeal({
                pickerId: p1.id, recordId: r0.id, targetType: 'weight',
                content: `工牌 ${p1.badge}：${r0.date} 上午第 ${1} 筐（筐号 ${r0.basketNo}）我自己在坡上用手提秤复称是 ${claimed} 斤，收青点账上记的是 ${r0.weight} 斤，差了 ${(claimed - r0.weight).toFixed(1)} 斤，请厂里核对秤和记录。`,
                expected: `${claimed} 斤`, status: 'pending', createdDate: r0.date > '2026-04-16' ? '2026-04-17' : r0.date,
            });
            void aid;
            const r1 = p1Recs[p1Recs.length - 1];
            correctRecord(r1, { weight: Math.round((r1.weight + 1.5) * 10) / 10 }, '采茶工申诉复称偏重，收青员与厂里调阅秤读数与筐重记录，核实后更正', adminActor);
            insertAppeal({
                pickerId: p1.id, recordId: r1.id, targetType: 'weight',
                content: `${r1.date} 最后一筐重量好像少记了，麻烦核对。`, expected: `${Math.round((r1.weight) * 10) / 10} 斤`,
                status: 'adjusted', reply: '经核对电子秤原始读数与平板记录，原录入少 1.5 斤，已更正并补计工钱，痕迹已留存。',
                createdDate: r1.date, handledDate: DATES[Math.min(DATES.length - 1, DATES.indexOf(r1.date) + 1)] || r1.date,
                reviewerId: adminId, reviewerName: '周建国',
            });
        }
        const p1Rej = rejOf(p1.id)[0] ?? rejectedRecords[0];
        if (p1Rej && p1Rej.pickerId !== p1.id) {
            // 把一条退回记录挂到 CG-0001 名下，保证演示账号能看到退回照片
            (0, db_1.run)('UPDATE weigh_records SET picker_id=? WHERE id=?', [p1.id, p1Rej.id]);
            p1Rej.pickerId = p1.id;
        }
        if (p1Rej) {
            insertAppeal({
                pickerId: p1.id, recordId: p1Rej.id, targetType: 'reject',
                content: '那筐叶子当时只是有点热，摊开晾过，没有发红，能不能不收退回？',
                status: 'pending', createdDate: p1Rej.date, photo: p1Rej.rejectPhoto,
            });
        }
        // —— 批量重量申诉 ——
        const weightPool = [...normalRecords].filter((r) => r.pickerId !== p1.id);
        for (let i = 0; i < 40; i++) {
            const rec = weightPool[(i * 7 + 3) % weightPool.length];
            const p = pickerById.get(rec.pickerId);
            const delta = 1 + (i % 5) * 0.8;
            const claimed = Math.round((rec.weight + delta) * 10) / 10;
            const bucket = i < 14 ? 'pending' : i < 30 ? 'adjusted' : 'rejected';
            if (bucket === 'pending') {
                insertAppeal({
                    pickerId: p.id, recordId: rec.id, targetType: 'weight',
                    content: `${rec.date} 筐号 ${rec.basketNo} 的鲜叶我记得称了 ${claimed} 斤，账上 ${rec.weight} 斤，对不上，请核对。`,
                    expected: `${claimed} 斤`, status: 'pending', createdDate: rec.date,
                });
            }
            else if (bucket === 'adjusted') {
                const oldW = rec.weight;
                const newW = Math.round((rec.weight + delta * (0.5 + (i % 3) * 0.25)) * 10) / 10;
                correctRecord(rec, { weight: newW }, '申诉称重差异：核对电子秤读数/离线补传记录后更正重量', clerkActor(rec));
                insertAppeal({
                    pickerId: p.id, recordId: rec.id, targetType: 'weight',
                    content: `筐号 ${rec.basketNo} 重量与我复称不符。`, expected: `${claimed} 斤`,
                    status: 'adjusted', reply: `已核对秤具与记录，重量由 ${oldW} 斤更正为 ${newW} 斤，工钱按当天工价重算，改动痕迹已留存。`,
                    createdDate: rec.date, handledDate: shiftDate(rec.date, 1), reviewerId: rec.clerkId, reviewerName: CLERK_DEFS[rec.stationId - stationIds[0]].name,
                });
            }
            else {
                insertAppeal({
                    pickerId: p.id, recordId: rec.id, targetType: 'weight',
                    content: `筐号 ${rec.basketNo} 重量偏少。`, expected: `${claimed} 斤`,
                    status: 'rejected', reply: `调取 ${rec.date} ${rec.createdAt.slice(11)} 电子秤原始读数 ${rec.scale_raw_kg ?? ''}kg 与平板称重记录一致，筐皮重已扣除，维持 ${rec.weight} 斤。`,
                    createdDate: rec.date, handledDate: shiftDate(rec.date, 1), reviewerId: adminId, reviewerName: '周建国',
                });
            }
        }
        // —— 品级申诉 ——
        const gradePool = normalRecords.filter((r) => r.grade !== 'special');
        for (let i = 0; i < 26; i++) {
            const rec = gradePool[(i * 11 + 5) % gradePool.length];
            const p = pickerById.get(rec.pickerId);
            const claimGrade = rec.grade === 'duijia' ? (i % 2 ? 'bud2' : 'bud1') : rec.grade === 'bud2' ? 'bud1' : 'special';
            const claimName = grading_1.GRADES.find((g) => g.code === claimGrade).name;
            const bucket = i < 8 ? 'pending' : i < 20 ? 'adjusted' : 'rejected';
            if (bucket === 'pending') {
                insertAppeal({
                    pickerId: p.id, recordId: rec.id, targetType: 'grade',
                    content: `${rec.date} 筐号 ${rec.basketNo} 我采的一芽一叶很多，抽样数了 ${rec.sample_c1} 个一芽一叶 / 共 ${rec.sample_total} 个，为什么定成「${grading_1.GRADES.find((g) => g.code === rec.grade).name}」？应定「${claimName}」。`,
                    expected: claimName, status: 'pending', createdDate: rec.date,
                });
            }
            else if (bucket === 'adjusted') {
                const oldGrade = rec.grade;
                correctRecord(rec, { grade: claimGrade }, `品级申诉复核：重新抽把数芽叶，一芽一叶占比达标，品级由 ${oldGrade} 更正为 ${claimGrade}，工价同步重算`, adminActor);
                insertAppeal({
                    pickerId: p.id, recordId: rec.id, targetType: 'grade',
                    content: `这筐芽叶等级定低了，请重新判级。`, expected: claimName,
                    status: 'adjusted', reply: `收青员与厂里现场重新抽把复核，一芽一叶计数占比达到规定比例，已改判「${claimName}」并按当天工价补差额，原判定计数记录保留在案。`,
                    createdDate: rec.date, handledDate: shiftDate(rec.date, 1), reviewerId: adminId, reviewerName: '周建国',
                });
            }
            else {
                insertAppeal({
                    pickerId: p.id, recordId: rec.id, targetType: 'grade',
                    content: `我这筐应该是${claimName}。`, expected: claimName,
                    status: 'rejected', reply: `复核抽把计数：一芽一叶 ${rec.sample_c1}/${rec.sample_total}（占比 ${((rec.ratio_c1 ?? 0) * 100).toFixed(1)}%），未达特级/上一级规定比例，按判级标准维持「${grading_1.GRADES.find((g) => g.code === rec.grade).name}」，计数记录已留存。`,
                    createdDate: rec.date, handledDate: shiftDate(rec.date, 2), reviewerId: clerkActor(rec).id, reviewerName: CLERK_DEFS[rec.stationId - stationIds[0]].name,
                });
            }
        }
        // —— 退回申诉 ——
        for (let i = 0; i < 16; i++) {
            const rec = rejectedRecords[(i * 5 + 2) % rejectedRecords.length];
            const p = pickerById.get(rec.pickerId);
            const bucket = i < 6 ? 'pending' : i < 12 ? 'approved' : 'rejected';
            if (bucket === 'pending') {
                insertAppeal({
                    pickerId: p.id, recordId: rec.id, targetType: 'reject',
                    content: `${rec.date} 筐号 ${rec.basketNo} 被退（${rec.rejectReason === 'heat_red' ? '发热发红' : '退回'}），但我采回来一直摊在通风处，没有发红，请厂里看照片复核。`,
                    expected: '撤销退回、正常过秤计酬', photo: rec.rejectPhoto, status: 'pending', createdDate: rec.date,
                });
            }
            else if (bucket === 'approved') {
                // 撤销退回：恢复为 normal，按抽样品级计酬
                correctRecord(rec, { grade: rec.grade }, '退回申诉成立：复查照片与实物，属轻微闷热未发红，撤销整筐退回，按原定级计酬', adminActor);
                insertAppeal({
                    pickerId: p.id, recordId: rec.id, targetType: 'reject',
                    content: '那筐没有发热发红，不该整筐退。', expected: '撤销退回', photo: rec.rejectPhoto,
                    status: 'approved', reply: '厂里会同收青员复核现场照片与筐内鲜叶，确认未达到发热发红整筐退回标准，已撤销退回并按品级补记工钱。',
                    createdDate: rec.date, handledDate: shiftDate(rec.date, 1), reviewerId: adminId, reviewerName: '周建国',
                });
            }
            else {
                insertAppeal({
                    pickerId: p.id, recordId: rec.id, targetType: 'reject',
                    content: '对退回有异议。', expected: '撤销退回', photo: rec.rejectPhoto,
                    status: 'rejected', reply: `退回照片显示筐底叶片已红褐发热（${rec.rejectDetail ?? ''}），符合整筐退回规定，维持退回决定；照片与记录已存档。`,
                    createdDate: rec.date, handledDate: shiftDate(rec.date, 1), reviewerId: adminId, reviewerName: '周建国',
                });
            }
        }
        // —— 重复筐申诉 ——
        const pendingDups = dupRows.filter((d) => d.dupResolution === null);
        const resolvedDups = dupRows.filter((d) => d.dupResolution !== null);
        for (let i = 0; i < 10; i++) {
            const rec = i < 4 ? pendingDups[i % Math.max(1, pendingDups.length)] : resolvedDups[i % resolvedDups.length];
            if (!rec)
                continue;
            const p = pickerById.get(rec.pickerId);
            const isSecond = rec.dupFlag === 1;
            const target = isSecond ? rec : rec;
            const bucket = i < 4 ? 'pending' : i < 7 ? 'adjusted-exclude' : 'adjusted-keep';
            if (bucket === 'pending') {
                insertAppeal({
                    pickerId: p.id, recordId: target.id, targetType: 'batch',
                    content: `工牌 ${p.badge}：筐号 ${target.basketNo} 那条记录（${target.date} ${target.createdAt.slice(11, 16)}）是不是被称了两次？我只交了一筐，请核对，别重复算也别漏算。`,
                    expected: '核对重复称重', status: 'pending', createdDate: target.date,
                });
            }
            else if (bucket === 'adjusted-exclude') {
                if (target.dupFlag === 1 && target.dupResolution == null) {
                    (0, db_1.run)("UPDATE weigh_records SET dup_resolution='exclude', status='excluded', updated_at=? WHERE id=?", [(0, db_1.nowLocal)(), target.id]);
                    target.dupResolution = 'exclude';
                    target.status = 'excluded';
                    (0, db_1.addAudit)({ action: 'duplicate_resolve', entityType: 'weigh_record', entityId: String(target.id), actorUserId: adminId, actorName: '周建国', actorRole: 'admin', workDate: target.date, before: { dup_resolution: null, status: 'normal' }, after: { dup_resolution: 'exclude', status: 'excluded' }, reason: '申诉核对：确认为同一筐重复称重，剔除重复条' });
                }
                insertAppeal({ pickerId: p.id, recordId: target.id, targetType: 'batch', content: `筐号 ${target.basketNo} 疑似重复记账。`, expected: '剔除重复', status: 'adjusted', reply: '核对平板提交记录与秤读数时间，确认为同一筐两次提交，已剔除重复条，只计一筐工钱。', createdDate: target.date, handledDate: shiftDate(target.date, 1), reviewerId: adminId, reviewerName: '周建国' });
            }
            else {
                if (target.dupFlag === 1 && target.dupResolution == null) {
                    (0, db_1.run)("UPDATE weigh_records SET dup_resolution='keep', updated_at=? WHERE id=?", [(0, db_1.nowLocal)(), target.id]);
                    target.dupResolution = 'keep';
                    (0, db_1.addAudit)({ action: 'duplicate_resolve', entityType: 'weigh_record', entityId: String(target.id), actorUserId: adminId, actorName: '周建国', actorRole: 'admin', workDate: target.date, before: { dup_resolution: null }, after: { dup_resolution: 'keep' }, reason: '申诉核对：两次为不同筐（重量/抽样不同），均有效' });
                }
                insertAppeal({ pickerId: p.id, recordId: target.id, targetType: 'batch', content: `有两筐筐号标签一样，不是重复称。`, expected: '两条都算', status: 'adjusted', reply: '现场核对为两筐鲜叶、两次过秤读数不同，筐标共用，两条记录均保留计酬。', createdDate: target.date, handledDate: shiftDate(target.date, 1), reviewerId: clerkActor(target).id, reviewerName: CLERK_DEFS[target.stationId - stationIds[0]].name });
            }
        }
        // —— 其他咨询申诉 ——
        for (let i = 0; i < 5; i++) {
            const p = pickers[i * 53 % pickers.length];
            insertAppeal({
                pickerId: p.id, recordId: null, targetType: 'other',
                content: ['请问这个月工钱什么时候结？', '高山和低山的工价是一样的吗？', '工牌丢了怎么补办？', '雨夜采的叶子怎么算品级？', '能不能把我每天的斤数发我一份？'][i],
                status: i < 3 ? 'pending' : 'rejected',
                reply: i < 3 ? null : '已在采茶工手机端「我的账目」查看每日明细；工钱按厂部结算安排统一发放。',
                createdDate: DATES[DATES.length - 1], handledDate: i < 3 ? null : '2026-04-21', reviewerId: i < 3 ? null : adminId, reviewerName: i < 3 ? null : '周建国',
            });
        }
        const auditCount = (0, db_1.get)('SELECT COUNT(*) AS n FROM audit_logs').n;
        const appealCount = (0, db_1.get)('SELECT COUNT(*) AS n FROM appeals').n;
        const recordCount = (0, db_1.get)('SELECT COUNT(*) AS n FROM weigh_records').n;
        const rejCount = (0, db_1.get)("SELECT COUNT(*) AS n FROM weigh_records WHERE status='rejected'").n;
        return {
            pickers: pickers.length,
            records: recordCount,
            rejected: rejCount,
            duplicates: dupRows.length,
            appeals: appealCount,
            audits: auditCount,
            photos: photos.length,
            dbPath: '',
        };
    });
}
function shiftDate(d, days) {
    const dt = new Date(d.replace(/-/g, '/'));
    dt.setDate(dt.getDate() + days);
    const p = (n) => String(n).padStart(2, '0');
    return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
}
function seedIfEmpty() {
    const n = (0, db_1.get)('SELECT COUNT(*) AS n FROM pickers');
    if (n && n.n > 0)
        return null;
    return seedAll();
}
