import { ShieldAlert } from 'lucide-react';
import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { NotificationProvider } from './contexts/NotificationContext';

const AuditLogsPage = lazy(() =>
  import('./pages/AuditLogsPage').then((m) => ({ default: m.AuditLogsPage }))
);
const CaseDetailPage = lazy(() =>
  import('./pages/CaseDetailPage').then((m) => ({ default: m.CaseDetailPage }))
);
const CasesListPage = lazy(() =>
  import('./pages/CasesListPage').then((m) => ({ default: m.CasesListPage }))
);
const CreateCasePage = lazy(() =>
  import('./pages/CreateCasePage').then((m) => ({ default: m.CreateCasePage }))
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const DutyRosterPage = lazy(() =>
  import('./pages/DutyRosterPage').then((m) => ({ default: m.DutyRosterPage }))
);
const LoginPage = lazy(() =>
  import('./pages/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const PublicTrackPage = lazy(() =>
  import('./pages/PublicTrackPage').then((m) => ({ default: m.PublicTrackPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const UsersPage = lazy(() =>
  import('./pages/UsersPage').then((m) => ({ default: m.UsersPage }))
);

function PageLoader() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center text-sm text-slate-500">
      กำลังโหลดหน้าจอ...
    </div>
  );
}

function ProtectedRoute({
  children,
  permission,
  role,
}: {
  children: React.ReactNode;
  permission?: string;
  role?: string;
}) {
  const { user, loading, hasPermission } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        กำลังตรวจสอบสิทธิ์การใช้งาน...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if ((permission && !hasPermission(permission)) || (role && user.role !== role)) {
    return (
      <Layout>
        <div className="rounded-2xl border border-rose-200 bg-white p-10 text-center shadow-soft">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-500" />
          <h1 className="mt-3 font-display text-lg font-bold text-slate-900">
            ไม่มีสิทธิ์เข้าถึงหน้านี้
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            บัญชีของคุณไม่ได้รับอนุญาตให้ใช้งานฟังก์ชันนี้ กรุณาติดต่อผู้ดูแลระบบหากต้องการขอสิทธิ์เพิ่มเติม
          </p>
          <Link
            to="/"
            className="mt-5 inline-flex items-center rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
          >
            กลับไปหน้าแดชบอร์ด
          </Link>
        </div>
      </Layout>
    );
  }
  return <Layout>{children}</Layout>;
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <NotificationProvider>
          <Suspense fallback={<PageLoader />}>
            <Routes>
            {/* Public Routes */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/track" element={<PublicTrackPage />} />
            <Route path="/track/:code" element={<PublicTrackPage />} />

            {/* Authenticated Routes */}
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <DashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/cases"
              element={
                <ProtectedRoute>
                  <CasesListPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/cases/new"
              element={
                <ProtectedRoute permission="case.create">
                  <CreateCasePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/cases/:id"
              element={
                <ProtectedRoute>
                  <CaseDetailPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/duty"
              element={
                <ProtectedRoute permission="duty.manage">
                  <DutyRosterPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/users"
              element={
                <ProtectedRoute permission="users.manage">
                  <UsersPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/settings"
              element={
                <ProtectedRoute>
                  <SettingsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/audit-logs"
              element={
                <ProtectedRoute permission="audit.view">
                  <AuditLogsPage />
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </NotificationProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
