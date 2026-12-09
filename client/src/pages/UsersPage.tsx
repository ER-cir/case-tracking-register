import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  KeyRound,
  Lock,
  Phone,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { RoleBadge } from '../components/StatusBadge';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import type { PermissionDefinition, RolePermissionsMap, User, UserRole } from '../types';

type RoleFilter = 'ALL' | 'POLICE' | 'NURSE' | 'DOCTOR';

const ROLE_TABS: Array<{ value: RoleFilter; label: string }> = [
  { value: 'ALL', label: 'ทั้งหมด' },
  { value: 'POLICE', label: 'ตำรวจ' },
  { value: 'NURSE', label: 'จทน./พยาบาล' },
  { value: 'DOCTOR', label: 'แพทย์เวร' },
];

const ROLE_FORM_CONFIG: Record<
  'POLICE' | 'NURSE' | 'DOCTOR',
  {
    tabLabel: string;
    nameLabel: string;
    namePlaceholder: string;
    deptLabel: string;
    deptPlaceholder: string;
    usernamePlaceholder: string;
  }
> = {
  POLICE: {
    tabLabel: 'ตำรวจ (พนักงานสอบสวน)',
    nameLabel: 'ยศ-ชื่อ-สกุล',
    namePlaceholder: 'เช่น ร.ต.อ. สมชาย รักษาธรรม',
    deptLabel: 'สน./สภ.',
    deptPlaceholder: 'เช่น สภ.เจาะไอร้อง',
    usernamePlaceholder: 'เช่น police2',
  },
  NURSE: {
    tabLabel: 'จทน./พยาบาล',
    nameLabel: 'ชื่อ-สกุล',
    namePlaceholder: 'เช่น พว. วิภาดา ใจดี',
    deptLabel: 'แผนก/ห้องตรวจ',
    deptPlaceholder: 'เช่น แผนกนิติเวช / ห้องฉุกเฉิน ER',
    usernamePlaceholder: 'เช่น nurse2',
  },
  DOCTOR: {
    tabLabel: 'แพทย์เวร',
    nameLabel: 'ชื่อ-สกุล',
    namePlaceholder: 'เช่น นพ. ธนกร เก่งการแพทย์',
    deptLabel: 'แผนก/ความเชี่ยวชาญ',
    deptPlaceholder: 'เช่น แพทย์เวรฉุกเฉิน / ศัลยกรรม',
    usernamePlaceholder: 'เช่น doctor3',
  },
};

function getUserDepartment(u: User): string {
  return u.department_or_station || u.department || u.station || '-';
}

function hasCustomPermissions(u: User): boolean {
  return Boolean(u.custom_permissions && Object.keys(u.custom_permissions).length > 0);
}

