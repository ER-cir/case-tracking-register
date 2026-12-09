import { Router } from 'express';
import { db } from '../db/database.js';
import {
  STATUS_LABELS_TH,
  type CaseRecord,
  type CaseStatus,
  type TimelineRecord,
} from '../types.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

const PROGRESS_STEPS: CaseStatus[] = [
  'SUBMITTED',
  'RECEIVED',
  'ASSIGNED',
  'IN_PROGRESS',
  'DOCTOR_DONE',
  'READY_FOR_PICKUP',
  'DELIVERED',
];

export function maskPatientName(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return '-';

  const prefixes = ['นางสาว', 'เด็กชาย', 'เด็กหญิง', 'นาย', 'นาง', 'ด.ช.', 'ด.ญ.', 'น.ส.'];
  let prefix = '';
  let rest = trimmed;

  for (const p of prefixes) {
    if (rest.startsWith(p)) {
      prefix = p;
      rest = rest.slice(p.length).trim();
      break;
    }
  }

  const parts = rest.split(/\s+/).filter(Boolean);
  const maskedParts = parts.map((part) => {
    const firstChar = Array.from(part)[0] || '';
    return `${firstChar}***`;
  });

  return prefix ? `${prefix} ${maskedParts.join(' ')}` : maskedParts.join(' ');
}

function getProgressPercent(status: CaseStatus): { step_index: number; progress: number } {
  if (status === 'NEEDS_INFO') {
    return { step_index: 2, progress: 35 };
  }
  const idx = PROGRESS_STEPS.indexOf(status);
  if (idx === -1) return { step_index: 0, progress: 0 };
  const progress = Math.round(((idx + 1) / PROGRESS_STEPS.length) * 100);
  return { step_index: idx, progress };
}

// GET /api/track/:trackingCode (PUBLIC - no auth, PDPA masked)
router.get(
  '/:trackingCode',
  asyncHandler(async (req, res) => {
    const code = String(req.params.trackingCode || '').trim();
    if (!code) {
      res.status(400).json({ error: 'กรุณาระบุรหัสติดตามใบคดี' });
      return;
    }

    const row = await db.get<
      CaseRecord & {
        assigned_doctor_name: string | null;
        assigned_doctor_department: string | null;
      }
    >(
      `SELECT c.*, u_doc.full_name AS assigned_doctor_name, u_doc.department AS assigned_doctor_department
       FROM cases c
       LEFT JOIN users u_doc ON u_doc.id = c.assigned_doctor_id
       WHERE UPPER(c.tracking_code) = UPPER(?)`,
      code
    );

    if (!row) {
      res.status(404).json({ error: `ไม่พบรหัสติดตามใบคดี "${code}" ในระบบ` });
      return;
    }

    const timelineRows = await db.all<
      Pick<TimelineRecord, 'id' | 'from_status' | 'to_status' | 'actor_role' | 'comment' | 'created_at'>
    >(
      `SELECT id, from_status, to_status, actor_role, comment, created_at
       FROM case_timeline
       WHERE case_id = ?
       ORDER BY created_at ASC, id ASC`,
      row.id
    );

    const { step_index, progress } = getProgressPercent(row.status);
    const dueMs = row.due_date ? Date.parse(row.due_date) : NaN;
    const isOverdue =
      !Number.isNaN(dueMs) &&
      Date.now() > dueMs &&
      row.status !== 'DELIVERED' &&
      row.status !== 'READY_FOR_PICKUP';

    // PDPA-safe public payload: NO patient_name, NO patient_hn, NO patient_cid, NO doctor_summary
    res.json({
      case: {
        tracking_code: row.tracking_code,
        police_doc_no: row.police_doc_no,
        police_station: row.police_station,
        case_type: row.case_type,
        priority: row.priority,
        status: row.status,
        status_label: STATUS_LABELS_TH[row.status],
        progress,
        step_index,
        patient_initials: maskPatientName(row.patient_name),
        assigned_doctor_name: row.assigned_doctor_name,
        assigned_doctor_department: row.assigned_doctor_department,
        due_date: row.due_date,
        is_overdue: isOverdue,
        created_at: row.created_at,
        updated_at: row.updated_at,
        delivered_at: row.delivered_at,
      },
      timeline: timelineRows.map((t) => ({
        ...t,
        status_label: STATUS_LABELS_TH[t.to_status],
      })),
    });
  })
);

export default router;
