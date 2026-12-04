"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const node_path_1 = __importDefault(require("node:path"));
const node_fs_1 = __importDefault(require("node:fs"));
const db_1 = require("./db");
const seed_1 = require("./seed");
const paths_1 = require("./paths");
const auth_1 = require("./routes/auth");
const meta_1 = require("./routes/meta");
const prices_1 = require("./routes/prices");
const records_1 = require("./routes/records");
const appeals_1 = require("./routes/appeals");
const settlement_1 = require("./routes/settlement");
const picker_1 = require("./routes/picker");
(0, db_1.initSchema)();
// 首次启动自动播种演示数据（已有数据则跳过）
try {
    const res = (0, seed_1.seedIfEmpty)();
    if (res)
        console.log('[seed] 已自动播种演示数据：', res);
}
catch (e) {
    console.error('[seed] 自动播种失败（不影响已有数据库）：', e);
}
const app = (0, express_1.default)();
app.use(express_1.default.json({ limit: '20mb' }));
app.use(express_1.default.urlencoded({ extended: true, limit: '20mb' }));
app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
app.use('/api/auth', auth_1.authRouter);
app.use('/api', meta_1.metaRouter);
app.use('/api', prices_1.pricesRouter);
app.use('/api/records', records_1.recordsRouter);
app.use('/api/appeals', appeals_1.appealsRouter);
app.use('/api/settlement', settlement_1.settlementRouter);
app.use('/api/picker', picker_1.pickerRouter);
// 上传的现场照片
app.use('/uploads', express_1.default.static(paths_1.UPLOAD_DIR, { maxAge: '7d', fallthrough: true }));
// 前端构建产物（生产模式 npm run build 后由本服务托管）
if (node_fs_1.default.existsSync(paths_1.WEB_DIST)) {
    app.use(express_1.default.static(paths_1.WEB_DIST, { maxAge: '1h' }));
    app.get(/^(?!\/api|\/uploads).*/, (_req, res) => {
        res.sendFile(node_path_1.default.join(paths_1.WEB_DIST, 'index.html'));
    });
    console.log(`[web] 托管前端构建产物：${paths_1.WEB_DIST}`);
}
else {
    app.get('/', (_req, res) => {
        res.status(200).send('后端已启动，但未发现 web/dist。开发模式请运行 npm run dev:web（Vite 5173）。');
    });
}
// 统一错误处理（multer 等）
app.use((err, _req, res, _next) => {
    console.error('[error]', err?.message || err);
    if (err?.type === 'entity.too.large') {
        res.status(413).json({ error: '提交数据过大' });
        return;
    }
    res.status(500).json({ error: err?.message || '服务器内部错误' });
});
app.listen(paths_1.PORT, '0.0.0.0', () => {
    console.log(`\n  茶厂春茶称重结算系统后端已启动`);
    console.log(`  API:   http://127.0.0.1:${paths_1.PORT}/api/health`);
    if (node_fs_1.default.existsSync(paths_1.WEB_DIST))
        console.log(`  页面:  http://127.0.0.1:${paths_1.PORT}/`);
    console.log(`  演示账号: admin / admin123；clerk1 / 123456；CG-0001 / 123456\n`);
});
