import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { SERVER_ROOT, UPLOADS_DIR, ensureInitialized, isPostgres } from './db/database.js';
import authRoutes from './routes/auth.js';
import casesRoutes from './routes/cases.js';
import trackRoutes from './routes/track.js';
import notificationsRoutes from './routes/notifications.js';
import settingsRoutes from './routes/settings.js';
import usersRoutes from './routes/users.js';
import permissionsRoutes from './routes/permissions.js';
import { checkSlaOverdue } from './services/slaService.js';
import { asyncHandler } from './utils/asyncHandler.js';

export { ensureInitialized };

export function createApp(): express.Express {
  const app = express();

  // CORS: same-origin by default; set ALLOWED_ORIGINS="https://a.com,https://b.com" to allow others.
  const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.use(
    cors({
      origin:
        allowedOrigins.length === 0
          ? true
          : (origin, cb) => {
              if (!origin || allowedOrigins.includes(origin)) {
                cb(null, true);
                return;
              }
              cb(new Error('Origin not allowed by CORS'));
            },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Serve locally uploaded attachments (when not running on Vercel read-only FS)
  if (!process.env.VERCEL) {
    try {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      app.use('/uploads', express.static(UPLOADS_DIR));
    } catch {
      // ignore read-only FS
    }
  }

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      database: isPostgres() ? 'postgres' : 'sqlite',
      time: new Date().toISOString(),
    });
  });

  // Vercel Cron / on-demand SLA check endpoint
  app.get(
    '/api/cron/sla',
    asyncHandler(async (req, res) => {
      const cronSecret = process.env.CRON_SECRET?.trim();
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
      err: Error & { status?: number },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const status = err.status || (err.name === 'MulterError' || /ไฟล์แนบต้องเป็น/.test(err.message) ? 400 : 500);
      res.status(status).json({ error: err.message || 'เกิดข้อผิดพลาดภายในระบบ' });
    }
  );

  return app;
}

export const app = createApp();
