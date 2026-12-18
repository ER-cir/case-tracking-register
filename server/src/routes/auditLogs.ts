import { Router } from 'express';
import { db } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePermission } from '../services/permissionService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export interface AuditLogRecord {
  id: number;
  user_id: number | null;
  username: string;
  action: string;
  target_type: string;
  target_id: string;
  details: string;
  ip_address: string;
  created_at: string;
}

const router = Router();

// GET /api/audit-logs?action=&search=&limit=50&offset=0 (requires audit.view permission)
router.get(
  '/',
  requireAuth,
  requirePermission('audit.view'),
  asyncHandler(async (req, res) => {
    const actionFilter = typeof req.query.action === 'string' ? req.query.action.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const rawLimit = Number(req.query.limit ?? 50);
    const rawOffset = Number(req.query.offset ?? 0);

    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200) : 50;
    const offset = Number.isFinite(rawOffset) ? Math.max(Math.trunc(rawOffset), 0) : 0;

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (actionFilter && actionFilter !== 'ALL') {
      conditions.push('action = ?');
      params.push(actionFilter);
    }

    if (search) {
      const pattern = `%${search}%`;
      conditions.push(
        '(username LIKE ? OR action LIKE ? OR target_type LIKE ? OR target_id LIKE ? OR details LIKE ? OR ip_address LIKE ?)'
      );
      params.push(pattern, pattern, pattern, pattern, pattern, pattern);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const [logs, totalRow, actionRows] = await Promise.all([
      db.all<AuditLogRecord>(
        `SELECT id, user_id, username, action, target_type, target_id, details, ip_address, created_at
         FROM audit_log
         ${whereClause}
         ORDER BY created_at DESC, id DESC
         LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset
      ),
      db.get<{ count: number | string }>(
        `SELECT COUNT(*) AS count FROM audit_log ${whereClause}`,
        ...params
      ),
      db.all<{ action: string }>(
        'SELECT DISTINCT action FROM audit_log ORDER BY action ASC'
      ),
    ]);

    res.json({
      logs,
      total: Number(totalRow?.count ?? 0),
      limit,
      offset,
      actions: actionRows.map((r) => r.action),
    });
  })
);

export default router;
