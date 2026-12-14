import { Link } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Button } from '../common/StitchPrimitives';

interface AppHeaderProps {
  activeStep?: 1 | 2 | 3;
  rightSlot?: ReactNode;
  userEmail?: string;
  onLogout?: () => void;
}

export function AppHeader({ activeStep, rightSlot, userEmail, onLogout }: AppHeaderProps) {
  return (
    <header className="w-full border-b border-light-outline-variant bg-light-surface-container-lowest">
      <div className="max-w-[1120px] mx-auto px-gutter-md md:px-page-margin h-[56px] md:h-[64px] flex items-center justify-between gap-gutter-md">
        <div className="flex items-center gap-gutter-md">
          <Link
            to="/"
            className="flex items-center gap-gutter-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary rounded"
          >
            <span className="w-[28px] h-[28px] rounded bg-light-primary text-light-on-primary inline-flex items-center justify-center">
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                auto_awesome_mosaic
              </span>
            </span>
            <span className="font-title text-title-md text-light-on-surface">DocuPolish</span>
          </Link>
          {userEmail && (
            <nav aria-label="Primary" className="hidden md:flex items-center gap-gutter-xs">
              <Link
                to="/dashboard"
                className="px-gutter-sm py-gutter-xs rounded font-label text-label-md text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface"
              >
                Dashboard
              </Link>
              <Link
                to="/templates"
                className="px-gutter-sm py-gutter-xs rounded font-label text-label-md text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface"
              >
                Templates
              </Link>
              <Link
                to="/settings"
                className="px-gutter-sm py-gutter-xs rounded font-label text-label-md text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface"
              >
                Settings
              </Link>
            </nav>
          )}
        </div>

        {activeStep && (
          <nav aria-label="Workflow steps" className="hidden md:flex items-center gap-gutter-md">
            <span
              className={`font-label text-label-md ${
                activeStep === 1
                  ? 'text-light-primary px-gutter-sm py-gutter-xs rounded-full bg-light-surface-container-low'
                  : 'text-light-on-surface-variant'
              }`}
            >
              1. Upload
            </span>
            <span className="text-light-outline-variant">/</span>
            <span
              className={`font-label text-label-md ${
                activeStep === 2
                  ? 'text-light-primary px-gutter-sm py-gutter-xs rounded-full bg-light-surface-container-low'
                  : 'text-light-on-surface-variant'
              }`}
            >
              2. Review
            </span>
            <span className="text-light-outline-variant">/</span>
            <span
              className={`font-label text-label-md ${
                activeStep === 3
                  ? 'text-light-primary px-gutter-sm py-gutter-xs rounded-full bg-light-surface-container-low'
                  : 'text-light-on-surface-variant'
              }`}
            >
              3. Export
            </span>
          </nav>
        )}

        <div className="flex items-center gap-gutter-sm">
          {rightSlot}
          {userEmail ? (
            <Button variant="tertiary" size="sm" onClick={onLogout}>
              Sign out
            </Button>
          ) : (
            <Link
              to="/login"
              className="inline-flex items-center px-gutter-md py-gutter-xs rounded border border-light-outline-variant font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
