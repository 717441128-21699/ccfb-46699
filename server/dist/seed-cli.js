"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * 命令行播种入口：
 *   npm run seed         库为空时播种（已有数据则跳过）
 *   npm run seed:reset   删除 SQLite 文件后重新播种
 */
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
async function main() {
    const reset = process.argv.includes('--reset');
    const dataDir = node_path_1.default.join(__dirname, '..', 'data');
    if (reset) {
        for (const f of ['tea.db', 'tea.db-wal', 'tea.db-shm']) {
            const p = node_path_1.default.join(dataDir, f);
            try {
                node_fs_1.default.unlinkSync(p);
                console.log('removed', p);
            }
            catch { /* not exists */ }
        }
    }
    const { initSchema } = await Promise.resolve().then(() => __importStar(require('./db')));
    initSchema();
    const { seedAll, seedIfEmpty } = await Promise.resolve().then(() => __importStar(require('./seed')));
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
