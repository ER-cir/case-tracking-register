import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db/database.js';
import { logAuditAction, requireAuth } from '../middleware/auth.js';
import {
  getEffectivePermissionsForUser,
  getRolePermissionsMap,
  requirePermission,
  sanitizeCustomPermissionsInput,
  type RolePermissionsMap,
} from '../services/permissionService.js';
import {
  toSafeUser,
  type UserRecord,
  type UserRole,
  type UserWithCaseCount,
} from '../types.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

const VALID_ROLES: readonly UserRole[] = ['POLICE', 'NURSE', 'DOCTOR', 'ADMIN'] as const;

const USER_SELECT_SQL = `
  SELECT u.*,
    CASE
      WHEN u.role = 'DOCTOR' THEN (
        SELECT COUNT(*) FROM cases c
        WHERE c.assigned_doctor_id = u.id
          AND c.status IN ('ASSIGNED', 'IN_PROGRESS', 'NEEDS_INFO')
      )
      WHEN u.role = 'POLICE' THEN (
        SELECT COUNT(*) FROM cases c
        WHERE c.created_by = u.id
          AND c.status != 'DELIVERED'
      )
      ELSE (
        SELECT COUNT(*) FROM cases c
        WHERE c.received_by = u.id
          AND c.status != 'DELIVERED'
      )
    END AS active_case_count
  FROM users u
`;

async function toUserWithCaseCount(
  row: UserRecord & { active_case_count?: number | string },
  roleMap?: RolePermissionsMap
): Promise<UserWithCaseCount> {
  const permissions = await getEffectivePermissionsForUser(row, roleMap);
  const safe = toSafeUser(row, permissions);
  return {
    ...safe,
    department_or_station: safe.department,
    active_case_count: Number(row.active_case_count) || 0,
  };
}

async function getUserWithCountById(id: number): Promise<UserWithCaseCount | null> {
  const row = await db.get<UserRecord & { active_case_count?: number | string }>(
    `${USER_SELECT_SQL} WHERE u.id = ?`,
    id
  );
  return row ? toUserWithCaseCount(row) : null;
}

