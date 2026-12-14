import {
  AlertCircle,
  ArrowLeft,
  FilePlus2,
  Paperclip,
  Stethoscope,
  Upload,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { QrReceiptModal } from '../components/QrReceiptModal';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import type { CaseItem, CasePriority, User } from '../types';
import { formatFileSize, prepareUploadFile } from '../utils/fileUpload';
import { CASE_TYPE_OPTIONS } from '../utils/status';

export function CreateCasePage() {
  const { user } = useAuth();
  const { pushLocalToast } = useNotifications();
  const navigate = useNavigate();

  const isPolice = user?.role === 'POLICE';
  const isNurseOrAdmin = user?.role === 'NURSE' || user?.role === 'ADMIN';

  const [policeDocNo, setPoliceDocNo] = useState('');
  const [policeStation, setPoliceStation] = useState(
    isPolice ? user?.station || user?.department || '' : ''
  );
  const [officerName, setOfficerName] = useState(isPolice ? user?.full_name || '' : '');
  const [officerPhone, setOfficerPhone] = useState(isPolice ? user?.phone || '' : '');
  const [patientName, setPatientName] = useState('');
  const [patientHn, setPatientHn] = useState('');
  const [patientCid, setPatientCid] = useState('');
  const [caseType, setCaseType] = useState(CASE_TYPE_OPTIONS[0]);
  const [incidentDate, setIncidentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [priority, setPriority] = useState<CasePriority>('NORMAL');
  const [description, setDescription] = useState('');
  const [assignedDoctorId, setAssignedDoctorId] = useState<string>('');
  const [attachment, setAttachment] = useState<File | null>(null);
  const [attachmentNote, setAttachmentNote] = useState<string | null>(null);

  const handleSelectAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    e.target.value = '';
    if (!rawFile) return;
    setError(null);
    setAttachmentNote(null);
    try {
      const { file: readyFile, wasCompressed, originalSize } = await prepareUploadFile(rawFile);
      setAttachment(readyFile);
      if (wasCompressed) {
        setAttachmentNote(
          `ย่อขนาดรูปอัตโนมัติ ${formatFileSize(originalSize)} → ${formatFileSize(readyFile.size)}`
        );
      } else {
        setAttachmentNote(formatFileSize(readyFile.size));
      }
    } catch (err) {
      setAttachment(null);
      setError(err instanceof Error ? err.message : 'ไม่สามารถใช้ไฟล์นี้ได้');
    }
  };

  const [doctors, setDoctors] = useState<User[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdCase, setCreatedCase] = useState<CaseItem | null>(null);

  useEffect(() => {
    if (isNurseOrAdmin) {
      api
        .getDoctors()
        .then((res) => setDoctors(res.doctors || []))
        .catch(() => {});
    }
  }, [isNurseOrAdmin]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.createCase({
        police_doc_no: policeDocNo.trim() || undefined,
        police_station: policeStation.trim(),
        officer_name: officerName.trim(),
        officer_phone: officerPhone.trim() || undefined,
        patient_name: patientName.trim(),
        patient_hn: patientHn.trim() || undefined,
        patient_cid: patientCid.trim() || undefined,
        case_type: caseType,
        incident_date: incidentDate || undefined,
        priority,
        description: description.trim() || undefined,
        assigned_doctor_id: assignedDoctorId ? Number(assignedDoctorId) : undefined,
        attachment,
      });
      setCreatedCase(res.case);
      pushLocalToast(
        'บันทึกใบคดีสำเร็จ',
        `ออกรหัสติดตาม ${res.case.tracking_code} เรียบร้อยแล้ว`,
        res.case.id
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถสร้างใบคดีได้');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <Link
            to="/cases"
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-teal-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            กลับไปทะเบียนใบคดี
          </Link>
          <h1 className="mt-1 font-display text-2xl font-bold text-slate-900">
            {isPolice ? 'ส่งใบคดีใหม่เข้าระบบ' : 'รับใบคดีใหม่ (Walk-in / ลงทะเบียน)'}
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            {isPolice
              ? 'กรอกข้อมูลใบคำร้องขอความเห็นแพทย์ ระบบจะออกรหัสติดตามและ QR Code ให้ทันที'
              : 'บันทึกใบคดีที่ตำรวจนำส่ง พร้อมเลือกมอบหมายแพทย์เวรได้ทันที'}
          </p>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-6 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-soft"
      >
        {/* Police Section */}
        <div>
          <h2 className="font-display text-sm font-bold text-teal-800">
            1. ข้อมูลพนักงานสอบสวนและหนังสือนำส่ง
          </h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                เลขที่หนังสือนำส่งตำรวจ <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={policeDocNo}
                onChange={(e) => setPoliceDocNo(e.target.value)}
                placeholder="เช่น ตช 0015.(พญาไท)/124"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                สถานีตำรวจ / หน่วยงาน <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={policeStation}
                onChange={(e) => setPoliceStation(e.target.value)}
                placeholder="เช่น สน.พญาไท"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                ชื่อพนักงานสอบสวน <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={officerName}
                onChange={(e) => setOfficerName(e.target.value)}
                placeholder="เช่น ร.ต.อ. สมชาย รักษาธรรม"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                เบอร์โทรศัพท์ติดต่อกลับ
              </label>
              <input
                type="tel"
                value={officerPhone}
                onChange={(e) => setOfficerPhone(e.target.value)}
                placeholder="08x-xxx-xxxx"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20"
              />
            </div>
          </div>
        </div>

        {/* Patient & Case Section */}
        <div className="border-t border-slate-100 pt-5">
          <h2 className="font-display text-sm font-bold text-teal-800">
            2. ข้อมูลผู้ป่วยและรายละเอียดคดี
          </h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                ชื่อ-นามสกุล ผู้ป่วย / ผู้เสียหาย <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
                placeholder="นาย/นาง/นางสาว ..."
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                หมายเลข HN (ถ้าทราบ)
              </label>
              <input
                type="text"
                value={patientHn}
                onChange={(e) => setPatientHn(e.target.value)}
                placeholder="เช่น HN6900123"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                ประเภทคดี <span className="text-rose-500">*</span>
              </label>
              <select
                value={caseType}
                onChange={(e) => setCaseType(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20"
              >
                {CASE_TYPE_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                วันที่เกิดเหตุ / เข้ารับการรักษา
              </label>
              <input
                type="date"
                value={incidentDate}
                onChange={(e) => setIncidentDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                ระดับความเร่งด่วน (Priority / SLA)
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as CasePriority)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20"
              >
                <option value="NORMAL">ปกติ (Normal)</option>
                <option value="HIGH">ด่วน (High)</option>
                <option value="URGENT">ด่วนที่สุด (Urgent - ควบคุมตัว/ฝากขัง)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                เลขบัตรประชาชน 13 หลัก (ไม่บังคับ)
              </label>
              <input
                type="text"
                value={patientCid}
                onChange={(e) => setPatientCid(e.target.value)}
                placeholder="x-xxxx-xxxxx-xx-x"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20"
              />
            </div>
          </div>

          <div className="mt-4">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              รายละเอียดเพิ่มเติม / ประเด็นที่ขอให้แพทย์ให้ความเห็น
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="เช่น ขอความเห็นเรื่องระยะเวลารักษาตัว บาดแผลเข้าข่ายอันตรายสาหัสหรือไม่..."
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20"
            />
          </div>
        </div>

        {/* Nurse Direct Assignment */}
        {isNurseOrAdmin && (
          <div className="border-t border-slate-100 pt-5">
            <h2 className="flex items-center gap-1.5 font-display text-sm font-bold text-teal-800">
              <Stethoscope className="h-4 w-4" />
              3. มอบหมายแพทย์เวรทันที (ไม่บังคับ)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              หากเลือกแพทย์เวร สถานะจะเป็น “มอบหมายแพทย์เวรแล้ว” และแจ้งเตือนแพทย์ทันที
            </p>
            <select
              value={assignedDoctorId}
              onChange={(e) => setAssignedDoctorId(e.target.value)}
              className="mt-3 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20"
            >
              <option value="">-- ยังไม่มอบหมาย (ลงรับไว้ก่อน) --</option>
              {doctors.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.full_name} ({doc.department || 'แพทย์เวร'}) —{' '}
                  {doc.is_on_duty ? 'เข้าเวรวันนี้' : 'นอกเวร'} • งานค้าง {doc.active_case_count ?? 0} คดี
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Attachment Upload */}
        <div className="border-t border-slate-100 pt-5">
          <h2 className="flex items-center gap-1.5 font-display text-sm font-bold text-teal-800">
            <Paperclip className="h-4 w-4" />
            แนบไฟล์หนังสือนำส่ง / ภาพถ่ายเอกสาร (PDF, JPG, PNG)
          </h2>
          <div className="mt-3">
            {attachment ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50/60 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-medium text-teal-900">{attachment.name}</div>
                  {attachmentNote && (
                    <div className="text-[11px] text-teal-700">{attachmentNote}</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAttachment(null);
                    setAttachmentNote(null);
                  }}
                  className="rounded-lg p-1 text-teal-700 hover:bg-teal-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/50 px-4 py-6 text-center transition hover:border-teal-400 hover:bg-teal-50/30">
                <Upload className="h-6 w-6 text-slate-400" />
                <span className="mt-2 text-xs font-semibold text-slate-700">
                  คลิกเพื่อเลือกไฟล์แนบ (ขนาดไม่เกิน 4 MB)
                </span>
                <span className="mt-0.5 text-[11px] text-slate-400">
                  รองรับ PDF, PNG, JPG • รูปถ่ายจากมือถือจะถูกย่อขนาดอัตโนมัติ
                </span>
                <input
                  type="file"
                  accept=".pdf,image/*"
                  onChange={handleSelectAttachment}
                  className="hidden"
                />
              </label>
            )}
          </div>
        </div>

        {/* Submit */}
        <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
          <Link
            to="/cases"
            className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
          >
            ยกเลิก
          </Link>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-60"
          >
            <FilePlus2 className="h-4 w-4" />
            {submitting ? 'กำลังบันทึก...' : 'บันทึกและออก QR Code ใบรับฝาก'}
          </button>
        </div>
      </form>

      {createdCase && (
        <QrReceiptModal
          caseItem={createdCase}
          onClose={() => {
            const targetId = createdCase.id;
            setCreatedCase(null);
            navigate(`/cases/${targetId}`);
          }}
        />
      )}
    </div>
  );
}
