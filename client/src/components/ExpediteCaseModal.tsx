import { AlertCircle, Flame, Send, Siren, X } from 'lucide-react';
import React, { useState } from 'react';
import { api } from '../api/client';
import { useNotifications } from '../contexts/NotificationContext';
import type { CaseItem } from '../types';

const QUICK_REASONS = [
  'ครบกำหนดส่งสำนวนอัยการ',
  'ผู้ต้องหาฝากขังใกล้ครบกำหนด',
  'คดีด่วนเร่งรัดจากผู้บังคับบัญชา',
  'ขอทราบความคืบหน้าด่วน',
];

export function ExpediteCaseModal({
  caseItem,
  onClose,
  onSuccess,
}: {
  caseItem: CaseItem;
  onClose: () => void;
  onSuccess: (updatedCase?: CaseItem) => void | Promise<void>;
}) {
  const { pushLocalToast } = useNotifications();
  const [reason, setReason] = useState('');
  const [upgradePriority, setUpgradePriority] = useState(caseItem.priority !== 'URGENT');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSelectQuickReason = (text: string) => {
    setReason((prev) => {
      if (!prev.trim()) return text;
      if (prev.includes(text)) return prev;
      return `${prev.trim()} — ${text}`;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanReason = reason.trim();
    if (!cleanReason) {
      setError('กรุณาระบุเหตุผลในการเร่งรัดใบคดี');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await api.expediteCase(caseItem.id, {
        reason: cleanReason,
        upgrade_priority: upgradePriority,
      });
      pushLocalToast(
        `🚨 ส่งคำขอเร่งรัดใบคดี ${caseItem.tracking_code} แล้ว`,
        'ระบบได้แจ้งเตือนพยาบาลนิติเวชและแพทย์เวรผู้รับผิดชอบทันที',
        caseItem.id,
        'EXPEDITE'
      );
      await onSuccess(res.case);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถส่งคำขอเร่งรัดได้');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="เร่งรัดใบคดี"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Urgent Header */}
        <div className="flex items-center justify-between bg-gradient-to-r from-rose-600 to-rose-700 px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 backdrop-blur">
              <Siren className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold">เร่งรัดใบคดี (Expedite / Nudge)</h2>
              <p className="text-xs text-rose-100">
                {caseItem.tracking_code} • {caseItem.patient_name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-rose-100 transition hover:bg-rose-500/40 hover:text-white"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="rounded-xl border border-rose-100 bg-rose-50/70 px-3.5 py-2.5 text-xs text-rose-900">
            ระบบจะส่งแจ้งเตือนด่วนไปยัง <strong>พยาบาลนิติเวช/ER</strong> และ{' '}
            <strong>{caseItem.assigned_doctor_name || 'แพทย์เวรผู้รับผิดชอบ'}</strong> แบบเรียลไทม์พร้อมบันทึกในไทม์ไลน์คดี
            {(caseItem.expedite_count ?? 0) > 0 && (
              <span className="mt-1 block font-semibold text-rose-700">
                (ใบคดีนี้เคยถูกเร่งรัดแล้ว {caseItem.expedite_count} ครั้ง)
              </span>
            )}
          </div>

          {/* Quick-Select Reasons */}
          <div>
            <div className="mb-2 text-xs font-semibold text-slate-700">
              เลือกเหตุผลด่วน (คลิกเพื่อเติมข้อความ)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_REASONS.map((qr) => (
                <button
                  key={qr}
                  type="button"
                  onClick={() => handleSelectQuickReason(qr)}
                  className="rounded-full border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-800 transition hover:border-rose-400 hover:bg-rose-50"
                >
                  + {qr}
                </button>
              ))}
            </div>
          </div>

          {/* Custom Reason */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              เหตุผล / รายละเอียดการเร่งรัด <span className="text-rose-500">*</span>
            </label>
            <textarea
              rows={3}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="ระบุเหตุผลในการเร่งรัด เช่น ครบกำหนดส่งสำนวนอัยการวันพรุ่งนี้เวลา 12.00 น."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none transition focus:border-rose-500 focus:bg-white focus:ring-2 focus:ring-rose-500/20"
            />
          </div>

          {/* Upgrade Priority Checkbox */}
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
            <input
              type="checkbox"
              checked={upgradePriority}
              onChange={(e) => setUpgradePriority(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-amber-300 text-rose-600 focus:ring-rose-500"
            />
            <div className="text-xs">
              <div className="flex items-center gap-1.5 font-bold text-amber-950">
                <Flame className="h-3.5 w-3.5 text-rose-600" />
                ขอปรับระดับความเร่งด่วนเป็น ด่วนที่สุด (URGENT)
              </div>
              <p className="mt-0.5 text-amber-900/80">
                ใบคดีจะถูกเลื่อนขึ้นลำดับบนสุดของคิวงานพยาบาลและแพทย์เวรทันที
              </p>
            </div>
          </label>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={submitting || !reason.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-rose-700 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              {submitting ? 'กำลังส่งคำขอเร่งรัด...' : 'ส่งคำขอเร่งรัดใบคดีทันที'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