export function UsersPage() {
  const { user: currentUser, hasPermission, refreshUser } = useAuth();
  const { pushLocalToast } = useNotifications();

  const [roleFilter, setRoleFilter] = useState<RoleFilter>('ALL');
  const [search, setSearch] = useState('');
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Permission metadata for Custom Permissions UI
  const [permDefs, setPermDefs] = useState<PermissionDefinition[]>([]);
  const [rolePerms, setRolePerms] = useState<RolePermissionsMap | null>(null);

  // Add / Edit modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [deletingUser, setDeletingUser] = useState<User | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const canManage = hasPermission('users.manage');

  useEffect(() => {
    if (!canManage) return;
    api
      .getPermissions()
      .then((res) => {
        setPermDefs(res.definitions || []);
        setRolePerms(res.role_permissions || null);
      })
      .catch(() => {});
  }, [canManage]);

  const loadUsers = useCallback(async () => {
    if (!canManage) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getUsers({
        role: roleFilter === 'ALL' ? undefined : roleFilter,
        search,
      });
      setUsers(res.users || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดรายชื่อผู้ใช้งานได้');
    } finally {
      setLoading(false);
    }
  }, [canManage, roleFilter, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadUsers();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadUsers]);

  const handleQuickToggleDuty = async (target: User) => {
    setTogglingId(target.id);
    try {
      const nextDuty = !Boolean(target.is_on_duty);
      await api.updateUser(target.id, { is_on_duty: nextDuty });
      pushLocalToast(
        'อัปเดตสถานะเข้าเวรแล้ว',
        `${target.full_name} • ${nextDuty ? 'เข้าเวร (On-Duty)' : 'นอกเวร (Off-Duty)'}`
      );
      await loadUsers();
    } catch (err) {
      pushLocalToast(
        'ไม่สามารถอัปเดตสถานะได้',
        err instanceof Error ? err.message : 'เกิดข้อผิดพลาด'
      );
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingUser) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await api.deleteUser(deletingUser.id);
      pushLocalToast('ลบผู้ใช้งานเรียบร้อย', `ลบบัญชี ${deletingUser.full_name} (@${deletingUser.username}) แล้ว`);
      setDeletingUser(null);
      await loadUsers();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'ไม่สามารถลบผู้ใช้งานได้');
    } finally {
      setDeleteBusy(false);
    }
  };

  if (!canManage) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-white p-10 text-center shadow-soft">
        <ShieldAlert className="mx-auto h-10 w-10 text-rose-500" />
        <h1 className="mt-3 font-display text-lg font-bold text-slate-900">
          ไม่มีสิทธิ์เข้าถึงหน้าจัดการผู้ใช้งาน
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          หน้านี้สำหรับเจ้าหน้าที่พยาบาล (NURSE) และผู้ดูแลระบบ (ADMIN) เท่านั้น
        </p>
        <Link
          to="/"
          className="mt-5 inline-flex items-center rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
        >
          กลับไปหน้าแดชบอร์ด
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">จัดการผู้ใช้งานระบบ</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            เพิ่ม แก้ไข รีเซ็ตรหัสผ่าน และจัดการบัญชีตำรวจ พยาบาล และแพทย์เวร • โรงพยาบาลเจาะไอร้อง
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAddModal(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800"
        >
          <UserPlus className="h-4 w-4" />
          เพิ่มผู้ใช้งานใหม่
        </button>
      </div>

      {/* Role Filter Tabs + Search */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-soft md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {ROLE_TABS.map((tab) => {
            const active = roleFilter === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => setRoleFilter(tab.value)}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-teal-700 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหาชื่อ, username, สน./แผนก..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2 pl-10 pr-3.5 text-sm outline-none transition focus:border-teal-600 focus:bg-white focus:ring-2 focus:ring-teal-500/20"
          />
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Desktop Table */}
      <div className="hidden overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-soft md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3.5">ชื่อ-สกุล / Username</th>
                <th className="px-4 py-3.5">บทบาท</th>
                <th className="px-4 py-3.5">สังกัด / แผนก / สน.</th>
                <th className="px-4 py-3.5">เบอร์โทรศัพท์</th>
                <th className="px-4 py-3.5">สถานะ / งานค้าง</th>
                <th className="px-4 py-3.5 text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                    กำลังโหลดรายชื่อผู้ใช้งาน...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                    ไม่พบผู้ใช้งานที่ตรงกับเงื่อนไข
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isSelf = u.id === currentUser?.id;
                  const onDuty = Boolean(u.is_on_duty);
                  return (
                    <tr key={u.id} className="transition hover:bg-slate-50/80">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">{u.full_name}</span>
                          {isSelf && (
                            <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700">
                              คุณ
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 font-mono text-xs text-slate-500">@{u.username}</div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <RoleBadge role={u.role} />
                          {hasCustomPermissions(u) && (
                            <span
                              title="ผู้ใช้งานนี้มีการกำหนดสิทธิ์เฉพาะบุคคล"
                              className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700"
                            >
                              <ShieldCheck className="h-3 w-3" />
                              กำหนดสิทธิ์เฉพาะ
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-slate-700">{getUserDepartment(u)}</td>
                      <td className="px-4 py-3.5 text-xs text-slate-600">
                        {u.phone ? (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="h-3.5 w-3.5 text-slate-400" />
                            {u.phone}
                          </span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          {u.role === 'DOCTOR' && (
                            <button
                              type="button"
                              disabled={togglingId === u.id}
                              onClick={() => handleQuickToggleDuty(u)}
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition ${
                                onDuty
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                  : 'border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200'
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  onDuty ? 'bg-emerald-500' : 'bg-slate-400'
                                }`}
                              />
                              {onDuty ? 'เข้าเวร' : 'นอกเวร'}
                            </button>
                          )}
                          {typeof u.active_case_count === 'number' && u.active_case_count > 0 && (
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                              งานค้าง {u.active_case_count} คดี
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingUser(u)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            แก้ไข
                          </button>
                          <button
                            type="button"
                            disabled={isSelf}
                            onClick={() => {
                              setDeleteError(null);
                              setDeletingUser(u);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-600 transition hover:border-rose-300 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                            title={isSelf ? 'ไม่สามารถลบบัญชีของตัวเองได้' : 'ลบผู้ใช้งาน'}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            ลบ
                          </button>
                        </div>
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
            กำลังโหลดรายชื่อผู้ใช้งาน...
          </div>
        ) : users.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
            ไม่พบผู้ใช้งานที่ตรงกับเงื่อนไข
          </div>
        ) : (
          users.map((u) => {
            const isSelf = u.id === currentUser?.id;
            const onDuty = Boolean(u.is_on_duty);
            return (
              <div
                key={u.id}
                className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-soft"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">{u.full_name}</div>
                    <div className="font-mono text-xs text-slate-500">@{u.username}</div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <RoleBadge role={u.role} />
                    {hasCustomPermissions(u) && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700">
                        <ShieldCheck className="h-3 w-3" />
                        กำหนดสิทธิ์เฉพาะ
                      </span>
                    )}
                  </div>
                </div>
                <div className="mt-2 space-y-1 text-xs text-slate-600">
                  <div>สังกัด: {getUserDepartment(u)}</div>
                  {u.phone && <div>โทร: {u.phone}</div>}
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <div className="flex items-center gap-2">
                    {u.role === 'DOCTOR' && (
                      <button
                        type="button"
                        disabled={togglingId === u.id}
                        onClick={() => handleQuickToggleDuty(u)}
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                          onDuty
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-slate-200 bg-slate-100 text-slate-600'
                        }`}
                      >
                        {onDuty ? '🟢 เข้าเวร' : '⚪ นอกเวร'}
                      </button>
                    )}
                    {typeof u.active_case_count === 'number' && u.active_case_count > 0 && (
                      <span className="text-xs text-slate-500">งานค้าง {u.active_case_count}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditingUser(u)}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      แก้ไข
                    </button>
                    <button
                      type="button"
                      disabled={isSelf}
                      onClick={() => {
                        setDeleteError(null);
                        setDeletingUser(u);
                      }}
                      className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 disabled:opacity-40"
                    >
                      ลบ
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Add User Modal */}
      {showAddModal && (
        <UserFormModal
          mode="create"
          permDefs={permDefs}
          rolePerms={rolePerms}
          onClose={() => setShowAddModal(false)}
          onSaved={async (savedUser) => {
            setShowAddModal(false);
            pushLocalToast(
              'เพิ่มผู้ใช้งานสำเร็จ',
              `สร้างบัญชี ${savedUser.full_name} (@${savedUser.username}) เรียบร้อยแล้ว`
            );
            await loadUsers();
          }}
        />
      )}

      {/* Edit User Modal */}
      {editingUser && (
        <UserFormModal
          mode="edit"
          initialUser={editingUser}
          permDefs={permDefs}
          rolePerms={rolePerms}
          onClose={() => setEditingUser(null)}
          onSaved={async (savedUser) => {
            setEditingUser(null);
            pushLocalToast(
              'บันทึกข้อมูลผู้ใช้งานแล้ว',
              `อัปเดตข้อมูล ${savedUser.full_name} เรียบร้อยแล้ว`
            );
            if (savedUser.id === currentUser?.id) {
              await refreshUser();
            }
            await loadUsers();
          }}
        />
      )}

      {/* Delete Confirmation Modal */}
      {deletingUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h2 className="font-display text-base font-bold text-slate-900">ยืนยันการลบผู้ใช้งาน</h2>
              <button
                type="button"
                onClick={() => setDeletingUser(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-5">
              <p className="text-sm text-slate-700">
                คุณต้องการลบบัญชี <span className="font-semibold text-slate-900">{deletingUser.full_name}</span>{' '}
                (<span className="font-mono text-xs">@{deletingUser.username}</span>) ออกจากระบบใช่หรือไม่?
              </p>
              <p className="mt-1.5 text-xs text-slate-500">
                หากผู้ใช้งานนี้มีประวัติการดำเนินการในใบคดี ระบบจะไม่อนุญาตให้ลบเพื่อรักษาประวัติ (Audit Log)
              </p>

              {deleteError && (
                <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{deleteError}</span>
                </div>
              )}

              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeletingUser(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={deleteBusy}
                  onClick={handleConfirmDelete}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {deleteBusy ? 'กำลังลบ...' : 'ยืนยันลบผู้ใช้งาน'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function UserFormModal({
  mode,
  initialUser,
  permDefs,
  rolePerms,
  onClose,
  onSaved,
}: {
  mode: 'create' | 'edit';
  initialUser?: User;
  permDefs: PermissionDefinition[];
  rolePerms: RolePermissionsMap | null;
  onClose: () => void;
  onSaved: (user: User) => void;
}) {
  const initialRole: 'POLICE' | 'NURSE' | 'DOCTOR' =
    initialUser?.role === 'DOCTOR'
      ? 'DOCTOR'
      : initialUser?.role === 'NURSE'
        ? 'NURSE'
        : 'POLICE';

  const [role, setRole] = useState<UserRole>(initialUser?.role || initialRole);
  const [fullName, setFullName] = useState(initialUser?.full_name || '');
  const [dept, setDept] = useState(
    initialUser ? initialUser.department_or_station || initialUser.department || initialUser.station || '' : ''
  );
  const [phone, setPhone] = useState(initialUser?.phone || '');
  const [username, setUsername] = useState(initialUser?.username || '');
  const [password, setPassword] = useState('');
  const [isOnDuty, setIsOnDuty] = useState(
    initialUser ? Boolean(initialUser.is_on_duty) : true
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasInitialCustom = Boolean(
    initialUser?.custom_permissions && Object.keys(initialUser.custom_permissions).length > 0
  );
  const [permSectionOpen, setPermSectionOpen] = useState(hasInitialCustom);
  const [useCustomPerms, setUseCustomPerms] = useState(hasInitialCustom);
  const [customPerms, setCustomPerms] = useState<Record<string, boolean>>(() => {
    const baseRole = initialUser?.role || initialRole;
    const defaults = rolePerms?.[baseRole] || {};
    const merged: Record<string, boolean> = {};
    for (const def of permDefs) {
      merged[def.key] = Boolean(defaults[def.key]);
    }
    if (initialUser?.custom_permissions) {
      for (const [k, v] of Object.entries(initialUser.custom_permissions)) {
        merged[k] = Boolean(v);
      }
    }
    return merged;
  });

  const groupedPermDefs = useMemo(() => {
    const groups: Array<{ category: string; items: PermissionDefinition[] }> = [];
    const map = new Map<string, PermissionDefinition[]>();
    for (const def of permDefs) {
      const cat = def.category || 'อื่นๆ';
      if (!map.has(cat)) {
        const arr: PermissionDefinition[] = [];
        map.set(cat, arr);
        groups.push({ category: cat, items: arr });
      }
      map.get(cat)!.push(def);
    }
    return groups;
  }, [permDefs]);

  const initCustomFromRole = (targetRole: UserRole) => {
    const defaults = rolePerms?.[targetRole] || {};
    const next: Record<string, boolean> = {};
    for (const def of permDefs) {
      next[def.key] = Boolean(defaults[def.key]);
    }
    return next;
  };

  const handleEnableCustomMode = (enable: boolean) => {
    setUseCustomPerms(enable);
    if (enable) {
      setCustomPerms((prev) => {
        if (Object.keys(prev).length > 0 && hasInitialCustom) return prev;
        return initCustomFromRole(role);
      });
    }
  };

  const configKey: 'POLICE' | 'NURSE' | 'DOCTOR' =
    role === 'DOCTOR' ? 'DOCTOR' : role === 'NURSE' || role === 'ADMIN' ? 'NURSE' : 'POLICE';
  const cfg = ROLE_FORM_CONFIG[configKey];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    const customPermissionsPayload = useCustomPerms ? customPerms : null;

    try {
      if (mode === 'create') {
        const res = await api.createUser({
          username: username.trim(),
          password,
          full_name: fullName.trim(),
          role,
          department_or_station: dept.trim(),
          phone: phone.trim() || undefined,
          is_on_duty: role === 'DOCTOR' ? isOnDuty : undefined,
          custom_permissions: customPermissionsPayload,
        });
        onSaved(res.user);
      } else if (initialUser) {
        const res = await api.updateUser(initialUser.id, {
          full_name: fullName.trim(),
          role,
          department_or_station: dept.trim(),
          phone: phone.trim(),
          is_on_duty: role === 'DOCTOR' ? isOnDuty : undefined,
          password: password.trim() ? password.trim() : undefined,
          custom_permissions: customPermissionsPayload,
        });
        onSaved(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกข้อมูลได้');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between bg-teal-700 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            {mode === 'create' ? <Plus className="h-5 w-5" /> : <Edit3 className="h-5 w-5" />}
            <div>
              <h2 className="font-display text-base font-bold">
                {mode === 'create' ? 'เพิ่มผู้ใช้งานใหม่' : `แก้ไขผู้ใช้งาน: ${initialUser?.full_name}`}
              </h2>
              <p className="text-xs text-teal-100">โรงพยาบาลเจาะไอร้อง • ระบบติดตามสถานะใบคดี</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-teal-100 transition hover:bg-teal-600 hover:text-white"
            aria-label="ปิด"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {/* Role Selector */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">ประเภทผู้ใช้งาน</label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { value: 'POLICE', label: 'ตำรวจ', icon: Users },
                  { value: 'NURSE', label: 'จทน./พยาบาล', icon: UserCheck },
                  { value: 'DOCTOR', label: 'แพทย์เวร', icon: Stethoscope },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = role === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setRole(opt.value)}
                    className={`flex flex-col items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                      active
                        ? 'border-teal-600 bg-teal-50 text-teal-800 ring-2 ring-teal-500/20'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {cfg.nameLabel} <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={cfg.namePlaceholder}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:bg-white focus:ring-2 focus:ring-teal-500/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {cfg.deptLabel} <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={dept}
                onChange={(e) => setDept(e.target.value)}
                placeholder={cfg.deptPlaceholder}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:bg-white focus:ring-2 focus:ring-teal-500/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">เบอร์โทรศัพท์</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="เช่น 081-234-5678"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:bg-white focus:ring-2 focus:ring-teal-500/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                ชื่อผู้ใช้ (Username) {mode === 'create' && <span className="text-rose-500">*</span>}
              </label>
              <input
                type="text"
                required={mode === 'create'}
                disabled={mode === 'edit'}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={cfg.usernamePlaceholder}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 font-mono text-sm outline-none focus:border-teal-600 focus:bg-white focus:ring-2 focus:ring-teal-500/20 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            <div>
              <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-700">
                <KeyRound className="h-3.5 w-3.5 text-slate-400" />
                {mode === 'create' ? (
                  <>
                    รหัสผ่าน (Password) <span className="text-rose-500">*</span>
                  </>
                ) : (
                  'รีเซ็ตรหัสผ่านใหม่ (เว้นว่างหากไม่เปลี่ยน)'
                )}
              </label>
              <input
                type="password"
                required={mode === 'create'}
                minLength={mode === 'create' ? 4 : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'create' ? 'อย่างน้อย 4 ตัวอักษร' : '••••••'}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:bg-white focus:ring-2 focus:ring-teal-500/20"
              />
            </div>
          </div>

          {role === 'DOCTOR' && (
            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-4 py-3">
              <div>
                <div className="text-xs font-bold text-emerald-950">สถานะเข้าเวรวันนี้ (On-Duty)</div>
                <div className="text-[11px] text-emerald-800">
                  เปิดไว้เพื่อให้พยาบาลเลือกมอบหมายใบคดีให้แพทย์ท่านนี้ได้ทันที
                </div>
              </div>
              <input
                type="checkbox"
                checked={isOnDuty}
                onChange={(e) => setIsOnDuty(e.target.checked)}
                className="h-4 w-4 rounded border-emerald-300 text-teal-700 focus:ring-teal-500"
              />
            </label>
          )}

          {/* Collapsible Custom Permissions Override Section */}
          {permDefs.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50/50">
              <button
                type="button"
                onClick={() => setPermSectionOpen((o) => !o)}
                className="flex w-full items-center justify-between px-4 py-3 text-left transition hover:bg-slate-100/70"
              >
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-teal-700" />
                  <span className="text-xs font-bold text-slate-800">
                    กำหนดสิทธิ์เฉพาะบุคคล (Custom Permissions)
                  </span>
                  {useCustomPerms && (
                    <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold text-violet-700">
                      เปิดใช้งาน
                    </span>
                  )}
                </div>
                {permSectionOpen ? (
                  <ChevronUp className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                )}
              </button>

              {permSectionOpen && (
                <div className="space-y-3 border-t border-slate-200 bg-white p-4">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleEnableCustomMode(false)}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                        !useCustomPerms
                          ? 'border-teal-600 bg-teal-50 text-teal-800 ring-1 ring-teal-500/20'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      ใช้สิทธิ์ตามบทบาทเริ่มต้น
                    </button>
                    <button
                      type="button"
                      onClick={() => handleEnableCustomMode(true)}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                        useCustomPerms
                          ? 'border-violet-600 bg-violet-50 text-violet-800 ring-1 ring-violet-500/20'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      กำหนดสิทธิ์เฉพาะบุคคล
                    </button>
                  </div>

                  {!useCustomPerms ? (
                    <p className="text-[11px] text-slate-500">
                      ผู้ใช้งานนี้จะได้รับสิทธิ์ตามค่าที่กำหนดไว้สำหรับบทบาท{' '}
                      <span className="font-semibold text-slate-700">{role}</span> ในหน้าตั้งค่าระบบ
                    </p>
                  ) : (
                    <div className="max-h-64 space-y-3 overflow-y-auto pr-1">
                      {groupedPermDefs.map((group) => (
                        <div key={group.category} className="space-y-1.5">
                          <div className="text-[11px] font-bold text-teal-800">{group.category}</div>
                          <div className="space-y-1">
                            {group.items.map((def) => {
                              const locked = role === 'ADMIN' && def.key === 'settings.manage';
                              const checked = locked ? true : Boolean(customPerms[def.key]);
                              return (
                                <label
                                  key={def.key}
                                  className={`flex items-start gap-2.5 rounded-lg border border-slate-100 px-3 py-2 text-xs transition ${
                                    locked
                                      ? 'cursor-not-allowed bg-slate-50 opacity-70'
                                      : 'cursor-pointer hover:bg-slate-50'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    disabled={locked}
                                    checked={checked}
                                    onChange={(e) =>
                                      setCustomPerms((prev) => ({
                                        ...prev,
                                        [def.key]: e.target.checked,
                                      }))
                                    }
                                    className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-500"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                                      <span>{def.label}</span>
                                      {locked && <Lock className="h-3 w-3 text-slate-400" />}
                                    </div>
                                    <div className="text-[11px] text-slate-500">
                                      {def.description}
                                    </div>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting
                ? 'กำลังบันทึก...'
                : mode === 'create'
                  ? 'สร้างบัญชีผู้ใช้งาน'
                  : 'บันทึกการเปลี่ยนแปลง'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
