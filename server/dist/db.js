"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SCHEMA = exports.db = void 0;
exports.all = all;
exports.get = get;
exports.run = run;
exports.transaction = transaction;
exports.nowLocal = nowLocal;
exports.todayLocal = todayLocal;
exports.initSchema = initSchema;
exports.dbFileExists = dbFileExists;
exports.hashPassword = hashPassword;
exports.checkPassword = checkPassword;
exports.addAudit = addAudit;
const node_sqlite_1 = require("node:sqlite");
const node_fs_1 = __importDefault(require("node:fs"));
const paths_1 = require("./paths");
(0, paths_1.ensureDirs)();
exports.db = new node_sqlite_1.DatabaseSync(paths_1.DB_PATH);
exports.db.exec('PRAGMA journal_mode = WAL;');
exports.db.exec('PRAGMA foreign_keys = ON;');
exports.db.exec('PRAGMA busy_timeout = 5000;');
function all(sql, params = []) {
    return exports.db.prepare(sql).all(...params);
}
function get(sql, params = []) {
    return exports.db.prepare(sql).get(...params);
}
function run(sql, params = []) {
    return exports.db.prepare(sql).run(...params);
}
function transaction(fn) {
    exports.db.exec('BEGIN');
    try {
        const out = fn();
        exports.db.exec('COMMIT');
        return out;
    }
    catch (e) {
        exports.db.exec('ROLLBACK');
        throw e;
    }
}
function nowLocal() {
    // SQLite datetime('now','localtime') 等价格式 YYYY-MM-DD HH:MM:SS
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function todayLocal() {
    return nowLocal().slice(0, 10);
}
exports.SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','clerk','picker')),
  picker_id INTEGER REFERENCES pickers(id),
  station_id INTEGER REFERENCES stations(id),
  phone TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS stations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  zone TEXT NOT NULL DEFAULT 'high',           -- high 高山 / low 低山
  location TEXT,
  device_note TEXT
);

CREATE TABLE IF NOT EXISTS gardens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,                    -- 如：云雾岭茶园
  location TEXT,                                 -- 位置/海拔描述
  note TEXT
);

CREATE TABLE IF NOT EXISTS pickers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  badge_no TEXT NOT NULL UNIQUE,               -- 工牌号，如 CG-0102
  name TEXT NOT NULL,
  phone TEXT,
  garden_id INTEGER REFERENCES gardens(id),
  zone TEXT NOT NULL CHECK(zone IN ('high','low')),
  village TEXT,
  hired_season TEXT NOT NULL DEFAULT '2026春',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_by TEXT
);

-- 每日各品级工价（元/斤）。work_date + grade 唯一；改价留痕到 audit_logs
CREATE TABLE IF NOT EXISTS price_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  work_date TEXT NOT NULL,                     -- YYYY-MM-DD
  grade TEXT NOT NULL,                         -- special/bud1/bud2/duijia
  price_per_jin REAL NOT NULL,                 -- 元/斤
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_by TEXT,
  UNIQUE(work_date, grade)
);

-- 制茶批次：每天每片区(高山/低山)一个批次，批次内按品级汇总
CREATE TABLE IF NOT EXISTS batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_no TEXT NOT NULL UNIQUE,               -- 如 PC20260320-H
  work_date TEXT NOT NULL,
  zone TEXT NOT NULL CHECK(zone IN ('high','low')),
  garden_id INTEGER REFERENCES gardens(id),   -- 可空=当天该片区全部茶园
  product_name TEXT,                           -- 如：明前特级龙井
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','sealed','delivered')),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  sealed_at TEXT
);

