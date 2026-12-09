import { Router } from 'express';
import { db } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import type { NotificationRecord } from '../types.js';
import { addSseClient } from '../services/sseService.js';
import { getVapidPublicKey } from '../services/pushService.js';
import { createNotification } from '../services/notificationService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

// GET /api/notifications/vapid-public-key
router.get('/vapid-public-key', (_req, res) => {
  res.json({ publicKey: getVapidPublicKey() });
});

// GET /api/notifications/stream?token=...
router.get('/stream', requireAuth, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const cleanup = addSseClient(req.user!.id, res);
  req.on('close', () => {
    cleanup();
  });
});

// GET /api/notifications
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;

    const notifications = await db.all<NotificationRecord>(
      `SELECT * FROM notifications
       WHERE user_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT 50`,
      userId
    );

    const unreadRow = await db.get<{ count: number | string }>(
      'SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0',
      userId
    );

    res.json({
      notifications,
      unread_count: Number(unreadRow?.count ?? 0) || 0,
    });
  })
);

// PATCH /api/notifications/read-all
router.patch(
  '/read-all',
  requireAuth,
  asyncHandler(async (req, res) => {
    await db.run(
      'UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0',
      req.user!.id
    );
    res.json({ ok: true, unread_count: 0 });
  })
);

// PATCH /api/notifications/:id/read
router.patch(
  '/:id/read',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const userId = req.user!.id;

    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'รหัสการแจ้งเตือนไม่ถูกต้อง' });
      return;
    }

    const existing = await db.get<NotificationRecord>(
      'SELECT * FROM notifications WHERE id = ? AND user_id = ?',
      id,
      userId
    );

    if (!existing) {
      res.status(404).json({ error: 'ไม่พบการแจ้งเตือน' });
      return;
    }

    await db.run('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', id, userId);

    const updated = await db.get<NotificationRecord>(
      'SELECT * FROM notifications WHERE id = ?',
      id
    );
    const unreadRow = await db.get<{ count: number | string }>(
      'SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0',
      userId
    );

    res.json({
      notification: updated,
      unread_count: Number(unreadRow?.count ?? 0) || 0,
    });
  })
);

// POST /api/notifications/subscribe
router.post(
  '/subscribe',
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const endpoint = String(body.endpoint || '').trim();
    const p256dh = String(body.keys?.p256dh || body.p256dh || '').trim();
    const auth = String(body.keys?.auth || body.auth || '').trim();

    if (!endpoint || !p256dh || !auth) {
      res.status(400).json({ error: 'ข้อมูล Push Subscription ไม่ครบถ้วน' });
      return;
    }

    await db.run(
      `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET
         user_id = excluded.user_id,
         p256dh = excluded.p256dh,
         auth = excluded.auth`,
      req.user!.id,
      endpoint,
      p256dh,
      auth
    );

    res.json({ ok: true });
  })
);

// POST /api/notifications/test
router.post(
  '/test',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const notification = await createNotification({
      userId: user.id,
      caseId: null,
      title: 'ทดสอบการแจ้งเตือนระบบติดตามใบคดี',
      message: `สวัสดี ${user.full_name} ระบบแจ้งเตือนแบบเรียลไทม์และ Web Push ทำงานปกติ`,
      type: 'TEST',
      url: '/settings',
    });

    res.json({ ok: true, notification });
  })
);

export default router;
