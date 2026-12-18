import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ScrollText,
  Search,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import type { AuditLogEntry } from '../types';
import { formatThaiDateTime } from '../utils/status';

const ACTION_META: Record<string, { label: string; badgeClass: string }> = {
  LOGIN_SUCCESS: {
    label: 'เข้าสู่ระบบสำเร็จ',
    badgeClass: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  },
  LOGIN_FAILED: {
    label: 'เข้าสู่ระบบไม่สำเร็จ',
    badgeClass: 'bg-rose-50 text-rose-700 ring-rose-200',
  },
  PASSWORD_CHANGED: {
    label: 'เปลี่ยนรหัสผ่าน',
    badgeClass: 'bg-amber-50 text-amber-800 ring-amber-200',
  },
  USER_CREATED: {
    label: 'สร้างบัญชีผู้ใช้',
    badgeClass: 'bg-teal-50 text-teal-700 ring-teal-200',
  },
  USER_UPDATED: {
    label: 'แก้ไขบัญชีผู้ใช้',
    badgeClass: 'bg-sky-50 text-sky-700 ring-sky-200',
  },
  USER_DELETED: {
    label: 'ลบบัญชีผู้ใช้',
    badgeClass: 'bg-rose-50 text-rose-700 ring-rose-200',
  },
  ROLE_PERMISSIONS_UPDATED: {
    label: 'ปรับปรุงสิทธิ์บทบาท',
    badgeClass: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  },
  PERMISSIONS_RESET: {
    label: 'คืนค่าสิทธิ์เริ่มต้น',
    badgeClass: 'bg-purple-50 text-purple-700 ring-purple-200',
  },
  SETTINGS_UPDATED: {
    label: 'อัปเดตการตั้งค่าระบบ',
    badgeClass: 'bg-slate-100 text-slate-700 ring-slate-200',
  },
  CASE_CREATE: {
    label: 'สร้างใบคดีใหม่',
    badgeClass: 'bg-teal-50 text-teal-700 ring-teal-200',
  },
  CASE_TRANSITION: {
    label: 'เปลี่ยนสถานะใบคดี',
    badgeClass: 'bg-blue-50 text-blue-700 ring-blue-200',
  },
  CASE_EXPEDITE: {
    label: 'เร่งรัดใบคดี',
    badgeClass: 'bg-rose-50 text-rose-700 ring-rose-200',
  },
  CASE_ATTACHMENT_UPLOAD: {
    label: 'แนบไฟล์เอกสารใบคดี',
    badgeClass: 'bg-cyan-50 text-cyan-700 ring-cyan-200',
  },
  CASE_EXPORT: {
    label: 'ส่งออกรายงานใบคดี',
    badgeClass: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  },
};

const PAGE_SIZE = 30;

export function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [actions, setActions] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [actionFilter, setActionFilter] = useState('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAuditLogs({
        action: actionFilter,
        search,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      });
      setLogs(res.logs || []);
      setTotal(res.total || 0);
      setActions(res.actions || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดประวัติการใช้งานได้');
    } finally {
      setLoading(false);
    }
  }, [actionFilter, search, page]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(0);
    setSearch(searchInput.trim());
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold text-slate-900">
            <ScrollText className="h-6 w-6 text-teal-700" />
            ประวัติการใช้งานระบบ (Audit Log)
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            ตรวจสอบบันทึกเหตุการณ์สำคัญด้านความปลอดภัย การเข้าสู่ระบบ การเปลี่ยนรหัสผ่าน และการจัดการสิทธิ์ (เฉพาะผู้ดูแลระบบ)
          </p>
        </div>
        <button
          type="button"
          onClick={loadLogs}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          รีเฟรชข้อมูล
        </button>
      </div>

      {/* Filters */}
      <form
        onSubmit={handleSearchSubmit}
        className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-soft"
      >
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="ค้นหาชื่อผู้ใช้, กิจกรรม, IP Address, รายละเอียด..."
            className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-teal-600"
          />
        </div>
        <select
          value={actionFilter}
          onChange={(e) => {
            setActionFilter(e.target.value);
            setPage(0);
          }}
          className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-700 outline-none focus:border-teal-600"
        >
          <option value="ALL">ทุกประเภทเหตุการณ์</option>
          {actions.map((act) => (
            <option key={act} value={act}>
              {ACTION_META[act]?.label ? `${ACTION_META[act].label} (${act})` : act}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-800"
        >
          ค้นหา
        </button>
        {(search || actionFilter !== 'ALL') && (
          <button
            type="button"
            onClick={() => {
              setSearchInput('');
              setSearch('');
              setActionFilter('ALL');
              setPage(0);
            }}
            className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            ล้างตัวกรอง
          </button>
        )}
      </form>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-soft">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3 text-xs text-slate-500">
          <span>พบทั้งหมด {total.toLocaleString('th-TH')} รายการ</span>
          <span>
            หน้า {page + 1} / {totalPages}
          </span>
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-slate-400">
            กำลังโหลดประวัติการใช้งาน...
          </div>
        ) : logs.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-400">
            ไม่พบบันทึกประวัติการใช้งานตามเงื่อนไขที่เลือก
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">วัน-เวลา</th>
                  <th className="px-4 py-3">ผู้ใช้งาน</th>
                  <th className="px-4 py-3">IP Address</th>
                  <th className="px-4 py-3">เหตุการณ์</th>
                  <th className="px-4 py-3">เป้าหมาย</th>
                  <th className="px-4 py-3">รายละเอียด</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((entry) => {
                  const meta = ACTION_META[entry.action] || {
                    label: entry.action,
                    badgeClass: 'bg-slate-100 text-slate-700 ring-slate-200',
                  };
                  return (
                    <tr key={entry.id} className="transition hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                        {formatThaiDateTime(entry.created_at)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-slate-800">
                        {entry.username || '-'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-500">
                        {entry.ip_address || '-'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-500">
                        {entry.target_type
                          ? `${entry.target_type}${entry.target_id ? ` #${entry.target_id}` : ''}`
                          : '-'}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {entry.details || '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {total > PAGE_SIZE && (
          <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3">
            <button
              type="button"
              disabled={page === 0 || loading}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
              ก่อนหน้า
            </button>
            <span className="text-xs text-slate-500">
              แสดง {page * PAGE_SIZE + 1} - {Math.min((page + 1) * PAGE_SIZE, total)} จาก {total}
            </span>
            <button
              type="button"
              disabled={page + 1 >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              ถัดไป
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
