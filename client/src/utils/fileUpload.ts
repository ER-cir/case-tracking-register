// Vercel Serverless Functions enforce a 4.5 MB request body limit.
// Keep multipart uploads safely under 4 MB by auto-compressing large phone photos.
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB
const IMAGE_COMPRESS_THRESHOLD = 1.2 * 1024 * 1024; // 1.2 MB

const COMPRESSIBLE_IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพได้'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('ไม่สามารถบีบอัดรูปภาพได้'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      quality
    );
  });
}

async function compressImage(file: File, maxDim: number, quality: number): Promise<File> {
  const img = await loadImageFromFile(file);
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
  const targetWidth = Math.max(1, Math.round(img.width * scale));
  const targetHeight = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const blob = await canvasToBlob(canvas, quality);
  if (blob.size >= file.size) {
    return file;
  }

  const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
  return new File([blob], `${baseName}.jpg`, {
    type: 'image/jpeg',
    lastModified: Date.now(),
  });
}

export async function prepareUploadFile(file: File): Promise<{
  file: File;
  wasCompressed: boolean;
  originalSize: number;
}> {
  const originalSize = file.size;
  let processed = file;
  let wasCompressed = false;

  if (COMPRESSIBLE_IMAGE_TYPES.has(file.type.toLowerCase()) && file.size > IMAGE_COMPRESS_THRESHOLD) {
    try {
      processed = await compressImage(file, 2048, 0.82);
      if (processed.size > 3.6 * 1024 * 1024) {
        processed = await compressImage(file, 1600, 0.72);
      }
      wasCompressed = processed !== file;
    } catch {
      // Fallback to original file if browser canvas fails
      processed = file;
    }
  }

  if (processed.size > MAX_UPLOAD_BYTES) {
    throw new Error(
      `ไฟล์ "${file.name}" มีขนาด ${formatFileSize(processed.size)} เกินขีดจำกัด 4 MB ของเซิร์ฟเวอร์ กรุณาลดขนาดหรือบีบอัดไฟล์ก่อนอัปโหลด`
    );
  }

  return { file: processed, wasCompressed, originalSize };
}
