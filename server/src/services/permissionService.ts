import type { Request, Response, NextFunction } from 'express';
import { db } from '../db/database.js';
import {
  parseCustomPermissionsJson,
  type PermissionDefinition,
  type PermissionKey,
  type SafeUser,
  type UserRecord,
  type UserRole,
} from '../types.js';

export const VALID_ROLES: readonly UserRole[] = ['POLICE', 'NURSE', 'DOCTOR', 'ADMIN'] as const;

export const PERMISSION_DEFINITIONS: readonly PermissionDefinition[] = [
  {
    key: 'case.view_all',
    label: 'ดูใบคดีทั้งหมดในระบบ',
    description: 'สามารถมองเห็นและค้นหาใบคดีทั้งหมดในโรงพยาบาล ไม่จำกัดเฉพาะของตนเองหรือสถานีตำรวจของตน',
    category: 'การจัดการใบคดี',
    defaultRoles: ['NURSE', 'ADMIN'],
  },
  {
    key: 'case.create',
    label: 'ส่ง/ลงรับใบคดีใหม่',
    description: 'สามารถสร้างคำขอใบคดีใหม่หรือลงรับเอกสารใบคดีหน้าเคาน์เตอร์',
    category: 'การจัดการใบคดี',
    defaultRoles: ['POLICE', 'NURSE', 'ADMIN'],
  },
  {
    key: 'case.receive',
    label: 'ลงรับใบคดีและตรวจเอกสาร',
    description: 'สามารถลงรับคำขอใบคดีจากตำรวจและตรวจสอบความถูกต้องของเอกสาร',
    category: 'ขั้นตอนการทำงานใบคดี',
    defaultRoles: ['NURSE', 'ADMIN'],
  },
  {
    key: 'case.assign_doctor',
    label: 'มอบหมายแพทย์เวร',
    description: 'สามารถมอบหมายหรือเปลี่ยนแพทย์เวรผู้รับผิดชอบใบคดี',
    category: 'ขั้นตอนการทำงานใบคดี',
    defaultRoles: ['NURSE', 'ADMIN'],
  },
  {
    key: 'case.write_opinion',
    label: 'รับงานและเขียนใบคดี',
    description: 'สามารถรับงานตรวจเวชระเบียนและบันทึกความเห็นแพทย์ในใบคดี',
    category: 'ขั้นตอนการทำงานใบคดี',
    defaultRoles: ['DOCTOR', 'ADMIN'],
  },
  {
    key: 'case.request_info',
    label: 'ขอข้อมูล/เอกสารเพิ่มเติม',
    description: 'สามารถตีกลับเพื่อขอข้อมูลหรือเอกสารเพิ่มเติมจากสถานีตำรวจ',
    category: 'ขั้นตอนการทำงานใบคดี',
    defaultRoles: ['NURSE', 'DOCTOR', 'ADMIN'],
  },
  {
    key: 'case.ready_deliver',
    label: 'ยืนยันพร้อมรับและส่งมอบเอกสาร',
    description: 'สามารถยืนยันเอกสารพร้อมรับและบันทึกการส่งมอบใบคดีให้เจ้าหน้าที่',
    category: 'ขั้นตอนการทำงานใบคดี',
    defaultRoles: ['NURSE', 'ADMIN'],
  },
  {
    key: 'case.expedite',
    label: 'เร่งรัดใบคดี',
    description: 'สามารถส่งคำร้องเร่งรัดใบคดีและแจ้งเตือนแพทย์เวรและพยาบาล',
    category: 'การจัดการใบคดี',
    defaultRoles: ['POLICE', 'NURSE', 'ADMIN'],
  },
  {
    key: 'duty.manage',
    label: 'จัดการตารางแพทย์เวร',
    description: 'สามารถเปิด/ปิดสถานะการอยู่เวรของแพทย์ในระบบ',
    category: 'บุคลากรและตารางเวร',
    defaultRoles: ['NURSE', 'DOCTOR', 'ADMIN'],
  },
  {
    key: 'users.manage',
    label: 'จัดการผู้ใช้งาน (เพิ่ม/แก้ไข/ลบ)',
    description: 'สามารถดูรายชื่อ สร้าง แก้ไข ลบบัญชีผู้ใช้งาน และกำหนดสิทธิ์รายบุคคล',
    category: 'ผู้ดูแลระบบ',
    defaultRoles: ['NURSE', 'ADMIN'],
  },
  {
    key: 'settings.manage',
    label: 'ตั้งค่าระบบ SLA / Webhook / สิทธิ์การใช้งาน',
    description: 'สามารถปรับตั้งค่าระยะเวลา SLA, LINE/Webhook และการกำหนดสิทธิ์ของแต่ละบทบาท',
    category: 'ผู้ดูแลระบบ',
    defaultRoles: ['NURSE', 'ADMIN'],
  },
  {
    key: 'audit.view',
    label: 'ดูประวัติการใช้งานระบบ (Audit Log)',
    description: 'สามารถดูประวัติการเข้าสู่ระบบ การเปลี่ยนรหัสผ่าน และการทำรายการใบคดีทั้งหมดในระบบ',
    category: 'ผู้ดูแลระบบ',
    defaultRoles: ['NURSE', 'ADMIN'],
  },
] as const;

