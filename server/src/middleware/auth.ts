import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { db } from '../db/database.js';
import { getEffectivePermissionsForUser } from '../services/permissionService.js';
import { toSafeUser, type SafeUser, type UserRecord, type UserRole } from '../types.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const DEV_FALLBACK_SECRET = 'thai-medicolegal-case-tracking-secret-2026';
const JWT_SECRET = (() => {
  const fromEnv = process.env.JWT_SECRET?.trim();
  if (fromEnv) return fromEnv;
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
    throw new Error(
      'JWT_SECRET is not set. Refusing to start in production with the built-in fallback secret.'
    );
  }
  return DEV_FALLBACK_SECRET;
})();
const JWT_EXPIRES_IN = '7d';

export interface JwtPayload {
  userId: number;
  username: string;
  role: UserRole;
}

declare global {
  namespace Express {
    interface Request {
      user?: SafeUser;
    }
  }
}

export function signToken(user: SafeUser): string {
  const payload: JwtPayload = {
    userId: user.id,
    username: user.username,
    role: user.role,
  };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

export function verifyToken(token: string): JwtPayload | null {
  try {
    return jwt.verify(token, JWT_SECRET) as JwtPayload;
  } catch {
    return null;
  }
}

export async function getUserFromToken(token: string): Promise<SafeUser | null> {
  const decoded = verifyToken(token);
  if (!decoded) return null;
  const row = await db.get<UserRecord>('SELECT * FROM users WHERE id = ?', decoded.userId);
  if (!row) return null;
  const permissions = await getEffectivePermissionsForUser(row);
  return toSafeUser(row, permissions);
}

/** Log an audit event (admin-only) */
export async function logAuditAction(
  action: string,
  targetType: string,
  targetId: number | null,
  details: string,
  req: Request
): Promise<void> {
  const user = req.user;
  await db.run(
    `INSERT INTO audit_log (user_id, username, action, target_type, target_id, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    user?.id ?? 0,
    user?.username ?? 'anonymous',
    action,
    targetType,
    targetId,
    details,
    new Date().toISOString()
  );
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  let token: string | undefined;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else if (typeof req.query.token === 'string' && req.query.token.trim()) {
    token = req.query.token.trim();
  }

  if (!token) {
    res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อนใช้งาน (Unauthorized)' });
    return;
  }

  getUserFromToken(token)
    .then((user) => {
      if (!user) {
        res.status(401).json({ error: 'โทเค็นไม่ถูกต้องหรือหมดอายุ กรุณาเข้าสู่ระบบใหม่' });
        return;
      }
      req.user = user;
      next();
    })
    .catch(next);
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อนใช้งาน' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({
        error: `สิทธิ์ไม่เพียงพอ ต้องการสิทธิ์: ${roles.join(', ')}`,
      });
      return;
    }
    next();
  };
}