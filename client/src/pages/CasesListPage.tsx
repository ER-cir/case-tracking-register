import { ArrowRight, Download, FilePlus2, Filter, Search, Siren } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { PriorityBadge, StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import type { CaseItem, CasePriority, CaseStatus } from '../types';
import { formatThaiDateTime, getSlaLabel, STATUS_META } from '../utils/status';

const STATUS_OPTIONS: Array<{ value: 'ALL' | CaseStatus; label: string }> = [
  { value: 'ALL', label: 'ทุกสถานะ' },
  { value: 'SUBMITTED', label: STATUS_META.SUBMITTED.shortLabel },
  { value: 'RECEIVED', label: STATUS_META.RECEIVED.shortLabel },
  { value: 'ASSIGNED', label: STATUS_META.ASSIGNED.shortLabel },
  { value: 'IN_PROGRESS', label: STATUS_META.IN_PROGRESS.shortLabel },
  { value: 'NEEDS_INFO', label: STATUS_META.NEEDS_INFO.shortLabel },
  { value: 'DOCTOR_DONE', label: STATUS_META.DOCTOR_DONE.shortLabel },
  { value: 'READY_FOR_PICKUP', label: STATUS_META.READY_FOR_PICKUP.shortLabel },
  { value: 'DELIVERED', label: STATUS_META.DELIVERED.shortLabel },
];

const PRIORITY_OPTIONS: Array<{ value: 'ALL' | CasePriority; label: string }> = [
  { value: 'ALL', label: 'ทุกระดับความเร่งด่วน' },
  { value: 'URGENT', label: 'ด่วนที่สุด' },
  { value: 'HIGH', label: 'ด่วน' },
  { value: 'NORMAL', label: 'ปกติ' },
];

export function CasesListPage() {
  const { user, hasPermission } = useAuth();
  const { subscribeCaseUpdates } = useNotifications();
  const [searchParams, setSearchParams] = useSearchParams();

  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [status, setStatus] = useState<string>(searchParams.get('status') || 'ALL');
  const [priority, setPriority] = useState<string>(searchParams.get('priority') || 'ALL');
  const [cases, setCases] = useState<CaseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getCases({
        status,
        priority,
        search,
      });
      setCases(res.cases || []);
    } catch {
      setCases([]);
    } finally {
      setLoading(false);
    }
  }, [status, priority, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      load();
    }, 180);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    return subscribeCaseUpdates(() => {
      load();
    });
  }, [load, subscribeCaseUpdates]);

  const handleStatusChange = (val: string) => {
    setStatus(val);
    const next = new URLSearchParams(searchParams);
    if (val === 'ALL') next.delete('status');
    else next.set('status', val);
    setSearchParams(next, { replace: true });
  };

  const canCreate = hasPermission('case.create');
  const canExport = hasPermission('case.view_all');

  const handleExportCsv = async () => {
    setExporting(true);
    setExportError(null);
    try {
      await api.exportCasesCsv({ status, priority, search });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'ไม่สามารถส่งออกไฟล์ CSV ได้');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">ทะเบียนใบคดีทั้งหมด</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            ค้นหาด้วยรหัสติดตาม เลขหนังสือตำรวจ ชื่อผู้ป่วย หรือสถานีตำรวจ ({cases.length} รายการ)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canExport && (
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={exporting || loading}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-semibold text-emerald-800 shadow-sm transition hover:bg-emerald-100 disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {exporting ? 'กำลังส่งออก...' : 'ส่งออก CSV (Excel)'}
            </button>
          )}
          {canCreate && (
            <Link
              to="/cases/new"
              className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800"
            >
              <FilePlus2 className="h-4 w-4" />
              {user?.role === 'POLICE' ? 'ส่งใบคดีใหม่' : 'รับใบคดีใหม่'}
            </Link>
          )}
        </div>
      </div>

      {exportError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
          {exportError}
        </div>
      )}

      {/* Filters */}
      <div className="grid gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-soft md:grid-cols-12">
        <div className="relative md:col-span-6">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหา รหัสติดตาม, เลขหนังสือ, ชื่อผู้ป่วย, HN, สน...."
            className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pl-10 pr-3.5 text-sm outline-none transition focus:border-teal-600 focus:bg-white focus:ring-2 focus:ring-teal-500/20"
          />
        </div>
        <div className="relative md:col-span-3">
          <Filter className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <select
            value={status}
            onChange={(e) => handleStatusChange(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pl-9 pr-3 text-sm outline-none transition focus:border-teal-600 focus:bg-white"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-3">
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2.5 text-sm outline-none transition focus:border-teal-600 focus:bg-white"
          >
            {PRIORITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Desktop Table */}
      <div className="hidden overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-soft md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3.5">รหัสติดตาม / เลขหนังสือ</th>
                <th className="px-4 py-3.5">ผู้ป่วย & ประเภทคดี</th>
                <th className="px-4 py-3.5">สถานีตำรวจ</th>
                <th className="px-4 py-3.5">แพทย์เวร</th>
                <th className="px-4 py-3.5">สถานะ / ความเร่งด่วน</th>
                <th className="px-4 py-3.5">กำหนด SLA</th>
                <th className="px-4 py-3.5 text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-slate-400">
                    กำลังโหลดข้อมูลใบคดี...
                  </td>
                </tr>
              ) : cases.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-slate-400">
                    ไม่พบใบคดีที่ตรงกับเงื่อนไขการค้นหา
                  </td>
                </tr>
              ) : (
                cases.map((c) => {
                  const sla = getSlaLabel(c.due_date, c.status);
                  return (
                    <tr key={c.id} className="transition hover:bg-slate-50/80">
                      <td className="px-4 py-3.5 align-top">
                        <Link
                          to={`/cases/${c.id}`}
                          className="font-mono text-sm font-bold text-teal-800 hover:underline"
                        >
                          {c.tracking_code}
                        </Link>
                        {c.police_doc_no && (
                          <div className="mt-0.5 text-xs text-slate-500">{c.police_doc_no}</div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <div className="font-medium text-slate-900">{c.patient_name}</div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {c.patient_hn ? `HN: ${c.patient_hn} • ` : ''}
                          {c.case_type}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <div className="text-slate-800">{c.police_station}</div>
                        <div className="mt-0.5 text-xs text-slate-500">{c.officer_name}</div>
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs text-slate-700">
                        {c.assigned_doctor_name || <span className="text-slate-400">ยังไม่มอบหมาย</span>}
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-col items-start gap-1">
                          <StatusBadge status={c.status} short />
                          <PriorityBadge priority={c.priority} />
                          {(c.expedite_count ?? 0) > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                              <Siren className="h-3 w-3" />
                              เร่งรัด {c.expedite_count} ครั้ง
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs">
                        <div className="text-slate-700">{formatThaiDateTime(c.due_date)}</div>
                        <div
                          className={`mt-0.5 font-semibold ${
                            sla.overdue
                              ? 'text-rose-600'
                              : sla.urgent
                                ? 'text-amber-600'
                                : 'text-slate-400'
                          }`}
                        >
                          {sla.text}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right align-top">
                        <Link
                          to={`/cases/${c.id}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
                        >
                          รายละเอียด
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Cards */}
      <div className="space-y-3 md:hidden">
        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
            กำลังโหลดข้อมูลใบคดี...
          </div>
        ) : cases.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
            ไม่พบใบคดีที่ตรงกับเงื่อนไขการค้นหา
          </div>
        ) : (
          cases.map((c) => {
            const sla = getSlaLabel(c.due_date, c.status);
            return (
              <Link
                key={c.id}
                to={`/cases/${c.id}`}
                className="block rounded-2xl border border-slate-200/90 bg-white p-4 shadow-soft transition active:scale-[0.99]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-sm font-bold text-teal-800">{c.tracking_code}</div>
                    {c.police_doc_no && (
                      <div className="text-[11px] text-slate-500">{c.police_doc_no}</div>
                    )}
                  </div>
                  <PriorityBadge priority={c.priority} />
                </div>
                <div className="mt-2 font-semibold text-slate-900">{c.patient_name}</div>
                <div className="mt-0.5 text-xs text-slate-500">
                  {c.case_type} • {c.police_station}
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={c.status} short />
                    {(c.expedite_count ?? 0) > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        <Siren className="h-3 w-3" />
                        เร่งรัด {c.expedite_count}
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      sla.overdue ? 'text-rose-600' : sla.urgent ? 'text-amber-600' : 'text-slate-500'
                    }`}
                  >
                    {sla.text}
                  </span>
                </div>
              </Link>
            );
          })
        )}
      </div>
    </div>
  );
}
