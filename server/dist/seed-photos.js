"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SEED_PHOTO_FILES = void 0;
exports.writeEvidencePhotos = writeEvidencePhotos;
exports.photoForReason = photoForReason;
/**
 * 生成种子数据用的“现场照片”PNG（纯 Node + zlib，无原生依赖）。
 * 画的是示意性的鲜叶堆场景：发热发红、混异物、雨水湿叶、正常芽叶等。
 * 运行时收青员通过页面拍照/上传的真实照片走 multer 存到同一目录。
 */
const node_zlib_1 = __importDefault(require("node:zlib"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const paths_1 = require("./paths");
class PngCanvas {
    w;
    h;
    buf;
    constructor(w, h) {
        this.w = w;
        this.h = h;
        this.buf = Buffer.alloc(w * h * 3);
    }
    setPx(x, y, r, g, b) {
        if (x < 0 || y < 0 || x >= this.w || y >= this.h)
            return;
        const i = (y * this.w + x) * 3;
        this.buf[i] = r;
        this.buf[i + 1] = g;
        this.buf[i + 2] = b;
    }
    fill(r, g, b) {
        for (let i = 0; i < this.buf.length; i += 3) {
            this.buf[i] = r;
            this.buf[i + 1] = g;
            this.buf[i + 2] = b;
        }
    }
    rect(x0, y0, rw, rh, c) {
        for (let y = y0; y < y0 + rh; y++)
            for (let x = x0; x < x0 + rw; x++)
                this.setPx(x, y, c[0], c[1], c[2]);
    }
    /** 画一个旋转椭圆（叶子/色块） */
    ellipse(cx, cy, rx, ry, rot, c, jitter = 0) {
        const cos = Math.cos(rot), sin = Math.sin(rot);
        const x0 = Math.floor(cx - Math.max(rx, ry) - 2), x1 = Math.ceil(cx + Math.max(rx, ry) + 2);
        const y0 = Math.floor(cy - Math.max(rx, ry) - 2), y1 = Math.ceil(cy + Math.max(rx, ry) + 2);
        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
                const dx = x - cx, dy = y - cy;
                const lx = dx * cos + dy * sin;
                const ly = -dx * sin + dy * cos;
                if ((lx * lx) / (rx * rx) + (ly * ly) / (ry * ry) <= 1) {
                    const j = jitter ? (Math.random() - 0.5) * jitter : 0;
                    this.setPx(x, y, Math.max(0, Math.min(255, c[0] + j)), Math.max(0, Math.min(255, c[1] + j)), Math.max(0, Math.min(255, c[2] + j)));
                }
            }
        }
    }
    /** 简单线条（枝条） */
    line(x0, y0, x1, y1, thick, c) {
        const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
            this.rect(Math.floor(x - thick / 2), Math.floor(y - thick / 2), thick, thick, c);
        }
    }
    toPng() {
        const { w, h } = this;
        const raw = Buffer.alloc(h * (1 + w * 3));
        for (let y = 0; y < h; y++) {
            raw[y * (1 + w * 3)] = 0; // filter none
            this.buf.copy(raw, y * (1 + w * 3) + 1, y * w * 3, (y + 1) * w * 3);
        }
        const crcTable = [];
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++)
                c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            crcTable[n] = c >>> 0;
        }
        const crc32 = (b) => {
            let c = 0xffffffff;
            for (let i = 0; i < b.length; i++)
                c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8);
            return (c ^ 0xffffffff) >>> 0;
        };
        const chunk = (type, data) => {
            const len = Buffer.alloc(4);
            len.writeUInt32BE(data.length);
            const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
            const crc = Buffer.alloc(4);
            crc.writeUInt32BE(crc32(td));
            return Buffer.concat([len, td, crc]);
        };
        const ihdr = Buffer.alloc(13);
        ihdr.writeUInt32BE(w, 0);
        ihdr.writeUInt32BE(h, 4);
        ihdr[8] = 8;
        ihdr[9] = 2;
        ihdr[10] = 0;
        ihdr[11] = 0;
        ihdr[12] = 0;
        const idat = node_zlib_1.default.deflateSync(raw, { level: 6 });
        return Buffer.concat([
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            chunk('IHDR', ihdr),
            chunk('IDAT', idat),
            chunk('IEND', Buffer.alloc(0)),
        ]);
    }
}
function rng(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function drawScene(kind, seed) {
    const W = 480, H = 360;
    const cv = new PngCanvas(W, H);
    const r = rng(seed);
    // 筐/地面底色
    const base = kind === 'wet' ? [58, 74, 52] : [96, 78, 52];
    cv.fill(base[0], base[1], base[2]);
    // 筐沿（竹编色）
    cv.rect(0, H - 46, W, 46, [158, 124, 74]);
    for (let x = 0; x < W; x += 18)
        cv.rect(x, H - 46, 7, 46, [128, 96, 54]);
    cv.rect(0, H - 50, W, 6, [178, 146, 92]);
    const leafColorsGreen = [
        [54, 110, 48], [72, 134, 58], [40, 92, 40], [96, 150, 70], [64, 120, 52],
    ];
    const leafColorsRed = [
        [139, 46, 31], [176, 64, 42], [107, 31, 22], [150, 58, 38], [120, 40, 28], [168, 92, 48],
    ];
    const pile = (colors, n, rxR, ryR, yBase) => {
        for (let i = 0; i < n; i++) {
            const cx = 20 + r() * (W - 40);
            const cy = yBase - r() * 200 + r() * 40;
            const rx = rxR[0] + r() * (rxR[1] - rxR[0]);
            const ry = ryR[0] + r() * (ryR[1] - ryR[0]);
            cv.ellipse(cx, cy, rx, ry, r() * Math.PI, colors[Math.floor(r() * colors.length)], 18);
        }
    };
    if (kind === 'heat' || kind === 'heat2') {
        // 底层绿叶
        pile(leafColorsGreen, 120, [10, 26], [5, 12], 300);
        // 大面积发热发红：红褐叶片 + 暗红团块
        pile(leafColorsRed, kind === 'heat2' ? 210 : 150, [12, 30], [6, 14], 300);
        // 闷热高光/水汽
        for (let i = 0; i < 14; i++)
            cv.ellipse(60 + r() * 360, 60 + r() * 180, 10 + r() * 22, 6 + r() * 10, r() * 3, [210, 190, 160], 10);
        // 顶部红色发热区（视觉焦点）
        for (let i = 0; i < 26; i++)
            cv.ellipse(150 + r() * 180, 90 + r() * 90, 16 + r() * 26, 8 + r() * 14, r() * 3, [196, 70, 44], 14);
    }
    else if (kind === 'foreign') {
        pile(leafColorsGreen, 200, [10, 26], [5, 12], 300);
        // 树枝/竹屑
        for (let i = 0; i < 18; i++) {
            cv.line(40 + r() * 400, 120 + r() * 180, 40 + r() * 400, 120 + r() * 180, 3 + Math.floor(r() * 4), [96, 70, 38]);
        }
        // 异物：灰色塑料/石块
        for (let i = 0; i < 7; i++)
            cv.ellipse(80 + r() * 320, 140 + r() * 140, 8 + r() * 14, 6 + r() * 10, r() * 3, [120, 124, 128], 8);
        // 几片红边叶
        pile(leafColorsRed, 24, [10, 22], [5, 11], 300);
    }
    else if (kind === 'wet') {
        pile([[44, 96, 52], [58, 116, 60], [36, 82, 46], [70, 128, 66]], 220, [10, 26], [5, 12], 300);
        // 水珠高光
        for (let i = 0; i < 60; i++)
            cv.ellipse(20 + r() * 440, 80 + r() * 200, 2 + r() * 4, 2 + r() * 3, 0, [190, 220, 220], 6);
    }
    else if (kind === 'good') {
        pile(leafColorsGreen, 230, [8, 22], [4, 10], 300);
        // 嫩芽（浅黄绿）
        for (let i = 0; i < 90; i++)
            cv.ellipse(20 + r() * 440, 110 + r() * 170, 3 + r() * 6, 2 + r() * 4, r() * 3, [176, 214, 110], 10);
    }
    else {
        pile(leafColorsGreen, 180, [10, 26], [5, 12], 300);
    }
    // 暗角，模拟手机照片
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const dx = (x - W / 2) / (W / 2), dy = (y - H / 2) / (H / 2);
            const v = Math.max(0, (dx * dx + dy * dy - 0.7) * 0.5);
            if (v > 0) {
                const i = (y * W + x) * 3;
                cv.buf[i] = Math.max(0, cv.buf[i] - v * 60);
                cv.buf[i + 1] = Math.max(0, cv.buf[i + 1] - v * 60);
                cv.buf[i + 2] = Math.max(0, cv.buf[i + 2] - v * 60);
            }
        }
    }
    return cv;
}
exports.SEED_PHOTO_FILES = {
    heat: ['seed-heat-1.png', 'seed-heat-2.png', 'seed-heat-3.png'],
    heat2: ['seed-heat-4.png', 'seed-heat-5.png'],
    foreign: ['seed-foreign-1.png', 'seed-foreign-2.png'],
    wet: ['seed-wet-1.png', 'seed-wet-2.png'],
    good: ['seed-good-1.png', 'seed-good-2.png'],
    basket: ['seed-basket-1.png'],
};
function writeEvidencePhotos() {
    node_fs_1.default.mkdirSync(paths_1.PHOTO_DIR, { recursive: true });
    const written = [];
    let seed = 1000;
    Object.keys(exports.SEED_PHOTO_FILES).forEach((kind) => {
        for (const file of exports.SEED_PHOTO_FILES[kind]) {
            const p = node_path_1.default.join(paths_1.PHOTO_DIR, file);
            if (!node_fs_1.default.existsSync(p)) {
                const png = drawScene(kind, seed++).toPng();
                node_fs_1.default.writeFileSync(p, png);
            }
            written.push(`photos/${file}`);
        }
    });
    return written;
}
/** 按退回原因选一张证据图相对路径 */
function photoForReason(reason, rand) {
    let pool;
    if (reason === 'heat_red')
        pool = [...exports.SEED_PHOTO_FILES.heat, ...exports.SEED_PHOTO_FILES.heat2];
    else if (reason === 'foreign')
        pool = exports.SEED_PHOTO_FILES.foreign;
    else if (reason === 'wet')
        pool = exports.SEED_PHOTO_FILES.wet;
    else
        pool = exports.SEED_PHOTO_FILES.basket;
    return `photos/${pool[Math.floor(rand() * pool.length)]}`;
}
