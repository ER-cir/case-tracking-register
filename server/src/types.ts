export type UserRole = 'POLICE' | 'NURSE' | 'DOCTOR' | 'ADMIN';

export type PermissionKey =
  | 'case.view_all'
  | 'case.create'
  | 'case.receive'
  | 'case.assign_doctor'
  | 'case.write_opinion'
  | 'case.request_info'
  | 'case.ready_deliver'
  | 'case.expedite'
  | 'duty.manage'
  | 'users.manage'
  | 'settings.manage'
  | 'audit.view';

export interface PermissionDefinition {
  key: PermissionKey;
  label: string;
  description: string;
  category: string;
  defaultRoles: UserRole[];
}

export type CaseStatus =
  | 'SUBMITTED'
  | 'RECEIVED'
  | 'ASSIGNED'
  | 'IN_PROGRESS'
  | 'NEEDS_INFO'
  | 'DOCTOR_DONE'
  | 'READY_FOR_PICKUP'
  | 'DELIVERED';

export type CasePriority = 'URGENT' | 'HIGH' | 'NORMAL';

export const CASE_STATUSES: readonly CaseStatus[] = [
  'SUBMITTED',
  'RECEIVED',
  'ASSIGNED',
  'IN_PROGRESS',
  'NEEDS_INFO',
  'DOCTOR_DONE',
  'READY_FOR_PICKUP',
  'DELIVERED',
] as const;

export const CASE_PRIORITIES: readonly CasePriority[] = [
  'URGENT',
  'HIGH',
  'NORMAL',
] as const;

export const STATUS_LABELS_TH: Record<CaseStatus, string> = {
  SUBMITTED: 'ตำรวจส่งคำขอ',
  RECEIVED: 'พยาบาลลงรับแล้ว',
  ASSIGNED: 'มอบหมายแพทย์เวร',
  IN_PROGRESS: 'แพทย์กำลังดำเนินการ',
  NEEDS_INFO: 'รอข้อมูลเพิ่มเติม',
  DOCTOR_DONE: 'แพทย์เขียนใบคดีเสร็จสิ้น',
  READY_FOR_PICKUP: 'พร้อมรับเอกสาร',
  DELIVERED: 'ส่งมอบเอกสารแล้ว',
};

export interface UserRecord {
  id: number;
  username: string;
  password_hash: string;
  full_name: string;
  role: UserRole;
  department: string;
  phone: string;
  is_on_duty: number;
  custom_permissions_json?: string | null;
  created_at: string;
}

export interface SafeUser {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
  department: string;
  phone: string;
  is_on_duty: boolean;
  custom_permissions: Record<string, boolean> | null;
  permissions?: PermissionKey[];
  created_at: string;
}

export interface UserWithCaseCount extends SafeUser {
  department_or_station: string;
  active_case_count: number;
}

export interface DoctorWithWorkload extends SafeUser {
  active_case_count: number;
}

export interface CaseRecord {
  id: number;
  tracking_code: string;
  police_doc_no: string;
  police_station: string;
  officer_name: string;
  officer_phone: string;
  patient_name: string;
  patient_hn: string;
  patient_cid: string;
  case_type: string;
  incident_date: string;
  description: string;
  priority: CasePriority;
  status: CaseStatus;
  created_by: number;
  received_by: number | null;
  assigned_doctor_id: number | null;
  due_date: string | null;
  doctor_summary: string;
  pickup_receiver_name: string;
  delivered_at: string | null;
  sla_near_notified: number;
  sla_overdue_notified: number;
  expedite_count: number;
  last_expedited_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CaseWithMeta extends CaseRecord {
  created_by_name: string | null;
  received_by_name: string | null;
  assigned_doctor_name: string | null;
  assigned_doctor_department: string | null;
  is_overdue: boolean;
  attachment_count?: number;
}

export interface TimelineRecord {
  id: number;
  case_id: number;
  from_status: CaseStatus | null;
  to_status: CaseStatus;
  actor_id: number;
  actor_name: string;
  actor_role: UserRole;
  comment: string;
  created_at: string;
}

export interface AttachmentRecord {
  id: number;
  case_id: number;
  filename: string;
  original_name: string;
  mime_type: string;
  size: number;
  url: string;
  uploaded_by: number;
  uploaded_by_name: string;
  created_at: string;
}

export interface NotificationRecord {
  id: number;
  user_id: number;
  case_id: number | null;
  title: string;
  message: string;
  type: string;
  is_read: number;
  created_at: string;
}

export interface AppSettings {
  sla_urgent_hours: number;
  sla_high_hours: number;
  sla_normal_hours: number;
  webhook_url: string;
  line_target_id: string;
  line_channel_access_token: string;
}

export function parseCustomPermissionsJson(
  raw: string | null | undefined
): Record<string, boolean> | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const out: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'boolean') {
        out[k] = v;
      }
    }
    return Object.keys(out).length > 0 ? out : null;
  } catch {
    return null;
  }
}

export function toSafeUser(u: UserRecord, permissions?: PermissionKey[]): SafeUser {
  const safe: SafeUser = {
    id: u.id,
    username: u.username,
    full_name: u.full_name,
    role: u.role,
    department: u.department,
    phone: u.phone || '',
    is_on_duty: Boolean(u.is_on_duty),
    custom_permissions: parseCustomPermissionsJson(u.custom_permissions_json),
    created_at: u.created_at,
  };
  if (permissions !== undefined) {
    safe.permissions = permissions;
  }
  return safe;
}
