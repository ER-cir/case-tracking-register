import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Download,
  FileCheck2,
  FileText,
  PackageCheck,
  Paperclip,
  PlayCircle,
  QrCode,
  Send,
  Siren,
  Stethoscope,
  Upload,
  UserCheck,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, buildApiUrl, getStoredToken } from '../api/client';
import { CaseTimeline } from '../components/CaseTimeline';
import { ExpediteCaseModal } from '../components/ExpediteCaseModal';
import { QrReceiptModal } from '../components/QrReceiptModal';
import { PriorityBadge, StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import type { CaseAttachment, CaseItem, CaseStatus, TimelineEntry, User } from '../types';
import { prepareUploadFile } from '../utils/fileUpload';
import { formatThaiDate, formatThaiDateTime, getSlaLabel } from '../utils/status';

export function CaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user, hasPermission } = useAuth();
  const { subscribeCaseUpdates, pushLocalToast } = useNotifications();

  const canExpedite = hasPermission('case.expedite');
  const canReceive = hasPermission('case.receive');
  const canAssignDoctor = hasPermission('case.assign_doctor');
  const canWriteOpinion = hasPermission('case.write_opinion');
  const canRequestInfo = hasPermission('case.request_info');
  const canReadyDeliver = hasPermission('case.ready_deliver');

  const [caseItem, setCaseItem] = useState<CaseItem | null>(null);
  const [timeline, setTimeline] = useState<TimelineEntry[]>([]);
  const [attachments, setAttachments] = useState<CaseAttachment[]>([]);
  const [doctors, setDoctors] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showQr, setShowQr] = useState(false);
  const [showExpedite, setShowExpedite] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Action form fields
  const [selectedDoctorId, setSelectedDoctorId] = useState<string>('');
  const [comment, setComment] = useState('');
  const [doctorSummary, setDoctorSummary] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [uploadingFile, setUploadingFile] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const res = await api.getCaseDetail(id);
      setCaseItem(res.case);
      setTimeline(res.timeline || []);
      setAttachments(res.attachments || []);
      if (res.case.assigned_doctor_id) {
        setSelectedDoctorId(String(res.case.assigned_doctor_id));
      }
      if (res.case.doctor_summary) {
        setDoctorSummary(res.case.doctor_summary);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่พบข้อมูลใบคดี');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
    return subscribeCaseUpdates((payload) => {
      const updatedId = payload.caseId ?? payload.case_id;
      if (!updatedId || String(updatedId) === String(id)) {
        load();
      }
    });
  }, [load, id, subscribeCaseUpdates]);

  useEffect(() => {
    if (canAssignDoctor) {
      api
        .getDoctors()
        .then((res) => setDoctors(res.doctors || []))
        .catch(() => {});
    }
  }, [canAssignDoctor]);

  const performTransition = async (
    toStatus: CaseStatus,
    extra?: {
      assigned_doctor_id?: number;
      doctor_summary?: string;
      pickup_receiver_name?: string;
      comment?: string;
    }
  ) => {
    if (!caseItem) return;
    setActionError(null);
    setActionBusy(true);
    try {
      await api.transitionCase(caseItem.id, {
        to_status: toStatus,
        comment: (extra?.comment ?? comment).trim() || undefined,
        assigned_doctor_id: extra?.assigned_doctor_id,
        doctor_summary: extra?.doctor_summary,
        pickup_receiver_name: extra?.pickup_receiver_name,
      });
      setComment('');
      pushLocalToast('อัปเดตสถานะสำเร็จ', `ใบคดี ${caseItem.tracking_code} ถูกเปลี่ยนสถานะแล้ว`, caseItem.id);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'ไม่สามารถเปลี่ยนสถานะได้');
    } finally {
      setActionBusy(false);
    }
  };

  const [openingAttachmentId, setOpeningAttachmentId] = useState<number | null>(null);

  const handleOpenAttachment = async (att: CaseAttachment) => {
    if (!caseItem) return;
    setOpeningAttachmentId(att.id);
    setActionError(null);
    try {
      const token = getStoredToken();
      const res = await fetch(
        buildApiUrl(`/api/cases/${caseItem.id}/attachments/${att.id}`),
        {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        }
      );
      if (!res.ok) {
        let msg = 'ไม่สามารถเปิดไฟล์แนบได้';
        try {
          const body = await res.json();
          if (body?.error) msg = body.error;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'ไม่สามารถเปิดไฟล์แนบได้');
    } finally {
      setOpeningAttachmentId(null);
    }
  };

  const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !caseItem) return;
    setUploadingFile(true);
    setActionError(null);
    try {
      const { file: readyFile } = await prepareUploadFile(file);
      await api.uploadAttachment(caseItem.id, readyFile);
      pushLocalToast('อัปโหลดเอกสารสำเร็จ', readyFile.name, caseItem.id);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'อัปโหลดไฟล์ไม่สำเร็จ');
    } finally {
      setUploadingFile(false);
      e.target.value = '';
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-400">
        กำลังโหลดรายละเอียดใบคดี...
      </div>
    );
  }

  if (error || !caseItem) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-white p-8 text-center">
        <AlertCircle className="mx-auto h-10 w-10 text-rose-500" />
        <p className="mt-2 font-semibold text-slate-900">{error || 'ไม่พบใบคดี'}</p>
        <Link
          to="/cases"
          className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-teal-700 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          กลับไปทะเบียนใบคดี
        </Link>
      </div>
    );
  }

  const sla = getSlaLabel(caseItem.due_date, caseItem.status);
  const isPolice = user?.role === 'POLICE';

  const onDutyDoctors = doctors.filter((d) => Boolean(d.is_on_duty));
  const offDutyDoctors = doctors.filter((d) => !d.is_on_duty);

  const showReceive = canReceive && caseItem.status === 'SUBMITTED';
  const showPoliceResubmit = (isPolice || canReceive) && caseItem.status === 'NEEDS_INFO';
  const showAssignDoctor =
    canAssignDoctor &&
    ['SUBMITTED', 'RECEIVED', 'ASSIGNED', 'NEEDS_INFO'].includes(caseItem.status);
  const showStartOpinion = canWriteOpinion && caseItem.status === 'ASSIGNED';
  const showCompleteOpinion = canWriteOpinion && caseItem.status === 'IN_PROGRESS';
  const showMarkReady = canReadyDeliver && caseItem.status === 'DOCTOR_DONE';
  const showDeliver = canReadyDeliver && caseItem.status === 'READY_FOR_PICKUP';
  const showRequestInfo =
    canRequestInfo &&
    ['SUBMITTED', 'RECEIVED', 'ASSIGNED', 'IN_PROGRESS', 'DOCTOR_DONE'].includes(caseItem.status);
  const hasAnyTransitionAction =
    showReceive ||
    showPoliceResubmit ||
    showAssignDoctor ||
    showStartOpinion ||
    showCompleteOpinion ||
    showMarkReady ||
    showDeliver ||
    showRequestInfo;

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            to="/cases"
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-teal-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            กลับไปทะเบียนใบคดี
          </Link>
          <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-bold text-slate-900">
              {caseItem.tracking_code}
            </h1>
            <StatusBadge status={caseItem.status} />
            <PriorityBadge priority={caseItem.priority} />
            {(caseItem.expedite_count ?? 0) > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-bold text-white shadow-sm">
                <Siren className="h-3.5 w-3.5" />
                เร่งรัดแล้ว {caseItem.expedite_count} ครั้ง
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            รับเรื่องเมื่อ {formatThaiDateTime(caseItem.created_at)}
            {caseItem.police_doc_no ? ` • เลขหนังสือ ${caseItem.police_doc_no}` : ''}
            {caseItem.last_expedited_at
              ? ` • เร่งรัดล่าสุด ${formatThaiDateTime(caseItem.last_expedited_at)}`
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canExpedite && caseItem.status !== 'DELIVERED' && (
            <button
              type="button"
              onClick={() => setShowExpedite(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-rose-700"
            >
              <Siren className="h-4 w-4" />
              เร่งรัดใบคดี
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowQr(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-semibold text-teal-800 transition hover:bg-teal-100"
          >
            <QrCode className="h-4 w-4" />
            แสดง QR ใบรับฝาก / พิมพ์
          </button>
        </div>
      </div>

      {(caseItem.expedite_count ?? 0) > 0 && caseItem.status !== 'DELIVERED' && (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3.5 text-sm text-rose-900 shadow-sm">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-600 text-white">
            <Siren className="h-4 w-4" />
          </div>
          <div>
            <div className="font-bold text-rose-950">
              🚨 ใบคดีนี้ถูกเร่งรัดด่วน ({caseItem.expedite_count} ครั้ง)
            </div>
            <p className="mt-0.5 text-xs text-rose-800">
              กรุณาตรวจสอบรายละเอียดเหตุผลการเร่งรัดในไทม์ไลน์ด้านล่างและเร่งดำเนินการโดยด่วน
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Case Info + Attachments + Timeline */}
        <div className="space-y-6 lg:col-span-7">
          {/* Case Details Card */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-soft">
            <h2 className="font-display text-base font-bold text-slate-900">ข้อมูลใบคดีและผู้ป่วย</h2>
            <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-slate-500">ชื่อผู้ป่วย / ผู้เสียหาย</dt>
                <dd className="mt-0.5 font-semibold text-slate-900">{caseItem.patient_name}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">HN / บัตรประชาชน</dt>
                <dd className="mt-0.5 font-medium text-slate-800">
                  {caseItem.patient_hn || '-'}
                  {caseItem.patient_cid ? ` (${caseItem.patient_cid})` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">ประเภทคดี</dt>
                <dd className="mt-0.5 font-medium text-slate-800">{caseItem.case_type}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">วันที่เกิดเหตุ / เข้ารับการรักษา</dt>
                <dd className="mt-0.5 font-medium text-slate-800">
                  {formatThaiDate(caseItem.incident_date)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">สถานีตำรวจ</dt>
                <dd className="mt-0.5 font-medium text-slate-800">{caseItem.police_station}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">พนักงานสอบสวน</dt>
                <dd className="mt-0.5 font-medium text-slate-800">
                  {caseItem.officer_name}
                  {caseItem.officer_phone ? ` (${caseItem.officer_phone})` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">แพทย์ผู้รับผิดชอบ</dt>
                <dd className="mt-0.5 font-semibold text-teal-800">
                  {caseItem.assigned_doctor_name || 'ยังไม่มอบหมาย'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">กำหนดแล้วเสร็จ (SLA)</dt>
                <dd className="mt-0.5 flex items-center gap-1.5 font-medium text-slate-800">
                  <CalendarClock className="h-4 w-4 text-slate-400" />
                  <span>{formatThaiDateTime(caseItem.due_date)}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                      sla.overdue
                        ? 'bg-rose-100 text-rose-700'
                        : sla.urgent
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {sla.text}
                  </span>
                </dd>
              </div>
            </dl>

            {(caseItem.description || caseItem.notes) && (
              <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
                <div className="text-xs font-semibold text-slate-500">รายละเอียด / ประเด็นคำร้อง</div>
                <p className="mt-1 whitespace-pre-line leading-relaxed">
                  {caseItem.description || caseItem.notes}
                </p>
              </div>
            )}

            {caseItem.doctor_summary && (
              <div className="mt-4 rounded-xl border border-teal-200 bg-teal-50/60 p-4 text-sm text-teal-950">
                <div className="flex items-center gap-1.5 text-xs font-bold text-teal-800">
                  <Stethoscope className="h-4 w-4" />
                  สรุปความเห็นแพทย์
                </div>
                <p className="mt-1.5 whitespace-pre-line leading-relaxed">{caseItem.doctor_summary}</p>
              </div>
            )}

            {caseItem.pickup_receiver_name && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-900">
                <span className="font-semibold">ผู้รับมอบเอกสาร:</span> {caseItem.pickup_receiver_name}
                {caseItem.delivered_at && ` • เมื่อ ${formatThaiDateTime(caseItem.delivered_at)}`}
              </div>
            )}
          </div>

          {/* Attachments Card */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-soft">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
                <Paperclip className="h-4 w-4 text-teal-700" />
                เอกสารแนบ ({attachments.length})
              </h2>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800">
                <Upload className="h-3.5 w-3.5" />
                {uploadingFile ? 'กำลังอัปโหลด...' : 'แนบไฟล์เพิ่ม'}
                <input
                  type="file"
                  accept=".pdf,image/*"
                  disabled={uploadingFile}
                  onChange={handleUploadAttachment}
                  className="hidden"
                />
              </label>
            </div>

            {attachments.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-5 text-center text-xs text-slate-400">
                ยังไม่มีเอกสารแนบ
              </div>
            ) : (
              <div className="mt-4 space-y-2">
                {attachments.map((att) => {
                  const displayName = att.original_name || att.file_name || att.filename || `ไฟล์ #${att.id}`;
                  const isOpening = openingAttachmentId === att.id;
                  return (
                    <button
                      key={att.id}
                      type="button"
                      disabled={isOpening}
                      onClick={() => handleOpenAttachment(att)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-left text-sm transition hover:border-teal-300 hover:bg-teal-50/40 disabled:opacity-60"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <FileText className="h-4 w-4 shrink-0 text-teal-700" />
                        <div className="min-w-0">
                          <div className="truncate font-medium text-slate-900">{displayName}</div>
                          <div className="text-[11px] text-slate-500">
                            {formatThaiDateTime(att.created_at)}
                            {att.uploaded_by_name ? ` • โดย ${att.uploaded_by_name}` : ''}
                          </div>
                        </div>
                      </div>
                      <Download className="h-4 w-4 shrink-0 text-slate-400" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Interactive Timeline */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-soft">
            <h2 className="mb-5 font-display text-base font-bold text-slate-900">
              ไทม์ไลน์การดำเนินการ (Audit Log)
            </h2>
            <CaseTimeline entries={timeline} />
          </div>
        </div>

        {/* Right: Role-based Action Panel */}
        <div className="lg:col-span-5">
          <div className="sticky top-20 space-y-4 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-soft">
            <h2 className="font-display text-base font-bold text-slate-900">
              ดำเนินการกับใบคดี (Action Panel)
            </h2>

            {actionError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{actionError}</span>
              </div>
            )}

            {caseItem.status === 'DELIVERED' ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center">
                <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" />
                <div className="mt-2 font-semibold text-emerald-900">ส่งมอบใบคดีเรียบร้อยแล้ว</div>
                <p className="mt-0.5 text-xs text-emerald-800">
                  ผู้รับมอบ: {caseItem.pickup_receiver_name || '-'}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Shared Comment Input */}
                {hasAnyTransitionAction && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      หมายเหตุ / ข้อความประกอบการเปลี่ยนสถานะ
                    </label>
                    <textarea
                      rows={2}
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="ระบุรายละเอียดเพิ่มเติม (ถ้ามี)..."
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20"
                    />
                  </div>
                )}

                {/* DYNAMIC PERMISSION-BASED ACTIONS */}
                <div className="space-y-4">
                  {showReceive && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => performTransition('RECEIVED')}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-60"
                    >
                      <UserCheck className="h-4 w-4" />
                      ลงรับใบคดี (RECEIVED)
                    </button>
                  )}

                  {showPoliceResubmit && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => performTransition('RECEIVED')}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-60"
                    >
                      <Send className="h-4 w-4" />
                      ส่งข้อมูลเพิ่มเติมกลับไปยังพยาบาล (RECEIVED)
                    </button>
                  )}

                  {showAssignDoctor && (
                    <div className="rounded-xl border border-blue-200/80 bg-blue-50/40 p-4">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-blue-900">
                        <Stethoscope className="h-4 w-4" />
                        มอบหมายแพทย์เวร (ASSIGNED)
                      </div>
                      <select
                        value={selectedDoctorId}
                        onChange={(e) => setSelectedDoctorId(e.target.value)}
                        className="mt-2.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-600"
                      >
                        <option value="">-- เลือกแพทย์เวร --</option>
                        {onDutyDoctors.length > 0 && (
                          <optgroup label="เข้าเวรวันนี้ (On-Duty)">
                            {onDutyDoctors.map((doc) => (
                              <option key={doc.id} value={doc.id}>
                                🟢 {doc.full_name} — งานค้าง {doc.active_case_count ?? 0} คดี
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {offDutyDoctors.length > 0 && (
                          <optgroup label="นอกเวร (Off-Duty)">
                            {offDutyDoctors.map((doc) => (
                              <option key={doc.id} value={doc.id}>
                                ⚪ {doc.full_name} — งานค้าง {doc.active_case_count ?? 0} คดี
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                      <button
                        type="button"
                        disabled={actionBusy || !selectedDoctorId}
                        onClick={() =>
                          performTransition('ASSIGNED', {
                            assigned_doctor_id: Number(selectedDoctorId),
                          })
                        }
                        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
                      >
                        <Send className="h-4 w-4" />
                        มอบหมายแพทย์เวรและแจ้งเตือน
                      </button>
                    </div>
                  )}

                  {showStartOpinion && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => performTransition('IN_PROGRESS')}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
                    >
                      <PlayCircle className="h-4 w-4" />
                      เริ่มดำเนินการเขียนใบคดี (IN_PROGRESS)
                    </button>
                  )}

                  {showCompleteOpinion && (
                    <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4">
                      <label className="block text-xs font-bold text-teal-900">
                        บันทึกความเห็นแพทย์ &amp; ส่งคืนพยาบาล (DOCTOR_DONE)
                      </label>
                      <textarea
                        rows={4}
                        value={doctorSummary}
                        onChange={(e) => setDoctorSummary(e.target.value)}
                        placeholder="สรุปผลการตรวจร่างกาย บาดแผล และระยะเวลารักษาตัว..."
                        className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-teal-600"
                      />
                      <button
                        type="button"
                        disabled={actionBusy || !doctorSummary.trim()}
                        onClick={() =>
                          performTransition('DOCTOR_DONE', {
                            doctor_summary: doctorSummary.trim(),
                          })
                        }
                        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        บันทึกความเห็นแพทย์และส่งคืนพยาบาล
                      </button>
                    </div>
                  )}

                  {showMarkReady && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => performTransition('READY_FOR_PICKUP')}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
                    >
                      <FileCheck2 className="h-4 w-4" />
                      ตรวจทานเสร็จสิ้น • พร้อมรับเอกสาร (READY_FOR_PICKUP)
                    </button>
                  )}

                  {showDeliver && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                        <PackageCheck className="h-4 w-4" />
                        บันทึกการส่งมอบเอกสารให้ตำรวจ (DELIVERED)
                      </div>
                      <input
                        type="text"
                        value={receiverName}
                        onChange={(e) => setReceiverName(e.target.value)}
                        placeholder="ชื่อ-ยศ ผู้มารับเอกสาร (เช่น ร.ต.อ. สมชาย)"
                        className="mt-2.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                      />
                      <button
                        type="button"
                        disabled={actionBusy || !receiverName.trim()}
                        onClick={() =>
                          performTransition('DELIVERED', {
                            pickup_receiver_name: receiverName.trim(),
                          })
                        }
                        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        ยืนยันการส่งมอบเอกสาร
                      </button>
                    </div>
                  )}

                  {showRequestInfo && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => performTransition('NEEDS_INFO')}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-60"
                    >
                      <AlertTriangle className="h-4 w-4" />
                      ขอข้อมูลเพิ่มเติมจากตำรวจ (NEEDS_INFO)
                    </button>
                  )}

                  {!hasAnyTransitionAction && (
                    <div className="rounded-xl bg-slate-50 p-4 text-xs text-slate-600">
                      {caseItem.status === 'READY_FOR_PICKUP' && isPolice
                        ? 'เอกสารพร้อมรับแล้ว สามารถนำรหัสติดตามหรือ QR Code มารับเอกสารได้ที่ห้องนิติเวช/ER โรงพยาบาลเจาะไอร้อง'
                        : 'ใบคดีนี้อยู่ในสถานะที่ไม่มีรายการดำเนินการเพิ่มเติมสำหรับสิทธิ์ของคุณในขณะนี้'}
                    </div>
                  )}

                  {isPolice && canExpedite && (
                    <button
                      type="button"
                      onClick={() => setShowExpedite(true)}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-rose-700"
                    >
                      <Siren className="h-4 w-4" />
                      เร่งรัดใบคดี (แจ้งเตือนพยาบาล &amp; แพทย์เวร)
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {showQr && <QrReceiptModal caseItem={caseItem} onClose={() => setShowQr(false)} />}
      {showExpedite && (
        <ExpediteCaseModal
          caseItem={caseItem}
          onClose={() => setShowExpedite(false)}
          onSuccess={() => load()}
        />
      )}
    </div>
  );
}
