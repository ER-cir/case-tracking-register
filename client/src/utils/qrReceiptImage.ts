import type { CaseItem } from '../types';
import { formatThaiDateTime, PRIORITY_META, STATUS_META } from './status';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

export async function renderQrReceiptPng(
  caseItem: CaseItem,
  fullUrl: string,
  qrSvgElement: SVGSVGElement | null
): Promise<Blob> {
  try {
    await document.fonts.ready;
  } catch {
    // ignore font readiness errors
  }

  const width = 840;
  const rows: Array<{ label: string; value: string; highlight?: boolean }> = [
    { label: 'เลขหนังสือตำรวจ', value: caseItem.police_doc_no || '-' },
    { label: 'สถานีตำรวจ', value: caseItem.police_station || '-' },
    { label: 'พนักงานสอบสวน', value: caseItem.officer_name || '-' },
    { label: 'ประเภทคดี', value: caseItem.case_type || '-' },
    { label: 'วันเวลารับเรื่อง', value: formatThaiDateTime(caseItem.created_at) },
  ];
  if (caseItem.due_date) {
    rows.push({
      label: 'กำหนดแล้วเสร็จ (SLA)',
      value: formatThaiDateTime(caseItem.due_date),
      highlight: true,
    });
  }

  const rowHeight = 44;
  const infoBoxHeight = 36 + rows.length * rowHeight;
  const height = 740 + infoBoxHeight + 80;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('เบราว์เซอร์ไม่รองรับการสร้างรูปภาพ');
  }

  // Outer soft background
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, width, height);

  // Main white card
  const cardX = 36;
  const cardY = 36;
  const cardW = width - 72;
  const cardH = height - 72;

  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.10)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();

  // Top teal header bar (clipped to card top corners)
  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
  ctx.clip();
  ctx.fillStyle = '#0f766e';
  ctx.fillRect(cardX, cardY, cardW, 18);
  ctx.restore();

  // Hospital logo + title row
  const headerY = cardY + 54;
  try {
    const logo = await loadImage('/logo-cho-airong.png');
    drawRoundedRect(ctx, cardX + 165, headerY, 76, 76, 16);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#e2e8f0';
    ctx.stroke();
    ctx.drawImage(logo, cardX + 173, headerY + 8, 60, 60);
  } catch {
    // continue without logo if offline/unloaded
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 28px "Prompt", "Noto Sans Thai", sans-serif';
  ctx.fillText('โรงพยาบาลเจาะไอร้อง', cardX + 258, headerY + 33);
  ctx.fillStyle = '#0f766e';
  ctx.font = '600 18px "Noto Sans Thai", sans-serif';
  ctx.fillText('ระบบติดตามสถานะใบคดี • งานนิติเวช/ห้องฉุกเฉิน', cardX + 258, headerY + 62);

  // Tracking Code
  const codeY = headerY + 132;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 44px "Prompt", "Noto Sans Thai", sans-serif';
  ctx.fillText(caseItem.tracking_code, width / 2, codeY);

  // Status & Priority pills
  const statusLabel = STATUS_META[caseItem.status]?.shortLabel || caseItem.status;
  const priorityLabel = PRIORITY_META[caseItem.priority]?.label || caseItem.priority;
  const pillY = codeY + 24;
  ctx.font = '600 18px "Noto Sans Thai", sans-serif';
  const statusW = ctx.measureText(statusLabel).width + 36;
  const priorityW = ctx.measureText(priorityLabel).width + 36;
  const gap = 14;
  const startPillX = width / 2 - (statusW + priorityW + gap) / 2;

  drawRoundedRect(ctx, startPillX, pillY, statusW, 36, 18);
  ctx.fillStyle = '#f0fdfa';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#99f6e4';
  ctx.stroke();
  ctx.fillStyle = '#0f766e';
  ctx.textAlign = 'center';
  ctx.fillText(statusLabel, startPillX + statusW / 2, pillY + 24);

  const p2X = startPillX + statusW + gap;
  drawRoundedRect(ctx, p2X, pillY, priorityW, 36, 18);
  ctx.fillStyle = caseItem.priority === 'URGENT' ? '#fff1f2' : '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = caseItem.priority === 'URGENT' ? '#fecdd3' : '#e2e8f0';
  ctx.stroke();
  ctx.fillStyle = caseItem.priority === 'URGENT' ? '#be123c' : '#334155';
  ctx.fillText(priorityLabel, p2X + priorityW / 2, pillY + 24);

  // QR Code Box
  const qrBoxSize = 356;
  const qrBoxX = (width - qrBoxSize) / 2;
  const qrBoxY = pillY + 64;

  drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 26);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ccfbf1';
  ctx.stroke();

  if (qrSvgElement) {
    const cloned = qrSvgElement.cloneNode(true) as SVGSVGElement;
    cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    cloned.setAttribute('width', '308');
    cloned.setAttribute('height', '308');
    const svgString = new XMLSerializer().serializeToString(cloned);
    const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const svgUrl = URL.createObjectURL(svgBlob);
    try {
      const qrImg = await loadImage(svgUrl);
      ctx.drawImage(qrImg, qrBoxX + 24, qrBoxY + 24, 308, 308);
    } finally {
      URL.revokeObjectURL(svgUrl);
    }
  }

  // Scan instruction text
  ctx.textAlign = 'center';
  ctx.fillStyle = '#475569';
  ctx.font = '500 18px "Noto Sans Thai", sans-serif';
  ctx.fillText('สแกน QR Code นี้เพื่อตรวจสอบสถานะใบคดีได้ทันที (ไม่ต้องล็อกอิน)', width / 2, qrBoxY + qrBoxSize + 38);

  // Info box
  const infoX = cardX + 44;
  const infoY = qrBoxY + qrBoxSize + 64;
  const infoW = cardW - 88;
  drawRoundedRect(ctx, infoX, infoY, infoW, infoBoxHeight, 20);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#e2e8f0';
  ctx.stroke();

  rows.forEach((row, idx) => {
    const y = infoY + 42 + idx * rowHeight;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748b';
    ctx.font = '500 20px "Noto Sans Thai", sans-serif';
    ctx.fillText(`${row.label}:`, infoX + 26, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = row.highlight ? '#0f766e' : '#0f172a';
    ctx.font = `${row.highlight ? '700' : '600'} 20px "Noto Sans Thai", sans-serif`;
    const safeVal = truncateText(ctx, row.value, infoW - 260);
    ctx.fillText(safeVal, infoX + infoW - 26, y);
  });

  // Footer URL
  ctx.textAlign = 'center';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '400 16px "Noto Sans Thai", sans-serif';
  ctx.fillText(truncateText(ctx, fullUrl, cardW - 80), width / 2, infoY + infoBoxHeight + 42);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('ไม่สามารถสร้างไฟล์รูปภาพ PNG ได้'));
          return;
        }
        resolve(blob);
      },
      'image/png',
      1
    );
  });
}
