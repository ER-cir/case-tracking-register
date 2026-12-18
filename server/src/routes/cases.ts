import crypto from 'node:crypto';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { db } from '../db/database.js';
import { logAuditAction, requireAuth } from '../middleware/auth.js';
import {
  getPermissionLabel,
  hasPermission,
  requirePermission,
} from '../services/permissionService.js';
import {
  CASE_PRIORITIES,
  CASE_STATUSES,
  STATUS_LABELS_TH,
  type AttachmentRecord,
  type CasePriority,
  type CaseRecord,
  type CaseStatus,
  type CaseWithMeta,
  type PermissionKey,
  type SafeUser,
  type TimelineRecord,
  type UserRole,
} from '../types.js';
import { computeDueDate } from '../services/settingsService.js';
import {
  dispatchExternalAlerts,
  getUserIdsByRole,
  notifyUsers,
} from '../services/notificationService.js';
import { broadcastSse } from '../services/sseService.js';
import { readStoredFile, saveUploadedFile } from '../services/storageService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const ALLOWED_UPLOAD_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();
    if (ALLOWED_UPLOAD_MIME_TYPES.has(mime) && ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
      cb(null, true);
      return;
    }
    const err = new Error('รองรับเฉพาะไฟล์ PDF, JPG, PNG และ WEBP เท่านั้น') as Error & {
      status?: number;
    };
    err.status = 400;
    cb(err);
  },
});

const TRACKING_RANDOM_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function generateTrackingSuffix(length = 4): string {
  const bytes = crypto.randomBytes(length);
  let suffix = '';
  for (let i = 0; i < length; i++) {
    suffix += TRACKING_RANDOM_ALPHABET[bytes[i] % TRACKING_RANDOM_ALPHABET.length];
  }
  return suffix;
}

function fixOriginalName(name: string): string {
  // Handle UTF-8 filenames decoded as latin1 by busboy/multer
  try {
    const decoded = Buffer.from(name, 'latin1').toString('utf8');
    if (/[\u0E00-\u0E7F]/.test(decoded)) {
      return decoded;
    }
  } catch {
    // ignore
  }
  return name;
}

async function generateTrackingCode(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `CASE-${year}-`;
  const row = await db.get<{ tracking_code: string }>(
    `SELECT tracking_code FROM cases
     WHERE tracking_code LIKE ?
     ORDER BY tracking_code DESC LIMIT 1`,
    `${prefix}%`
  );

  let nextSeq = 1;
  if (row) {
    const parts = row.tracking_code.split('-');
    const lastNum = Number(parts[2]);
    if (!Number.isNaN(lastNum)) {
      nextSeq = lastNum + 1;
    }
  }
  return `${prefix}${String(nextSeq).padStart(4, '0')}-${generateTrackingSuffix(4)}`;
}

function enrichCase(
  row: CaseRecord & {
    created_by_name?: string | null;
    received_by_name?: string | null;
    assigned_doctor_name?: string | null;
    assigned_doctor_department?: string | null;
    attachment_count?: number | string;
  }
): CaseWithMeta {
  const dueMs = row.due_date ? Date.parse(row.due_date) : NaN;
  const isOverdue =
    !Number.isNaN(dueMs) &&
    Date.now() > dueMs &&
    row.status !== 'DELIVERED' &&
    row.status !== 'READY_FOR_PICKUP';

  return {
    ...row,
    expedite_count: Number(row.expedite_count ?? 0),
    last_expedited_at: row.last_expedited_at ?? null,
    created_by_name: row.created_by_name ?? null,
    received_by_name: row.received_by_name ?? null,
    assigned_doctor_name: row.assigned_doctor_name ?? null,
    assigned_doctor_department: row.assigned_doctor_department ?? null,
    is_overdue: isOverdue,
    attachment_count: Number(row.attachment_count ?? 0),
  };
}

const CASE_SELECT_SQL = `
  SELECT c.*,
    u_created.full_name AS created_by_name,
    u_received.full_name AS received_by_name,
    u_doc.full_name AS assigned_doctor_name,
    u_doc.department AS assigned_doctor_department,
    (SELECT COUNT(*) FROM case_attachments a WHERE a.case_id = c.id) AS attachment_count
  FROM cases c
  LEFT JOIN users u_created ON u_created.id = c.created_by
  LEFT JOIN users u_received ON u_received.id = c.received_by
  LEFT JOIN users u_doc ON u_doc.id = c.assigned_doctor_id
`;

async function getCaseById(id: number): Promise<CaseWithMeta | null> {
  const row = await db.get<
    CaseRecord & {
      created_by_name?: string | null;
      received_by_name?: string | null;
      assigned_doctor_name?: string | null;
      assigned_doctor_department?: string | null;
      attachment_count?: number | string;
    }
  >(`${CASE_SELECT_SQL} WHERE c.id = ?`, id);

  return row ? enrichCase(row) : null;
}

async function getCaseDetails(id: number): Promise<{
  case: CaseWithMeta;
  timeline: TimelineRecord[];
  attachments: AttachmentRecord[];
} | null> {
  const caseRecord = await getCaseById(id);
  if (!caseRecord) return null;

  const [timeline, attachments] = await Promise.all([
    db.all<TimelineRecord>(
      'SELECT * FROM case_timeline WHERE case_id = ? ORDER BY created_at ASC, id ASC',
      id
    ),
    db.all<AttachmentRecord>(
      'SELECT * FROM case_attachments WHERE case_id = ? ORDER BY created_at DESC, id DESC',
      id
    ),
  ]);

  return { case: caseRecord, timeline, attachments };
}

