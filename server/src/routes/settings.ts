import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { hasPermission, requirePermission } from '../services/permissionService.js';
import { getSettings, updateSettings } from '../services/settingsService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    if (!(await hasPermission(req.user!.id, 'settings.manage'))) {
      res.json({
        settings: {
          sla_urgent_hours: settings.sla_urgent_hours,
          sla_high_hours: settings.sla_high_hours,
          sla_normal_hours: settings.sla_normal_hours,
          webhook_url: '',
          line_target_id: '',
          line_channel_access_token: '',
        },
      });
      return;
    }
    res.json({ settings });
  })
);

router.put(
  '/',
  requireAuth,
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const updated = await updateSettings(req.body ?? {});
    res.json({ settings: updated });
  })
);

export default router;
