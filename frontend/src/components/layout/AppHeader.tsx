import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { Button } from '../common/StitchPrimitives';

interface AppHeaderProps {
  activeStep?: 1 | 2 | 3;
  rightSlot?: ReactNode;
  userEmail?: string;
  onLogout?: () => void;
}

const STEP_LABELS: Record<1 | 2 | 3, string> = {
  1: '1. Upload',
  2: '2. Review',
  3: '3. Export',
};

export function AppHeader({ activeStep, rightSlot, userEmail, onLogout }: AppHeaderProps) {
  const { pathname } = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems = [
    { to: '/dashboard', label: 'Dashboard' },
    { to: '/templates', label: 'Templates' },
    { to: '/history', label: 'History' },
    { to: '/settings', label: 'Settings' },
  ];

  const signedOutNavItems = [
    { href: '/#features', label: 'Features' },
    { href: '/#how-it-works', label: 'How It Works' },
    { to: '/templates', label: 'Templates' },
    { href: '/#security', label: 'Security' },
  ];

  return (
    <header className="w-full border-b border-light-outline-variant bg-light-surface-container-lowest/95 backdrop-blur-sm sticky top-0 z-30 shrink-0">
      <div className="max-w-[1280px] mx-auto px-3 sm:px-6 h-[56px] md:h-[64px] flex items-center justify-between gap-2 md:gap-4 min-w-0">
        {/* Left: Branding & Primary Navigation */}
        <div className="flex items-center gap-2 lg:gap-4 min-w-0 shrink-0">
          <Link
            to="/"
            className="inline-flex items-center gap-2 h-9 px-1 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary shrink-0"
          >
            <img
              src="/docrift-logo.png"
              alt="Docrift logo"
              className="w-[28px] h-[28px] object-contain shrink-0"
            />
            <span className="font-title text-title-md text-light-on-surface tracking-tight whitespace-nowrap">
              Docrift
            </span>
          </Link>
          {userEmail ? (
            <nav aria-label="Primary" className="hidden md:flex items-center gap-1 min-w-0">
              {navItems.map((item) => {
                const isActive = pathname === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    aria-current={isActive ? 'page' : undefined}
                    className={`inline-flex items-center h-9 px-2.5 lg:px-3 rounded-md font-label text-label-md whitespace-nowrap transition-colors duration-state-change ${
                      isActive
                        ? 'bg-light-surface-container-low text-light-primary font-semibold'
                        : 'text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          ) : (
            <nav aria-label="Landing navigation" className="hidden md:flex items-center gap-1 min-w-0">
              {signedOutNavItems.map((item) =>
                item.to ? (
                  <Link
                    key={item.label}
                    to={item.to}
                    className={`inline-flex items-center h-9 px-2.5 lg:px-3 rounded-md font-label text-label-md whitespace-nowrap transition-colors duration-state-change ${
                      pathname === item.to
                        ? 'bg-light-surface-container-low text-light-primary font-semibold'
                        : 'text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface'
                    }`}
                  >
                    {item.label}
                  </Link>
                ) : (
                  <a
                    key={item.label}
                    href={item.href}
                    className="inline-flex items-center h-9 px-2.5 lg:px-3 rounded-md font-label text-label-md text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface whitespace-nowrap transition-colors duration-state-change"
                  >
                    {item.label}
                  </a>
                ),
              )}
            </nav>
          )}
        </div>

        {/* Center: Workflow Step Context (spacious desktop only so left/right never collide) */}
        {activeStep && (
          <nav
            aria-label="Workflow steps"
            className="hidden xl:flex flex-1 min-w-0 items-center justify-center gap-2 whitespace-nowrap"
          >
            <span
              className={`font-label text-label-md ${
                activeStep === 1
                  ? 'text-light-primary px-3 py-1 rounded-full bg-light-surface-container-low'
                  : 'text-light-on-surface-variant'
              }`}
            >
              1. Upload
            </span>
            <span className="text-light-outline-variant">/</span>
            <span
              className={`font-label text-label-md ${
                activeStep === 2
                  ? 'text-light-primary px-3 py-1 rounded-full bg-light-surface-container-low'
                  : 'text-light-on-surface-variant'
              }`}
            >
              2. Review
            </span>
            <span className="text-light-outline-variant">/</span>
            <span
              className={`font-label text-label-md ${
                activeStep === 3
                  ? 'text-light-primary px-3 py-1 rounded-full bg-light-surface-container-low'
                  : 'text-light-on-surface-variant'
              }`}
            >
              3. Export
            </span>
          </nav>
        )}

        {/* Right: Contextual Actions & Account */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 min-w-0">
          {activeStep && !rightSlot && (
            <span className="md:hidden font-label text-label-md text-light-primary px-2.5 py-1 rounded-full bg-light-surface-container-low whitespace-nowrap">
              {STEP_LABELS[activeStep]}
            </span>
          )}
          {rightSlot && <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">{rightSlot}</div>}
          {userEmail ? (
            <>
              <Button
                variant="tertiary"
                size="sm"
                onClick={onLogout}
                className="hidden md:inline-flex h-9 whitespace-nowrap"
              >
                Sign out
              </Button>
              <button
                type="button"
                aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={mobileMenuOpen}
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-md border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low shrink-0"
              >
                {mobileMenuOpen ? (
                  <X className="w-[18px] h-[18px]" aria-hidden="true" />
                ) : (
                  <Menu className="w-[18px] h-[18px]" aria-hidden="true" />
                )}
              </button>
            </>
          ) : (
            <div className="flex items-center gap-1.5 shrink-0">
              <Link
                to="/login"
                className="inline-flex items-center justify-center h-9 px-3 sm:px-3.5 rounded-md border border-light-outline-variant font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low whitespace-nowrap transition-colors"
              >
                Sign in
              </Link>
              <Link
                to="/register"
                className="hidden sm:inline-flex items-center justify-center h-9 px-3.5 rounded-md bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container whitespace-nowrap transition-colors"
              >
                Get Started
              </Link>
              <button
                type="button"
                aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={mobileMenuOpen}
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-md border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low shrink-0"
              >
                {mobileMenuOpen ? (
                  <X className="w-[18px] h-[18px]" aria-hidden="true" />
                ) : (
                  <Menu className="w-[18px] h-[18px]" aria-hidden="true" />
                )}
              </button>
            </div>
          )}
        </div>
      </div>

      {!userEmail && mobileMenuOpen && (
        <nav
          aria-label="Mobile landing navigation"
          className="md:hidden border-t border-light-outline-variant bg-light-surface-container-lowest px-gutter-md py-gutter-sm flex flex-col gap-gutter-xs"
        >
          {signedOutNavItems.map((item) =>
            item.to ? (
              <Link
                key={item.label}
                to={item.to}
                onClick={() => setMobileMenuOpen(false)}
                className="px-gutter-sm py-gutter-xs rounded font-label text-label-md text-light-on-surface-variant hover:bg-light-surface-container-low"
              >
                {item.label}
              </Link>
            ) : (
              <a
                key={item.label}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="px-gutter-sm py-gutter-xs rounded font-label text-label-md text-light-on-surface-variant hover:bg-light-surface-container-low"
              >
                {item.label}
              </a>
            ),
          )}
          <Link
            to="/register"
            onClick={() => setMobileMenuOpen(false)}
            className="px-gutter-sm py-gutter-xs rounded font-label text-label-md text-light-primary hover:bg-light-surface-container-low"
          >
            Get Started
          </Link>
        </nav>
      )}

      {userEmail && mobileMenuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden border-t border-light-outline-variant bg-light-surface-container-lowest px-gutter-md py-gutter-sm flex flex-col gap-gutter-xs"
        >
          <Link
            to="/"
            onClick={() => setMobileMenuOpen(false)}
            aria-current={pathname === '/' ? 'page' : undefined}
            className={`px-gutter-sm py-gutter-xs rounded font-label text-label-md ${
              pathname === '/'
                ? 'bg-light-surface-container-low text-light-primary'
                : 'text-light-on-surface-variant hover:bg-light-surface-container-low'
            }`}
          >
            New Upload
          </Link>
          {navItems.map((item) => {
            const isActive = pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMobileMenuOpen(false)}
                aria-current={isActive ? 'page' : undefined}
                className={`px-gutter-sm py-gutter-xs rounded font-label text-label-md ${
                  isActive
                    ? 'bg-light-surface-container-low text-light-primary'
                    : 'text-light-on-surface-variant hover:bg-light-surface-container-low'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onLogout?.();
            }}
            className="text-left px-gutter-sm py-gutter-xs rounded font-label text-label-md text-light-error hover:bg-light-error-container"
          >
            Sign out
          </button>
        </nav>
      )}
    </header>
  );
}
