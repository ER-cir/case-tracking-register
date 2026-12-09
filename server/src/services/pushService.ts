import fs from 'node:fs';
import path from 'node:path';
import webpush from 'web-push';
import { DATA_DIR, db } from '../db/database.js';

interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

let cachedVapid: VapidKeys | null = null;
const VAPID_FILE = path.join(DATA_DIR, 'vapid.json');

export function getVapidKeys(): VapidKeys {
  if (cachedVapid) return cachedVapid;

  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:forensic-register@hospital.local';

  if (envPublic && envPrivate) {
    cachedVapid = {
      publicKey: envPublic,
      privateKey: envPrivate,
    };
  } else if (!process.env.VERCEL) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });

      if (fs.existsSync(VAPID_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf-8')) as VapidKeys;
        if (parsed.publicKey && parsed.privateKey) {
          cachedVapid = parsed;
        }
      }
    } catch {
      // regenerate if unreadable or corrupted
    }

    if (!cachedVapid) {
      const keys = webpush.generateVAPIDKeys();
      cachedVapid = {
        publicKey: keys.publicKey,
        privateKey: keys.privateKey,
      };
      try {
        fs.writeFileSync(VAPID_FILE, JSON.stringify(cachedVapid, null, 2), 'utf-8');
      } catch {
        // ignore read-only filesystem errors
      }
    }
  } else {
    // On Vercel without VAPID env vars: generate ephemeral in-memory keys without writing to disk
    const keys = webpush.generateVAPIDKeys();
    cachedVapid = {
      publicKey: keys.publicKey,
      privateKey: keys.privateKey,
    };
  }

  webpush.setVapidDetails(subject, cachedVapid.publicKey, cachedVapid.privateKey);

  return cachedVapid;
}

export function getVapidPublicKey(): string {
  return getVapidKeys().publicKey;
}

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  caseId?: number | null;
}

export async function sendWebPushToUser(userId: number, payload: PushPayload): Promise<void> {
  try {
    getVapidKeys();
    const subs = await db.all<{ id: number; endpoint: string; p256dh: string; auth: string }>(
      'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?',
      userId
    );

    if (subs.length === 0) return;

    const jsonPayload = JSON.stringify({
      title: payload.title,
      body: payload.body,
      url: payload.url || '/',
      tag: payload.tag || 'case-tracking',
      caseId: payload.caseId ?? null,
    });

    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
              },
            },
            jsonPayload
          );
        } catch (err: unknown) {
          const statusCode = (err as { statusCode?: number })?.statusCode;
          if (statusCode === 404 || statusCode === 410) {
            await db.run('DELETE FROM push_subscriptions WHERE id = ?', sub.id);
          }
        }
      })
    );
  } catch {
    // Non-fatal: push delivery should never crash main API flows
  }
}
