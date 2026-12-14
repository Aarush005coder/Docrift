import { Link } from 'react-router-dom';
import { AppHeader } from '../components/layout/AppHeader';
import { useAuth } from '../features/auth/AuthProvider';

export function ErrorPage({
  code = '404',
  title = 'Page not found',
  description = 'This page or document may have been removed, or you do not have access to it.',
}: {
  code?: string;
  title?: string;
  description?: string;
}) {
  const { user, logout } = useAuth();
  return (
    <div className="min-h-screen bg-light-surface flex flex-col">
      <AppHeader userEmail={user?.email} onLogout={logout} />
      <main className="flex-1 flex items-center justify-center px-gutter-md py-section">
        <section className="w-full max-w-[460px] bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-xl text-center flex flex-col items-center gap-gutter-md">
          <span className="w-[48px] h-[48px] rounded-full bg-light-surface-container-low border border-light-outline-variant flex items-center justify-center text-light-primary">
            <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
              error_outline
            </span>
          </span>
          <span className="font-mono text-label-sm text-light-on-surface-variant">{code}</span>
          <h1 className="font-headline text-headline-md text-light-on-surface">{title}</h1>
          <p className="font-body text-body-md text-light-on-surface-variant">{description}</p>
          <Link
            to={user ? '/dashboard' : '/'}
            className="inline-flex items-center justify-center px-gutter-lg py-gutter-sm min-h-[40px] rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container"
          >
            {user ? 'Return to Dashboard' : 'Go to Home'}
          </Link>
        </section>
      </main>
    </div>
  );
}
