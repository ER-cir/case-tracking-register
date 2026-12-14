import type {
  AppSettings,
  AuditLogsResponse,
  CaseAttachment,
  CaseItem,
  CasePriority,
  CaseStats,
  CaseStatus,
  DemoAccount,
  NotificationItem,
  PermissionsResponse,
  PublicTrackData,
  RolePermissionsMap,
  TimelineEntry,
  User,
  UserRole,
} from '../types';

const TOKEN_KEY = 'ctr_auth_token';

const RAW_API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').trim();
export const API_BASE_URL = RAW_API_BASE_URL.replace(/\/+$/, '');

export function buildApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(buildApiUrl(path), {
    ...options,
    headers,
  });

  let data: Record<string, unknown> | null = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    if (res.status === 413) {
      throw new ApiError(
        'ขนาดไฟล์แนบใหญ่เกินขีดจำกัด 4 MB ของเซิร์ฟเวอร์ กรุณาลดขนาดหรือบีบอัดไฟล์ก่อนอัปโหลด',
        413
      );
    }
    const msg =
      (data && typeof data.error === 'string' && data.error) ||
      (data && typeof data.message === 'string' && data.message) ||
      `เกิดข้อผิดพลาด (${res.status})`;
    throw new ApiError(msg, res.status);
  }

  return (data ?? {}) as T;
}

export interface CreateCasePayload {
  police_doc_no?: string;
  police_station: string;
  officer_name: string;
  officer_phone?: string;
  patient_name: string;
  patient_hn?: string;
  patient_cid?: string;
  case_type: string;
  incident_date?: string;
  priority: CasePriority;
  description?: string;
  assigned_doctor_id?: number | null;
  attachment?: File | null;
}

export interface TransitionPayload {
  to_status: CaseStatus;
  comment?: string;
  assigned_doctor_id?: number | null;
  due_date?: string | null;
  doctor_summary?: string | null;
  pickup_receiver_name?: string | null;
}

export interface CreateUserPayload {
  username: string;
  password: string;
  full_name: string;
  role: UserRole;
  department_or_station: string;
  phone?: string;
  is_on_duty?: boolean;
  custom_permissions?: Record<string, boolean> | null;
}

export interface UpdateUserPayload {
  full_name?: string;
  role?: UserRole;
  department_or_station?: string;
  phone?: string;
  is_on_duty?: boolean;
  password?: string;
  custom_permissions?: Record<string, boolean> | null;
}

