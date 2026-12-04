import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { get } from './db';

const SECRET = process.env.TEA_SECRET || 'tea-factory-spring-2026-hmac-secret';

export type Role = 'admin' | 'clerk' | 'picker';

export interface TokenPayload {
  uid: number;
  role: Role;
  name: string;
  username: string;
  pickerId?: number | null;
  stationId?: number | null;
}

function b64url(obj: unknown): string {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}
function fromB64url<T>(s: string): T | null {
  try {
    return JSON.parse(Buffer.from(s, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function signToken(p: TokenPayload): string {
  const body = b64url({ ...p, iat: Date.now() });
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyToken(token: string | undefined | null): TokenPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expect = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return fromB64url<TokenPayload>(body);
}

export interface AuthedRequest extends Request {
  user?: TokenPayload;
}

export function authRequired(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : (req.query.token as string | undefined);
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: '未登录或登录已失效，请重新登录' });
    return;
  }
  // 账号被停用则拒绝
  const u = get<{ active: number }>('SELECT active FROM users WHERE id=?', [payload.uid]);
  if (!u || u.active !== 1) {
    res.status(401).json({ error: '账号已停用' });
    return;
  }
  req.user = payload;
  next();
}

export function requireRole(...roles: Role[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ error: '没有权限执行该操作' });
      return;
    }
    next();
  };
}
