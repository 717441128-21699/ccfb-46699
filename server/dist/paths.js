"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PORT = exports.WEB_DIST = exports.DB_PATH = exports.PHOTO_DIR = exports.UPLOAD_DIR = exports.DATA_DIR = exports.SERVER_ROOT = void 0;
exports.ensureDirs = ensureDirs;
const node_path_1 = __importDefault(require("node:path"));
const node_fs_1 = __importDefault(require("node:fs"));
/**
 * 目录约定：
 *   <workspace>/package.json
 *   <workspace>/server/src/*.ts   (tsx 直接运行时 __dirname = server/src)
 *   <workspace>/server/dist/*.js  (tsc 编译后 __dirname = server/dist)
 * 两种情况下 SERVER_ROOT 都是 server/ 目录。
 */
exports.SERVER_ROOT = node_path_1.default.resolve(__dirname, '..');
exports.DATA_DIR = process.env.TEA_DATA_DIR || node_path_1.default.join(exports.SERVER_ROOT, 'data');
exports.UPLOAD_DIR = process.env.TEA_UPLOAD_DIR || node_path_1.default.join(exports.SERVER_ROOT, 'uploads');
exports.PHOTO_DIR = node_path_1.default.join(exports.UPLOAD_DIR, 'photos');
exports.DB_PATH = process.env.TEA_DB || node_path_1.default.join(exports.DATA_DIR, 'tea.db');
exports.WEB_DIST = node_path_1.default.resolve(exports.SERVER_ROOT, '..', 'web', 'dist');
exports.PORT = Number(process.env.TEA_PORT || process.env.PORT || 8787);
function ensureDirs() {
    for (const d of [exports.DATA_DIR, exports.UPLOAD_DIR, exports.PHOTO_DIR]) {
        node_fs_1.default.mkdirSync(d, { recursive: true });
    }
}
