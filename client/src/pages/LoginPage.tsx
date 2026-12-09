import {
  AlertCircle,
  ArrowRight,
  Lock,
  QrCode,
  Stethoscope,
  User as UserIcon,
  UserCheck,
  Users,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { RoleBadge } from '../components/StatusBadge';
import { useAuth } from '../contexts/AuthContext';
import type { DemoAccount } from '../types';

const FALLBACK_ACCOUNTS: DemoAccount[] = [
  { username: 'police1', full_name: 'ร.ต.อ. สมชาย รักษาธรรม', role: 'POLICE', department: 'สน.พญาไท' },
  { username: 'nurse1', full_name: 'พว. วิภาดา ใจดี', role: 'NURSE', department: 'แผนกนิติเวช/ER' },
  { username: 'doctor1', full_name: 'นพ. ธนกร เก่งการแพทย์', role: 'DOCTOR', department: 'แพทย์เวรศัลยกรรม', is_on_duty: 1 },
  { username: 'doctor2', full_name: 'พญ. ปิยะดา สุขสันต์', role: 'DOCTOR', department: 'แพทย์เวรนิติเวช', is_on_duty: 1 },
];

export function LoginPage() {
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>(FALLBACK_ACCOUNTS);

  useEffect(() => {
    if (user) {
      navigate('/', { replace: true });
    }
  }, [user, navigate]);

  useEffect(() => {
    api
      .getDemoAccounts()
      .then((res) => {
        if (res.accounts && res.accounts.length > 0) {
          setDemoAccounts(res.accounts);
        }
      })
      .catch(() => {
        // use fallback accounts if server is starting up
      });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(username.trim(), password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เข้าสู่ระบบไม่สำเร็จ');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickLogin = async (acc: DemoAccount) => {
    setError(null);
    setSubmitting(true);
    setUsername(acc.username);
    setPassword(acc.password || '123456');
    try {
      await login(acc.username, acc.password || '123456');
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เข้าสู่ระบบไม่สำเร็จ');
    } finally {
      setSubmitting(false);
    }
  };

  const getRoleIcon = (role: string) => {
    if (role === 'DOCTOR') return Stethoscope;
    if (role === 'NURSE') return UserCheck;
    return Users;
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-teal-50/40 to-slate-100 px-4 py-8 lg:py-12">
      <div className="mx-auto max-w-5xl">
        {/* Top Public Track CTA */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200/80 bg-white/90 px-5 py-3.5 shadow-soft backdrop-blur">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white p-1.5 shadow-sm ring-1 ring-slate-200/80">
              <img
                src="/logo-cho-airong.png"
                alt="ตราโรงพยาบาลเจาะไอร้อง"
                className="h-full w-full object-contain"
              />
            </div>
            <div>
              <div className="font-display text-base font-bold text-slate-900">
                ระบบติดตามสถานะใบคดี • โรงพยาบาลเจาะไอร้อง
              </div>
              <div className="text-xs text-slate-500">
                งานนิติเวช / ห้องฉุกเฉิน • เชื่อมโยงตำรวจ พยาบาล และแพทย์เวรแบบเรียลไทม์
              </div>
            </div>
          </div>
          <Link
            to="/track"
            className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-800"
          >
            <QrCode className="h-4 w-4" />
            ตรวจสอบสถานะใบคดีสำหรับตำรวจ (ไม่ต้องล็อกอิน)
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Login Form Card */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-soft lg:col-span-5 lg:p-8">
            <h1 className="font-display text-xl font-bold text-slate-900">เข้าสู่ระบบเจ้าหน้าที่</h1>
            <p className="mt-1 text-sm text-slate-500">
              กรอกชื่อผู้ใช้และรหัสผ่าน หรือเลือกบัญชีทดลองด้านขวาเพื่อเข้าใช้งานทันที
            </p>

            {error && (
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  ชื่อผู้ใช้ (Username)
                </label>
                <div className="relative">
                  <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="เช่น nurse1, doctor1, police1"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pl-10 pr-3.5 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:bg-white focus:ring-2 focus:ring-teal-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  รหัสผ่าน (Password)
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pl-10 pr-3.5 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:bg-white focus:ring-2 focus:ring-teal-500/20"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-60"
              >
                {submitting ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}
              </button>
            </form>

            <div className="mt-6 border-t border-slate-100 pt-4 text-center text-xs text-slate-500">
              รหัสผ่านสำหรับบัญชีทดลองทุกบทบาทคือ{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-semibold text-slate-700">
                123456
              </code>
            </div>
          </div>

          {/* Demo Quick-Switch Cards */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-soft lg:col-span-7 lg:p-8">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  ทดลองใช้งานด่วน (Demo Quick-Switch)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  คลิก 1 ครั้งเพื่อสลับบทบาททดสอบการทำงานตั้งแต่ตำรวจส่งใบคดีจนถึงส่งมอบเอกสาร
                </p>
              </div>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {demoAccounts.map((acc) => {
                const Icon = getRoleIcon(acc.role);
                return (
                  <button
                    key={acc.username}
                    type="button"
                    disabled={submitting}
                    onClick={() => handleQuickLogin(acc)}
                    className="group flex flex-col items-start rounded-xl border border-slate-200 bg-slate-50/50 p-4 text-left transition hover:border-teal-400 hover:bg-teal-50/40 hover:shadow-sm disabled:opacity-60"
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-teal-700 shadow-sm ring-1 ring-slate-200/70 group-hover:bg-teal-700 group-hover:text-white">
                        <Icon className="h-4 w-4" />
                      </div>
                      <RoleBadge role={acc.role} />
                    </div>
                    <div className="mt-3 font-semibold text-slate-900">{acc.full_name}</div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {acc.department || acc.station || '-'}
                    </div>
                    <div className="mt-3 flex w-full items-center justify-between border-t border-slate-200/70 pt-2.5 text-xs">
                      <span className="font-mono text-slate-500">@{acc.username}</span>
                      <span className="inline-flex items-center gap-1 font-semibold text-teal-700 group-hover:translate-x-0.5 transition">
                        เข้าใช้งาน <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
