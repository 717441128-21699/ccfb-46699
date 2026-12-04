"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.signToken = signToken;
exports.verifyToken = verifyToken;
exports.authRequired = authRequired;
exports.requireRole = requireRole;
const node_crypto_1 = __importDefault(require("node:crypto"));
const db_1 = require("./db");
const SECRET = process.env.TEA_SECRET || 'tea-factory-spring-2026-hmac-secret';
function b64url(obj) {
    return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}
function fromB64url(s) {
    try {
        return JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
    }
    catch {
        return null;
    }
}
function signToken(p) {
    const body = b64url({ ...p, iat: Date.now() });
    const sig = node_crypto_1.default.createHmac('sha256', SECRET).update(body).digest('base64url');
    return `${body}.${sig}`;
}
function verifyToken(token) {
    if (!token)
        return null;
    const parts = token.split('.');
    if (parts.length !== 2)
        return null;
    const [body, sig] = parts;
    const expect = node_crypto_1.default.createHmac('sha256', SECRET).update(body).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expect);
    if (a.length !== b.length || !node_crypto_1.default.timingSafeEqual(a, b))
        return null;
    return fromB64url(body);
}
function authRequired(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : req.query.token;
    const payload = verifyToken(token);
    if (!payload) {
        res.status(401).json({ error: '未登录或登录已失效，请重新登录' });
        return;
    }
    // 账号被停用则拒绝
    const u = (0, db_1.get)('SELECT active FROM users WHERE id=?', [payload.uid]);
    if (!u || u.active !== 1) {
        res.status(401).json({ error: '账号已停用' });
        return;
    }
    req.user = payload;
    next();
}
function requireRole(...roles) {
    return (req, res, next) => {
        if (!req.user || !roles.includes(req.user.role)) {
            res.status(403).json({ error: '没有权限执行该操作' });
            return;
        }
        next();
    };
}
