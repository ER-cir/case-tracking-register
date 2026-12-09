import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db/database.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import {
  getEffectivePermissionsForUser,
  hasPermission,
  requirePermission,
} from '../services/permissionService.js';
import { toSafeUser, type DoctorWithWorkload, type UserRecord } from '../types.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

// Simple in-memory login throttle: max 10 failed attempts per IP+username / 10 min.
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;
const loginFailures = new Map<string, { count: number; resetAt: number }>();

function loginThrottleKey(req: { ip?: string }, username: string): string {
  return `${req.ip || 'unknown'}|${username.toLowerCase()}`;
}

function isLoginThrottled(key: string): boolean {
  const entry = loginFailures.get(key);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    loginFailures.delete(key);
    return false;
  }
  return entry.count >= LOGIN_MAX_FAILURES;
}

function recordLoginFailure(key: string): void {
  const now = Date.now();
  const entry = loginFailures.get(key);
  if (!entry || now > entry.resetAt) {
    loginFailures.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return;
  }
  entry.count += 1;
}

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { username, password } = req.body ?? {};
    if (!username || !password) {
      res.status(400).json({ error: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน' });
      return;
    }

    const throttleKey = loginThrottleKey(req, String(username).trim());
    if (isLoginThrottled(throttleKey)) {
      res.status(429).json({ error: 'พยายามเข้าสู่ระบบผิดพลาดหลายครั้ง กรุณารอ 10 นาทีแล้วลองใหม่' });
      return;
    }

    const user = await db.get<UserRecord>(
      'SELECT * FROM users WHERE username = ?',
      String(username).trim()
    );

    if (!user || !bcrypt.compareSync(String(password), user.password_hash)) {
      recordLoginFailure(throttleKey);
      res.status(401).json({ error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
      return;
    }

    loginFailures.delete(throttleKey);

    const permissions = await getEffectivePermissionsForUser(user);
    const safeUser = toSafeUser(user, permissions);
    const token = signToken(safeUser);
    res.json({ token, user: safeUser });
  })
);

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.patch(
  '/change-password',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body ?? {};
    if (!currentPassword || !newPassword) {
      res.status(400).json({ error: 'กรุณากรอกรหัสผ่านปัจจุบันและรหัสผ่านใหม่' });
      return;
    }
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'รหัสผ่านใหม่ต้องอย่างน้อย 6 ตัวอักษร' });
      return;
    }

    const user = req.user ? await db.get<UserRecord>(
      'SELECT * FROM users WHERE id = ?',
      req.user.id
    ) : null;

    if (!user || !bcrypt.compareSync(String(currentPassword), user.password_hash)) {
      res.status(401).json({ error: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' });
      return;
    }

    const hashedNewPassword = bcrypt.hashSync(String(newPassword), 10);
    await db.run(
      'UPDATE users SET password_hash = ? WHERE id = ?',
      hashedNewPassword,
      user.id
    );

    // Log audit action
    await import('../middleware/auth.js').then((m) => m.logAuditAction(
      'PASSWORD_CHANGED',
      'user',
      user.id,
      'ผู้ใช้เปลี่ยนรหัสผ่านของตนเอง',
      req
    ));

    res.json({ message: 'เปลี่ยนรหัสผ่านสำเร็จ กรุณาเข้าสู่ระบบใหม่' });
  })
);

router.get(
  '/demo-accounts',
  asyncHandler(async (_req, res) => {
    // Demo/test helper only — never expose the staff directory in production.
    if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
      res.status(404).json({ error: 'ไม่พบเส้นทาง API ที่ร้องขอ' });
      return;
    }
    const rows = await db.all<UserRecord>(
      `SELECT id, username, full_name, role, department, phone, is_on_duty, created_at
       FROM users
       ORDER BY CASE role
         WHEN 'POLICE' THEN 1
         WHEN 'NURSE' THEN 2
         WHEN 'DOCTOR' THEN 3
         ELSE 4
       END, id ASC`
    );

    res.json({
      accounts: rows.map((r) => toSafeUser(r)),
    });
  })
);

async function getDoctorsWithWorkload(): Promise<DoctorWithWorkload[]> {
  const rows = await db.all<UserRecord & { active_case_count: number | string }>(
    `SELECT u.*,
      (SELECT COUNT(*) FROM cases c
       WHERE c.assigned_doctor_id = u.id
         AND c.status IN ('ASSIGNED', 'IN_PROGRESS', 'NEEDS_INFO')) AS active_case_count
     FROM users u
     WHERE u.role = 'DOCTOR'
     ORDER BY u.is_on_duty DESC, active_case_count ASC, u.id ASC`
  );

  return rows.map((r) => ({
    ...toSafeUser(r),
    active_case_count: Number(r.active_case_count) || 0,
  }));
}

router.get(
  '/doctors',
  requireAuth,
  asyncHandler(async (_req, res) => {
    res.json({ doctors: await getDoctorsWithWorkload() });
  })
);

router.patch(
  '/doctors/:id/duty',
  requireAuth,
  requirePermission('duty.manage'),
  asyncHandler(async (req, res) => {
    const doctorId = Number(req.params.id);
    if (!Number.isInteger(doctorId) || doctorId <= 0) {
      res.status(400).json({ error: 'รหัสแพทย์ไม่ถูกต้อง' });
      return;
    }

    const user = req.user!;
    if (
      user.role === 'DOCTOR' &&
      user.id !== doctorId &&
      !(await hasPermission(user.id, 'users.manage'))
    ) {
      res.status(403).json({ error: 'ไม่มีสิทธิ์แก้ไขสถานะเวรของแพทย์ท่านอื่น' });
      return;
    }

    const existing = await db.get<UserRecord>(
      "SELECT * FROM users WHERE id = ? AND role = 'DOCTOR'",
      doctorId
    );

    if (!existing) {
      res.status(404).json({ error: 'ไม่พบข้อมูลแพทย์' });
      return;
    }

    const isOnDuty = req.body?.is_on_duty ? 1 : 0;
    await db.run('UPDATE users SET is_on_duty = ? WHERE id = ?', isOnDuty, doctorId);

    const doctors = await getDoctorsWithWorkload();
    const updated = doctors.find((d) => d.id === doctorId);
    res.json({ doctor: updated });
  })
);

export default router;