CREATE TABLE IF NOT EXISTS weigh_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_uuid TEXT UNIQUE,                     -- 离线队列幂等键
  work_date TEXT NOT NULL,                     -- 采茶/过秤日期（本地）
  station_id INTEGER NOT NULL REFERENCES stations(id),
  clerk_id INTEGER NOT NULL REFERENCES users(id),
  picker_id INTEGER NOT NULL REFERENCES pickers(id),
  garden_id INTEGER REFERENCES gardens(id),
  zone TEXT NOT NULL CHECK(zone IN ('high','low')),
  basket_no TEXT,                              -- 筐号/筐标（同一物理筐可能被扫两次的线索）
  weight_jin REAL NOT NULL,                    -- 净重（斤）
  scale_raw_kg REAL,                           -- 秤原始读数 kg
  grade TEXT NOT NULL,                         -- 最终定级
  grade_suggested TEXT,                        -- 抽样规则建议级
  sample_c1 INTEGER NOT NULL DEFAULT 0,
  sample_c2 INTEGER NOT NULL DEFAULT 0,
  sample_c3 INTEGER NOT NULL DEFAULT 0,
  sample_total INTEGER NOT NULL DEFAULT 0,
  ratio_c1 REAL,
  overridden INTEGER NOT NULL DEFAULT 0,        -- 收青员人工改判
  price_per_jin REAL NOT NULL DEFAULT 0,        -- 记账时采用的当天工价快照
  amount REAL NOT NULL DEFAULT 0,              -- weight * price
  batch_id INTEGER REFERENCES batches(id),
  source TEXT NOT NULL DEFAULT 'online' CHECK(source IN ('online','offline')),
  synced_at TEXT,
  -- 重复称重管控
  dup_flag INTEGER NOT NULL DEFAULT 0,         -- 被系统标记疑似重复
  dup_of_id INTEGER REFERENCES weigh_records(id),
  dup_resolution TEXT CHECK(dup_resolution IN ('keep','exclude')), -- keep=确认两筐/两次正常; exclude=重复剔除
  status TEXT NOT NULL DEFAULT 'normal' CHECK(status IN ('normal','rejected','excluded')),
  reject_reason TEXT,                           -- heat_red 发热发红 / foreign 异物 / wet 雨水 / other
  reject_detail TEXT,
  reject_photo TEXT,                            -- 相对 /uploads 的路径
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS wr_date ON weigh_records(work_date);
CREATE INDEX IF NOT EXISTS wr_picker ON weigh_records(picker_id, work_date);
CREATE INDEX IF NOT EXISTS wr_station_date ON weigh_records(station_id, work_date);
CREATE INDEX IF NOT EXISTS wr_batch ON weigh_records(batch_id);
CREATE INDEX IF NOT EXISTS wr_status ON weigh_records(status);

CREATE TABLE IF NOT EXISTS appeals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  appeal_no TEXT NOT NULL UNIQUE,
  picker_id INTEGER NOT NULL REFERENCES pickers(id),
  record_id INTEGER REFERENCES weigh_records(id),
  target_type TEXT NOT NULL CHECK(target_type IN ('weight','grade','reject','batch','other')),
  content TEXT NOT NULL,
  expected_value TEXT,                          -- 采茶工主张（如：重量应为 X 斤 / 应为某级）
  photo_path TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','adjusted')),
  reply TEXT,
  reviewer_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  handled_at TEXT,
  handled_by_name TEXT
);
CREATE INDEX IF NOT EXISTS appeal_picker ON appeals(picker_id);
CREATE INDEX IF NOT EXISTS appeal_status ON appeals(status);

-- 改账/改价/改申诉的痕迹：只追加，不更新不删除
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action TEXT NOT NULL,                         -- record_correct / price_update / appeal_handle / reject ...
  entity_type TEXT NOT NULL,                    -- weigh_record / price_rule / appeal / setting
  entity_id TEXT,
  actor_user_id INTEGER,
  actor_name TEXT,
  actor_role TEXT,
  work_date TEXT,
  before_json TEXT,
  after_json TEXT,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS audit_entity ON audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS audit_date ON audit_logs(work_date);

CREATE TABLE IF NOT EXISTS sync_queue_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_uuid TEXT,
  endpoint TEXT,
  status TEXT,
  message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
`;
function initSchema() {
    exports.db.exec(exports.SCHEMA);
}
/** 数据文件备份/重置辅助（seed:reset 用） */
function dbFileExists() {
    return node_fs_1.default.existsSync(paths_1.DB_PATH);
}
// 简单密码哈希（演示系统，sha256 + 固定盐；生产应换 bcrypt/argon2）
const node_crypto_1 = __importDefault(require("node:crypto"));
function hashPassword(pw) {
    return node_crypto_1.default.createHash('sha256').update('tea-factory::' + pw).digest('hex');
}
function checkPassword(pw, hash) {
    return hashPassword(pw) === hash;
}
function addAudit(e) {
    run(`INSERT INTO audit_logs (action, entity_type, entity_id, actor_user_id, actor_name, actor_role, work_date, before_json, after_json, reason)
     VALUES (?,?,?,?,?,?,?,?,?,?)`, [
        e.action,
        e.entityType,
        e.entityId == null ? null : String(e.entityId),
        e.actorUserId ?? null,
        e.actorName ?? null,
        e.actorRole ?? null,
        e.workDate ?? null,
        e.before == null ? null : JSON.stringify(e.before),
        e.after == null ? null : JSON.stringify(e.after),
        e.reason ?? null,
    ]);
}
