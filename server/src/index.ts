import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { initSchema } from './db';
import { seedIfEmpty } from './seed';
import { PORT, WEB_DIST, UPLOAD_DIR } from './paths';
import { authRouter } from './routes/auth';
import { metaRouter } from './routes/meta';
import { pricesRouter } from './routes/prices';
import { recordsRouter } from './routes/records';
import { appealsRouter } from './routes/appeals';
import { settlementRouter } from './routes/settlement';
import { pickerRouter } from './routes/picker';

initSchema();

// 首次启动自动播种演示数据（已有数据则跳过）
try {
  const res = seedIfEmpty();
  if (res) console.log('[seed] 已自动播种演示数据：', res);
} catch (e) {
  console.error('[seed] 自动播种失败（不影响已有数据库）：', e);
}

const app = express();
app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true, limit: '20mb' }));

app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));

app.use('/api/auth', authRouter);
app.use('/api', metaRouter);
app.use('/api', pricesRouter);
app.use('/api/records', recordsRouter);
app.use('/api/appeals', appealsRouter);
app.use('/api/settlement', settlementRouter);
app.use('/api/picker', pickerRouter);

// 上传的现场照片
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d', fallthrough: true }));

// 前端构建产物（生产模式 npm run build 后由本服务托管）
if (fs.existsSync(WEB_DIST)) {
  app.use(express.static(WEB_DIST, { maxAge: '1h' }));
  app.get(/^(?!\/api|\/uploads).*/, (_req, res) => {
    res.sendFile(path.join(WEB_DIST, 'index.html'));
  });
  console.log(`[web] 托管前端构建产物：${WEB_DIST}`);
} else {
  app.get('/', (_req, res) => {
    res.status(200).send('后端已启动，但未发现 web/dist。开发模式请运行 npm run dev:web（Vite 5173）。');
  });
}

// 统一错误处理（multer 等）
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[error]', err?.message || err);
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ error: '提交数据过大' });
    return;
  }
  res.status(500).json({ error: err?.message || '服务器内部错误' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  茶厂春茶称重结算系统后端已启动`);
  console.log(`  API:   http://127.0.0.1:${PORT}/api/health`);
  if (fs.existsSync(WEB_DIST)) console.log(`  页面:  http://127.0.0.1:${PORT}/`);
  console.log(`  演示账号: admin / admin123；clerk1 / 123456；CG-0001 / 123456\n`);
});
