import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { SERVER_ROOT, UPLOADS_DIR, ensureInitialized, isPostgres } from './db/database.js';
import { getJwtSecret, isProductionEnv } from './middleware/auth.js';
import authRoutes from './routes/auth.js';
import casesRoutes from './routes/cases.js';
import trackRoutes from './routes/track.js';
import notificationsRoutes from './routes/notifications.js';
import settingsRoutes from './routes/settings.js';
import usersRoutes from './routes/users.js';
import permissionsRoutes from './routes/permissions.js';
import auditLogsRoutes from './routes/auditLogs.js';
import { checkSlaOverdue } from './services/slaService.js';
import { getStorageProviderName } from './services/storageService.js';
import { asyncHandler } from './utils/asyncHandler.js';

export { ensureInitialized };

export function createApp(): express.Express {
  // Fail-fast in production if JWT_SECRET is missing
  getJwtSecret();

  const app = express();
  app.disable('x-powered-by');

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    next();
  });

  const allowedOriginsRaw = process.env.ALLOWED_ORIGINS?.trim() || '';
  const allowedOrigins = allowedOriginsRaw
    ? allowedOriginsRaw
        .split(',')
        .map((o) => o.trim().replace(/\/+$/, ''))
        .filter(Boolean)
    : [];

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.length === 0) {
          callback(null, true);
          return;
        }
        const normalized = origin.replace(/\/+$/, '');
        if (allowedOrigins.includes(normalized)) {
          callback(null, true);
          return;
        }
        const err = new Error('ไม่อนุญาตให้เข้าถึงจากโดเมนนี้ (CORS)') as Error & {
          status?: number;
        };
        err.status = 403;
        callback(err);
      },
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Ensure local uploads directory exists (files are served only via authenticated /api/cases/:id/attachments/:attId)
  if (!process.env.VERCEL) {
    try {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    } catch {
      // ignore read-only FS
    }
  }

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      database: isPostgres() ? 'postgres' : 'sqlite',
      storage: getStorageProviderName(),
      time: new Date().toISOString(),
    });
  });

  // Vercel Cron / on-demand SLA check endpoint
  app.get(
    '/api/cron/sla',
    asyncHandler(async (req, res) => {
      const cronSecret = process.env.CRON_SECRET?.trim();
      if (!cronSecret && isProductionEnv()) {
        res.status(503).json({ error: 'CRON_SECRET is not configured in production' });
        return;
      }
      if (cronSecret) {
        const authHeader = req.headers.authorization;
        if (authHeader !== `Bearer ${cronSecret}`) {
          res.status(401).json({ error: 'Unauthorized' });
          return;
        }
      }
      const result = await checkSlaOverdue();
      res.json({
        ok: true,
        ...result,
        checkedAt: new Date().toISOString(),
      });
    })
  );

  // API routes
  app.use('/api/auth', authRoutes);
  app.use('/api/cases', casesRoutes);
  app.use('/api/track', trackRoutes);
  app.use('/api/notifications', notificationsRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/users', usersRoutes);
  app.use('/api/permissions', permissionsRoutes);
  app.use('/api/audit-logs', auditLogsRoutes);

  // API 404 fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'ไม่พบเส้นทาง API ที่ร้องขอ' });
  });

  // Production static serving for client/dist if it exists (non-Vercel standalone server)
  if (!process.env.VERCEL) {
    const clientDistDir = path.resolve(SERVER_ROOT, '..', 'client', 'dist');
    if (fs.existsSync(clientDistDir)) {
      app.use(express.static(clientDistDir));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
          next();
          return;
        }
        const indexHtml = path.join(clientDistDir, 'index.html');
        if (fs.existsSync(indexHtml)) {
          res.sendFile(indexHtml);
        } else {
          next();
        }
      });
    }
  }

  // Error handler
  app.use(
    (
      err: Error & { status?: number; code?: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (err instanceof multer.MulterError) {
        const message =
          err.code === 'LIMIT_FILE_SIZE'
            ? 'ขนาดไฟล์เกินกำหนด (สูงสุด 15 MB)'
            : `อัปโหลดไฟล์ไม่สำเร็จ: ${err.message}`;
        res.status(400).json({ error: message });
        return;
      }
      const status = err.status || 500;
      res.status(status).json({ error: err.message || 'เกิดข้อผิดพลาดภายในระบบ' });
    }
  );

  return app;
}

export const app = createApp();
