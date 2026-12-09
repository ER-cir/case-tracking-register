import {
  AlertCircle,
  Bell,
  BellRing,
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Volume2,
  VolumeX,
  Webhook,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import type {
  AppSettings,
  PermissionDefinition,
  RolePermissionsMap,
  UserRole,
} from '../types';
import {
  getCurrentPushSubscription,
  isPushSupported,
  subscribeToWebPush,
} from '../utils/push';
import { isSoundEnabled, playNotificationChime, setSoundEnabled } from '../utils/sound';

const ROLE_COLUMNS: Array<{ role: UserRole; label: string; shortLabel: string }> = [
  { role: 'POLICE', label: 'ตำรวจ', shortLabel: 'POLICE' },
  { role: 'NURSE', label: 'จทน./พยาบาล', shortLabel: 'NURSE' },
  { role: 'DOCTOR', label: 'แพทย์เวร', shortLabel: 'DOCTOR' },
  { role: 'ADMIN', label: 'ผู้ดูแลระบบ', shortLabel: 'ADMIN' },
];

export function SettingsPage() {
  const { hasPermission, refreshUser } = useAuth();
  const { pushLocalToast } = useNotifications();
  const location = useLocation();
  const canEditSystemSettings = hasPermission('settings.manage');

  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());

  const [settings, setSettings] = useState<AppSettings>({
    sla_urgent_hours: 12,
    sla_high_hours: 24,
    sla_normal_hours: 72,
    webhook_url: '',
    line_target_id: '',
    line_channel_access_token: '',
  });
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);

  // Change Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSavedOk, setPwSavedOk] = useState(false);

  // Role Permission Matrix state
  const [permDefs, setPermDefs] = useState<PermissionDefinition[]>([]);
  const [rolePerms, setRolePerms] = useState<RolePermissionsMap | null>(null);
  const [initialRolePerms, setInitialRolePerms] = useState<RolePermissionsMap | null>(null);
  const [permLoading, setPermLoading] = useState(false);
  const [permError, setPermError] = useState<string | null>(null);
  const [permSaving, setPermSaving] = useState(false);
  const [permResetting, setPermResetting] = useState(false);
  const [permSavedOk, setPermSavedOk] = useState(false);

  const loadPermissions = useCallback(async () => {
    if (!canEditSystemSettings) return;
    setPermLoading(true);
    setPermError(null);
    try {
      const res = await api.getPermissions();
      setPermDefs(res.definitions || []);
      setRolePerms(res.role_permissions || null);
      setInitialRolePerms(
        res.role_permissions ? JSON.parse(JSON.stringify(res.role_permissions)) : null
      );
    } catch (err) {
      setPermError(
        err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลสิทธิ์การใช้งานได้'
      );
    } finally {
      setPermLoading(false);
    }
  }, [canEditSystemSettings]);

  useEffect(() => {
    if (location.hash === '#change-password') {
      const el = document.getElementById('change-password');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [location.hash]);

  useEffect(() => {
    getCurrentPushSubscription().then((sub) => setPushSubscribed(Boolean(sub)));
    if (canEditSystemSettings) {
      api
        .getSettings()
        .then((res) => {
          if (res.settings) {
            setSettings((prev) => ({ ...prev, ...res.settings }));
          }
        })
        .catch(() => {});
      loadPermissions();
    }
  }, [canEditSystemSettings, loadPermissions]);

  const groupedPermissions = useMemo(() => {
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

  const modifiedRoles = useMemo<UserRole[]>(() => {
    if (!rolePerms || !initialRolePerms) return [];
    const dirty: UserRole[] = [];
    for (const { role } of ROLE_COLUMNS) {
      const curr = rolePerms[role] || {};
      const orig = initialRolePerms[role] || {};
      const changed = permDefs.some((def) => Boolean(curr[def.key]) !== Boolean(orig[def.key]));
      if (changed) dirty.push(role);
    }
    return dirty;
  }, [rolePerms, initialRolePerms, permDefs]);

  const handleTogglePermission = (role: UserRole, key: string) => {
    if (role === 'ADMIN' && key === 'settings.manage') return;
    setRolePerms((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        [role]: {
          ...(prev[role] || {}),
          [key]: !prev[role]?.[key],
        },
      };
    });
    setPermSavedOk(false);
  };

  const handleSavePermissions = async () => {
    if (!rolePerms || modifiedRoles.length === 0) return;
    setPermSaving(true);
    setPermError(null);
    setPermSavedOk(false);
    try {
      let latestMap = rolePerms;
      for (const role of modifiedRoles) {
        const res = await api.updateRolePermissions(role, rolePerms[role] || {});
        if (res.role_permissions) {
          latestMap = res.role_permissions;
        }
      }
      setRolePerms(latestMap);
      setInitialRolePerms(JSON.parse(JSON.stringify(latestMap)));
      await refreshUser();
      setPermSavedOk(true);
      pushLocalToast(
        'บันทึกสิทธิ์การใช้งานสำเร็จ',
        `อัปเดตสิทธิ์ของบทบาท (${modifiedRoles.join(', ')}) มีผลใช้งานทันที`
      );
      setTimeout(() => setPermSavedOk(false), 3000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ไม่สามารถบันทึกสิทธิ์การใช้งานได้';
      setPermError(msg);
      pushLocalToast('บันทึกสิทธิ์ไม่สำเร็จ', msg);
    } finally {
      setPermSaving(false);
    }
  };

  const handleResetPermissions = async () => {
    if (!window.confirm('ต้องการคืนค่าสิทธิ์การใช้งานของทุกบทบาทกลับเป็นค่าเริ่มต้นใช่หรือไม่?')) {
      return;
    }
    setPermResetting(true);
    setPermError(null);
    setPermSavedOk(false);
    try {
      const res = await api.resetPermissions();
      if (res.role_permissions) {
        setRolePerms(res.role_permissions);
        setInitialRolePerms(JSON.parse(JSON.stringify(res.role_permissions)));
      } else {
        await loadPermissions();
      }
      await refreshUser();
      pushLocalToast('คืนค่าเริ่มต้นเรียบร้อย', 'สิทธิ์การใช้งานทุกบทบาทถูกตั้งกลับเป็นค่ามาตรฐานแล้ว');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ไม่สามารถคืนค่าเริ่มต้นได้';
      setPermError(msg);
      pushLocalToast('คืนค่าเริ่มต้นไม่สำเร็จ', msg);
    } finally {
      setPermResetting(false);
    }
  };

  const handleEnablePush = async () => {
    setPushBusy(true);
    try {
      await subscribeToWebPush();
      setPushSubscribed(true);
      pushLocalToast('เปิดแจ้งเตือนสำเร็จ', 'อุปกรณ์นี้พร้อมรับ Web Push Notification แล้ว');
    } catch (err) {
      pushLocalToast('ไม่สามารถเปิดแจ้งเตือนได้', err instanceof Error ? err.message : 'เกิดข้อผิดพลาด');
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestNotification = async () => {
    setTestBusy(true);
    try {
      await api.sendTestNotification();
      pushLocalToast('ส่งการแจ้งเตือนทดสอบแล้ว', 'ตรวจสอบแจ้งเตือนบนหน้าจอหรือ OS Notification');
    } catch (err) {
      pushLocalToast('ทดสอบไม่สำเร็จ', err instanceof Error ? err.message : 'เกิดข้อผิดพลาด');
    } finally {
      setTestBusy(false);
    }
  };

  const handleToggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
    if (next) playNotificationChime();
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSavedOk(false);

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPwError('กรุณากรอกข้อมูลรหัสผ่านให้ครบทุกช่อง');
      return;
    }
    if (newPassword.length < 6) {
      setPwError('รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 6 ตัวอักษร');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('รหัสผ่านใหม่และการยืนยันรหัสผ่านไม่ตรงกัน');
      return;
    }

    setPwSaving(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwSavedOk(true);
      pushLocalToast('เปลี่ยนรหัสผ่านสำเร็จ', 'ระบบได้บันทึกรหัสผ่านใหม่และประวัติการใช้งานแล้ว');
      setTimeout(() => setPwSavedOk(false), 4000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ไม่สามารถเปลี่ยนรหัสผ่านได้';
      setPwError(msg);
      pushLocalToast('เปลี่ยนรหัสผ่านไม่สำเร็จ', msg);
    } finally {
      setPwSaving(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedOk(false);
    try {
      const res = await api.updateSettings({
        sla_urgent_hours: Number(settings.sla_urgent_hours),
        sla_high_hours: Number(settings.sla_high_hours),
        sla_normal_hours: Number(settings.sla_normal_hours),
        webhook_url: settings.webhook_url || '',
        line_target_id: settings.line_target_id || '',
        line_channel_access_token: settings.line_channel_access_token || '',
      });
      if (res.settings) setSettings((prev) => ({ ...prev, ...res.settings }));
      setSavedOk(true);
      pushLocalToast('บันทึกการตั้งค่าสำเร็จ', 'อัปเดตค่า SLA และการเชื่อมต่อเรียบร้อยแล้ว');
      setTimeout(() => setSavedOk(false), 3000);
    } catch (err) {
      pushLocalToast('บันทึกไม่สำเร็จ', err instanceof Error ? err.message : 'เกิดข้อผิดพลาด');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">ตั้งค่าและการแจ้งเตือน</h1>
        <p className="mt-0.5 text-sm text-slate-500">
          จัดการการแจ้งเตือนบนอุปกรณ์ (PWA Web Push), เสียงเตือน, เกณฑ์ SLA และสิทธิ์การใช้งานตามบทบาท
        </p>
      </div>

      {/* PWA Push & Sound Card */}
      <div className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-soft">
        <div className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
          <BellRing className="h-5 w-5 text-teal-700" />
          การแจ้งเตือนบนอุปกรณ์นี้ (PWA Web Push & เสียง)
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div>
            <div className="text-sm font-semibold text-slate-900">
              Web Push Notification (แจ้งเตือนแม้ปิดหน้าเว็บ)
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              {!isPushSupported()
                ? 'เบราว์เซอร์นี้ไม่รองรับ Web Push'
                : pushSubscribed
                  ? 'เปิดใช้งานแล้วบนอุปกรณ์นี้'
                  : 'ยังไม่ได้เปิดใช้งาน กดปุ่มเพื่ออนุญาตรับแจ้งเตือน'}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!isPushSupported() || pushBusy}
              onClick={handleEnablePush}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition disabled:opacity-50 ${
                pushSubscribed
                  ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'bg-teal-700 text-white hover:bg-teal-800'
              }`}
            >
              {pushSubscribed ? <CheckCircle2 className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
              {pushBusy ? 'กำลังสมัคร...' : pushSubscribed ? 'เปิดใช้งานแล้ว' : 'เปิดรับ Web Push'}
            </button>
            <button
              type="button"
              disabled={testBusy}
              onClick={handleTestNotification}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {testBusy ? 'กำลังส่ง...' : 'ทดสอบแจ้งเตือน'}
            </button>
          </div>
        </div>

        {/* Sound Toggle */}
        <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-teal-700 shadow-sm ring-1 ring-slate-200/70">
              {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 text-slate-400" />}
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-900">เสียงแจ้งเตือนเมื่อมีใบคดีเข้าใหม่</div>
              <div className="text-xs text-slate-500">
                เล่นเสียงกระดิ่ง Web Audio ทันทีเมื่อได้รับอัปเดตผ่าน SSE
              </div>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={soundOn}
            onClick={handleToggleSound}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
              soundOn ? 'bg-teal-600' : 'bg-slate-300'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                soundOn ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Change Password Card (All logged-in users) */}
      <form
        id="change-password"
        onSubmit={handleChangePassword}
        className="scroll-mt-20 space-y-4 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-soft"
      >
        <div>
          <div className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
            <KeyRound className="h-5 w-5 text-teal-700" />
            เปลี่ยนรหัสผ่านบัญชีผู้ใช้
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            กำหนดรหัสผ่านใหม่อย่างน้อย 6 ตัวอักษร การเปลี่ยนรหัสผ่านจะถูกบันทึกใน Audit Log ของระบบ
          </p>
        </div>

        {pwError && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{pwError}</span>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              รหัสผ่านปัจจุบัน
            </label>
            <input
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="กรอกรหัสผ่านปัจจุบัน"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-teal-600"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              รหัสผ่านใหม่ (อย่างน้อย 6 ตัวอักษร)
            </label>
            <input
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="กรอกรหัสผ่านใหม่"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-teal-600"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              ยืนยันรหัสผ่านใหม่
            </label>
            <input
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="กรอกรหัสผ่านใหม่อีกครั้ง"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-teal-600"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
          {pwSavedOk && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              เปลี่ยนรหัสผ่านเรียบร้อยแล้ว
            </span>
          )}
          <button
            type="submit"
            disabled={pwSaving}
            className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-60"
          >
            <KeyRound className="h-4 w-4" />
            {pwSaving ? 'กำลังบันทึก...' : 'บันทึกรหัสผ่านใหม่'}
          </button>
        </div>
      </form>

      {/* System Settings (settings.manage) */}
      {canEditSystemSettings && (
        <>
          <form
            onSubmit={handleSaveSettings}
            className="space-y-6 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-soft"
          >
            <div>
              <div className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
                <Clock className="h-5 w-5 text-teal-700" />
                กำหนดระยะเวลา SLA (ชั่วโมง)
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                ระบบจะคำนวณวันครบกำหนดและแจ้งเตือนแพทย์/พยาบาลอัตโนมัติเมื่อใกล้ครบหรือเกิน SLA
              </p>
              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-rose-700">
                    ด่วนที่สุด (URGENT)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={settings.sla_urgent_hours}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, sla_urgent_hours: Number(e.target.value) }))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-amber-700">ด่วน (HIGH)</label>
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={settings.sla_high_hours}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, sla_high_hours: Number(e.target.value) }))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    ปกติ (NORMAL)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={settings.sla_normal_hours}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, sla_normal_hours: Number(e.target.value) }))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-5">
              <div className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
                <Webhook className="h-5 w-5 text-teal-700" />
                การเชื่อมต่อ LINE Messaging API / Webhook (ไม่บังคับ)
              </div>
              <div className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Webhook URL (สำหรับแจ้งเตือนกลุ่มงาน / Discord / Slack / ระบบภายใน)
                  </label>
                  <input
                    type="url"
                    value={settings.webhook_url || ''}
                    onChange={(e) => setSettings((s) => ({ ...s, webhook_url: e.target.value }))}
                    placeholder="https://example.com/webhook"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-teal-600"
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      LINE Target ID (Group / User ID)
                    </label>
                    <input
                      type="text"
                      value={settings.line_target_id || ''}
                      onChange={(e) => setSettings((s) => ({ ...s, line_target_id: e.target.value }))}
                      placeholder="Cxxxxxxxxxxxx"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-teal-600"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      LINE Channel Access Token
                    </label>
                    <input
                      type="password"
                      value={settings.line_channel_access_token || ''}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, line_channel_access_token: e.target.value }))
                      }
                      placeholder="••••••••••••"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-teal-600"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
              {savedOk && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  บันทึกเรียบร้อยแล้ว
                </span>
              )}
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                {saving ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่า'}
              </button>
            </div>
          </form>

          {/* Role Permission Matrix Card */}
          <div className="space-y-5 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-soft">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
                  <ShieldCheck className="h-5 w-5 text-teal-700" />
                  การกำหนดสิทธิ์การใช้งานตามบทบาท (Role Permissions)
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  เปิด/ปิดสิทธิ์การทำงานของแต่ละบทบาทแบบเรียลไทม์ มีผลทั้งฝั่งเมนูหน้าเว็บและ API หลังบ้านทันทีที่บันทึก
                </p>
              </div>
              <button
                type="button"
                disabled={permResetting || permLoading}
                onClick={handleResetPermissions}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {permResetting ? 'กำลังคืนค่า...' : 'คืนค่าเริ่มต้น'}
              </button>
            </div>

            {permError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{permError}</span>
              </div>
            )}

            {permLoading ? (
              <div className="rounded-xl border border-slate-100 bg-slate-50/70 py-10 text-center text-sm text-slate-400">
                กำลังโหลดตารางสิทธิ์การใช้งาน...
              </div>
            ) : rolePerms && groupedPermissions.length > 0 ? (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">สิทธิ์การใช้งาน</th>
                      {ROLE_COLUMNS.map((col) => (
                        <th key={col.role} className="w-28 px-3 py-3 text-center">
                          <div className="font-bold text-slate-800">{col.label}</div>
                          <div className="font-mono text-[10px] font-medium text-slate-400">
                            {col.shortLabel}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {groupedPermissions.map((group) => (
                      <React.Fragment key={group.category}>
                        <tr className="bg-teal-50/50">
                          <td
                            colSpan={5}
                            className="px-4 py-2 text-xs font-bold tracking-wide text-teal-900"
                          >
                            {group.category}
                          </td>
                        </tr>
                        {group.items.map((def) => (
                          <tr key={def.key} className="transition hover:bg-slate-50/70">
                            <td className="px-4 py-3">
                              <div className="font-semibold text-slate-900">{def.label}</div>
                              <div className="mt-0.5 text-xs text-slate-500">{def.description}</div>
                            </td>
                            {ROLE_COLUMNS.map((col) => {
                              const checked = Boolean(rolePerms[col.role]?.[def.key]);
                              const isLocked =
                                col.role === 'ADMIN' && def.key === 'settings.manage';
                              return (
                                <td key={col.role} className="px-3 py-3 text-center">
                                  <div className="inline-flex items-center justify-center">
                                    <button
                                      type="button"
                                      role="switch"
                                      aria-checked={checked}
                                      aria-label={`${def.label} - ${col.label}`}
                                      disabled={isLocked}
                                      title={
                                        isLocked
                                          ? 'ไม่สามารถปิดสิทธิ์ตั้งค่าระบบของ ADMIN ได้ เพื่อป้องกันการล็อกตัวเองออกจากระบบ'
                                          : `${col.label}: ${checked ? 'เปิดใช้งาน' : 'ปิดใช้งาน'}`
                                      }
                                      onClick={() => handleTogglePermission(col.role, def.key)}
                                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-teal-500 focus:ring-offset-1 ${
                                        checked ? 'bg-teal-600' : 'bg-slate-300'
                                      } ${
                                        isLocked
                                          ? 'cursor-not-allowed opacity-60'
                                          : 'cursor-pointer'
                                      }`}
                                    >
                                      <span
                                        className={`pointer-events-none flex h-5 w-5 transform items-center justify-center rounded-full bg-white shadow transition ${
                                          checked ? 'translate-x-5' : 'translate-x-0'
                                        }`}
                                      >
                                        {isLocked && <Lock className="h-2.5 w-2.5 text-teal-700" />}
                                      </span>
                                    </button>
                                  </div>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <div className="text-xs text-slate-500">
                {modifiedRoles.length > 0 ? (
                  <span className="font-semibold text-amber-700">
                    มีการแก้ไขที่ยังไม่บันทึก ({modifiedRoles.length} บทบาท:{' '}
                    {modifiedRoles.join(', ')})
                  </span>
                ) : permSavedOk ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" />
                    บันทึกสิทธิ์การใช้งานเรียบร้อยแล้ว
                  </span>
                ) : (
                  <span>สิทธิ์การใช้งานทั้งหมดเป็นปัจจุบัน</span>
                )}
              </div>
              <button
                type="button"
                disabled={permSaving || modifiedRoles.length === 0}
                onClick={handleSavePermissions}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {permSaving ? 'กำลังบันทึก...' : 'บันทึกสิทธิ์การใช้งาน'}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
