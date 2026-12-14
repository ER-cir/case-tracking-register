import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { put } from '@vercel/blob';
import { UPLOADS_DIR } from '../db/database.js';

let supabaseClient: SupabaseClient | null = null;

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

  // Vercel Blob. Credentials auto-injected via BLOB_READ_WRITE_TOKEN (or BLOB_STORE_ID).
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