export const PERMISSION_KEYS: readonly PermissionKey[] = PERMISSION_DEFINITIONS.map((d) => d.key);

const PERMISSION_KEY_SET = new Set<string>(PERMISSION_KEYS);
const DEFINITION_BY_KEY = new Map<PermissionKey, PermissionDefinition>(
  PERMISSION_DEFINITIONS.map((d) => [d.key, d])
);

export type RolePermissionsRecord = Record<PermissionKey, boolean>;
export type RolePermissionsMap = Record<UserRole, RolePermissionsRecord>;

export function isValidRole(role: string): role is UserRole {
  return (VALID_ROLES as readonly string[]).includes(role);
}

export function isValidPermissionKey(key: string): key is PermissionKey {
  return PERMISSION_KEY_SET.has(key);
}

export function getDefaultRolePermissions(): RolePermissionsMap {
  const map = {} as RolePermissionsMap;
  for (const role of VALID_ROLES) {
    const perms = {} as RolePermissionsRecord;
    for (const def of PERMISSION_DEFINITIONS) {
      perms[def.key] = def.defaultRoles.includes(role);
    }
    map[role] = perms;
  }
  return map;
}

export async function seedDefaultRolePermissions(): Promise<void> {
  const defaults = getDefaultRolePermissions();
  const nowIso = new Date().toISOString();
  for (const role of VALID_ROLES) {
    await db.run(
      `INSERT INTO role_permissions (role, permissions_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(role) DO NOTHING`,
      role,
      JSON.stringify(defaults[role]),
      nowIso
    );
  }
}

export async function getRolePermissionsMap(): Promise<RolePermissionsMap> {
  const defaults = getDefaultRolePermissions();
  const rows = await db.all<{ role: string; permissions_json: string }>(
    'SELECT role, permissions_json FROM role_permissions'
  );

  if (rows.length < VALID_ROLES.length) {
    await seedDefaultRolePermissions();
  }

  const map: RolePermissionsMap = {
    POLICE: { ...defaults.POLICE },
    NURSE: { ...defaults.NURSE },
    DOCTOR: { ...defaults.DOCTOR },
    ADMIN: { ...defaults.ADMIN },
  };

  for (const row of rows) {
    if (!isValidRole(row.role)) continue;
    try {
      const parsed = JSON.parse(row.permissions_json);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const key of PERMISSION_KEYS) {
          if (typeof parsed[key] === 'boolean') {
            map[row.role][key] = parsed[key];
          }
        }
      }
    } catch {
      // keep defaults if JSON is malformed
    }
  }

  // Safety guard: ADMIN always keeps settings.manage
  map.ADMIN['settings.manage'] = true;

  return map;
}

