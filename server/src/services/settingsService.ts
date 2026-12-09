import { db } from '../db/database.js';
import type { AppSettings, CasePriority } from '../types.js';

export async function getSettings(): Promise<AppSettings> {
  const rows = await db.all<{ key: string; value: string }>('SELECT key, value FROM app_settings');

  const map = new Map<string, string>();
  for (const row of rows) {
    map.set(row.key, row.value);
  }

  return {
    sla_urgent_hours: Number(map.get('sla_urgent_hours') ?? 4) || 4,
    sla_high_hours: Number(map.get('sla_high_hours') ?? 24) || 24,
    sla_normal_hours: Number(map.get('sla_normal_hours') ?? 72) || 72,
    webhook_url: map.get('webhook_url') ?? '',
    line_target_id: map.get('line_target_id') ?? '',
    line_channel_access_token: map.get('line_channel_access_token') ?? '',
  };
}

export async function updateSettings(updates: Partial<AppSettings>): Promise<AppSettings> {
  const upsertSql =
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value';

  if (updates.sla_urgent_hours !== undefined) {
    const val = Math.max(1, Number(updates.sla_urgent_hours) || 4);
    await db.run(upsertSql, 'sla_urgent_hours', String(val));
  }
  if (updates.sla_high_hours !== undefined) {
    const val = Math.max(1, Number(updates.sla_high_hours) || 24);
    await db.run(upsertSql, 'sla_high_hours', String(val));
  }
  if (updates.sla_normal_hours !== undefined) {
    const val = Math.max(1, Number(updates.sla_normal_hours) || 72);
    await db.run(upsertSql, 'sla_normal_hours', String(val));
  }
  if (updates.webhook_url !== undefined) {
    await db.run(upsertSql, 'webhook_url', String(updates.webhook_url).trim());
  }
  if (updates.line_target_id !== undefined) {
    await db.run(upsertSql, 'line_target_id', String(updates.line_target_id).trim());
  }
  if (updates.line_channel_access_token !== undefined) {
    await db.run(
      upsertSql,
      'line_channel_access_token',
      String(updates.line_channel_access_token).trim()
    );
  }

  return getSettings();
}

export async function computeDueDate(
  priority: CasePriority,
  fromDate: Date = new Date()
): Promise<string> {
  const settings = await getSettings();
  let hours = settings.sla_normal_hours;
  if (priority === 'URGENT') hours = settings.sla_urgent_hours;
  else if (priority === 'HIGH') hours = settings.sla_high_hours;

  return new Date(fromDate.getTime() + hours * 3600 * 1000).toISOString();
}
