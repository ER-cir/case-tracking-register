export type UserRole = 'POLICE' | 'NURSE' | 'DOCTOR' | 'ADMIN';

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

export interface User {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
  department?: string | null;
  station?: string | null;
  department_or_station?: string | null;
  phone?: string | null;
  is_on_duty?: number | boolean;
  active_case_count?: number;
  created_at?: string;
  permissions?: string[];
  custom_permissions?: Record<string, boolean> | null;
}

export interface PermissionDefinition {
  key: string;
  label: string;
  description: string;
  category: string;
  default_roles?: UserRole[];
}

export type RolePermissionsMap = Record<UserRole, Record<string, boolean>>;

export interface PermissionsResponse {
  definitions: PermissionDefinition[];
  role_permissions: RolePermissionsMap;
  my_permissions: string[];
}

export interface DemoAccount {
  id?: number;
  username: string;
  full_name: string;
  role: UserRole;
  department?: string | null;
  station?: string | null;
  is_on_duty?: number | boolean;
  password?: string;
}

export interface CaseItem {
  id: number;
  tracking_code: string;
  police_doc_no?: string | null;
  police_station: string;
  officer_name: string;
  officer_phone?: string | null;
  patient_name: string;
  patient_hn?: string | null;
  patient_cid?: string | null;
  case_type: string;
  incident_date?: string | null;
  priority: CasePriority;
  status: CaseStatus;
  description?: string | null;
  notes?: string | null;
  assigned_doctor_id?: number | null;
  assigned_doctor_name?: string | null;
  created_by_id?: number | null;
  created_by_name?: string | null;
  due_date?: string | null;
  doctor_summary?: string | null;
  pickup_receiver_name?: string | null;
  created_at: string;
  updated_at: string;
  completed_at?: string | null;
  delivered_at?: string | null;
  is_overdue?: boolean;
  expedite_count?: number;
  last_expedited_at?: string | null;
}

export interface CaseStats {
  total?: number;
  submitted?: number;
  received?: number;
  assigned?: number;
  in_progress?: number;
  needs_info?: number;
  doctor_done?: number;
  ready_for_pickup?: number;
  delivered?: number;
  overdue?: number;
  by_status?: Partial<Record<CaseStatus, number>>;
  [key: string]: unknown;
}

export interface TimelineEntry {
  id: number;
  case_id?: number;
  from_status?: CaseStatus | null;
  to_status: CaseStatus;
  action_by_id?: number | null;
  action_by_name?: string | null;
  actor_name?: string | null;
  action_by_role?: UserRole | null;
  actor_role?: UserRole | null;
  comment?: string | null;
  created_at: string;
}

export interface CaseAttachment {
  id: number;
  case_id: number;
  file_name?: string;
  original_name?: string;
  filename?: string;
  file_path?: string;
  url?: string;
  mime_type?: string | null;
  file_size?: number | null;
  uploaded_by_name?: string | null;
  created_at: string;
}

export interface PublicTrackData {
  tracking_code: string;
  status: CaseStatus;
  priority?: CasePriority;
  case_type?: string;
  police_station?: string;
  police_doc_no?: string | null;
  patient_initials: string;
  assigned_doctor_name?: string | null;
  due_date?: string | null;
  progress?: number;
  created_at: string;
  updated_at?: string;
  timeline: TimelineEntry[];
}

export interface NotificationItem {
  id: number;
  user_id?: number;
  case_id?: number | null;
  tracking_code?: string | null;
  title: string;
  message: string;
  type?: string;
  is_read: number | boolean;
  created_at: string;
}

export interface AppSettings {
  sla_urgent_hours: number;
  sla_high_hours: number;
  sla_normal_hours: number;
  webhook_url?: string;
  line_target_id?: string;
  line_channel_access_token?: string;
  [key: string]: string | number | undefined;
}

export interface AuditLogEntry {
  id: number;
  user_id: number | null;
  username: string;
  action: string;
  target_type: string;
  target_id: string;
  details: string;
  ip_address?: string;
  created_at: string;
}

export interface AuditLogsResponse {
  logs: AuditLogEntry[];
  total: number;
  limit: number;
  offset: number;
  actions: string[];
}
