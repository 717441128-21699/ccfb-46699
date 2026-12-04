import path from 'node:path';
import fs from 'node:fs';

/**
 * 目录约定：
 *   <workspace>/package.json
 *   <workspace>/server/src/*.ts   (tsx 直接运行时 __dirname = server/src)
 *   <workspace>/server/dist/*.js  (tsc 编译后 __dirname = server/dist)
 * 两种情况下 SERVER_ROOT 都是 server/ 目录。
 */
export const SERVER_ROOT = path.resolve(__dirname, '..');
export const DATA_DIR = process.env.TEA_DATA_DIR || path.join(SERVER_ROOT, 'data');
export const UPLOAD_DIR = process.env.TEA_UPLOAD_DIR || path.join(SERVER_ROOT, 'uploads');
export const PHOTO_DIR = path.join(UPLOAD_DIR, 'photos');
export const DB_PATH = process.env.TEA_DB || path.join(DATA_DIR, 'tea.db');
export const WEB_DIST = path.resolve(SERVER_ROOT, '..', 'web', 'dist');
export const PORT = Number(process.env.TEA_PORT || process.env.PORT || 8787);

export function ensureDirs(): void {
  for (const d of [DATA_DIR, UPLOAD_DIR, PHOTO_DIR]) {
    fs.mkdirSync(d, { recursive: true });
  }
}
