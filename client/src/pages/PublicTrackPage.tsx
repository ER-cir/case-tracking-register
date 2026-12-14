import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  FileText,
  Lock,
  ScanLine,
  Search,
  Stethoscope,
  UserCheck,
} from 'lucide-react';
import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { CaseTimeline } from '../components/CaseTimeline';
import { PriorityBadge, StatusBadge } from '../components/StatusBadge';

const QrScannerModal = lazy(() =>
  import('../components/QrScannerModal').then((m) => ({ default: m.QrScannerModal }))
);
import type { PublicTrackData } from '../types';
import {
  formatThaiDateTime,
  getSlaLabel,
  PROGRESS_STEPS,
  STATUS_META,
} from '../utils/status';

const SAMPLE_CODES = ['CASE-2026-0001', 'CASE-2026-0002', 'CASE-2026-0005'];

export function PublicTrackPage() {
  const { code } = useParams<{ code?: string }>();
  const navigate = useNavigate();
  const [inputCode, setInputCode] = useState(code || '');
  const [data, setData] = useState<PublicTrackData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showScanner, setShowScanner] = useState(false);

  const lookup = async (trackingCode: string) => {
    const clean = trackingCode.trim();
    if (!clean) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.trackCase(clean);
      setData(res);
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : 'ไม่พบรหัสติดตามใบคดีนี้ในระบบ');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (code) {
      setInputCode(code);
      lookup(code);
    }
  }, [code]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = inputCode.trim();
    if (!clean) return;
    navigate(`/track/${encodeURIComponent(clean)}`);
  };

  const handleQrDecoded = (trackingCode: string) => {
    setShowScanner(false);
    const clean = trackingCode.trim();
    if (!clean) return;
    setInputCode(clean);
    if (clean === code) {
      void lookup(clean);
    } else {
      navigate(`/track/${encodeURIComponent(clean)}`);
    }
  };

  const currentStepIdx = data ? STATUS_META[data.status]?.stepIndex ?? 0 : -1;
  const sla = data ? getSlaLabel(data.due_date, data.status) : null;

  return (
    <div className="min-h-screen bg-gradient-to-b from-teal-900 via-teal-800 to-slate-50">
      {/* Top Header */}
      <div className="mx-auto max-w-4xl px-4 pb-10 pt-6">
        <div className="flex items-center justify-between gap-3 text-white">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white p-1 shadow-md ring-1 ring-white/40">
              <img
                src="/logo-cho-airong.png"
                alt="ตราโรงพยาบาลเจาะไอร้อง"
                className="h-full w-full object-contain"
              />
            </div>
            <div>
              <div className="font-display text-sm font-bold">
                ระบบติดตามสถานะใบคดี • โรงพยาบาลเจาะไอร้อง
              </div>
              <div className="text-[11px] text-teal-100">ช่องทางตรวจสอบสาธารณะสำหรับพนักงานสอบสวน</div>
            </div>
          </div>
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur transition hover:bg-white/25"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            เข้าสู่ระบบเจ้าหน้าที่
          </Link>
        </div>

        {/* Search Box */}
        <div className="mt-8 text-center text-white">
          <h1 className="font-display text-2xl font-bold sm:text-3xl">
            ตรวจสอบสถานะใบความเห็นแพทย์
          </h1>
          <p className="mt-2 text-sm text-teal-100">
            กรอกรหัสติดตามจากใบรับฝากเอกสาร (เช่น CASE-2026-0001) โดยไม่ต้องเข้าสู่ระบบ
          </p>

          <form
            onSubmit={handleSearch}
            className="mx-auto mt-6 flex max-w-2xl flex-col gap-2 sm:flex-row"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={inputCode}
                onChange={(e) => setInputCode(e.target.value)}
                placeholder="กรอกรหัสติดตาม เช่น CASE-2026-0001"
                className="w-full rounded-xl border-0 bg-white py-3.5 pl-12 pr-4 text-sm font-medium text-slate-900 shadow-lg outline-none ring-2 ring-transparent transition focus:ring-teal-300"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowScanner(true)}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-white/30 bg-white/15 px-4 py-3.5 text-sm font-semibold text-white shadow-lg backdrop-blur transition hover:bg-white/25 sm:flex-none"
              >
                <ScanLine className="h-4 w-4" />
                สแกน QR
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 rounded-xl bg-emerald-500 px-6 py-3.5 text-sm font-semibold text-white shadow-lg transition hover:bg-emerald-600 disabled:opacity-60 sm:flex-none"
              >
                {loading ? 'กำลังค้นหา...' : 'ตรวจสอบสถานะ'}
              </button>
            </div>
          </form>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs text-teal-100">
            <span>ตัวอย่างรหัส:</span>
            {SAMPLE_CODES.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => navigate(`/track/${sample}`)}
                className="rounded-full bg-white/15 px-2.5 py-0.5 font-mono text-[11px] font-medium text-white transition hover:bg-white/25"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Result Area */}
      <div className="mx-auto max-w-4xl px-4 pb-16">
        {error && (
          <div className="rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-soft">
            <AlertTriangle className="mx-auto h-10 w-10 text-rose-500" />
            <h2 className="mt-3 font-display text-base font-bold text-slate-900">ไม่พบข้อมูลใบคดี</h2>
            <p className="mt-1 text-sm text-slate-600">{error}</p>
          </div>
        )}

        {data && (
          <div className="space-y-6">
            {/* Summary Card */}
            <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-soft">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-6 py-4">
                <div>
                  <div className="text-xs font-medium text-slate-500">รหัสติดตามใบคดี</div>
                  <div className="font-display text-2xl font-bold text-slate-900">
                    {data.tracking_code}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={data.status} />
                  {data.priority && <PriorityBadge priority={data.priority} />}
                </div>
              </div>

              {/* NEEDS_INFO Callout */}
              {data.status === 'NEEDS_INFO' && (
                <div className="mx-6 mt-5 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
                  <div>
                    <div className="font-semibold">ต้องการข้อมูลหรือเอกสารเพิ่มเติมจากพนักงานสอบสวน</div>
                    <p className="mt-0.5 text-xs text-rose-800">
                      กรุณาตรวจสอบรายละเอียดในไทม์ไลน์ด้านล่าง หรือเข้าสู่ระบบเพื่อส่งข้อมูลเพิ่มเติมกลับมายังโรงพยาบาล
                    </p>
                  </div>
                </div>
              )}

              {/* 7-Step Visual Progress Stepper */}
              <div className="px-6 py-6">
                <div className="mb-3 flex items-center justify-between text-xs font-semibold text-slate-600">
                  <span>ความคืบหน้าการดำเนินการ (7 ขั้นตอน)</span>
                  <span className="text-teal-700">
                    ขั้นตอนที่ {Math.min(currentStepIdx + 1, 7)} / 7
                  </span>
                </div>
                <div className="overflow-x-auto pb-2">
                  <div className="grid min-w-[600px] grid-cols-7 gap-2">
                    {PROGRESS_STEPS.map((stepStatus, idx) => {
                      const meta = STATUS_META[stepStatus];
                      const done = idx < currentStepIdx || data.status === 'DELIVERED';
                      const active = idx === currentStepIdx && data.status !== 'DELIVERED';
                      return (
                        <div key={stepStatus} className="flex flex-col items-center text-center">
                          <div className="relative flex w-full items-center justify-center">
                            {idx > 0 && (
                              <div
                                className={`absolute left-0 right-1/2 top-1/2 h-1 -translate-y-1/2 ${
                                  idx <= currentStepIdx ? 'bg-teal-600' : 'bg-slate-200'
                                }`}
                              />
                            )}
                            {idx < PROGRESS_STEPS.length - 1 && (
                              <div
                                className={`absolute left-1/2 right-0 top-1/2 h-1 -translate-y-1/2 ${
                                  idx < currentStepIdx ? 'bg-teal-600' : 'bg-slate-200'
                                }`}
                              />
                            )}
                            <div
                              className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold transition ${
                                done
                                  ? 'bg-teal-600 text-white'
                                  : active
                                    ? 'bg-teal-700 text-white ring-4 ring-teal-100'
                                    : 'border-2 border-slate-200 bg-white text-slate-400'
                              }`}
                            >
                              {done ? <CheckCircle2 className="h-4 w-4" /> : idx + 1}
                            </div>
                          </div>
                          <span
                            className={`mt-2 text-[11px] font-medium leading-tight ${
                              active
                                ? 'font-semibold text-teal-800'
                                : done
                                  ? 'text-slate-700'
                                  : 'text-slate-400'
                            }`}
                          >
                            {meta.shortLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* PDPA-Safe Metadata Grid */}
              <div className="grid gap-4 border-t border-slate-100 bg-slate-50/40 px-6 py-5 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500">
                    <UserCheck className="h-3.5 w-3.5 text-teal-600" />
                    ผู้ป่วย (ปกปิดตาม PDPA)
                  </div>
                  <div className="mt-1 font-semibold text-slate-900">
                    {data.patient_initials || '-'}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500">
                    <Stethoscope className="h-3.5 w-3.5 text-teal-600" />
                    แพทย์ผู้รับผิดชอบ
                  </div>
                  <div className="mt-1 font-semibold text-slate-900">
                    {data.assigned_doctor_name || 'รอมอบหมายแพทย์เวร'}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500">
                    <CalendarClock className="h-3.5 w-3.5 text-teal-600" />
                    กำหนดแล้วเสร็จ (SLA)
                  </div>
                  <div className="mt-1 font-semibold text-slate-900">
                    {data.due_date ? formatThaiDateTime(data.due_date) : '-'}
                  </div>
                  {sla && data.due_date && (
                    <div
                      className={`mt-0.5 text-[11px] font-medium ${
                        sla.overdue
                          ? 'text-rose-600'
                          : sla.urgent
                            ? 'text-amber-600'
                            : 'text-teal-700'
                      }`}
                    >
                      {sla.text}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500">
                    <FileText className="h-3.5 w-3.5 text-teal-600" />
                    สถานี / ประเภทคดี
                  </div>
                  <div className="mt-1 truncate font-semibold text-slate-900">
                    {data.police_station || '-'}
                  </div>
                  {data.case_type && (
                    <div className="mt-0.5 truncate text-[11px] text-slate-500">{data.case_type}</div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 border-t border-slate-100 bg-teal-50/50 px-6 py-2.5 text-[11px] text-teal-800">
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span>
                  เพื่อคุ้มครองข้อมูลส่วนบุคคล (PDPA) หน้าตรวจสอบสาธารณะจะแสดงเฉพาะชื่อย่อผู้ป่วยและไม่แสดงรายละเอียดความเห็นแพทย์
                </span>
              </div>
            </div>

            {/* Public Timeline */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-soft">
              <h2 className="mb-5 font-display text-base font-bold text-slate-900">
                ประวัติความคืบหน้า (Timeline)
              </h2>
              <CaseTimeline entries={data.timeline} />
            </div>
          </div>
        )}
      </div>
      {showScanner && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 text-sm text-white backdrop-blur-xs">
              กำลังเปิดกล้องสแกน QR Code...
            </div>
          }
        >
          <QrScannerModal
            onClose={() => setShowScanner(false)}
            onDecoded={handleQrDecoded}
          />
        </Suspense>
      )}
    </div>
  );
}
