import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import { PHOTO_DIR } from './paths';

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, PHOTO_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase().match(/\.(png|jpe?g|webp|gif)$/)?.[0] || '.jpg';
    cb(null, `photo-${Date.now()}-${crypto.randomBytes(5).toString('hex')}${ext}`);
  },
});

export const uploadPhoto = multer({
  storage,
  limits: { fileSize: 12 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (/^image\//.test(file.mimetype)) cb(null, true);
    else cb(new Error('只允许上传图片文件'));
  },
});
