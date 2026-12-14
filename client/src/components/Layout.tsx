import {
  Bell,
  CalendarClock,
  CheckCheck,
  FilePlus2,
  FolderKanban,
  KeyRound,
  LayoutDashboard,
  LogOut,
  QrCode,
  RefreshCw,
  ScrollText,
  Settings,
  Siren,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import { formatThaiDateTime } from '../utils/status';
import { InstallPwaBanner } from './InstallPwaBanner';
import { RoleBadge } from './StatusBadge';

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, logout, hasPermission } = useAuth();
  const {
    notifications,
    unreadCount,
    connectionMode,
    toasts,
    markRead,
    markAllRead,
    dismissToast,
  } = useNotifications();
  const navigate = useNavigate();
  const [notifOpen, setNotifOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (!user) return null;

  const canCreate = hasPermission('case.create');
  const canViewDuty = hasPermission('duty.manage');
  const canManageUsers = hasPermission('users.manage');

  const navItems = [
    { to: '/', label: 'แดชบอร์ด', icon: LayoutDashboard, end: true },
    { to: '/cases', label: 'ทะเบียนใบคดี', icon: FolderKanban, end: false },
    ...(canCreate
      ? [
          {
            to: '/cases/new',
            label: user.role === 'POLICE' ? 'ส่งใบคดีใหม่' : 'รับใบคดีใหม่',
            icon: FilePlus2,
            end: true,
          },
        ]
      : []),
    ...(canViewDuty ? [{ to: '/duty', label: 'ตารางแพทย์เวร', icon: CalendarClock, end: true }] : []),
    ...(canManageUsers ? [{ to: '/users', label: 'จัดการผู้ใช้งาน', icon: Users, end: true }] : []),
    ...(hasPermission('audit.view')
      ? [{ to: '/audit-logs', label: 'ประวัติการใช้งาน (Log)', icon: ScrollText, end: true }]
      : []),
    { to: '/settings', label: 'ตั้งค่า & แจ้งเตือน', icon: Settings, end: true },
  ];

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex h-16 items-center gap-3 border-b border-slate-100 px-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white p-1 shadow-sm ring-1 ring-slate-200/80">
            <img
              src="/logo-cho-airong.png"
              alt="ตราโรงพยาบาลเจาะไอร้อง"
              className="h-full w-full object-contain"
            />
          </div>
          <div className="min-w-0">
            <div className="truncate font-display text-sm font-bold text-slate-900">
              ระบบติดตามใบคดี
            </div>
            <div className="truncate text-[11px] font-medium text-teal-700">โรงพยาบาลเจาะไอร้อง</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                    isActive
                      ? 'bg-teal-50 text-teal-800 shadow-sm ring-1 ring-teal-200/70'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}

          <div className="pt-4">
            <Link
              to="/track"
              className="flex items-center gap-3 rounded-xl border border-dashed border-slate-200 px-3.5 py-2.5 text-xs font-medium text-slate-600 transition hover:border-teal-300 hover:bg-teal-50/50 hover:text-teal-800"
            >
              <QrCode className="h-4 w-4 shrink-0 text-teal-700" />
              <span>หน้าตรวจสอบสถานะสาธารณะ</span>
            </Link>
          </div>
        </nav>

        <div className="border-t border-slate-100 p-4">
          <div className="rounded-xl bg-slate-50 p-3">
            <div className="truncate text-sm font-semibold text-slate-900">{user.full_name}</div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <RoleBadge role={user.role} />
            </div>
            {(user.department_or_station || user.department || user.station) && (
              <div className="mt-1.5 truncate text-xs text-slate-500">
                {user.department_or_station || user.department || user.station}
              </div>
            )}
            <div className="mt-3 flex flex-col gap-1.5">
              <Link
                to="/settings#change-password"
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
              >
                <KeyRound className="h-3.5 w-3.5" />
                เปลี่ยนรหัสผ่าน
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
              >
                <LogOut className="h-3.5 w-3.5" />
                ออกจากระบบ
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-h-screen flex-col lg:pl-64">
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-md lg:px-8">
          <div className="flex items-center gap-2.5 lg:hidden">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white p-1 shadow-sm ring-1 ring-slate-200/80">
              <img
                src="/logo-cho-airong.png"
                alt="ตราโรงพยาบาลเจาะไอร้อง"
                className="h-full w-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="truncate font-display text-sm font-bold leading-tight text-slate-900">
                ติดตามใบคดี
              </div>
              <div className="truncate text-[11px] font-medium text-teal-700">โรงพยาบาลเจาะไอร้อง</div>
            </div>
          </div>

          <div className="hidden items-center gap-2 text-xs text-slate-500 lg:flex">
            {connectionMode === 'sse' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700">
                <Wifi className="h-3.5 w-3.5" />
                เชื่อมต่อเรียลไทม์ (SSE)
              </span>
            ) : connectionMode === 'polling' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-1 font-medium text-teal-700">
                <RefreshCw className="h-3.5 w-3.5" />
                อัปเดตอัตโนมัติ (Polling)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-500">
                <WifiOff className="h-3.5 w-3.5" />
                กำลังเชื่อมต่อ...
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Audit Log Top-Bar Button (Desktop & Mobile) */}
            {hasPermission('audit.view') && (
              <NavLink
                to="/audit-logs"
                className={({ isActive }) =>
                  `flex h-10 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                    isActive
                      ? 'border-teal-300 bg-teal-50 text-teal-800 shadow-sm'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700'
                  }`
                }
                aria-label="ประวัติการใช้งาน (Log)"
                title="ประวัติการใช้งาน (Log)"
              >
                <ScrollText className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">ประวัติ Log</span>
              </NavLink>
            )}

            {/* Notification Bell */}
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-teal-700"
                aria-label="การแจ้งเตือน"
              >
                <Bell className="h-5 w-5" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-600 px-1 text-[11px] font-bold text-white shadow">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl sm:w-96">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                    <div className="font-display text-sm font-semibold text-slate-900">
                      การแจ้งเตือน ({unreadCount})
                    </div>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        อ่านทั้งหมด
                      </button>
                    )}
                  </div>
                  <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <div className="p-8 text-center text-sm text-slate-400">
                        ยังไม่มีการแจ้งเตือน
                      </div>
                    ) : (
                      notifications.map((n) => {
                        const isUnread = !n.is_read;
                        const isExpedite = n.type === 'EXPEDITE' || n.title?.includes('เร่งรัด');
                        return (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              if (isUnread) markRead(n.id);
                              setNotifOpen(false);
                              if (n.case_id) navigate(`/cases/${n.case_id}`);
                            }}
                            className={`flex w-full items-start gap-3 px-4 py-3 text-left transition ${
                              isExpedite
                                ? isUnread
                                  ? 'bg-rose-50 hover:bg-rose-100/70'
                                  : 'bg-rose-50/40 hover:bg-rose-50/80'
                                : isUnread
                                  ? 'bg-teal-50/40 hover:bg-slate-50'
                                  : 'hover:bg-slate-50'
                            }`}
                          >
                            <span
                              className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                                isExpedite
                                  ? 'bg-rose-600'
                                  : isUnread
                                    ? 'bg-teal-600'
                                    : 'bg-slate-200'
                              }`}
                            />
                            <div className="min-w-0 flex-1">
                              {isExpedite && (
                                <span className="mb-1 inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                  🚨 เร่งรัดใบคดี
                                </span>
                              )}
                              <div
                                className={`text-xs font-semibold ${
                                  isExpedite ? 'text-rose-900' : 'text-slate-900'
                                }`}
                              >
                                {n.title}
                              </div>
                              <p
                                className={`mt-0.5 line-clamp-2 text-xs ${
                                  isExpedite ? 'text-rose-800' : 'text-slate-600'
                                }`}
                              >
                                {n.message}
                              </p>
                              <div className="mt-1 text-[11px] text-slate-400">
                                {formatThaiDateTime(n.created_at)}
                              </div>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            <Link
              to="/settings#change-password"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-teal-50 hover:text-teal-700 lg:hidden"
              aria-label="เปลี่ยนรหัสผ่าน"
              title="เปลี่ยนรหัสผ่าน"
            >
              <KeyRound className="h-4 w-4" />
            </Link>

            <button
              type="button"
              onClick={handleLogout}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-rose-50 hover:text-rose-600 lg:hidden"
              aria-label="ออกจากระบบ"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Page Content */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-5 lg:px-8 lg:pb-10 lg:pt-7">
          <InstallPwaBanner />
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="no-print safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md lg:hidden">
        <div className="flex items-center justify-around px-1 pt-1.5">
          {navItems.slice(0, 5).map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex min-w-[60px] flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                    isActive ? 'text-teal-700' : 'text-slate-500'
                  }`
                }
              >
                <Icon className="h-5 w-5" />
                <span className="truncate">{item.label.replace('ทะเบียน', '').replace(' & แจ้งเตือน', '')}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      {/* Real-time Toast Notifications */}
      {toasts.length > 0 && (
        <div className="no-print fixed bottom-20 right-4 z-50 flex w-80 flex-col gap-2 lg:bottom-6">
          {toasts.map((t) => {
            const isExpedite = t.type === 'EXPEDITE' || t.title.includes('เร่งรัด');
            return (
              <div
                key={t.id}
                className={`flex items-start gap-3 rounded-xl border p-3.5 shadow-lg ring-1 ${
                  isExpedite
                    ? 'border-rose-300 bg-rose-50 ring-rose-500/20'
                    : 'border-teal-200 bg-white ring-slate-900/5'
                }`}
              >
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                    isExpedite ? 'bg-rose-600 text-white' : 'bg-teal-50 text-teal-700'
                  }`}
                >
                  {isExpedite ? <Siren className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
                </div>
                <div
                  className="min-w-0 flex-1 cursor-pointer"
                  onClick={() => {
                    dismissToast(t.id);
                    if (t.caseId) navigate(`/cases/${t.caseId}`);
                  }}
                >
                  {isExpedite && (
                    <span className="mb-0.5 inline-block rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                      🚨 เร่งรัดใบคดี
                    </span>
                  )}
                  <div
                    className={`text-xs font-semibold ${
                      isExpedite ? 'text-rose-950' : 'text-slate-900'
                    }`}
                  >
                    {t.title}
                  </div>
                  <div
                    className={`mt-0.5 text-xs ${
                      isExpedite ? 'text-rose-800' : 'text-slate-600'
                    }`}
                  >
                    {t.message}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  className={`rounded p-1 ${
                    isExpedite
                      ? 'text-rose-500 hover:bg-rose-100 hover:text-rose-700'
                      : 'text-slate-400 hover:bg-slate-100 hover:text-slate-600'
                  }`}
                  aria-label="ปิด"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
