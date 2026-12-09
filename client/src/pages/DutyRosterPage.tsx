import { BriefcaseMedical, CalendarClock, CheckCircle2, RefreshCw, Stethoscope } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import type { User } from '../types';

export function DutyRosterPage() {
  const { user, hasPermission } = useAuth();
  const { pushLocalToast } = useNotifications();
  const [doctors, setDoctors] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getDoctors();
      setDoctors(res.doctors || []);
    } catch {
      setDoctors([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleToggle = async (doc: User) => {
    const nextState = !doc.is_on_duty;
    setTogglingId(doc.id);
    try {
      const res = await api.toggleDoctorDuty(doc.id, nextState);
      setDoctors((prev) =>
        prev.map((d) =>
          d.id === doc.id ? { ...d, is_on_duty: res.doctor?.is_on_duty ?? (nextState ? 1 : 0) } : d
        )
      );
      pushLocalToast(
        'อัปเดตตารางเวรสำเร็จ',
        `${doc.full_name}: ${nextState ? 'เข้าเวรวันนี้ (On-Duty)' : 'ออกเวรแล้ว (Off-Duty)'}`
      );
    } catch (err) {
      pushLocalToast('อัปเดตไม่สำเร็จ', err instanceof Error ? err.message : 'เกิดข้อผิดพลาด');
    } finally {
      setTogglingId(null);
    }
  };

  const onDutyCount = doctors.filter((d) => Boolean(d.is_on_duty)).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            ตารางแพทย์เวรประจำวัน (On-Duty Roster)
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            เปิด/ปิดสถานะเข้าเวรวันนี้ และตรวจสอบภาระงานค้างของแพทย์แต่ละท่าน ({onDutyCount}/{doctors.length} ท่านเข้าเวร)
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          รีเฟรช
        </button>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
          กำลังโหลดรายชื่อแพทย์เวร...
        </div>
      ) : doctors.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
          ไม่พบรายชื่อแพทย์ในระบบ
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {doctors.map((doc) => {
            const onDuty = Boolean(doc.is_on_duty);
            const canToggle =
              hasPermission('duty.manage') && (user?.role !== 'DOCTOR' || user?.id === doc.id);
            const workload = doc.active_case_count ?? 0;

            return (
              <div
                key={doc.id}
                className={`flex flex-col justify-between rounded-2xl border p-5 shadow-soft transition ${
                  onDuty
                    ? 'border-teal-200 bg-white ring-1 ring-teal-100'
                    : 'border-slate-200/80 bg-slate-50/70'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div
                      className={`flex h-11 w-11 items-center justify-center rounded-xl ${
                        onDuty ? 'bg-teal-700 text-white' : 'bg-slate-200 text-slate-500'
                      }`}
                    >
                      <Stethoscope className="h-5 w-5" />
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                        onDuty
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 bg-white text-slate-500'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          onDuty ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                      {onDuty ? 'เข้าเวรวันนี้' : 'นอกเวร'}
                    </span>
                  </div>

                  <div className="mt-4 font-display text-base font-bold text-slate-900">
                    {doc.full_name}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {doc.department || 'แผนกนิติเวช / ฉุกเฉิน'}
                  </div>

                  <div className="mt-4 flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
                    <BriefcaseMedical className="h-4 w-4 text-teal-700" />
                    <span>ภาระงานค้างปัจจุบัน:</span>
                    <span
                      className={`ml-auto rounded-md px-2 py-0.5 font-bold ${
                        workload >= 4
                          ? 'bg-rose-100 text-rose-700'
                          : workload >= 2
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-teal-100 text-teal-800'
                      }`}
                    >
                      {workload} คดี
                    </span>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                    <CalendarClock className="h-3.5 w-3.5 text-slate-400" />
                    เข้าเวรวันนี้ (On-Duty)
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={onDuty}
                    disabled={!canToggle || togglingId === doc.id}
                    onClick={() => handleToggle(doc)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-teal-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${
                      onDuty ? 'bg-teal-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition ${
                        onDuty ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="flex items-center gap-2 rounded-xl border border-teal-100 bg-teal-50/60 px-4 py-3 text-xs text-teal-900">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-700" />
        <span>
          แพทย์ที่เปิดสถานะ “เข้าเวรวันนี้” จะแสดงเป็นตัวเลือกลำดับแรกเมื่อพยาบาลมอบหมายใบคดี
        </span>
      </div>
    </div>
  );
}
