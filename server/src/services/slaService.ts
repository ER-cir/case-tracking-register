import { db } from '../db/database.js';
import type { CaseRecord } from '../types.js';
import {
  dispatchExternalAlerts,
  getUserIdsByRole,
  notifyUsers,
} from './notificationService.js';

let slaTimer: NodeJS.Timeout | null = null;
const NEAR_DUE_WINDOW_MS = 2 * 3600 * 1000; // 2 hours before SLA due_date

export async function checkSlaAlerts(): Promise<{ nearDueCount: number; overdueCount: number }> {
  const nowMs = Date.now();

  const activeCases = await db.all<CaseRecord>(
    `SELECT * FROM cases
     WHERE status NOT IN ('DELIVERED', 'READY_FOR_PICKUP')
       AND due_date IS NOT NULL
       AND due_date != ''`
  );

  const nurseIds = await getUserIdsByRole('NURSE');
  let nearDueCount = 0;
  let overdueCount = 0;

  for (const c of activeCases) {
    const dueMs = Date.parse(c.due_date || '');
    if (Number.isNaN(dueMs)) continue;

    const recipients = [...nurseIds];
    if (c.assigned_doctor_id) {
      recipients.push(c.assigned_doctor_id);
    }

    if (nowMs > dueMs && !c.sla_overdue_notified) {
      await db.run('UPDATE cases SET sla_overdue_notified = 1 WHERE id = ?', c.id);
      const title = `เกินกำหนด SLA: ${c.tracking_code}`;
      const message = `ใบคดีเลขที่ ${c.police_doc_no} (${c.police_station}) เกินกำหนดเวลา SLA แล้ว กรุณาเร่งดำเนินการ`;

      await notifyUsers(recipients, {
        caseId: c.id,
        title,
        message,
        type: 'SLA_OVERDUE',
        url: `/cases/${c.id}`,
      });
      void dispatchExternalAlerts({
        title,
        message,
        trackingCode: c.tracking_code,
        status: c.status,
        caseId: c.id,
      });
      overdueCount++;
    } else if (
      nowMs <= dueMs &&
      dueMs - nowMs <= NEAR_DUE_WINDOW_MS &&
      !c.sla_near_notified
    ) {
      await db.run('UPDATE cases SET sla_near_notified = 1 WHERE id = ?', c.id);
      const minsLeft = Math.max(1, Math.round((dueMs - nowMs) / 60_000));
      const title = `ใกล้ครบกำหนด SLA: ${c.tracking_code}`;
      const message = `ใบคดีเลขที่ ${c.police_doc_no} (${c.police_station}) เหลือเวลาอีกประมาณ ${minsLeft} นาที`;

      await notifyUsers(recipients, {
        caseId: c.id,
        title,
        message,
        type: 'SLA_WARNING',
        url: `/cases/${c.id}`,
      });
      nearDueCount++;
    }
  }

  return { nearDueCount, overdueCount };
}

export const checkSlaOverdue = checkSlaAlerts;

export function startSlaChecker(intervalMs = 60_000): void {
  // Skip background polling on Vercel Serverless (use Vercel Cron -> GET /api/cron/sla instead)
  if (process.env.VERCEL) return;
  if (slaTimer) return;
  slaTimer = setInterval(() => {
    void checkSlaAlerts().catch(() => {
      // ignore periodic check errors
    });
  }, intervalMs);
  slaTimer.unref();
}

export function stopSlaChecker(): void {
  if (slaTimer) {
    clearInterval(slaTimer);
    slaTimer = null;
  }
}