export const api = {
  // Auth
  login: (username: string, password: string) =>
    request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  me: () => request<{ user: User }>('/api/auth/me'),

  changePassword: (current_password: string, new_password: string) =>
    request<{ ok: boolean; message: string }>('/api/auth/change-password', {
      method: 'PATCH',
      body: JSON.stringify({ current_password, new_password }),
    }),

  getDemoAccounts: () => request<{ accounts: DemoAccount[] }>('/api/auth/demo-accounts'),

  getDoctors: () => request<{ doctors: User[] }>('/api/auth/doctors'),

  toggleDoctorDuty: (id: number, is_on_duty: boolean) =>
    request<{ doctor: User }>(`/api/auth/doctors/${id}/duty`, {
      method: 'PATCH',
      body: JSON.stringify({ is_on_duty }),
    }),

  // Cases
  getCases: (params?: {
    status?: string;
    priority?: string;
    search?: string;
    doctor_id?: string | number;
    mine?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.priority && params.priority !== 'ALL') qs.set('priority', params.priority);
    if (params?.search?.trim()) qs.set('search', params.search.trim());
    if (params?.doctor_id) qs.set('doctor_id', String(params.doctor_id));
    if (params?.mine) qs.set('mine', '1');
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ cases: CaseItem[]; stats: CaseStats }>(`/api/cases${query}`);
  },

  createCase: (payload: CreateCasePayload) => {
    if (payload.attachment) {
      const form = new FormData();
      Object.entries(payload).forEach(([key, val]) => {
        if (val === undefined || val === null || val === '') return;
        if (key === 'attachment' && val instanceof File) {
          form.append('attachment', val);
        } else {
          form.append(key, String(val));
        }
      });
      return request<{ case: CaseItem }>('/api/cases', {
        method: 'POST',
        body: form,
      });
    }
    const { attachment: _a, ...jsonPayload } = payload;
    return request<{ case: CaseItem }>('/api/cases', {
      method: 'POST',
      body: JSON.stringify(jsonPayload),
    });
  },

  getCaseDetail: (id: number | string) =>
    request<{ case: CaseItem; timeline: TimelineEntry[]; attachments: CaseAttachment[] }>(
      `/api/cases/${id}`
    ),

  transitionCase: (id: number | string, payload: TransitionPayload) =>
    request<{ case: CaseItem; timeline?: TimelineEntry[] }>(`/api/cases/${id}/transition`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  expediteCase: (id: number | string, payload: { reason: string; upgrade_priority?: boolean }) =>
    request<{ case: CaseItem; timeline?: TimelineEntry[] }>(`/api/cases/${id}/expedite`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uploadAttachment: (id: number | string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ attachment: CaseAttachment }>(`/api/cases/${id}/attachments`, {
      method: 'POST',
      body: form,
    });
  },

  // Public Tracking (no auth required)
  trackCase: async (trackingCode: string): Promise<PublicTrackData> => {
    const res = await request<PublicTrackData & { case?: PublicTrackData }>(
      `/api/track/${encodeURIComponent(trackingCode.trim())}`
    );
    if (res.case) {
      return {
        ...res.case,
        timeline: res.timeline || res.case.timeline || [],
      };
    }
    return {
      ...res,
      timeline: res.timeline || [],
    };
  },

  exportCasesCsv: async (params?: {
    status?: string;
    priority?: string;
    search?: string;
    doctor_id?: string | number;
  }): Promise<{ filename: string }> => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.priority && params.priority !== 'ALL') qs.set('priority', params.priority);
    if (params?.search?.trim()) qs.set('search', params.search.trim());
    if (params?.doctor_id) qs.set('doctor_id', String(params.doctor_id));
    const query = qs.toString() ? `?${qs.toString()}` : '';
    const token = getStoredToken();
    const res = await fetch(buildApiUrl(`/api/cases/export${query}`), {
      method: 'GET',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      let msg = `ส่งออกรายงานไม่สำเร็จ (${res.status})`;
      try {
        const errBody = await res.json();
        if (errBody?.error) msg = errBody.error;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match?.[1] || `case-register-${new Date().toISOString().slice(0, 10)}.csv`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return { filename };
  },

  // Notifications
  getNotifications: () =>
    request<{ notifications: NotificationItem[]; unread_count: number }>('/api/notifications'),

  markNotificationRead: (id: number) =>
    request<{ ok?: boolean }>(`/api/notifications/${id}/read`, {
      method: 'PATCH',
    }),

  markAllNotificationsRead: () =>
    request<{ ok?: boolean }>('/api/notifications/read-all', {
      method: 'PATCH',
    }),

  getVapidPublicKey: () => request<{ publicKey: string }>('/api/notifications/vapid-public-key'),

  subscribePush: (subscription: PushSubscriptionJSON) =>
    request<{ ok?: boolean }>('/api/notifications/subscribe', {
      method: 'POST',
      body: JSON.stringify(subscription),
    }),

  sendTestNotification: () =>
    request<{ ok?: boolean; message?: string }>('/api/notifications/test', {
      method: 'POST',
    }),

  // Users (NURSE / ADMIN)
  getUsers: (params?: { role?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.role && params.role !== 'ALL') qs.set('role', params.role);
    if (params?.search?.trim()) qs.set('search', params.search.trim());
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ users: User[] }>(`/api/users${query}`);
  },

  createUser: (payload: CreateUserPayload) =>
    request<{ user: User }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateUser: (id: number | string, payload: UpdateUserPayload) =>
    request<{ user: User }>(`/api/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteUser: (id: number | string) =>
    request<{ ok: boolean }>(`/api/users/${id}`, {
      method: 'DELETE',
    }),

  // Settings
  getSettings: () => request<{ settings: AppSettings }>('/api/settings'),

  updateSettings: (settings: Partial<AppSettings>) =>
    request<{ settings: AppSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  // Permissions
  getPermissions: () => request<PermissionsResponse>('/api/permissions'),

  // Audit Logs (ADMIN only)
  getAuditLogs: (params?: {
    action?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.action && params.action !== 'ALL') qs.set('action', params.action);
    if (params?.search?.trim()) qs.set('search', params.search.trim());
    if (params?.limit !== undefined) qs.set('limit', String(params.limit));
    if (params?.offset !== undefined) qs.set('offset', String(params.offset));
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return request<AuditLogsResponse>(`/api/audit-logs${query}`);
  },

  updateRolePermissions: (role: UserRole, permissions: Record<string, boolean>) =>
    request<{
      role: UserRole;
      permissions: Record<string, boolean>;
      role_permissions: RolePermissionsMap;
    }>(`/api/permissions/roles/${role}`, {
      method: 'PUT',
      body: JSON.stringify({ permissions }),
    }),

  resetPermissions: () =>
    request<{ role_permissions: RolePermissionsMap }>('/api/permissions/reset', {
      method: 'POST',
    }),
};
