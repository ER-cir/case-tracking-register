import { Check, Copy, ExternalLink, Printer, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import type { CaseItem } from '../types';
import { formatThaiDateTime } from '../utils/status';
import { PriorityBadge, StatusBadge } from './StatusBadge';

export function QrReceiptModal({
  caseItem,
  onClose,
}: {
  caseItem: CaseItem;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const trackPath = `/track/${encodeURIComponent(caseItem.tracking_code)}`;
  const fullUrl = `${window.location.origin}${trackPath}`;

  useEffect(() => {
    document.body.classList.add('has-print-receipt');
    return () => {
      document.body.classList.remove('has-print-receipt');
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return createPortal(
    <div
      className="print-receipt-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="ใบรับฝากใบคดีและ QR Code ติดตามสถานะ"
    >
      <div className="print-receipt-card relative w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between bg-teal-700 px-5 py-4 text-white no-print">
          <div>
            <h2 className="font-display text-base font-semibold">ใบรับฝากเอกสาร / QR ติดตามสถานะ</h2>
            <p className="text-xs text-teal-100">สแกนเพื่อตรวจสอบความคืบหน้าได้ทันทีโดยไม่ต้องล็อกอิน</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-teal-100 transition hover:bg-teal-600 hover:text-white"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Printable Receipt Body */}
        <div className="p-6 text-center">
          <div className="mb-3 flex items-center justify-center gap-2.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white p-1 shadow-sm ring-1 ring-slate-200">
              <img
                src="/logo-cho-airong.png"
                alt="ตราโรงพยาบาลเจาะไอร้อง"
                className="h-full w-full object-contain"
              />
            </div>
            <div className="text-left">
              <div className="font-display text-sm font-bold text-slate-900">โรงพยาบาลเจาะไอร้อง</div>
              <div className="text-[11px] font-semibold text-teal-700">
                ระบบติดตามสถานะใบคดี • งานนิติเวช/ห้องฉุกเฉิน
              </div>
            </div>
          </div>
          <div className="font-display text-2xl font-bold tracking-tight text-slate-900">
            {caseItem.tracking_code}
          </div>
          <div className="mt-2 flex items-center justify-center gap-2">
            <StatusBadge status={caseItem.status} short />
            <PriorityBadge priority={caseItem.priority} />
          </div>

          <div className="my-5 flex justify-center">
            <div className="rounded-2xl border-2 border-teal-100 bg-white p-4 shadow-sm">
              <QRCodeSVG
                value={fullUrl}
                size={176}
                level="M"
                fgColor="#0f172a"
                bgColor="#ffffff"
              />
            </div>
          </div>

          <div className="space-y-1.5 rounded-xl bg-slate-50 p-4 text-left text-xs text-slate-600">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">เลขหนังสือตำรวจ:</span>
              <span className="font-medium text-slate-900">{caseItem.police_doc_no || '-'}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">สถานีตำรวจ:</span>
              <span className="font-medium text-slate-900">{caseItem.police_station}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">พนักงานสอบสวน:</span>
              <span className="font-medium text-slate-900">{caseItem.officer_name}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">ประเภทคดี:</span>
              <span className="font-medium text-slate-900">{caseItem.case_type}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">วันเวลารับเรื่อง:</span>
              <span className="font-medium text-slate-900">{formatThaiDateTime(caseItem.created_at)}</span>
            </div>
            {caseItem.due_date && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">กำหนดแล้วเสร็จ (SLA):</span>
                <span className="font-semibold text-teal-700">{formatThaiDateTime(caseItem.due_date)}</span>
              </div>
            )}
          </div>

          <p className="mt-3 break-all text-[11px] text-slate-400">{fullUrl}</p>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3.5 no-print">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
          >
            {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
            {copied ? 'คัดลอกลิงก์แล้ว' : 'คัดลอกลิงก์'}
          </button>
          <Link
            to={trackPath}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
          >
            <ExternalLink className="h-4 w-4" />
            หน้าติดตาม
          </Link>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-800"
          >
            <Printer className="h-4 w-4" />
            พิมพ์ใบรับฝาก
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