// Allowed workflow state transitions and roles
const TRANSITIONS: Record<CaseStatus, Partial<Record<CaseStatus, UserRole[]>>> = {
  SUBMITTED: {
    RECEIVED: ['NURSE', 'ADMIN'],
    ASSIGNED: ['NURSE', 'ADMIN'],
    NEEDS_INFO: ['NURSE', 'ADMIN'],
  },
  RECEIVED: {
    ASSIGNED: ['NURSE', 'ADMIN'],
    NEEDS_INFO: ['NURSE', 'ADMIN'],
  },
  ASSIGNED: {
    IN_PROGRESS: ['DOCTOR', 'ADMIN'],
    ASSIGNED: ['NURSE', 'ADMIN'], // reassign doctor
    NEEDS_INFO: ['DOCTOR', 'NURSE', 'ADMIN'],
  },
  IN_PROGRESS: {
    DOCTOR_DONE: ['DOCTOR', 'ADMIN'],
    NEEDS_INFO: ['DOCTOR', 'NURSE', 'ADMIN'],
    ASSIGNED: ['NURSE', 'ADMIN'], // reassign doctor
  },
  NEEDS_INFO: {
    RECEIVED: ['POLICE', 'NURSE', 'ADMIN'],
    ASSIGNED: ['NURSE', 'ADMIN'],
    IN_PROGRESS: ['DOCTOR', 'ADMIN'],
  },
  DOCTOR_DONE: {
    READY_FOR_PICKUP: ['NURSE', 'ADMIN'],
    IN_PROGRESS: ['NURSE', 'ADMIN'], // send back to doctor for revision
    NEEDS_INFO: ['NURSE', 'ADMIN'],
  },
  READY_FOR_PICKUP: {
    DELIVERED: ['NURSE', 'ADMIN'],
  },
  DELIVERED: {},
};

function getRequiredTransitionPermission(
  fromStatus: CaseStatus,
  targetStatus: CaseStatus,
  userRole: UserRole
): PermissionKey {
  if (targetStatus === 'RECEIVED') {
    // Police replying to NEEDS_INFO uses case.create; staff receiving uses case.receive
    if (fromStatus === 'NEEDS_INFO' && userRole === 'POLICE') {
      return 'case.create';
    }
    return 'case.receive';
  }
  if (targetStatus === 'ASSIGNED') {
    return 'case.assign_doctor';
  }
  if (targetStatus === 'NEEDS_INFO') {
    return 'case.request_info';
  }
  if (targetStatus === 'IN_PROGRESS') {
    // Nurse/Admin sending DOCTOR_DONE back for revision
    if (fromStatus === 'DOCTOR_DONE') {
      return 'case.ready_deliver';
    }
    return 'case.write_opinion';
  }
  if (targetStatus === 'DOCTOR_DONE') {
    return 'case.write_opinion';
  }
  // READY_FOR_PICKUP or DELIVERED
  return 'case.ready_deliver';
}

// GET /api/cases
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const { status, priority, search, doctor_id, mine } = req.query;
    const canViewAll = await hasPermission(user.id, 'case.view_all');

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    // Scope visibility when user does not have case.view_all
    if (!canViewAll) {
      if (user.role === 'POLICE') {
        conditions.push('(c.created_by = ? OR c.police_station = ?)');
        params.push(user.id, user.department);
      } else if (user.role === 'DOCTOR') {
        conditions.push('(c.assigned_doctor_id = ? OR c.created_by = ?)');
        params.push(user.id, user.id);
      } else {
        conditions.push('(c.created_by = ? OR c.received_by = ? OR c.assigned_doctor_id = ?)');
        params.push(user.id, user.id, user.id);
      }
    }

    if (mine === 'true' || mine === '1') {
      if (user.role === 'DOCTOR') {
        conditions.push('c.assigned_doctor_id = ?');
        params.push(user.id);
      } else if (user.role === 'POLICE') {
        conditions.push('c.created_by = ?');
        params.push(user.id);
      }
    }

    if (typeof status === 'string' && status && status !== 'ALL') {
      conditions.push('c.status = ?');
      params.push(status);
    }

    if (typeof priority === 'string' && priority && priority !== 'ALL') {
      conditions.push('c.priority = ?');
      params.push(priority);
    }

    if (typeof doctor_id === 'string' && doctor_id) {
      const docIdNum = Number(doctor_id);
      if (!Number.isNaN(docIdNum)) {
        conditions.push('c.assigned_doctor_id = ?');
        params.push(docIdNum);
      }
    }

    if (typeof search === 'string' && search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push(
        '(c.tracking_code LIKE ? OR c.police_doc_no LIKE ? OR c.police_station LIKE ? OR c.patient_name LIKE ? OR c.patient_hn LIKE ? OR c.officer_name LIKE ? OR c.case_type LIKE ?)'
      );
      params.push(q, q, q, q, q, q, q);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = await db.all<
      CaseRecord & {
        created_by_name?: string | null;
        received_by_name?: string | null;
        assigned_doctor_name?: string | null;
        assigned_doctor_department?: string | null;
        attachment_count?: number | string;
      }
    >(
      `${CASE_SELECT_SQL} ${whereClause}
       ORDER BY
         CASE c.priority WHEN 'URGENT' THEN 1 WHEN 'HIGH' THEN 2 ELSE 3 END,
         c.updated_at DESC, c.id DESC`,
      ...params
    );

    const cases = rows.map(enrichCase);

    // Compute stats across user's visible scope (without status/priority/search filter so KPI cards stay accurate)
    const scopeConditions: string[] = [];
    const scopeParams: Array<string | number> = [];
    if (!canViewAll) {
      if (user.role === 'POLICE') {
        scopeConditions.push('(c.created_by = ? OR c.police_station = ?)');
        scopeParams.push(user.id, user.department);
      } else if (user.role === 'DOCTOR') {
        scopeConditions.push('(c.assigned_doctor_id = ? OR c.created_by = ?)');
        scopeParams.push(user.id, user.id);
      } else {
        scopeConditions.push('(c.created_by = ? OR c.received_by = ? OR c.assigned_doctor_id = ?)');
        scopeParams.push(user.id, user.id, user.id);
      }
    } else if (user.role === 'DOCTOR' && (mine === 'true' || mine === '1')) {
      scopeConditions.push('c.assigned_doctor_id = ?');
      scopeParams.push(user.id);
    }
    const scopeWhere = scopeConditions.length > 0 ? `WHERE ${scopeConditions.join(' AND ')}` : '';
    const allScoped = await db.all<{
      status: CaseStatus;
      priority: CasePriority;
      due_date: string | null;
      assigned_doctor_id: number | null;
    }>(`SELECT status, priority, due_date, assigned_doctor_id FROM cases c ${scopeWhere}`, ...scopeParams);

    const byStatus: Record<CaseStatus, number> = {
      SUBMITTED: 0,
      RECEIVED: 0,
      ASSIGNED: 0,
      IN_PROGRESS: 0,
      NEEDS_INFO: 0,
      DOCTOR_DONE: 0,
      READY_FOR_PICKUP: 0,
      DELIVERED: 0,
    };

    let overdue = 0;
    let urgent = 0;
    let myActive = 0;
    const nowMs = Date.now();

    for (const r of allScoped) {
      if (r.status in byStatus) {
        byStatus[r.status]++;
      }
      if (r.priority === 'URGENT' && r.status !== 'DELIVERED') {
        urgent++;
      }
      if (
        r.due_date &&
        r.status !== 'DELIVERED' &&
        r.status !== 'READY_FOR_PICKUP' &&
        !Number.isNaN(Date.parse(r.due_date)) &&
        nowMs > Date.parse(r.due_date)
      ) {
        overdue++;
      }
      if (
        user.role === 'DOCTOR' &&
        r.assigned_doctor_id === user.id &&
        ['ASSIGNED', 'IN_PROGRESS', 'NEEDS_INFO'].includes(r.status)
      ) {
        myActive++;
      }
    }

    const stats = {
      total: allScoped.length,
      submitted: byStatus.SUBMITTED,
      received: byStatus.RECEIVED,
      assigned: byStatus.ASSIGNED,
      in_progress: byStatus.IN_PROGRESS,
      needs_info: byStatus.NEEDS_INFO,
      doctor_done: byStatus.DOCTOR_DONE,
      ready_for_pickup: byStatus.READY_FOR_PICKUP,
      delivered: byStatus.DELIVERED,
      overdue,
      urgent,
      my_active: myActive,
      by_status: byStatus,
    };

    res.json({ cases, stats });
  })
);

