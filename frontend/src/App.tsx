import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, isSafeRedirectPath, useAuth } from './features/auth/AuthProvider';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { HomeUploadPage } from './pages/HomeUploadPage';
import { LoginPage, PasswordResetPage, RegisterPage, VerifyOtpPage } from './pages/AuthPages';
import { DashboardPage } from './pages/DashboardPage';
import { ProcessingPage } from './pages/ProcessingPage';
import { ImageManagementPage } from './pages/ImageManagementPage';
import { ExportPage } from './pages/ExportPage';
import { SettingsPage } from './pages/SettingsPage';
import { TemplatesPage } from './pages/TemplatesPage';
import { HistoryPage } from './pages/HistoryPage';
import { ErrorPage } from './pages/ErrorPage';

// Lazy-load heavy Tiptap + Mermaid editor bundle
const DocumentEditorPage = lazy(() =>
  import('./pages/DocumentEditorPage').then((m) => ({ default: m.DocumentEditorPage })),
);

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const location = useLocation();
  if (isLoading) {
    return (
      <div className="min-h-[100dvh] bg-light-surface dark:bg-[#0B0D12] flex items-center justify-center font-body text-body-md text-light-on-surface-variant">
        Loading workspace...
      </div>
    );
  }
  if (!user) {
    const intended = `${location.pathname}${location.search || ''}`;
    const safeNext = isSafeRedirectPath(intended);
    const loginTarget = safeNext ? `/login?next=${encodeURIComponent(safeNext)}` : '/login';
    return <Navigate to={loginTarget} replace />;
  }
  return <>{children}</>;
}

function GuestOnlyAuth({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const location = useLocation();
  if (isLoading) {
    return (
      <div className="min-h-[100dvh] bg-[#FAF8FF] dark:bg-[#0B0D12] flex items-center justify-center font-body text-body-md text-light-on-surface-variant">
        Checking session...
      </div>
    );
  }
  if (user) {
    const params = new URLSearchParams(location.search);
    const nextParam = isSafeRedirectPath(params.get('next'));
    const fallbackLanding =
      isSafeRedirectPath(user.preferences?.general_settings_json?.default_landing_page) ||
      '/dashboard';
    return <Navigate to={nextParam || fallbackLanding} replace />;
  }
  return <>{children}</>;
}

function AppRoutes() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-light-surface flex items-center justify-center font-body text-body-md text-light-on-surface-variant">
          Loading view...
        </div>
      }
    >
      <Routes>
        <Route path="/" element={<HomeUploadPage />} />
        <Route
          path="/login"
          element={
            <GuestOnlyAuth>
              <LoginPage />
            </GuestOnlyAuth>
          }
        />
        <Route
          path="/register"
          element={
            <GuestOnlyAuth>
              <RegisterPage />
            </GuestOnlyAuth>
          }
        />
        <Route
          path="/verify-otp"
          element={
            <GuestOnlyAuth>
              <VerifyOtpPage />
            </GuestOnlyAuth>
          }
        />
        <Route
          path="/password-reset"
          element={
            <GuestOnlyAuth>
              <PasswordResetPage />
            </GuestOnlyAuth>
          }
        />
        <Route
          path="/dashboard"
          element={
            <RequireAuth>
              <DashboardPage />
            </RequireAuth>
          }
        />
        <Route
          path="/settings"
          element={
            <RequireAuth>
              <SettingsPage />
            </RequireAuth>
          }
        />
        <Route
          path="/templates"
          element={
            <RequireAuth>
              <TemplatesPage />
            </RequireAuth>
          }
        />
        <Route
          path="/history"
          element={
            <RequireAuth>
              <HistoryPage />
            </RequireAuth>
          }
        />
        <Route
          path="/documents/:id/processing"
          element={
            <RequireAuth>
              <ProcessingPage />
            </RequireAuth>
          }
        />
        <Route
          path="/documents/:id/editor"
          element={
            <RequireAuth>
              <DocumentEditorPage />
            </RequireAuth>
          }
        />
        <Route
          path="/documents/:id/images"
          element={
            <RequireAuth>
              <ImageManagementPage />
            </RequireAuth>
          }
        />
        <Route
          path="/documents/:id/export"
          element={
            <RequireAuth>
              <ExportPage />
            </RequireAuth>
          }
        />
        <Route path="*" element={<ErrorPage />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </ErrorBoundary>
  );
}
