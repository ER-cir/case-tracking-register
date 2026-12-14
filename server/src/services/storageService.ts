import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { put } from '@vercel/blob';
import { UPLOADS_DIR } from '../db/database.js';

let supabaseClient: SupabaseClient | null = null;

interface CachedGoogleToken {
  accessToken: string;
  expiresAtMs: number;
}

let cachedGoogleToken: CachedGoogleToken | null = null;

export function isGoogleDriveConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_DRIVE_FOLDER_ID?.trim() &&
      process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() &&
      process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() &&
      process.env.GOOGLE_OAUTH_REFRESH_TOKEN?.trim()
  );
}

export function resetGoogleTokenCache(): void {
  cachedGoogleToken = null;
}

export function getStorageProviderName(): 'google-drive' | 'vercel-blob' | 'supabase-storage' | 'local' {
  if (isGoogleDriveConfigured()) return 'google-drive';
  if (process.env.BLOB_READ_WRITE_TOKEN?.trim() || process.env.BLOB_STORE_ID?.trim()) {
    return 'vercel-blob';
  }
  if (isSupabaseStorageConfigured()) return 'supabase-storage';
  return 'local';
}

async function getGoogleAccessToken(): Promise<string> {
  const now = Date.now();
  if (cachedGoogleToken && cachedGoogleToken.expiresAtMs - 60_000 > now) {
    return cachedGoogleToken.accessToken;
  }

  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  const refreshToken = process.env.GOOGLE_OAUTH_REFRESH_TOKEN?.trim();

  if (!clientId || !clientSecret || !refreshToken) {
    const err = new Error(
      'ยังไม่ได้ตั้งค่า Google Drive OAuth2 (GOOGLE_OAUTH_CLIENT_ID / SECRET / REFRESH_TOKEN)'
    ) as Error & { status?: number };
    err.status = 503;
    throw err;
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(
      `ขอ Google Access Token ไม่สำเร็จ (${res.status}): ${errText.slice(0, 200)}`
    ) as Error & { status?: number };
    err.status = 502;
    throw err;
  }

  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) {
    const err = new Error('Google OAuth2 ไม่ได้ส่ง access_token กลับมา') as Error & {
      status?: number;
    };
    err.status = 502;
    throw err;
  }

  const expiresInSec = Number(json.expires_in ?? 3500) || 3500;
  cachedGoogleToken = {
    accessToken: json.access_token,
    expiresAtMs: now + expiresInSec * 1000,
  };
  return json.access_token;
}

async function uploadToGoogleDrive(
  file: Express.Multer.File,
  caseId: number,
  filename: string
): Promise<StoredFileResult> {
  const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID!.trim();
  const accessToken = await getGoogleAccessToken();
  const mimeType = file.mimetype || 'application/octet-stream';
  const safeOriginal = (file.originalname || filename).replace(/[\r\n"]/g, '_');
  const driveFileName = `case-${caseId}_${safeOriginal}`;

  const boundary = `ctr_boundary_${crypto.randomBytes(8).toString('hex')}`;
  const metadataPart = JSON.stringify({
    name: driveFileName,
    parents: [folderId],
  });

  const preamble = Buffer.from(
    `--${boundary}\r\n` +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      `${metadataPart}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`,
    'utf8'
  );
  const epilogue = Buffer.from(`\r\n--${boundary}--`, 'utf8');
  const multipartBody = Buffer.concat([preamble, file.buffer, epilogue]);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': String(multipartBody.length),
      },
      body: multipartBody,
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(
      `อัปโหลดไฟล์ไปยัง Google Drive ไม่สำเร็จ (${res.status}): ${errText.slice(0, 200)}`
    ) as Error & { status?: number };
    err.status = 502;
    throw err;
  }

  const uploaded = (await res.json()) as { id?: string; name?: string };
  if (!uploaded.id) {
    const err = new Error('Google Drive ไม่ได้ส่งรหัสไฟล์ (id) กลับมา') as Error & {
      status?: number;
    };
    err.status = 502;
    throw err;
  }

  return {
    filename,
    url: `gdrive://${uploaded.id}`,
  };
}

