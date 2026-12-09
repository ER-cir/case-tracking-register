import { db } from '../db/database.js';
import type { NotificationRecord } from '../types.js';
import { getSettings } from './settingsService.js';
import { sendWebPushToUser } from './pushService.js';
import { sendSseToUser } from './sseService.js';

export interface NotifyInput {
  userId: number;
  caseId?: number | null;
  title: string;
  message: string;
  type?: string;
  url?: string;
}

export async function createNotification(input: NotifyInput): Promise<NotificationRecord> {
  const type = input.type || 'INFO';
  const caseId = input.caseId ?? null;

  const result = await db.run(
    `INSERT INTO notifications (user_id, case_id, title, message, type)
     VALUES (?, ?, ?, ?, ?)`,
    input.userId,
    caseId,
    input.title,
    input.message,
    type
  );

  const notification = (await db.get<NotificationRecord>(
    'SELECT * FROM notifications WHERE id = ?',
    Number(result.lastInsertRowid)
  ))!;

  // 1. Real-time SSE push
  sendSseToUser(input.userId, 'notification', notification);

  // 2. Web Push (async, non-blocking)
  void sendWebPushToUser(input.userId, {
    title: input.title,
    body: input.message,
    url: input.url || (caseId ? `/cases/${caseId}` : '/'),
    tag: caseId ? `case-${caseId}` : 'notification',
    caseId,
  });

  return notification;
}

export async function notifyUsers(
  userIds: number[],
  payload: Omit<NotifyInput, 'userId'>
): Promise<NotificationRecord[]> {
  const uniqueIds = Array.from(new Set(userIds.filter((id) => Number.isInteger(id) && id > 0)));
  const notifications: NotificationRecord[] = [];
  for (const userId of uniqueIds) {
    notifications.push(await createNotification({ ...payload, userId }));
  }
  return notifications;
}

export async function getUserIdsByRole(
  role: 'POLICE' | 'NURSE' | 'DOCTOR' | 'ADMIN'
): Promise<number[]> {
  const rows = await db.all<{ id: number }>('SELECT id FROM users WHERE role = ?', role);
  return rows.map((r) => r.id);
}

export async function dispatchExternalAlerts(payload: {
  title: string;
  message: string;
  trackingCode?: string;
  status?: string;
  caseId?: number;
}): Promise<void> {
  const settings = await getSettings();

  // Optional Webhook
  if (settings.webhook_url) {
    try {
      await fetch(settings.webhook_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'case_notification',
          timestamp: new Date().toISOString(),
          ...payload,
        }),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // ignore webhook network errors
    }
  }

  // Optional LINE Messaging API push
  if (settings.line_channel_access_token && settings.line_target_id) {
    try {
      await fetch('https://api.line.me/v2/bot/message/push', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${settings.line_channel_access_token}`,
        },
        body: JSON.stringify({
          to: settings.line_target_id,
          messages: [
            {
              type: 'text',
              text: `[ระบบติดตามใบคดี]\n${payload.title}\n${payload.message}`,
            },
          ],
        }),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // ignore LINE API network errors
    }
  }
}
