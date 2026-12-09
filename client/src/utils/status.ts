import type { CaseItem, CasePriority, CaseStatus, UserRole } from '../types';

export interface StatusMeta {
  code: CaseStatus;
  label: string;
  shortLabel: string;
  description: string;
  badgeClass: string;
  dotClass: string;
  stepIndex: number; // 0..6 for the 7-step progress bar (NEEDS_INFO is side branch)
}

export const STATUS_META: Record<CaseStatus, StatusMeta> = {
  SUBMITTED: {
    code: 'SUBMITTED',
    label: 'ส่งใบคดีแล้ว (รอลงรับ)',
    shortLabel: 'ส่งใบคดีแล้ว',
    description: 'ตำรวจส่งคำร้องเข้าระบบ รอพยาบาลนิติเวชตรวจสอบและลงรับ',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
    stepIndex: 0,
  },
  RECEIVED: {
    code: 'RECEIVED',
    label: 'ลงรับแล้ว (รอมอบหมายแพทย์)',
    shortLabel: 'ลงรับแล้ว',
    description: 'พยาบาลลงรับเอกสารเรียบร้อย รอมอบหมายแพทย์เวร',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    dotClass: 'bg-sky-500',
    stepIndex: 1,
  },
  ASSIGNED: {
    code: 'ASSIGNED',
    label: 'มอบหมายแพทย์เวรแล้ว',
    shortLabel: 'มอบหมายแพทย์',
    description: 'ส่งต่อให้แพทย์เวรเจ้าของไข้แล้ว รอแพทย์เริ่มดำเนินการ',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
    dotClass: 'bg-blue-500',
    stepIndex: 2,
  },
  IN_PROGRESS: {
    code: 'IN_PROGRESS',
    label: 'แพทย์กำลังดำเนินการ',
    shortLabel: 'แพทย์กำลังทำ',
    description: 'แพทย์กำลังตรวจเวชระเบียนและจัดทำใบความเห็นแพทย์',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    dotClass: 'bg-indigo-500',
    stepIndex: 3,
  },
  NEEDS_INFO: {
    code: 'NEEDS_INFO',
    label: 'ขอข้อมูลเพิ่มเติม',
    shortLabel: 'ขอข้อมูลเพิ่ม',
    description: 'ต้องการเอกสารหรือข้อมูลเพิ่มเติมจากพนักงานสอบสวน',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    dotClass: 'bg-rose-500',
    stepIndex: 1,
  },
  DOCTOR_DONE: {
    code: 'DOCTOR_DONE',
    label: 'แพทย์เสร็จแล้ว (รอตรวจทาน)',
    shortLabel: 'แพทย์เสร็จแล้ว',
    description: 'แพทย์บันทึกความเห็นเสร็จสิ้น รอพยาบาลตรวจทานและประทับตรา',
    badgeClass: 'bg-violet-50 text-violet-800 border-violet-200',
    dotClass: 'bg-violet-500',
    stepIndex: 4,
  },
  READY_FOR_PICKUP: {
    code: 'READY_FOR_PICKUP',
    label: 'พร้อมรับเอกสาร',
    shortLabel: 'พร้อมรับเอกสาร',
    description: 'ใบความเห็นแพทย์เสร็จสมบูรณ์ พนักงานสอบสวนสามารถมารับได้',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dotClass: 'bg-emerald-500',
    stepIndex: 5,
  },
  DELIVERED: {
    code: 'DELIVERED',
    label: 'ส่งมอบเรียบร้อย',
    shortLabel: 'ส่งมอบแล้ว',
    description: 'ส่งมอบใบความเห็นแพทย์ให้พนักงานสอบสวนเรียบร้อยแล้ว',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    dotClass: 'bg-slate-500',
    stepIndex: 6,
  },
};

export const PROGRESS_STEPS: CaseStatus[] = [
  'SUBMITTED',
  'RECEIVED',
  'ASSIGNED',
  'IN_PROGRESS',
  'DOCTOR_DONE',
  'READY_FOR_PICKUP',
  'DELIVERED',
];

export const PRIORITY_META: Record<
  CasePriority,
  { label: string; badgeClass: string; dotClass: string; order: number }
> = {
  URGENT: {
    label: 'ด่วนที่สุด',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
    dotClass: 'bg-rose-600',
    order: 0,
  },
  HIGH: {
    label: 'ด่วน',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
    order: 1,
  },
  NORMAL: {
    label: 'ปกติ',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    dotClass: 'bg-slate-400',
    order: 2,
  },
};

export const ROLE_META: Record<UserRole, { label: string; badgeClass: string }> = {
  POLICE: {
    label: 'พนักงานสอบสวน (ตำรวจ)',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  NURSE: {
    label: 'พยาบาลนิติเวช / ER',
    badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
  },
  DOCTOR: {
    label: 'แพทย์เวร',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  ADMIN: {
    label: 'ผู้ดูแลระบบ',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

export const CASE_TYPE_OPTIONS = [
  'ทำร้ายร่างกาย',
  'อุบัติเหตุจราจร',
  'ล่วงละเมิดทางเพศ',
  'ตรวจสารเสพติด / แอลกอฮอล์',
  'ชันสูตรพลิกศพ / เสียชีวิตผิดธรรมชาติ',
  'บาดเจ็บจากการทำงาน / อื่นๆ',
];

export function formatThaiDateTime(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat('th-TH', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function formatThaiDate(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat('th-TH', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function isCaseOverdue(c: Pick<CaseItem, 'due_date' | 'status' | 'is_overdue'>): boolean {
  if (c.status === 'DELIVERED' || c.status === 'READY_FOR_PICKUP') return false;
  if (typeof c.is_overdue === 'boolean') return c.is_overdue;
  if (!c.due_date) return false;
  return new Date(c.due_date).getTime() < Date.now();
}

export function getSlaLabel(dueDate?: string | null, status?: CaseStatus): {
  text: string;
  urgent: boolean;
  overdue: boolean;
} {
  if (!dueDate) return { text: 'ไม่กำหนด SLA', urgent: false, overdue: false };
  if (status === 'DELIVERED') return { text: 'เสร็จสิ้นแล้ว', urgent: false, overdue: false };
  const diffMs = new Date(dueDate).getTime() - Date.now();
  const diffHours = Math.round(diffMs / (1000 * 60 * 60));
  if (diffMs < 0) {
    const absHours = Math.abs(diffHours);
    if (absHours < 24) return { text: `เกินกำหนด ${absHours || 1} ชม.`, urgent: true, overdue: true };
    return { text: `เกินกำหนด ${Math.ceil(absHours / 24)} วัน`, urgent: true, overdue: true };
  }
  if (diffHours <= 6) {
    return { text: `เหลือ ${Math.max(1, diffHours)} ชม.`, urgent: true, overdue: false };
  }
  if (diffHours < 48) {
    return { text: `เหลือ ${diffHours} ชม.`, urgent: false, overdue: false };
  }
  return { text: `เหลือ ${Math.ceil(diffHours / 24)} วัน`, urgent: false, overdue: false };
}
