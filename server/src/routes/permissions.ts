import { Router } from 'express';
import { logAuditAction, requireAuth } from '../middleware/auth.js';
import {
  PERMISSION_DEFINITIONS,
  getEffectivePermissionsForUser,
  getRolePermissionsMap,
  isValidPermissionKey,
  isValidRole,
  requirePermission,
  resetRolePermissions,
  updateRolePermissions,
} from '../services/permissionService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

// GET /api/permissions
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const role_permissions = await getRolePermissionsMap();
    const my_permissions = await getEffectivePermissionsForUser(req.user!, role_permissions);
    res.json({
      definitions: PERMISSION_DEFINITIONS,
      role_permissions,
      my_permissions,
    });
  })
);

// PUT /api/permissions/roles/:role
router.put(
  '/roles/:role',
  requireAuth,
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const rawRole = String(req.params.role || '').trim().toUpperCase();
    if (!isValidRole(rawRole)) {
      res.status(400).json({
        error: 'บทบาทไม่ถูกต้อง (ต้องเป็น POLICE, NURSE, DOCTOR หรือ ADMIN)',
      });
      return;
    }

    const body = req.body ?? {};
    const perms = body.permissions;
    if (!perms || typeof perms !== 'object' || Array.isArray(perms)) {
      res.status(400).json({
        error: 'กรุณาระบุข้อมูล permissions เป็นอ็อบเจกต์ Record<string, boolean>',
      });
      return;
    }

    const entries = Object.entries(perms as Record<string, unknown>);
    if (entries.length === 0) {
      res.status(400).json({ error: 'กรุณาระบุสิทธิ์ที่ต้องการปรับปรุงอย่างน้อย 1 รายการ' });
      return;
    }

    const validated: Record<string, boolean> = {};
    for (const [key, val] of entries) {
      if (!isValidPermissionKey(key)) {
        res.status(400).json({ error: `ไม่พบสิทธิ์ที่ระบุในระบบ: ${key}` });
        return;
      }
      if (typeof val !== 'boolean') {
        res.status(400).json({ error: `ค่าของสิทธิ์ ${key} ต้องเป็น boolean (true/false)` });
        return;
      }
      validated[key] = val;
    }

    const permissions = await updateRolePermissions(rawRole, validated);
    const role_permissions = await getRolePermissionsMap();

    await logAuditAction({
      userId: req.user!.id,
      username: req.user!.username,
      action: 'ROLE_PERMISSIONS_UPDATED',
      targetType: 'role',
      targetId: rawRole,
      details: `ปรับปรุงสิทธิ์บทบาท ${rawRole} (${Object.keys(validated).join(', ')})`,
      req,
    });

    res.json({
      role: rawRole,
      permissions,
      role_permissions,
    });
  })
);

// POST /api/permissions/reset
router.post(
  '/reset',
  requireAuth,
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const role_permissions = await resetRolePermissions();
    await logAuditAction({
      userId: req.user!.id,
      username: req.user!.username,
      action: 'PERMISSIONS_RESET',
      targetType: 'role',
      targetId: 'ALL',
      details: 'คืนค่าสิทธิ์การใช้งานทุกบทบาทเป็นค่าเริ่มต้น',
      req,
    });
    res.json({ role_permissions });
  })
);

export default router;
