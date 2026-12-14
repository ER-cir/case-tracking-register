import {
  AlertCircle,
  ArrowRight,
  Lock,
  QrCode,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

export function LoginPage() {
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (user) {
      navigate('/', { replace: true });
    }
  }, [user, navigate]);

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

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-slate-50 via-teal-50/40 to-slate-100 px-4 py-10">
      <div className="w-full max-w-md space-y-5">
        {/* Hospital Branding Header */}
        <div className="text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-white p-2 shadow-sm ring-1 ring-slate-200/80">
            <img
              src="/logo-cho-airong.png"
              alt="ตราโรงพยาบาลเจาะไอร้อง"
              className="h-full w-full object-contain"
            />
          </div>
          <h1 className="mt-4 font-display text-xl font-bold text-slate-900">
            ระบบติดตามสถานะใบคดี
          </h1>
          <p className="mt-1 text-xs font-medium text-teal-700">
            โรงพยาบาลเจาะไอร้อง • งานนิติเวช / ห้องฉุกเฉิน
          </p>
        </div>

        {/* Login Form Card */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-soft sm:p-8">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-teal-700" />
            <h2 className="font-display text-lg font-bold text-slate-900">เข้าสู่ระบบเจ้าหน้าที่</h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            สำหรับเจ้าหน้าที่ตำรวจ พยาบาล และแพทย์เวร กรอกชื่อผู้ใช้และรหัสผ่านเพื่อเข้าใช้งาน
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
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="กรอกชื่อผู้ใช้งาน"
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
                  autoComplete="current-password"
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
        </div>

        {/* Public Track CTA */}
        <Link
          to="/track"
          className="flex w-full items-center justify-between gap-3 rounded-2xl border border-teal-200/80 bg-white/90 px-5 py-3.5 text-xs font-semibold text-teal-800 shadow-soft transition hover:border-teal-400 hover:bg-teal-50/60"
        >
          <span className="inline-flex items-center gap-2.5">
            <QrCode className="h-4 w-4 text-teal-700" />
            ตรวจสอบสถานะใบคดีสำหรับตำรวจ (ไม่ต้องล็อกอิน)
          </span>
          <ArrowRight className="h-4 w-4 shrink-0" />
        </Link>
      </div>
    </div>
  );
}
