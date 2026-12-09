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

  // Vercel Blob (public bucket). Credentials auto-injected via BLOB_STORE_ID etc.
  if (process.env.BLOB_STORE_ID) {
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

  // Local disk fallback (skip disk write if running on read-only serverless filesystem)
  if (!process.env.VERCEL) {
    try {
      await fs.mkdir(UPLOADS_DIR, { recursive: true });
      await fs.writeFile(path.join(UPLOADS_DIR, filename), file.buffer);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== 'EROFS' && code !== 'EACCES') {
        throw err;
      }
    }
  }

  return {
    filename,
    url: `/uploads/${filename}`,
  };
}
