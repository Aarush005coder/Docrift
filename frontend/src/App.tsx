import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './features/auth/AuthProvider';
import { HomeUploadPage } from './pages/HomeUploadPage';
import { LoginPage, PasswordResetPage, RegisterPage } from './pages/AuthPages';
import { DashboardPage } from './pages/DashboardPage';
import { ProcessingPage } from './pages/ProcessingPage';
import { ImageManagementPage } from './pages/ImageManagementPage';
import { ExportPage } from './pages/ExportPage';
import { SettingsPage } from './pages/SettingsPage';
import { TemplatesPage } from './pages/TemplatesPage';
import { ErrorPage } from './pages/ErrorPage';

// Lazy-load heavy Tiptap + Mermaid editor bundle
const DocumentEditorPage = lazy(() =>
  import('./pages/DocumentEditorPage').then((m) => ({ default: m.DocumentEditorPage })),
);

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="min-h-screen bg-light-surface flex items-center justify-center font-body text-body-md text-light-on-surface-variant">
        Loading workspace...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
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
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/password-reset" element={<PasswordResetPage />} />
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
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}