export async function updateRolePermissions(
  role: UserRole,
  updates: Record<string, boolean>
): Promise<RolePermissionsRecord> {
  const currentMap = await getRolePermissionsMap();
  const next: RolePermissionsRecord = { ...currentMap[role] };

  for (const [key, value] of Object.entries(updates)) {
    if (isValidPermissionKey(key) && typeof value === 'boolean') {
      next[key] = value;
    }
  }

  // Safety guard: ADMIN always keeps settings.manage = true
  if (role === 'ADMIN') {
    next['settings.manage'] = true;
  }

  const nowIso = new Date().toISOString();
  await db.run(
    `INSERT INTO role_permissions (role, permissions_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(role) DO UPDATE SET
       permissions_json = excluded.permissions_json,
       updated_at = excluded.updated_at`,
    role,
    JSON.stringify(next),
    nowIso
  );

  return next;
}

export async function resetRolePermissions(): Promise<RolePermissionsMap> {
  const defaults = getDefaultRolePermissions();
  const nowIso = new Date().toISOString();
  for (const role of VALID_ROLES) {
    await db.run(
      `INSERT INTO role_permissions (role, permissions_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(role) DO UPDATE SET
         permissions_json = excluded.permissions_json,
         updated_at = excluded.updated_at`,
      role,
      JSON.stringify(defaults[role]),
      nowIso
    );
  }
  return defaults;
}

export function sanitizeCustomPermissionsInput(input: unknown): {
  value: Record<string, boolean> | null;
  error?: string;
} {
  if (input === null || input === undefined) {
    return { value: null };
  }
  if (typeof input !== 'object' || Array.isArray(input)) {
    return { value: null, error: 'รูปแบบ custom_permissions ไม่ถูกต้อง (ต้องเป็น object หรือ null)' };
  }

  const sanitized: Record<string, boolean> = {};
  for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
    if (!isValidPermissionKey(key)) {
      return { value: null, error: `ไม่พบสิทธิ์ที่ระบุ: ${key}` };
    }
    if (typeof val !== 'boolean') {
      return { value: null, error: `ค่าของสิทธิ์ ${key} ต้องเป็น boolean (true/false)` };
    }
    sanitized[key] = val;
  }

  return { value: Object.keys(sanitized).length > 0 ? sanitized : null };
}

export async function getEffectivePermissionsForUser(
  userRow:
    | Pick<UserRecord, 'role' | 'custom_permissions_json'>
    | Pick<SafeUser, 'role' | 'custom_permissions'>,
  preloadedRoleMap?: RolePermissionsMap
): Promise<PermissionKey[]> {
  const roleMap = preloadedRoleMap ?? (await getRolePermissionsMap());
  const basePerms = roleMap[userRow.role] ?? getDefaultRolePermissions()[userRow.role];
  const merged: Record<PermissionKey, boolean> = { ...basePerms };

  let overrides: Record<string, boolean> | null = null;
  if ('custom_permissions_json' in userRow) {
    overrides = parseCustomPermissionsJson(userRow.custom_permissions_json);
  } else if ('custom_permissions' in userRow) {
    overrides = userRow.custom_permissions;
  }

  if (overrides) {
    for (const [key, val] of Object.entries(overrides)) {
      if (isValidPermissionKey(key) && typeof val === 'boolean') {
        merged[key] = val;
      }
    }
  }

  return PERMISSION_KEYS.filter((k) => merged[k] === true);
}

export async function hasPermission(userId: number, key: PermissionKey): Promise<boolean> {
  const row = await db.get<Pick<UserRecord, 'role' | 'custom_permissions_json'>>(
    'SELECT role, custom_permissions_json FROM users WHERE id = ?',
    userId
  );

  if (!row) return false;
  const effective = await getEffectivePermissionsForUser(row);
  return effective.includes(key);
}

export function getPermissionLabel(key: PermissionKey): string {
  return DEFINITION_BY_KEY.get(key)?.label ?? key;
}

export function requirePermission(key: PermissionKey) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อนใช้งาน (Unauthorized)' });
      return;
    }
    hasPermission(req.user.id, key)
      .then((allowed) => {
        if (!allowed) {
          const label = getPermissionLabel(key);
          res.status(403).json({
            error: `ไม่มีสิทธิ์ในการดำเนินการนี้ (ต้องการสิทธิ์: ${label} [${key}])`,
          });
          return;
        }
        next();
      })
      .catch(next);
  };
}
