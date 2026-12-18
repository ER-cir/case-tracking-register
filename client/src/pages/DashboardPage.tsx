import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileCheck2,
  FilePlus2,
  Inbox,
  PackageCheck,
  PlayCircle,
  QrCode,
  Search,
  Siren,
  Stethoscope,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { ExpediteCaseModal } from '../components/ExpediteCaseModal';
import { QrReceiptModal } from '../components/QrReceiptModal';
import { PriorityBadge, StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import type { CaseItem, CaseStats } from '../types';
import {
  formatThaiDateTime,
  getSlaLabel,
  isCaseOverdue,
  PRIORITY_META,
  PROGRESS_STEPS,
  STATUS_META,
} from '../utils/status';

function getCount(stats: CaseStats, cases: CaseItem[], status: string): number {
  const key = status.toLowerCase();
  if (typeof stats[key] === 'number') return stats[key] as number;
  if (stats.by_status && typeof stats.by_status[status as keyof typeof stats.by_status] === 'number') {
    return stats.by_status[status as keyof typeof stats.by_status] as number;
  }
  return cases.filter((c) => c.status === status).length;
}

type PoliceTab = 'ALL' | 'IN_PROGRESS' | 'NEEDS_INFO' | 'READY_FOR_PICKUP' | 'OVERDUE';

const POLICE_TABS: Array<{ value: PoliceTab; label: string }> = [
  { value: 'ALL', label: 'ทั้งหมด' },
  { value: 'IN_PROGRESS', label: 'กำลังดำเนินการ' },
  { value: 'NEEDS_INFO', label: 'รอเอกสารเพิ่ม' },
  { value: 'READY_FOR_PICKUP', label: 'พร้อมรับเอกสาร' },
  { value: 'OVERDUE', label: 'เกินกำหนด SLA' },
];

export function DashboardPage() {
  const { user, hasPermission } = useAuth();
  const { subscribeCaseUpdates, pushLocalToast } = useNotifications();
  const navigate = useNavigate();
  const [cases, setCases] = useState<CaseItem[]>([]);
  const [stats, setStats] = useState<CaseStats>({});
  const [loading, setLoading] = useState(true);
  const [startingId, setStartingId] = useState<number | null>(null);

  // Police dashboard interactive controls
  const [policeTab, setPoliceTab] = useState<PoliceTab>('ALL');
  const [policeSearch, setPoliceSearch] = useState('');
  const [expediteTarget, setExpediteTarget] = useState<CaseItem | null>(null);
  const [qrTarget, setQrTarget] = useState<CaseItem | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.getCases(user?.role === 'DOCTOR' ? { mine: true } : undefined);
      setCases(res.cases || []);
      setStats(res.stats || {});
    } catch {
      // handled gracefully
    } finally {
      setLoading(false);
    }
  }, [user?.role]);

  useEffect(() => {
    load();
    return subscribeCaseUpdates(() => {
      load();
    });
  }, [load, subscribeCaseUpdates]);

  const handleQuickStart = async (caseItem: CaseItem) => {
    setStartingId(caseItem.id);
    try {
      await api.transitionCase(caseItem.id, {
        to_status: 'IN_PROGRESS',
        comment: 'แพทย์เริ่มตรวจเวชระเบียนและจัดทำใบความเห็นแพทย์',
      });
      pushLocalToast('เริ่มดำเนินการแล้ว', `ใบคดี ${caseItem.tracking_code} อยู่ระหว่างดำเนินการ`, caseItem.id);
      navigate(`/cases/${caseItem.id}`);
    } catch (err) {
      pushLocalToast('ไม่สามารถอัปเดตสถานะได้', err instanceof Error ? err.message : 'เกิดข้อผิดพลาด');
    } finally {
      setStartingId(null);
    }
  };

  const overdueCases = useMemo(() => cases.filter((c) => isCaseOverdue(c)), [cases]);

  const urgentQueue = useMemo(() => {
    return [...cases]
      .filter((c) => c.status !== 'DELIVERED')
      .sort((a, b) => {
        const ea = (a.expedite_count ?? 0) > 0 ? 0 : 1;
        const eb = (b.expedite_count ?? 0) > 0 ? 0 : 1;
        if (ea !== eb) return ea - eb;
        const oa = isCaseOverdue(a) ? 0 : 1;
        const ob = isCaseOverdue(b) ? 0 : 1;
        if (oa !== ob) return oa - ob;
        const pa = PRIORITY_META[a.priority]?.order ?? 2;
        const pb = PRIORITY_META[b.priority]?.order ?? 2;
        if (pa !== pb) return pa - pb;
        return new Date(a.due_date || a.created_at).getTime() - new Date(b.due_date || b.created_at).getTime();
      })
      .slice(0, 8);
  }, [cases]);

  const filteredPoliceCases = useMemo(() => {
    const q = policeSearch.trim().toLowerCase();
    return cases
      .filter((c) => {
        if (policeTab === 'IN_PROGRESS') {
          return ['SUBMITTED', 'RECEIVED', 'ASSIGNED', 'IN_PROGRESS', 'DOCTOR_DONE'].includes(c.status);
        }
        if (policeTab === 'NEEDS_INFO') return c.status === 'NEEDS_INFO';
        if (policeTab === 'READY_FOR_PICKUP') return c.status === 'READY_FOR_PICKUP';
        if (policeTab === 'OVERDUE') return isCaseOverdue(c);
        return true;
      })
      .filter((c) => {
        if (!q) return true;
        return (
          c.tracking_code.toLowerCase().includes(q) ||
          (c.police_doc_no || '').toLowerCase().includes(q) ||
          c.patient_name.toLowerCase().includes(q) ||
          c.case_type.toLowerCase().includes(q) ||
          (c.assigned_doctor_name || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        // Ready for pickup & needs info & overdue first, delivered last
        const da = a.status === 'DELIVERED' ? 1 : 0;
        const db = b.status === 'DELIVERED' ? 1 : 0;
        if (da !== db) return da - db;
        return new Date(b.updated_at || b.created_at).getTime() - new Date(a.updated_at || a.created_at).getTime();
      });
  }, [cases, policeTab, policeSearch]);

  if (!user) return null;

  const isNurse = user.role === 'NURSE' || user.role === 'ADMIN';
  const isDoctor = user.role === 'DOCTOR';
  const isPolice = user.role === 'POLICE';
  const canCreateCase = hasPermission('case.create');
  const canExpediteCase = hasPermission('case.expedite');
  const canWriteOpinion = hasPermission('case.write_opinion');

  const submittedCount = getCount(stats, cases, 'SUBMITTED');
  const waitingDoctorCount =
    getCount(stats, cases, 'RECEIVED') +
    getCount(stats, cases, 'ASSIGNED') +
    getCount(stats, cases, 'IN_PROGRESS');
  const doctorDoneCount = getCount(stats, cases, 'DOCTOR_DONE');
  const readyCount = getCount(stats, cases, 'READY_FOR_PICKUP');
  const needsInfoCount = getCount(stats, cases, 'NEEDS_INFO');
  const deliveredCount = getCount(stats, cases, 'DELIVERED');
  const overdueCount = typeof stats.overdue === 'number' ? stats.overdue : overdueCases.length;

  // =========================================================================
  // DEDICATED POLICE DASHBOARD & EXPEDITE VIEW
  // =========================================================================
  if (isPolice) {
    const policeInProgressCount = cases.filter((c) =>
      ['SUBMITTED', 'RECEIVED', 'ASSIGNED', 'IN_PROGRESS', 'DOCTOR_DONE'].includes(c.status)
    ).length;
    const policeStation = user.department_or_station || user.station || user.department || 'สถานีตำรวจ';

    return (
      <div className="space-y-6">
        {/* Branded Police Header */}
        <div className="relative overflow-hidden rounded-2xl border border-teal-200/80 bg-gradient-to-r from-teal-800 via-teal-700 to-emerald-700 p-5 text-white shadow-soft sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white p-1.5 shadow-md ring-2 ring-white/30">
                <img
                  src="/logo-cho-airong.png"
                  alt="ตราโรงพยาบาลเจาะไอร้อง"
                  className="h-full w-full object-contain"
                />
              </div>
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-teal-50 backdrop-blur">
                  โรงพยาบาลเจาะไอร้อง • {policeStation}
                </div>
                <h1 className="mt-1 font-display text-xl font-bold sm:text-2xl">
                  แดชบอร์ดตำรวจ &amp; เร่งรัดใบคดี
                </h1>
                <p className="mt-0.5 text-xs text-teal-100">
                  {user.full_name} • ติดตามสถานะ 7 ขั้นตอนแบบเรียลไทม์ และส่งคำขอเร่งรัดถึงพยาบาล/แพทย์เวรได้ทันที
                </p>
              </div>
            </div>

            {canCreateCase && (
              <Link
                to="/cases/new"
                className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-teal-800 shadow-sm transition hover:bg-teal-50"
              >
                <FilePlus2 className="h-4 w-4" />
                ส่งใบคดีใหม่
              </Link>
            )}
          </div>
        </div>

        {/* 5 KPI Summary Cards */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <KpiCard
            label="คดีทั้งหมด"
            value={cases.length}
            icon={Inbox}
            tone="teal"
            active={policeTab === 'ALL'}
            onClick={() => setPoliceTab('ALL')}
          />
          <KpiCard
            label="กำลังดำเนินการ"
            value={policeInProgressCount}
            icon={Clock}
            tone="blue"
            active={policeTab === 'IN_PROGRESS'}
            onClick={() => setPoliceTab('IN_PROGRESS')}
          />
          <KpiCard
            label="รอเอกสารเพิ่ม"
            value={needsInfoCount}
            icon={AlertTriangle}
            tone="rose"
            active={policeTab === 'NEEDS_INFO'}
            onClick={() => setPoliceTab('NEEDS_INFO')}
          />
          <KpiCard
            label="พร้อมรับเอกสาร"
            value={readyCount}
            icon={CheckCircle2}
            tone="emerald"
            highlighted={readyCount > 0}
            active={policeTab === 'READY_FOR_PICKUP'}
            onClick={() => setPoliceTab('READY_FOR_PICKUP')}
          />
          <KpiCard
            label="ส่งมอบแล้ว"
            value={deliveredCount}
            icon={PackageCheck}
            tone="indigo"
            onClick={() => navigate('/cases?status=DELIVERED')}
          />
        </div>

        {/* Filter Tabs + Search Box */}
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-soft md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {POLICE_TABS.map((tab) => {
              const active = policeTab === tab.value;
              const badgeCount =
                tab.value === 'ALL'
                  ? cases.length
                  : tab.value === 'IN_PROGRESS'
                    ? policeInProgressCount
                    : tab.value === 'NEEDS_INFO'
                      ? needsInfoCount
                      : tab.value === 'READY_FOR_PICKUP'
                        ? readyCount
                        : overdueCases.length;
              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => setPoliceTab(tab.value)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                    active
                      ? tab.value === 'OVERDUE'
                        ? 'bg-rose-600 text-white shadow-sm'
                        : 'bg-teal-700 text-white shadow-sm'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      active ? 'bg-white/20 text-white' : 'bg-white text-slate-700'
                    }`}
                  >
                    {badgeCount}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={policeSearch}
              onChange={(e) => setPoliceSearch(e.target.value)}
              placeholder="ค้นหารหัสติดตาม, เลขหนังสือ, ผู้ป่วย..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2 pl-10 pr-3.5 text-sm outline-none transition focus:border-teal-600 focus:bg-white focus:ring-2 focus:ring-teal-500/20"
            />
          </div>
        </div>

        {/* Rich Police Case Cards */}
        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-400">
            กำลังโหลดรายการใบคดี...
          </div>
        ) : filteredPoliceCases.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
            <p className="text-sm font-medium text-slate-500">ไม่พบใบคดีในหมวดหมู่นี้</p>
            {canCreateCase && (
              <Link
                to="/cases/new"
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <FilePlus2 className="h-4 w-4" />
                ส่งใบคดีใหม่
              </Link>
            )}
          </div>
        ) : (
          <div className="grid gap-4">
            {filteredPoliceCases.map((c) => {
              const sla = getSlaLabel(c.due_date, c.status);
              const stepIdx = STATUS_META[c.status]?.stepIndex ?? 0;
              const expediteCount = c.expedite_count ?? 0;
              const canExpedite = canExpediteCase && c.status !== 'DELIVERED';

              return (
                <div
                  key={c.id}
                  className={`overflow-hidden rounded-2xl border bg-white p-5 shadow-soft transition hover:shadow-md ${
                    c.status === 'READY_FOR_PICKUP'
                      ? 'border-emerald-300 ring-1 ring-emerald-200/70'
                      : c.status === 'NEEDS_INFO'
                        ? 'border-rose-300 ring-1 ring-rose-200/70'
                        : expediteCount > 0 && c.status !== 'DELIVERED'
                          ? 'border-rose-200'
                          : 'border-slate-200/90'
                  }`}
                >
                  {/* Top Row: Codes & Badges */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/cases/${c.id}`}
                          className="font-mono text-base font-bold text-teal-800 hover:underline"
                        >
                          {c.tracking_code}
                        </Link>
                        {c.police_doc_no && (
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                            {c.police_doc_no}
                          </span>
                        )}
                        <StatusBadge status={c.status} short />
                        <PriorityBadge priority={c.priority} />
                        {expediteCount > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-800">
                            <Siren className="h-3.5 w-3.5 text-rose-600" />
                            เร่งรัดแล้ว {expediteCount} ครั้ง
                          </span>
                        )}
                      </div>

                      <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span className="text-base font-bold text-slate-900">{c.patient_name}</span>
                        <span className="text-xs font-medium text-slate-500">{c.case_type}</span>
                      </div>
                    </div>

                    {/* SLA Pill */}
                    <div className="flex flex-col items-end text-right text-xs">
                      <span
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold ${
                          sla.overdue
                            ? 'bg-rose-600 text-white'
                            : sla.urgent
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        <CalendarClock className="h-3.5 w-3.5" />
                        {sla.text}
                      </span>
                      {c.due_date && (
                        <span className="mt-1 text-[11px] text-slate-400">
                          กำหนด: {formatThaiDateTime(c.due_date)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 7-Step Mini Progress Bar */}
                  <div className="mt-4 rounded-xl bg-slate-50/80 px-2.5 py-3 sm:px-3.5">
                    <div className="mb-2 flex items-center justify-between text-[11px] font-semibold">
                      <span className="text-slate-600">
                        ขั้นตอนปัจจุบัน:{' '}
                        <span className="text-teal-800">{STATUS_META[c.status]?.label}</span>
                      </span>
                      <span className="text-slate-500">
                        {Math.min(stepIdx + 1, 7)} / 7
                      </span>
                    </div>
                    <div className="grid w-full grid-cols-7 gap-1 sm:gap-1.5">
                      {PROGRESS_STEPS.map((st, idx) => {
                        const done = idx < stepIdx || c.status === 'DELIVERED';
                        const active = idx === stepIdx && c.status !== 'DELIVERED';
                        const isNeedsInfoBranch = c.status === 'NEEDS_INFO' && idx === 1;
                        return (
                          <div key={st} className="flex min-w-0 flex-col items-center text-center">
                            <div
                              className={`h-2 w-full rounded-full transition-all ${
                                isNeedsInfoBranch
                                  ? 'bg-rose-500'
                                  : done
                                    ? 'bg-teal-600'
                                    : active
                                      ? 'bg-teal-500 ring-2 ring-teal-200'
                                      : 'bg-slate-200'
                              }`}
                            />
                            <span
                              className={`mt-1 break-words text-[8.5px] leading-tight sm:text-[10px] ${
                                isNeedsInfoBranch
                                  ? 'font-bold text-rose-700'
                                  : active
                                    ? 'font-bold text-teal-800'
                                    : done
                                      ? 'text-slate-600'
                                      : 'text-slate-400'
                              }`}
                            >
                              {STATUS_META[st].shortLabel}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Bottom Row: Doctor Info + Action Buttons */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3.5">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <Stethoscope className="h-3.5 w-3.5 text-teal-600" />
                        แพทย์เวร:{' '}
                        <strong className="text-slate-800">
                          {c.assigned_doctor_name || 'รอมอบหมายแพทย์'}
                        </strong>
                      </span>
                      {c.last_expedited_at && (
                        <span className="text-[11px] font-medium text-rose-600">
                          เร่งรัดล่าสุด: {formatThaiDateTime(c.last_expedited_at)}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canExpedite && (
                        <button
                          type="button"
                          onClick={() => setExpediteTarget(c)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-rose-700"
                        >
                          <Siren className="h-3.5 w-3.5" />
                          เร่งรัดใบคดี
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setQrTarget(c)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        QR
                      </button>
                      <Link
                        to={`/cases/${c.id}`}
                        className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 transition hover:bg-teal-100"
                      >
                        ดูรายละเอียด
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Modals */}
        {expediteTarget && (
          <ExpediteCaseModal
            caseItem={expediteTarget}
            onClose={() => setExpediteTarget(null)}
            onSuccess={() => load()}
          />
        )}
        {qrTarget && <QrReceiptModal caseItem={qrTarget} onClose={() => setQrTarget(null)} />}
      </div>
    );
  }

  // =========================================================================
  // NURSE / ADMIN / DOCTOR DASHBOARD VIEW
  // =========================================================================
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            สวัสดี, {user.full_name}
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            {isNurse && 'ภาพรวมใบคดีทั้งหมด คิวงานเร่งด่วน และสถานะ SLA ประจำวัน • โรงพยาบาลเจาะไอร้อง'}
            {isDoctor && 'คิวใบคดีที่ได้รับมอบหมาย เรียงตามความเร่งด่วนและกำหนดส่ง (SLA)'}
          </p>
        </div>

        {canCreateCase && (
          <Link
            to="/cases/new"
            className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800"
          >
            <FilePlus2 className="h-4 w-4" />
            รับใบคดีใหม่
          </Link>
        )}
      </div>

      {/* NURSE / ADMIN KPI Cards */}
      {isNurse && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <KpiCard
            label="รอลงรับ"
            value={submittedCount}
            icon={Inbox}
            tone="amber"
            onClick={() => navigate('/cases?status=SUBMITTED')}
          />
          <KpiCard
            label="รอแพทย์เวร"
            value={waitingDoctorCount}
            icon={Stethoscope}
            tone="blue"
            onClick={() => navigate('/cases?status=ASSIGNED')}
          />
          <KpiCard
            label="แพทย์เสร็จรอตรวจ"
            value={doctorDoneCount}
            icon={FileCheck2}
            tone="indigo"
            onClick={() => navigate('/cases?status=DOCTOR_DONE')}
          />
          <KpiCard
            label="พร้อมรับเอกสาร"
            value={readyCount}
            icon={CheckCircle2}
            tone="emerald"
            onClick={() => navigate('/cases?status=READY_FOR_PICKUP')}
          />
          <KpiCard
            label="เกินกำหนด SLA"
            value={overdueCount}
            icon={AlertTriangle}
            tone="rose"
            onClick={() => navigate('/cases')}
          />
        </div>
      )}

      {/* DOCTOR KPI Cards */}
      {isDoctor && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <KpiCard
            label="มอบหมายใหม่ (รอเริ่ม)"
            value={cases.filter((c) => c.status === 'ASSIGNED').length}
            icon={Inbox}
            tone="blue"
          />
          <KpiCard
            label="กำลังดำเนินการ"
            value={cases.filter((c) => c.status === 'IN_PROGRESS').length}
            icon={Stethoscope}
            tone="indigo"
          />
          <KpiCard
            label="เสร็จแล้ว / รอตรวจ"
            value={cases.filter((c) => ['DOCTOR_DONE', 'READY_FOR_PICKUP', 'DELIVERED'].includes(c.status)).length}
            icon={CheckCircle2}
            tone="emerald"
          />
          <KpiCard
            label="เกินกำหนด SLA"
            value={overdueCases.length}
            icon={AlertTriangle}
            tone="rose"
          />
        </div>
      )}

      {/* Priority Queue */}
      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-soft">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              {isDoctor ? 'คิวใบคดีของฉัน (เรียงตามความเร่งด่วน / SLA)' : 'คิวงานเร่งด่วนและกำลังดำเนินการ'}
            </h2>
            <p className="text-xs text-slate-500">อัปเดตอัตโนมัติเมื่อมีการเปลี่ยนสถานะหรือมีการเร่งรัดใบคดี</p>
          </div>
          <Link
            to="/cases"
            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800"
          >
            ดูทะเบียนทั้งหมด <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-slate-400">กำลังโหลดข้อมูล...</div>
        ) : urgentQueue.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            ไม่มีใบคดีค้างดำเนินการในขณะนี้
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {urgentQueue.map((c) => {
              const sla = getSlaLabel(c.due_date, c.status);
              const expediteCount = c.expedite_count ?? 0;
              return (
                <div
                  key={c.id}
                  className={`flex flex-col justify-between gap-3 px-5 py-4 transition sm:flex-row sm:items-center ${
                    expediteCount > 0 ? 'bg-rose-50/40 hover:bg-rose-50/70' : 'hover:bg-slate-50/70'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/cases/${c.id}`}
                        className="font-mono text-sm font-bold text-teal-800 hover:underline"
                      >
                        {c.tracking_code}
                      </Link>
                      <PriorityBadge priority={c.priority} />
                      <StatusBadge status={c.status} short />
                      {expediteCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-sm">
                          <Siren className="h-3 w-3" />
                          เร่งรัดแล้ว {expediteCount} ครั้ง
                        </span>
                      )}
                      {sla.overdue && (
                        <span className="rounded-md bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white">
                          {sla.text}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 text-sm font-medium text-slate-900">
                      {c.patient_name}{' '}
                      {c.patient_hn && (
                        <span className="text-xs font-normal text-slate-500">(HN: {c.patient_hn})</span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      <span>{c.case_type}</span>
                      <span>• {c.police_station}</span>
                      {c.assigned_doctor_name && <span>• แพทย์: {c.assigned_doctor_name}</span>}
                      {c.due_date && (
                        <span className={sla.urgent ? 'font-semibold text-rose-600' : ''}>
                          • SLA: {formatThaiDateTime(c.due_date)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {canWriteOpinion && c.status === 'ASSIGNED' && (
                      <button
                        type="button"
                        disabled={startingId === c.id}
                        onClick={() => handleQuickStart(c)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-60"
                      >
                        <PlayCircle className="h-3.5 w-3.5" />
                        {startingId === c.id ? 'กำลังเริ่ม...' : 'เริ่มเขียนใบคดี'}
                      </button>
                    )}
                    <Link
                      to={`/cases/${c.id}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
                    >
                      เปิดดู
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  icon: Icon,
  tone,
  highlighted = false,
  active = false,
  onClick,
}: {
  label: string;
  value: number;
  icon: React.ComponentType<{ className?: string }>;
  tone: 'amber' | 'blue' | 'indigo' | 'emerald' | 'rose' | 'teal';
  highlighted?: boolean;
  active?: boolean;
  onClick?: () => void;
}) {
  const toneStyles: Record<typeof tone, string> = {
    amber: 'bg-amber-50 text-amber-700 border-amber-200/70',
    blue: 'bg-blue-50 text-blue-700 border-blue-200/70',
    indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200/70',
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200/70',
    rose: 'bg-rose-50 text-rose-700 border-rose-200/70',
    teal: 'bg-teal-50 text-teal-700 border-teal-200/70',
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-col items-start rounded-2xl border p-4 text-left shadow-soft transition ${
        highlighted
          ? 'border-emerald-400 bg-emerald-50/70 ring-2 ring-emerald-200/80'
          : active
            ? 'border-teal-500 bg-teal-50/40 ring-2 ring-teal-500/20'
            : 'border-slate-200/80 bg-white'
      } ${onClick ? 'cursor-pointer hover:border-teal-300 hover:shadow-md' : 'cursor-default'}`}
    >
      <div className={`flex h-9 w-9 items-center justify-center rounded-xl border ${toneStyles[tone]}`}>
        <Icon className="h-4 w-4" />
      </div>
      <div className="mt-3 font-display text-2xl font-bold text-slate-900">{value}</div>
      <div className="mt-0.5 text-xs font-medium text-slate-600">{label}</div>
    </button>
  );
}