// GET /api/users?role=&search=
router.get(
  '/',
  requireAuth,
  requirePermission('users.manage'),
  asyncHandler(async (req, res) => {
    const { role, search } = req.query;

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (typeof role === 'string' && role.trim() && role.trim().toUpperCase() !== 'ALL') {
      const normalizedRole = role.trim().toUpperCase();
      if ((VALID_ROLES as readonly string[]).includes(normalizedRole)) {
        conditions.push('u.role = ?');
        params.push(normalizedRole);
      }
    }

    if (typeof search === 'string' && search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push(
        '(u.username LIKE ? OR u.full_name LIKE ? OR u.department LIKE ? OR u.phone LIKE ?)'
      );
      params.push(q, q, q, q);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = await db.all<UserRecord & { active_case_count?: number | string }>(
      `${USER_SELECT_SQL} ${whereClause}
       ORDER BY CASE u.role
         WHEN 'POLICE' THEN 1
         WHEN 'NURSE' THEN 2
         WHEN 'DOCTOR' THEN 3
         ELSE 4
       END, u.is_on_duty DESC, u.id ASC`,
      ...params
    );

    const roleMap = await getRolePermissionsMap();
    const users = await Promise.all(rows.map((r) => toUserWithCaseCount(r, roleMap)));
    res.json({ users });
  })
);

// POST /api/users
router.post(
  '/',
  requireAuth,
  requirePermission('users.manage'),
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};

    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    const full_name = String(body.full_name || '').trim();
    const role = String(body.role || '').trim().toUpperCase();
    const department = String(body.department_or_station ?? body.department ?? '').trim();
    const phone = String(body.phone || '').trim();
    const is_on_duty = body.is_on_duty ? 1 : 0;

    if (!username || !password || !full_name || !role) {
      res.status(400).json({
        error: 'กรุณากรอกข้อมูลที่จำเป็นให้ครบถ้วน (ชื่อผู้ใช้, รหัสผ่าน, ชื่อ-สกุล, บทบาท)',
      });
      return;
    }

    if (password.length < 6) {
      res.status(400).json({ error: 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร' });
      return;
    }

    if (!(VALID_ROLES as readonly string[]).includes(role)) {
      res.status(400).json({
        error: 'บทบาทไม่ถูกต้อง (ต้องเป็น POLICE, NURSE, DOCTOR หรือ ADMIN)',
      });
      return;
    }

    if (role === 'ADMIN' && req.user!.role !== 'ADMIN') {
      res.status(403).json({
        error: 'เฉพาะผู้ดูแลระบบ (ADMIN) เท่านั้นที่สามารถสร้างบัญชีผู้ดูแลระบบได้',
      });
      return;
    }

    const existing = await db.get<{ id: number }>(
      'SELECT id FROM users WHERE username = ?',
      username
    );

    if (existing) {
      res.status(409).json({ error: `ชื่อผู้ใช้งาน "${username}" มีอยู่ในระบบแล้ว` });
      return;
    }

    let customPermissionsJson: string | null = null;
    if (body.custom_permissions !== undefined) {
      const parsed = sanitizeCustomPermissionsInput(body.custom_permissions);
      if (parsed.error) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      customPermissionsJson = parsed.value ? JSON.stringify(parsed.value) : null;
    }

    const passwordHash = bcrypt.hashSync(password, 10);
    const result = await db.run(
      `INSERT INTO users (username, password_hash, full_name, role, department, phone, is_on_duty, custom_permissions_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      username,
      passwordHash,
      full_name,
      role,
      department,
      phone,
      is_on_duty,
      customPermissionsJson
    );

    const user = await getUserWithCountById(Number(result.lastInsertRowid));
    await logAuditAction({
      userId: req.user!.id,
      username: req.user!.username,
      action: 'USER_CREATED',
      targetType: 'user',
      targetId: user?.id ?? Number(result.lastInsertRowid),
      details: `สร้างบัญชีผู้ใช้ ${username} (${role})`,
      req,
    });
    res.status(201).json({ user });
  })
);

// PATCH /api/users/:id
router.patch(
  '/:id',
  requireAuth,
  requirePermission('users.manage'),
  asyncHandler(async (req, res) => {
    const userId = Number(req.params.id);

    if (!Number.isInteger(userId) || userId <= 0) {
      res.status(400).json({ error: 'รหัสผู้ใช้งานไม่ถูกต้อง' });
      return;
    }

    const existing = await db.get<UserRecord>('SELECT * FROM users WHERE id = ?', userId);

    if (!existing) {
      res.status(404).json({ error: 'ไม่พบข้อมูลผู้ใช้งาน' });
      return;
    }

    if (existing.role === 'ADMIN' && req.user!.role !== 'ADMIN') {
      res.status(403).json({
        error: 'เฉพาะผู้ดูแลระบบ (ADMIN) เท่านั้นที่สามารถแก้ไขบัญชีผู้ดูแลระบบได้',
      });
      return;
    }

    const body = req.body ?? {};
    const nextFullName =
      body.full_name !== undefined ? String(body.full_name).trim() : existing.full_name;

    if (!nextFullName) {
      res.status(400).json({ error: 'กรุณาระบุชื่อ-สกุล' });
      return;
    }

    let nextRole = existing.role;
    if (body.role !== undefined) {
      const rawRole = String(body.role).trim().toUpperCase();
      if (!(VALID_ROLES as readonly string[]).includes(rawRole)) {
        res.status(400).json({
          error: 'บทบาทไม่ถูกต้อง (ต้องเป็น POLICE, NURSE, DOCTOR หรือ ADMIN)',
        });
        return;
      }
      nextRole = rawRole as UserRole;
      if (nextRole === 'ADMIN' && req.user!.role !== 'ADMIN') {
        res.status(403).json({
          error: 'เฉพาะผู้ดูแลระบบ (ADMIN) เท่านั้นที่สามารถกำหนดบทบาทเป็นผู้ดูแลระบบได้',
        });
        return;
      }
    }

    const rawDept =
      body.department_or_station !== undefined ? body.department_or_station : body.department;
    const nextDepartment = rawDept !== undefined ? String(rawDept).trim() : existing.department;

    const nextPhone = body.phone !== undefined ? String(body.phone).trim() : existing.phone;

    const nextIsOnDuty =
      body.is_on_duty !== undefined ? (body.is_on_duty ? 1 : 0) : existing.is_on_duty;

    let nextPasswordHash = existing.password_hash;
    if (typeof body.password === 'string' && body.password.trim().length > 0) {
      if (body.password.length < 6) {
        res.status(400).json({ error: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร' });
        return;
      }
      nextPasswordHash = bcrypt.hashSync(body.password, 10);
    }

    let nextCustomPermissionsJson: string | null = existing.custom_permissions_json ?? null;
    if (body.custom_permissions !== undefined) {
      const parsed = sanitizeCustomPermissionsInput(body.custom_permissions);
      if (parsed.error) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      nextCustomPermissionsJson = parsed.value ? JSON.stringify(parsed.value) : null;
    }

    await db.run(
      `UPDATE users
       SET full_name = ?,
           role = ?,
           department = ?,
           phone = ?,
           is_on_duty = ?,
           password_hash = ?,
           custom_permissions_json = ?
       WHERE id = ?`,
      nextFullName,
      nextRole,
      nextDepartment,
      nextPhone,
      nextIsOnDuty,
      nextPasswordHash,
      nextCustomPermissionsJson,
      userId
    );

    const user = await getUserWithCountById(userId);
    const pwChanged = typeof body.password === 'string' && body.password.trim().length > 0;
    await logAuditAction({
      userId: req.user!.id,
      username: req.user!.username,
      action: 'USER_UPDATED',
      targetType: 'user',
      targetId: userId,
      details: `แก้ไขข้อมูลผู้ใช้ ${existing.username} (${nextRole})${pwChanged ? ' [รีเซ็ตรหัสผ่าน]' : ''}`,
      req,
    });
    res.json({ user });
  })
);

// DELETE /api/users/:id
router.delete(
  '/:id',
  requireAuth,
  requirePermission('users.manage'),
  asyncHandler(async (req, res) => {
    const userId = Number(req.params.id);

    if (!Number.isInteger(userId) || userId <= 0) {
      res.status(400).json({ error: 'รหัสผู้ใช้งานไม่ถูกต้อง' });
      return;
    }

    if (req.user!.id === userId) {
      res.status(400).json({ error: 'ไม่สามารถลบบัญชีของตนเองได้' });
      return;
    }

    const existing = await db.get<{ id: number; username: string; role: UserRole }>(
      'SELECT id, username, role FROM users WHERE id = ?',
      userId
    );

    if (!existing) {
      res.status(404).json({ error: 'ไม่พบข้อมูลผู้ใช้งาน' });
      return;
    }

    if (existing.role === 'ADMIN' && req.user!.role !== 'ADMIN') {
      res.status(403).json({
        error: 'เฉพาะผู้ดูแลระบบ (ADMIN) เท่านั้นที่สามารถลบบัญชีผู้ดูแลระบบได้',
      });
      return;
    }

    const caseRef = await db.get<{ count: number | string }>(
      `SELECT COUNT(*) AS count FROM cases
       WHERE created_by = ? OR received_by = ? OR assigned_doctor_id = ?`,
      userId,
      userId,
      userId
    );

    const timelineRef = await db.get<{ count: number | string }>(
      'SELECT COUNT(*) AS count FROM case_timeline WHERE actor_id = ?',
      userId
    );

    const attachRef = await db.get<{ count: number | string }>(
      'SELECT COUNT(*) AS count FROM case_attachments WHERE uploaded_by = ?',
      userId
    );

    if (
      Number(caseRef?.count ?? 0) > 0 ||
      Number(timelineRef?.count ?? 0) > 0 ||
      Number(attachRef?.count ?? 0) > 0
    ) {
      res.status(400).json({
        error: 'ไม่สามารถลบผู้ใช้งานนี้ได้ เนื่องจากมีประวัติอ้างอิงอยู่ในใบคดี',
      });
      return;
    }

    await db.run('DELETE FROM users WHERE id = ?', userId);
    await logAuditAction({
      userId: req.user!.id,
      username: req.user!.username,
      action: 'USER_DELETED',
      targetType: 'user',
      targetId: userId,
      details: `ลบบัญชีผู้ใช้ ${existing.username}`,
      req,
    });
    res.json({ ok: true });
  })
);

export default router;
