import { db } from '../db/database.js';
import { isProductionEnv } from '../middleware/auth.js';
import type { AppSettings, CasePriority } from '../types.js';

const MASK_PREFIX = '••••';

export function maskSecretToken(token: string): string {
  const trimmed = token.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 4) return '••••••••';
  return `••••••••${trimmed.slice(-4)}`;
}

export function isMaskedSecretValue(value: string): boolean {
  return value.trim().startsWith(MASK_PREFIX);
}

export function toSafeSettings(settings: AppSettings): AppSettings & {
  line_channel_access_token_set: boolean;
} {
  return {
    ...settings,
    line_channel_access_token: maskSecretToken(settings.line_channel_access_token),
    line_channel_access_token_set: Boolean(settings.line_channel_access_token.trim()),
  };
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }
  // IPv4 private / loopback / link-local ranges
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  // IPv6 private / link-local (fc00::/7, fe80::/10)
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
    return true;
  }
  return false;
}

export function validateWebhookUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    const err = new Error('รูปแบบ Webhook URL ไม่ถูกต้อง') as Error & { status?: number };
    err.status = 400;
    throw err;
  }

  const allowedProtocols = isProductionEnv() ? ['https:'] : ['https:', 'http:'];
  if (!allowedProtocols.includes(parsed.protocol)) {
    const err = new Error(
      isProductionEnv()
        ? 'Webhook URL บนระบบจริงต้องขึ้นต้นด้วย https:// เท่านั้น'
        : 'Webhook URL ต้องขึ้นต้นด้วย https:// หรือ http:// เท่านั้น'
    ) as Error & { status?: number };
    err.status = 400;
    throw err;
  }

  if (isPrivateOrLocalHostname(parsed.hostname)) {
    const err = new Error(
      'ไม่อนุญาตให้ใช้ Webhook URL ที่ชี้ไปยังเครือข่ายภายในหรือ localhost'
    ) as Error & { status?: number };
    err.status = 400;
    throw err;
  }

  return trimmed;
}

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

  if (updates.webhook_url !== undefined) {
    const validatedWebhook = validateWebhookUrl(String(updates.webhook_url));
    await db.run(upsertSql, 'webhook_url', validatedWebhook);
  }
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
  if (updates.line_target_id !== undefined) {
    await db.run(upsertSql, 'line_target_id', String(updates.line_target_id).trim());
  }
  if (updates.line_channel_access_token !== undefined) {
    const rawToken = String(updates.line_channel_access_token).trim();
    // Preserve existing secret when client submits back the masked placeholder
    if (!isMaskedSecretValue(rawToken)) {
      await db.run(upsertSql, 'line_channel_access_token', rawToken);
    }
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
