import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { db } from '../db/database.js';
import { getEffectivePermissionsForUser } from '../services/permissionService.js';
import { toSafeUser, type SafeUser, type UserRecord, type UserRole } from '../types.js';

const DEV_FALLBACK_JWT_SECRET = 'thai-medicolegal-case-tracking-secret-2026';
const JWT_EXPIRES_IN = '7d';

const LOGIN_THROTTLE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const LOGIN_THROTTLE_MAX_ATTEMPTS = 10;

interface LoginThrottleEntry {
  count: number;
  windowStart: number;
}

const loginAttempts = new Map<string, LoginThrottleEntry>();
let loginThrottleResetFloorIso: string | null = null;

export function isProductionEnv(): boolean {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
}

export function getJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured) {
    return configured;
  }
  if (isProductionEnv()) {
    throw new Error('JWT_SECRET environment variable must be set in production');
  }
  return DEV_FALLBACK_JWT_SECRET;
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function getThrottleKey(req: Request, username: string): string {
  return `${getClientIp(req)}::${username.trim().toLowerCase()}`;
}

export async function isLoginThrottled(req: Request, username: string): Promise<boolean> {
  const key = getThrottleKey(req, username);
  const entry = loginAttempts.get(key);
  if (entry) {
    if (Date.now() - entry.windowStart > LOGIN_THROTTLE_WINDOW_MS) {
      loginAttempts.delete(key);
    } else if (entry.count >= LOGIN_THROTTLE_MAX_ATTEMPTS) {
      return true;
    }
  }

  // Persistent serverless-safe check backed by audit_log (survives cold starts across instances)
  try {
    const normalized = username.trim().toLowerCase();
    const windowCutoff = new Date(Date.now() - LOGIN_THROTTLE_WINDOW_MS).toISOString();
    const effectiveCutoff =
      loginThrottleResetFloorIso && loginThrottleResetFloorIso > windowCutoff
        ? loginThrottleResetFloorIso
        : windowCutoff;

    const lastSuccess = await db.get<{ created_at: string }>(
      `SELECT created_at FROM audit_log
       WHERE LOWER(username) = ? AND action = 'LOGIN_SUCCESS' AND created_at >= ?
       ORDER BY created_at DESC LIMIT 1`,
      normalized,
      effectiveCutoff
    );

    const hasNewerSuccess =
      Boolean(lastSuccess?.created_at) && lastSuccess!.created_at >= effectiveCutoff;

    const failedRow = hasNewerSuccess
      ? await db.get<{ cnt: number | string }>(
          `SELECT COUNT(*) AS cnt FROM audit_log
           WHERE LOWER(username) = ? AND action = 'LOGIN_FAILED' AND created_at > ?`,
          normalized,
          lastSuccess!.created_at
        )
      : await db.get<{ cnt: number | string }>(
          `SELECT COUNT(*) AS cnt FROM audit_log
           WHERE LOWER(username) = ? AND action = 'LOGIN_FAILED' AND created_at >= ?`,
          normalized,
          effectiveCutoff
        );

    const failedCount = Number(failedRow?.cnt ?? 0);
    if (failedCount >= LOGIN_THROTTLE_MAX_ATTEMPTS) {
      return true;
    }
  } catch (err) {
    console.error('[auth] DB login throttle check failed (falling back to memory):', err);
  }

  return false;
}

export function recordFailedLogin(req: Request, username: string): void {
  const key = getThrottleKey(req, username);
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now - entry.windowStart > LOGIN_THROTTLE_WINDOW_MS) {
    loginAttempts.set(key, { count: 1, windowStart: now });
  } else {
    entry.count += 1;
  }
}

export function clearFailedLogin(req: Request, username: string): void {
  loginAttempts.delete(getThrottleKey(req, username));
}

export function resetLoginThrottle(): void {
  loginAttempts.clear();
  loginThrottleResetFloorIso = new Date().toISOString();
}

export function clearInMemoryLoginThrottle(): void {
  loginAttempts.clear();
}

export async function logAuditAction(params: {
  userId?: number | null;
  username?: string;
  action: string;
  targetType?: string;
  targetId?: string | number | null;
  details?: string;
  ipAddress?: string;
  req?: Request;
}): Promise<void> {
  try {
    const nowIso = new Date().toISOString();
    const resolvedIp =
      params.ipAddress !== undefined
        ? params.ipAddress
        : params.req
          ? getClientIp(params.req)
          : '';
    await db.run(
      `INSERT INTO audit_log (user_id, username, action, target_type, target_id, details, ip_address, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      params.userId ?? null,
      params.username ?? '',
      params.action,
      params.targetType ?? '',
      params.targetId != null ? String(params.targetId) : '',
      params.details ?? '',
      resolvedIp,
      nowIso
    );
  } catch (err) {
    console.error('[audit] Failed to write audit_log (non-fatal):', err);
  }
}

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
  return jwt.sign(payload, getJwtSecret(), { expiresIn: JWT_EXPIRES_IN });
}

export function verifyToken(token: string): JwtPayload | null {
  try {
    return jwt.verify(token, getJwtSecret()) as JwtPayload;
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
