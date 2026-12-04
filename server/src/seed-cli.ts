/**
 * 命令行播种入口：
 *   npm run seed         库为空时播种（已有数据则跳过）
 *   npm run seed:reset   删除 SQLite 文件后重新播种
 */
import fs from 'node:fs';
import path from 'node:path';

async function main() {
  const reset = process.argv.includes('--reset');
  const dataDir = path.join(__dirname, '..', 'data');
  if (reset) {
    for (const f of ['tea.db', 'tea.db-wal', 'tea.db-shm']) {
      const p = path.join(dataDir, f);
      try { fs.unlinkSync(p); console.log('removed', p); } catch { /* not exists */ }
    }
  }
  const { initSchema } = await import('./db');
  initSchema();
  const { seedAll, seedIfEmpty } = await import('./seed');
  const res = reset ? seedAll({ force: true }) : seedIfEmpty();
  if (!res) {
    console.log('数据库已有数据，跳过播种。如需重建请运行 npm run seed:reset');
    return;
  }
  console.log('播种完成：', JSON.stringify(res, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
