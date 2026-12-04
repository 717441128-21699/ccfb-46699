"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.uploadPhoto = void 0;
const multer_1 = __importDefault(require("multer"));
const node_path_1 = __importDefault(require("node:path"));
const node_crypto_1 = __importDefault(require("node:crypto"));
const paths_1 = require("./paths");
const storage = multer_1.default.diskStorage({
    destination: (_req, _file, cb) => cb(null, paths_1.PHOTO_DIR),
    filename: (_req, file, cb) => {
        const ext = node_path_1.default.extname(file.originalname || '').toLowerCase().match(/\.(png|jpe?g|webp|gif)$/)?.[0] || '.jpg';
        cb(null, `photo-${Date.now()}-${node_crypto_1.default.randomBytes(5).toString('hex')}${ext}`);
    },
});
exports.uploadPhoto = (0, multer_1.default)({
    storage,
    limits: { fileSize: 12 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        if (/^image\//.test(file.mimetype))
            cb(null, true);
        else
            cb(new Error('只允许上传图片文件'));
    },
});