function isSupabaseStorageConfigured(): boolean {
  return Boolean(
    process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

function getSupabaseClient(): SupabaseClient {
  if (!supabaseClient) {
    supabaseClient = createClient(
      process.env.SUPABASE_URL!.trim(),
      process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      }
    );
  }
  return supabaseClient;
}

export interface StoredFileResult {
  filename: string;
  url: string;
}

/**
 * Persists an uploaded file (from multer memoryStorage):
 * - When SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY are set, uploads to Supabase Storage
 *   bucket (SUPABASE_STORAGE_BUCKET || 'case-attachments') and returns the public URL.
 * - Otherwise writes to local disk under server/uploads/ and returns `/uploads/<filename>`.
 */
export async function saveUploadedFile(
  file: Express.Multer.File,
  caseId: number
): Promise<StoredFileResult> {
  const ext = path.extname(file.originalname || '').slice(0, 16);
  const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;

  // 1. Google Drive (OAuth2 Refresh Token — private storage, recommended for @gmail.com)
  if (isGoogleDriveConfigured()) {
    return uploadToGoogleDrive(file, caseId, filename);
  }

  // 2. Vercel Blob. Credentials auto-injected via BLOB_READ_WRITE_TOKEN (or BLOB_STORE_ID).
  if (process.env.BLOB_READ_WRITE_TOKEN?.trim() || process.env.BLOB_STORE_ID?.trim()) {
    const objectPath = `cases/${caseId}/${filename}`;
    const { url } = await put(objectPath, file.buffer, {
      access: 'public',
      contentType: file.mimetype || 'application/octet-stream',
    });
    return { filename, url };
  }

  if (isSupabaseStorageConfigured()) {
    const bucket = process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'case-attachments';
    const objectPath = `cases/${caseId}/${filename}`;
    const client = getSupabaseClient();

    const { error } = await client.storage.from(bucket).upload(objectPath, file.buffer, {
      contentType: file.mimetype || 'application/octet-stream',
      upsert: false,
    });

    if (error) {
      throw new Error(`อัปโหลดไฟล์ไปยัง Supabase Storage ไม่สำเร็จ: ${error.message}`);
    }

    const { data } = client.storage.from(bucket).getPublicUrl(objectPath);
    return {
      filename,
      url: data.publicUrl,
    };
  }

  // On Vercel serverless, local disk is ephemeral/read-only: fail fast instead of returning a broken URL
  if (process.env.VERCEL) {
    const err = new Error(
      'ยังไม่ได้ตั้งค่าระบบจัดเก็บไฟล์แนบ (กรุณาตั้งค่า BLOB_READ_WRITE_TOKEN หรือ Supabase Storage)'
    ) as Error & { status?: number };
    err.status = 503;
    throw err;
  }

  // Local disk fallback for local development & tests
  await fs.mkdir(UPLOADS_DIR, { recursive: true });
  await fs.writeFile(path.join(UPLOADS_DIR, filename), file.buffer);

  return {
    filename,
    url: `/uploads/${filename}`,
  };
}

export async function readStoredFile(attachment: {
  filename: string;
  url: string;
  mime_type: string;
}): Promise<{ buffer: Buffer; contentType: string }> {
  const url = (attachment.url || '').trim();

  // Google Drive private file (gdrive://<fileId>)
  if (url.startsWith('gdrive://')) {
    const fileId = url.slice('gdrive://'.length).trim();
    if (!fileId) {
      const err = new Error('รหัสไฟล์ Google Drive ไม่ถูกต้อง') as Error & { status?: number };
      err.status = 404;
      throw err;
    }
    const accessToken = await getGoogleAccessToken();
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (!res.ok) {
      const err = new Error('ไม่พบไฟล์แนบใน Google Drive') as Error & { status?: number };
      err.status = res.status === 404 ? 404 : 502;
      throw err;
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    return {
      buffer,
      contentType:
        attachment.mime_type || res.headers.get('content-type') || 'application/octet-stream',
    };
  }

  if (/^https?:\/\//i.test(url)) {
    const headers: Record<string, string> = {};
    if (process.env.BLOB_READ_WRITE_TOKEN?.trim() && url.includes('.blob.vercel-storage.com')) {
      headers.Authorization = `Bearer ${process.env.BLOB_READ_WRITE_TOKEN.trim()}`;
    }
    const res = await fetch(url, { headers });
    if (!res.ok) {
      const err = new Error('ไม่พบไฟล์แนบในระบบจัดเก็บ') as Error & { status?: number };
      err.status = res.status === 404 ? 404 : 502;
      throw err;
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    return {
      buffer,
      contentType: attachment.mime_type || res.headers.get('content-type') || 'application/octet-stream',
    };
  }

  // Local disk file (prevent path traversal via basename)
  const safeName = path.basename(attachment.filename || url.replace(/^\/uploads\//, ''));
  const filePath = path.join(UPLOADS_DIR, safeName);
  try {
    const buffer = await fs.readFile(filePath);
    return {
      buffer,
      contentType: attachment.mime_type || 'application/octet-stream',
    };
  } catch {
    const err = new Error('ไม่พบไฟล์แนบในระบบ') as Error & { status?: number };
    err.status = 404;
    throw err;
  }
}