// POST /api/cases (supports JSON and multipart/form-data with optional attachment/file)
router.post(
  '/',
  requireAuth,
  requirePermission('case.create'),
  upload.fields([
    { name: 'attachment', maxCount: 1 },
    { name: 'file', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const body = req.body ?? {};

    const police_doc_no = String(body.police_doc_no || '').trim();
    const police_station = String(
      body.police_station || (user.role === 'POLICE' ? user.department : '')
    ).trim();
    const officer_name = String(
      body.officer_name || (user.role === 'POLICE' ? user.full_name : '')
    ).trim();
    const officer_phone = String(
      body.officer_phone || (user.role === 'POLICE' ? user.phone : '')
    ).trim();
    const patient_name = String(body.patient_name || '').trim();
    const patient_hn = String(body.patient_hn || '').trim();
    const patient_cid = String(body.patient_cid || '').trim();
    const case_type = String(body.case_type || 'ทำร้ายร่างกาย').trim();
    const incident_date = String(body.incident_date || '').trim();
    const description = String(body.description || '').trim();

    const rawPriority = String(body.priority || 'NORMAL').toUpperCase();
    const priority: CasePriority = (CASE_PRIORITIES as readonly string[]).includes(rawPriority)
      ? (rawPriority as CasePriority)
      : 'NORMAL';

    if (!police_doc_no || !police_station || !patient_name) {
      res.status(400).json({
        error: 'กรุณากรอกข้อมูลที่จำเป็นให้ครบถ้วน (เลขหนังสือนำส่ง, สน./สภ., ชื่อผู้ป่วย)',
      });
      return;
    }

    let status: CaseStatus = 'SUBMITTED';
    let received_by: number | null = null;
    let assigned_doctor_id: number | null = null;

    if (await hasPermission(user.id, 'case.receive')) {
      received_by = user.id;
      status = 'RECEIVED';

      const reqDocId = body.assigned_doctor_id ? Number(body.assigned_doctor_id) : null;
      if (
        reqDocId &&
        Number.isInteger(reqDocId) &&
        reqDocId > 0 &&
        (await hasPermission(user.id, 'case.assign_doctor'))
      ) {
        const doc = await db.get<{ id: number }>(
          "SELECT id FROM users WHERE id = ? AND role = 'DOCTOR'",
          reqDocId
        );
        if (!doc) {
          res.status(400).json({ error: 'ไม่พบแพทย์เวรที่เลือก' });
          return;
        }
        assigned_doctor_id = doc.id;
        status = 'ASSIGNED';
      }
    }

    const tracking_code = await generateTrackingCode();
    const due_date = body.due_date ? String(body.due_date) : await computeDueDate(priority);
    const nowIso = new Date().toISOString();

    const result = await db.run(
      `INSERT INTO cases (
        tracking_code, police_doc_no, police_station, officer_name, officer_phone,
        patient_name, patient_hn, patient_cid, case_type, incident_date, description,
        priority, status, created_by, received_by, assigned_doctor_id, due_date,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      tracking_code,
      police_doc_no,
      police_station,
      officer_name || user.full_name,
      officer_phone,
      patient_name,
      patient_hn,
      patient_cid,
      case_type,
      incident_date,
      description,
      priority,
      status,
      user.id,
      received_by,
      assigned_doctor_id,
      due_date,
      nowIso,
      nowIso
    );

    const caseId = Number(result.lastInsertRowid);

    // Record timeline
    const insertTimelineSql = `
      INSERT INTO case_timeline (case_id, from_status, to_status, actor_id, actor_name, actor_role, comment, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `;

    if (status === 'SUBMITTED') {
      await db.run(
        insertTimelineSql,
        caseId,
        null,
        'SUBMITTED',
        user.id,
        user.full_name,
        user.role,
        String(body.comment || 'ส่งคำขอใบคดีใหม่เข้าสู่ระบบ'),
        nowIso
      );
    } else if (status === 'RECEIVED') {
      await db.run(
        insertTimelineSql,
        caseId,
        null,
        'RECEIVED',
        user.id,
        user.full_name,
        user.role,
        String(body.comment || 'พยาบาลลงรับเอกสารใบคดีหน้าเคาน์เตอร์'),
        nowIso
      );
    } else if (status === 'ASSIGNED') {
      await db.run(
        insertTimelineSql,
        caseId,
        null,
        'RECEIVED',
        user.id,
        user.full_name,
        user.role,
        'พยาบาลลงรับเอกสารใบคดีหน้าเคาน์เตอร์',
        nowIso
      );
      await db.run(
        insertTimelineSql,
        caseId,
        'RECEIVED',
        'ASSIGNED',
        user.id,
        user.full_name,
        user.role,
        String(body.comment || 'มอบหมายแพทย์เวรดำเนินการ'),
        nowIso
      );
    }

    // Save uploaded attachment if present
    const filesMap = req.files as Record<string, Express.Multer.File[]> | undefined;
    const uploadedFile = filesMap?.attachment?.[0] || filesMap?.file?.[0];
    if (uploadedFile) {
      const stored = await saveUploadedFile(uploadedFile, caseId);
      await db.run(
        `INSERT INTO case_attachments (case_id, filename, original_name, mime_type, size, url, uploaded_by, uploaded_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        caseId,
        stored.filename,
        fixOriginalName(uploadedFile.originalname),
        uploadedFile.mimetype,
        uploadedFile.size,
        stored.url,
        user.id,
        user.full_name,
        nowIso
      );
    }

    // Notifications
    if (status === 'SUBMITTED') {
      const nurseIds = await getUserIdsByRole('NURSE');
      const title = `ใบคดีใหม่${priority === 'URGENT' ? ' (ด่วนมาก)' : ''}: ${tracking_code}`;
      const message = `${police_station} ส่งคำขอใบคดีเลขที่ ${police_doc_no} รอพยาบาลลงรับ`;
      await notifyUsers(nurseIds, {
        caseId,
        title,
        message,
        type: 'CASE_NEW',
        url: `/cases/${caseId}`,
      });
      void dispatchExternalAlerts({ title, message, trackingCode: tracking_code, status, caseId });
    } else if (status === 'ASSIGNED' && assigned_doctor_id) {
      const title = `ได้รับมอบหมายใบคดี: ${tracking_code}`;
      const message = `${user.full_name} มอบหมายใบคดี ${case_type} (${police_station}) กรุณาดำเนินการภายใน SLA`;
      await notifyUsers([assigned_doctor_id], {
        caseId,
        title,
        message,
        type: 'CASE_ASSIGNED',
        url: `/cases/${caseId}`,
      });
      void dispatchExternalAlerts({ title, message, trackingCode: tracking_code, status, caseId });
    }

    broadcastSse('case_update', { caseId, tracking_code, status, action: 'created' });

    await logAuditAction({
      userId: user.id,
      username: user.username,
      action: 'CASE_CREATE',
      targetType: 'case',
      targetId: caseId,
      details: `${tracking_code} (${police_station}, ความเร่งด่วน: ${priority}, สถานะ: ${status})`,
      req,
    });

    const details = await getCaseDetails(caseId);
    res.status(201).json(details);
  })
);

const PRIORITY_LABELS_TH: Record<CasePriority, string> = {
  URGENT: 'ด่วนที่สุด',
  HIGH: 'ด่วน',
  NORMAL: 'ปกติ',
};

function escapeCsvCell(value: unknown): string {
  const raw = value == null ? '' : String(value);
  // Mitigate CSV Formula Injection (Excel/Calc)
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

// GET /api/cases/export (CSV with UTF-8 BOM for Microsoft Excel Thai compatibility)
router.get(
  '/export',
  requireAuth,
  requirePermission('case.view_all'),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const { status, priority, search, doctor_id } = req.query;

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (typeof status === 'string' && status && status !== 'ALL') {
      conditions.push('c.status = ?');
      params.push(status);
    }
    if (typeof priority === 'string' && priority && priority !== 'ALL') {
      conditions.push('c.priority = ?');
      params.push(priority);
    }
    if (typeof doctor_id === 'string' && doctor_id) {
      const docIdNum = Number(doctor_id);
      if (!Number.isNaN(docIdNum)) {
        conditions.push('c.assigned_doctor_id = ?');
        params.push(docIdNum);
      }
    }
    if (typeof search === 'string' && search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push(
        '(c.tracking_code LIKE ? OR c.police_doc_no LIKE ? OR c.police_station LIKE ? OR c.patient_name LIKE ? OR c.patient_hn LIKE ? OR c.officer_name LIKE ? OR c.case_type LIKE ?)'
      );
      params.push(q, q, q, q, q, q, q);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = await db.all<
      CaseRecord & {
        created_by_name?: string | null;
        received_by_name?: string | null;
        assigned_doctor_name?: string | null;
        assigned_doctor_department?: string | null;
        attachment_count?: number | string;
      }
    >(
      `${CASE_SELECT_SQL} ${whereClause}
       ORDER BY
         CASE c.priority WHEN 'URGENT' THEN 1 WHEN 'HIGH' THEN 2 ELSE 3 END,
         c.updated_at DESC, c.id DESC`,
      ...params
    );

    const cases = rows.map(enrichCase);

    const headers = [
      'รหัสติดตาม',
      'เลขหนังสือนำส่ง',
      'สน./สภ.',
      'พนักงานสอบสวน',
      'เบอร์ติดต่อตำรวจ',
      'ชื่อผู้ป่วย/ผู้บาดเจ็บ',
      'HN',
      'ประเภทคดี',
      'ความเร่งด่วน',
      'สถานะปัจจุบัน',
      'แพทย์ผู้รับผิดชอบ',
      'กำหนดส่ง (SLA)',
      'สถานะ SLA',
      'จำนวนครั้งเร่งรัด',
      'วันที่รับเรื่อง',
      'วันที่ส่งมอบ',
      'ผู้มารับเอกสาร',
    ];

    const csvLines = [headers.map(escapeCsvCell).join(',')];
    for (const c of cases) {
      const slaStatus =
        c.status === 'DELIVERED'
          ? 'ส่งมอบแล้ว'
          : c.is_overdue
            ? 'เกินกำหนด SLA'
            : 'ปกติ';
      csvLines.push(
        [
          c.tracking_code,
          c.police_doc_no,
          c.police_station,
          c.officer_name,
          c.officer_phone,
          c.patient_name,
          c.patient_hn,
          c.case_type,
          PRIORITY_LABELS_TH[c.priority] ?? c.priority,
          STATUS_LABELS_TH[c.status] ?? c.status,
          c.assigned_doctor_name ?? '-',
          c.due_date ?? '-',
          slaStatus,
          c.expedite_count ?? 0,
          c.created_at,
          c.delivered_at ?? '-',
          c.pickup_receiver_name || '-',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }

    await logAuditAction({
      userId: user.id,
      username: user.username,
      action: 'CASE_EXPORT',
      targetType: 'case',
      targetId: '',
      details: `ส่งออกรายงานทะเบียนใบคดี CSV จำนวน ${cases.length} รายการ (status=${String(status || 'ALL')}, priority=${String(priority || 'ALL')})`,
      req,
    });

    const dateTag = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="case-register-${dateTag}.csv"`
    );
    res.send(`\uFEFF${csvLines.join('\r\n')}`);
  })
);

async function canAccessCase(
  user: SafeUser,
  caseRow: Pick<CaseRecord, 'created_by' | 'received_by' | 'assigned_doctor_id' | 'police_station'>
): Promise<boolean> {
  if (await hasPermission(user.id, 'case.view_all')) {
    return true;
  }
  if (user.role === 'POLICE') {
    return caseRow.created_by === user.id || caseRow.police_station === user.department;
  }
  if (user.role === 'DOCTOR') {
    return caseRow.assigned_doctor_id === user.id || caseRow.created_by === user.id;
  }
  return (
    caseRow.created_by === user.id ||
    caseRow.received_by === user.id ||
    caseRow.assigned_doctor_id === user.id
  );
}

// GET /api/cases/:id
router.get(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const rawId = String(req.params.id);
    let caseId = Number(rawId);

    if (!Number.isInteger(caseId) || caseId <= 0) {
      const byCode = await db.get<{ id: number }>(
        'SELECT id FROM cases WHERE UPPER(tracking_code) = UPPER(?)',
        rawId
      );
      if (!byCode) {
        res.status(404).json({ error: 'ไม่พบข้อมูลใบคดี' });
        return;
      }
      caseId = byCode.id;
    }

    const details = await getCaseDetails(caseId);
    if (!details) {
      res.status(404).json({ error: 'ไม่พบข้อมูลใบคดี' });
      return;
    }

    const user = req.user!;
    if (!(await canAccessCase(user, details.case))) {
      res.status(403).json({ error: 'ไม่มีสิทธิ์เข้าถึงใบคดีนี้' });
      return;
    }

    res.json(details);
  })
);

// POST /api/cases/:id/transition
router.post(
  '/:id/transition',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const caseId = Number(req.params.id);

    if (!Number.isInteger(caseId) || caseId <= 0) {
      res.status(400).json({ error: 'รหัสใบคดีไม่ถูกต้อง' });
      return;
    }

    const existing = await db.get<CaseRecord>('SELECT * FROM cases WHERE id = ?', caseId);
    if (!existing) {
      res.status(404).json({ error: 'ไม่พบข้อมูลใบคดี' });
      return;
    }

    const {
      to_status,
      comment = '',
      assigned_doctor_id,
      due_date,
      doctor_summary,
      pickup_receiver_name,
    } = req.body ?? {};

    if (!to_status || !(CASE_STATUSES as readonly string[]).includes(String(to_status))) {
      res.status(400).json({ error: 'สถานะปลายทางไม่ถูกต้อง' });
      return;
    }

    const targetStatus = String(to_status) as CaseStatus;
    const fromStatus = existing.status;

    const allowedRoles = TRANSITIONS[fromStatus]?.[targetStatus];
    if (!allowedRoles) {
      res.status(400).json({
        error: `ไม่สามารถเปลี่ยนสถานะจาก ${fromStatus} เป็น ${targetStatus} ได้`,
      });
      return;
    }

    const requiredPerm = getRequiredTransitionPermission(fromStatus, targetStatus, user.role);
    if (!(await hasPermission(user.id, requiredPerm))) {
      res.status(403).json({
        error: `ไม่มีสิทธิ์เปลี่ยนสถานะจาก ${fromStatus} เป็น ${targetStatus} (ต้องการสิทธิ์: ${getPermissionLabel(requiredPerm)} [${requiredPerm}])`,
      });
      return;
    }

    // Extra RBAC: DOCTOR must be the assigned doctor
    if (user.role === 'DOCTOR' && existing.assigned_doctor_id !== user.id) {
      res.status(403).json({ error: 'เฉพาะแพทย์เวรที่ได้รับมอบหมายเท่านั้นที่ดำเนินการใบคดีนี้ได้' });
      return;
    }

    // Extra RBAC: POLICE without case.view_all must own the case / station
    if (
      user.role === 'POLICE' &&
      !(await hasPermission(user.id, 'case.view_all')) &&
      existing.created_by !== user.id &&
      existing.police_station !== user.department
    ) {
      res.status(403).json({ error: 'ไม่มีสิทธิ์ดำเนินการใบคดีของสถานีอื่น' });
      return;
    }

    // Validate required fields per transition
    let nextDoctorId = existing.assigned_doctor_id;
    if (targetStatus === 'ASSIGNED') {
      const docIdNum = Number(assigned_doctor_id ?? existing.assigned_doctor_id);
      if (!Number.isInteger(docIdNum) || docIdNum <= 0) {
        res.status(400).json({ error: 'กรุณาเลือกแพทย์เวรที่จะมอบหมาย' });
        return;
      }
      const doc = await db.get<{ id: number }>(
        "SELECT id FROM users WHERE id = ? AND role = 'DOCTOR'",
        docIdNum
      );
      if (!doc) {
        res.status(400).json({ error: 'ไม่พบแพทย์เวรที่เลือก' });
        return;
      }
      nextDoctorId = doc.id;
    }

    const nowIso = new Date().toISOString();
    const nextReceivedBy =
      existing.received_by ??
      ((user.role === 'NURSE' || user.role === 'ADMIN') &&
      (targetStatus === 'RECEIVED' || targetStatus === 'ASSIGNED')
        ? user.id
        : null);

    const nextDueDate = due_date ? String(due_date) : existing.due_date;
    const nextDoctorSummary =
      doctor_summary !== undefined ? String(doctor_summary) : existing.doctor_summary;
    const nextPickupReceiver =
      pickup_receiver_name !== undefined
        ? String(pickup_receiver_name)
        : existing.pickup_receiver_name;
    const nextDeliveredAt = targetStatus === 'DELIVERED' ? nowIso : existing.delivered_at;

    await db.run(
      `UPDATE cases
       SET status = ?,
           received_by = ?,
           assigned_doctor_id = ?,
           due_date = ?,
           doctor_summary = ?,
           pickup_receiver_name = ?,
           delivered_at = ?,
           updated_at = ?
       WHERE id = ?`,
      targetStatus,
      nextReceivedBy,
      nextDoctorId,
      nextDueDate,
      nextDoctorSummary,
      nextPickupReceiver,
      nextDeliveredAt,
      nowIso,
      caseId
    );

    const timelineComment =
      String(comment || '').trim() ||
      (targetStatus === 'DELIVERED' && nextPickupReceiver
        ? `ส่งมอบเอกสารให้ ${nextPickupReceiver}`
        : `เปลี่ยนสถานะเป็น ${STATUS_LABELS_TH[targetStatus]}`);

    await db.run(
      `INSERT INTO case_timeline (case_id, from_status, to_status, actor_id, actor_name, actor_role, comment, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      caseId,
      fromStatus,
      targetStatus,
      user.id,
      user.full_name,
      user.role,
      timelineComment,
      nowIso
    );

    // Dispatch targeted notifications
    const nurseIds = (await getUserIdsByRole('NURSE')).filter((id) => id !== user.id);
    const statusLabel = STATUS_LABELS_TH[targetStatus];
    let notifTitle = `อัปเดตสถานะ ${existing.tracking_code}: ${statusLabel}`;
    let notifMessage = `${user.full_name} เปลี่ยนสถานะใบคดี ${existing.police_doc_no} เป็น "${statusLabel}"`;
    let notifType = 'CASE_STATUS';
    const recipients: number[] = [];

    if (targetStatus === 'RECEIVED') {
      if (existing.created_by !== user.id) recipients.push(existing.created_by);
      if (fromStatus === 'NEEDS_INFO') {
        recipients.push(...nurseIds);
        if (nextDoctorId && nextDoctorId !== user.id) recipients.push(nextDoctorId);
        notifTitle = `ได้รับข้อมูลเพิ่มเติม: ${existing.tracking_code}`;
        notifMessage = `${user.full_name} ส่งข้อมูลเพิ่มเติมสำหรับใบคดี ${existing.police_doc_no} แล้ว`;
      }
    } else if (targetStatus === 'ASSIGNED') {
      if (nextDoctorId && nextDoctorId !== user.id) recipients.push(nextDoctorId);
      if (existing.created_by !== user.id) recipients.push(existing.created_by);
      notifTitle = `ได้รับมอบหมายใบคดี: ${existing.tracking_code}`;
      notifMessage = `${user.full_name} มอบหมายใบคดี ${existing.case_type} (${existing.police_station}) กรุณาดำเนินการ`;
      notifType = 'CASE_ASSIGNED';
    } else if (targetStatus === 'IN_PROGRESS') {
      if (existing.created_by !== user.id) recipients.push(existing.created_by);
      if (fromStatus === 'DOCTOR_DONE' && nextDoctorId && nextDoctorId !== user.id) {
        recipients.push(nextDoctorId);
        notifTitle = `ส่งกลับแก้ไขใบคดี: ${existing.tracking_code}`;
        notifMessage = `${user.full_name} ส่งใบคดีกลับเพื่อตรวจสอบเพิ่มเติม: ${timelineComment}`;
      }
    } else if (targetStatus === 'NEEDS_INFO') {
      if (existing.created_by !== user.id) recipients.push(existing.created_by);
      recipients.push(...nurseIds);
      notifTitle = `ขอข้อมูลเพิ่มเติม: ${existing.tracking_code}`;
      notifMessage = `${user.full_name} ขอข้อมูลเพิ่มเติมสำหรับใบคดี ${existing.police_doc_no}: ${timelineComment}`;
      notifType = 'NEEDS_INFO';
    } else if (targetStatus === 'DOCTOR_DONE') {
      recipients.push(...nurseIds);
      notifTitle = `แพทย์เขียนใบคดีเสร็จแล้ว: ${existing.tracking_code}`;
      notifMessage = `${user.full_name} บันทึกความเห็นแพทย์เสร็จสิ้น รอพยาบาลตรวจทานและแจ้งรับเอกสาร`;
    } else if (targetStatus === 'READY_FOR_PICKUP') {
      if (existing.created_by !== user.id) recipients.push(existing.created_by);
      notifTitle = `เอกสารใบคดีพร้อมรับแล้ว: ${existing.tracking_code}`;
      notifMessage = `ใบคดีเลขที่ ${existing.police_doc_no} (${existing.police_station}) พร้อมให้เจ้าหน้าที่มารับเอกสารแล้ว`;
      notifType = 'READY_FOR_PICKUP';
    } else if (targetStatus === 'DELIVERED') {
      if (existing.created_by !== user.id) recipients.push(existing.created_by);
      notifTitle = `ส่งมอบใบคดีเรียบร้อย: ${existing.tracking_code}`;
      notifMessage = `ส่งมอบใบคดีเลขที่ ${existing.police_doc_no} ให้ ${nextPickupReceiver || 'ผู้มารับเอกสาร'} เรียบร้อยแล้ว`;
    }

    if (recipients.length > 0) {
      await notifyUsers(recipients, {
        caseId,
        title: notifTitle,
        message: notifMessage,
        type: notifType,
        url: `/cases/${caseId}`,
      });
    }

    if (['ASSIGNED', 'NEEDS_INFO', 'DOCTOR_DONE', 'READY_FOR_PICKUP'].includes(targetStatus)) {
      void dispatchExternalAlerts({
        title: notifTitle,
        message: notifMessage,
        trackingCode: existing.tracking_code,
        status: targetStatus,
        caseId,
      });
    }

    broadcastSse('case_update', {
      caseId,
      tracking_code: existing.tracking_code,
      from_status: fromStatus,
      to_status: targetStatus,
      action: 'transitioned',
    });

    await logAuditAction({
      userId: user.id,
      username: user.username,
      action: 'CASE_TRANSITION',
      targetType: 'case',
      targetId: caseId,
      details: `${existing.tracking_code}: ${fromStatus} -> ${targetStatus}${comment ? ` (${comment})` : ''}`,
      req,
    });

    const details = await getCaseDetails(caseId);
    res.json(details);
  })
);

// POST /api/cases/:id/expedite
router.post(
  '/:id/expedite',
  requireAuth,
  requirePermission('case.expedite'),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const caseId = Number(req.params.id);

    if (!Number.isInteger(caseId) || caseId <= 0) {
      res.status(400).json({ error: 'รหัสใบคดีไม่ถูกต้อง' });
      return;
    }

    const existing = await db.get<CaseRecord>('SELECT * FROM cases WHERE id = ?', caseId);
    if (!existing) {
      res.status(404).json({ error: 'ไม่พบข้อมูลใบคดี' });
      return;
    }

    if (!(await canAccessCase(user, existing))) {
      res.status(403).json({ error: 'ไม่มีสิทธิ์เร่งรัดใบคดีนี้' });
      return;
    }

    if (existing.status === 'DELIVERED') {
      res.status(400).json({ error: 'ไม่สามารถเร่งรัดใบคดีที่ส่งมอบเอกสารแล้วได้' });
      return;
    }

    const reason = String(req.body?.reason || '').trim();
    if (!reason) {
      res.status(400).json({ error: 'กรุณาระบุเหตุผลการเร่งรัดใบคดี' });
      return;
    }

    const upgradePriority = req.body?.upgrade_priority === true;
    const nextPriority: CasePriority = upgradePriority ? 'URGENT' : existing.priority;
    const nextExpediteCount = Number(existing.expedite_count ?? 0) + 1;
    const nowIso = new Date().toISOString();

    await db.run(
      `UPDATE cases
       SET expedite_count = ?,
           last_expedited_at = ?,
           priority = ?,
           updated_at = ?
       WHERE id = ?`,
      nextExpediteCount,
      nowIso,
      nextPriority,
      nowIso,
      caseId
    );

    const timelineComment = `[เร่งรัดใบคดี] ${reason}`;
    await db.run(
      `INSERT INTO case_timeline (case_id, from_status, to_status, actor_id, actor_name, actor_role, comment, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      caseId,
      existing.status,
      existing.status,
      user.id,
      user.full_name,
      user.role,
      timelineComment,
      nowIso
    );

    // Notify assigned doctor (if any) + all NURSE and ADMIN users (excluding actor)
    const [nurseIds, adminIds] = await Promise.all([
      getUserIdsByRole('NURSE'),
      getUserIdsByRole('ADMIN'),
    ]);
    const recipients: number[] = [...nurseIds, ...adminIds];
    if (existing.assigned_doctor_id) {
      recipients.push(existing.assigned_doctor_id);
    }
    const targetRecipients = recipients.filter((id) => id !== user.id);

    const notifTitle = `🚨 เร่งรัดใบคดี ${existing.tracking_code}`;
    const notifMessage = `${user.full_name}: ${reason}${upgradePriority ? ' (ปรับความเร่งด่วนเป็น URGENT)' : ''}`;

    if (targetRecipients.length > 0) {
      await notifyUsers(targetRecipients, {
        caseId,
        title: notifTitle,
        message: notifMessage,
        type: 'EXPEDITE',
        url: `/cases/${caseId}`,
      });
    }

    void dispatchExternalAlerts({
      title: notifTitle,
      message: notifMessage,
      trackingCode: existing.tracking_code,
      status: existing.status,
      caseId,
    });

    broadcastSse('case_update', {
      caseId,
      tracking_code: existing.tracking_code,
      status: existing.status,
      priority: nextPriority,
      expedite_count: nextExpediteCount,
      action: 'expedited',
    });

    await logAuditAction({
      userId: user.id,
      username: user.username,
      action: 'CASE_EXPEDITE',
      targetType: 'case',
      targetId: caseId,
      details: `${existing.tracking_code} (ครั้งที่ ${nextExpediteCount}${upgradePriority ? ', ปรับเป็น URGENT' : ''}): ${reason}`,
      req,
    });

    const details = await getCaseDetails(caseId);
    res.json(details);
  })
);

// POST /api/cases/:id/attachments
router.post(
  '/:id/attachments',
  requireAuth,
  upload.fields([
    { name: 'file', maxCount: 1 },
    { name: 'attachment', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const caseId = Number(req.params.id);

    if (!Number.isInteger(caseId) || caseId <= 0) {
      res.status(400).json({ error: 'รหัสใบคดีไม่ถูกต้อง' });
      return;
    }

    const existing = await db.get<
      Pick<CaseRecord, 'id' | 'created_by' | 'received_by' | 'assigned_doctor_id' | 'police_station'>
    >(
      'SELECT id, created_by, received_by, assigned_doctor_id, police_station FROM cases WHERE id = ?',
      caseId
    );
    if (!existing) {
      res.status(404).json({ error: 'ไม่พบข้อมูลใบคดี' });
      return;
    }

    if (!(await canAccessCase(user, existing))) {
      res.status(403).json({ error: 'ไม่มีสิทธิ์แนบไฟล์ในใบคดีนี้' });
      return;
    }

    const filesMap = req.files as Record<string, Express.Multer.File[]> | undefined;
    const uploadedFile = filesMap?.file?.[0] || filesMap?.attachment?.[0];
    if (!uploadedFile) {
      res.status(400).json({ error: 'กรุณาแนบไฟล์เอกสาร' });
      return;
    }

    const stored = await saveUploadedFile(uploadedFile, caseId);
    const nowIso = new Date().toISOString();
    const result = await db.run(
      `INSERT INTO case_attachments (case_id, filename, original_name, mime_type, size, url, uploaded_by, uploaded_by_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      caseId,
      stored.filename,
      fixOriginalName(uploadedFile.originalname),
      uploadedFile.mimetype,
      uploadedFile.size,
      stored.url,
      user.id,
      user.full_name,
      nowIso
    );

    const attachment = await db.get<AttachmentRecord>(
      'SELECT * FROM case_attachments WHERE id = ?',
      Number(result.lastInsertRowid)
    );

    await logAuditAction({
      userId: user.id,
      username: user.username,
      action: 'CASE_ATTACHMENT_UPLOAD',
      targetType: 'case',
      targetId: caseId,
      details: `แนบไฟล์ ${fixOriginalName(uploadedFile.originalname)} (${uploadedFile.size} bytes)`,
      req,
    });

    res.status(201).json({ attachment });
  })
);

// GET /api/cases/:id/attachments/:attachmentId (authenticated PDPA-safe download)
router.get(
  '/:id/attachments/:attachmentId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const caseId = Number(req.params.id);
    const attachmentId = Number(req.params.attachmentId);

    if (!Number.isInteger(caseId) || caseId <= 0 || !Number.isInteger(attachmentId) || attachmentId <= 0) {
      res.status(400).json({ error: 'รหัสใบคดีหรือไฟล์แนบไม่ถูกต้อง' });
      return;
    }

    const existing = await db.get<
      Pick<CaseRecord, 'id' | 'created_by' | 'received_by' | 'assigned_doctor_id' | 'police_station'>
    >(
      'SELECT id, created_by, received_by, assigned_doctor_id, police_station FROM cases WHERE id = ?',
      caseId
    );
    if (!existing) {
      res.status(404).json({ error: 'ไม่พบข้อมูลใบคดี' });
      return;
    }

    if (!(await canAccessCase(user, existing))) {
      res.status(403).json({ error: 'ไม่มีสิทธิ์เข้าถึงไฟล์แนบของใบคดีนี้' });
      return;
    }

    const attachment = await db.get<AttachmentRecord>(
      'SELECT * FROM case_attachments WHERE id = ? AND case_id = ?',
      attachmentId,
      caseId
    );
    if (!attachment) {
      res.status(404).json({ error: 'ไม่พบไฟล์แนบ' });
      return;
    }

    const { buffer, contentType } = await readStoredFile(attachment);
    const encodedName = encodeURIComponent(attachment.original_name || attachment.filename);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodedName}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buffer);
  })
);

export default router;
