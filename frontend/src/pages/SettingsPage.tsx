import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Bell,
  Cpu,
  Database,
  FileText,
  Info,
  Lock,
  Palette,
  ShieldCheck,
  SlidersHorizontal,
  User,
} from 'lucide-react';
import { AppHeader } from '../components/layout/AppHeader';
import { ConfirmDialog, StatusBanner } from '../components/common/StitchPrimitives';
import { useAuth } from '../features/auth/AuthProvider';
import { AboutSection } from '../features/settings/sections/AboutSection';
import { AIModelsSection } from '../features/settings/sections/AIModelsSection';
import { AppearanceSection } from '../features/settings/sections/AppearanceSection';
import { DataManagementSection } from '../features/settings/sections/DataManagementSection';
import { DocumentDefaultsSection } from '../features/settings/sections/DocumentDefaultsSection';
import { GeneralPreferencesSection } from '../features/settings/sections/GeneralPreferencesSection';
import { NotificationsSection } from '../features/settings/sections/NotificationsSection';
import { PrivacyDataSection } from '../features/settings/sections/PrivacyDataSection';
import { ProfileSection } from '../features/settings/sections/ProfileSection';
import { SecuritySection } from '../features/settings/sections/SecuritySection';
import { UsageLimitsSection } from '../features/settings/sections/UsageLimitsSection';
import type { SettingsCategoryKey } from '../features/settings/settingsShared';
import { apiRequest, ensureCsrfToken, resolveApiUrl } from '../services/apiClient';

const CATEGORIES: Array<{
  key: SettingsCategoryKey;
  label: string;
  subtitle: string;
  Icon: typeof User;
}> = [
  { key: 'profile', label: 'Profile', subtitle: 'Name, avatar & contact', Icon: User },
  {
    key: 'preferences',
    label: 'Preferences',
    subtitle: 'Audience, language & defaults',
    Icon: SlidersHorizontal,
  },
  {
    key: 'document-defaults',
    label: 'Document Defaults',
    subtitle: 'Margins, fonts & visuals',
    Icon: FileText,
  },
  {
    key: 'ai-models',
    label: 'AI & Models',
    subtitle: 'OpenRouter :free & Ollama',
    Icon: Cpu,
  },
  {
    key: 'privacy',
    label: 'Privacy & Data',
    subtitle: 'Consent & retention rules',
    Icon: ShieldCheck,
  },
  {
    key: 'appearance',
    label: 'Appearance',
    subtitle: 'Theme, scale & motion',
    Icon: Palette,
  },
  {
    key: 'notifications',
    label: 'Notifications',
    subtitle: 'Workflow & status alerts',
    Icon: Bell,
  },
  {
    key: 'security',
    label: 'Security',
    subtitle: 'Password & active sessions',
    Icon: Lock,
  },
  {
    key: 'usage',
    label: 'Usage & Limits',
    subtitle: 'Real quotas & activity',
    Icon: BarChart3,
  },
  {
    key: 'data',
    label: 'Data Management',
    subtitle: 'Storage, cache & backups',
    Icon: Database,
  },
  {
    key: 'about',
    label: 'About Docrift',
    subtitle: 'Engines & architecture',
    Icon: Info,
  },
];

export function SettingsPage() {
  const { user, logout, refreshUser } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialCat = (searchParams.get('tab') as SettingsCategoryKey) || 'preferences';
  const [activeCategory, setActiveCategory] = useState<SettingsCategoryKey>(
    CATEGORIES.some((c) => c.key === initialCat) ? initialCat : 'preferences',
  );
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; msg: string } | null>(null);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);

  const selectCategory = (key: SettingsCategoryKey) => {
    setActiveCategory(key);
    setNotice(null);
    setSearchParams({ tab: key }, { replace: true });
  };

  const handleSuccess = async (msg: string) => {
    setNotice({ tone: 'success', msg });
    await queryClient.invalidateQueries({ queryKey: ['settings'] });
    await refreshUser();
  };

  const handleError = (msg: string) => {
    setNotice({ tone: 'error', msg });
  };

  const handleExportZip = async () => {
    try {
      const csrf = await ensureCsrfToken();
      const res = await fetch(resolveApiUrl('/api/settings/export-data/'), {
        method: 'POST',
        credentials: 'include',
        headers: csrf ? { 'X-CSRFToken': csrf } : {},
      });
      if (!res.ok) {
        handleError('Unable to export personal archive right now.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'docrift_account_data.zip';
      a.click();
      URL.revokeObjectURL(url);
      setNotice({ tone: 'success', msg: 'Personal data archive downloaded.' });
    } catch {
      handleError('Failed to download personal data archive.');
    }
  };

  if (!user) return null;

  const currentMeta = CATEGORIES.find((c) => c.key === activeCategory) || CATEGORIES[0];

  return (
    <div className="min-h-screen bg-light-surface text-light-on-surface flex flex-col">
      <AppHeader userEmail={user.email} onLogout={logout} />

      <main className="flex-1 w-full max-w-[1180px] mx-auto px-gutter-md md:px-page-margin py-gutter-xl flex flex-col gap-gutter-lg">
        <div className="flex flex-wrap items-end justify-between gap-gutter-sm border-b border-light-outline-variant pb-gutter-md">
          <div>
            <h1 className="font-headline text-headline-lg text-light-on-surface">
              Settings &amp; Control Center
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Signed in as <strong className="text-light-on-surface">{user.email}</strong> · Every
              preference persists cleanly to your account.
            </p>
          </div>
          <span className="font-label text-label-md text-light-primary bg-light-surface-container-low border border-light-outline-variant px-3 py-1 rounded-full">
            {currentMeta.label}
          </span>
        </div>

        {/* Mobile Category Selector (< lg) */}
        <div className="lg:hidden">
          <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
            Settings Section
            <select
              aria-label="Settings navigation category"
              value={activeCategory}
              onChange={(e) => selectCategory(e.target.value as SettingsCategoryKey)}
              className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-label text-label-lg text-light-on-surface"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat.key} value={cat.key}>
                  {cat.label} — {cat.subtitle}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-gutter-xl items-start">
          {/* LEFT SIDEBAR NAVIGATION (Desktop) */}
          <nav
            aria-label="Settings categories"
            className="hidden lg:flex flex-col gap-1 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-sm sticky top-gutter-md"
          >
            {CATEGORIES.map(({ key, label, subtitle, Icon }) => {
              const active = activeCategory === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => selectCategory(key)}
                  className={`w-full text-left px-gutter-sm py-2 rounded flex items-start gap-gutter-sm transition-colors duration-state-change ${
                    active
                      ? 'bg-light-surface-container-low text-light-primary border border-light-primary/25'
                      : 'text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface border border-transparent'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      active ? 'text-light-primary' : 'text-light-on-surface-variant'
                    }`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="font-label text-label-md leading-tight">{label}</div>
                    <div className="font-body text-body-sm text-light-on-surface-variant truncate">
                      {subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </nav>

          {/* RIGHT SETTINGS PANEL */}
          <div className="min-w-0 flex flex-col gap-gutter-lg">
            {notice && (
              <StatusBanner
                tone={notice.tone}
                message={notice.msg}
                onDismiss={() => setNotice(null)}
              />
            )}

            {activeCategory === 'profile' && (
              <ProfileSection
                user={user}
                onSuccess={handleSuccess}
                onError={handleError}
                onOpenSecurity={() => selectCategory('security')}
              />
            )}

            {activeCategory === 'preferences' && (
              <GeneralPreferencesSection
                prefs={user.preferences}
                onSuccess={handleSuccess}
                onError={handleError}
              />
            )}

            {activeCategory === 'document-defaults' && (
              <DocumentDefaultsSection onSuccess={handleSuccess} onError={handleError} />
            )}

            {activeCategory === 'ai-models' && (
              <AIModelsSection onSuccess={handleSuccess} onError={handleError} />
            )}

            {activeCategory === 'privacy' && (
              <PrivacyDataSection
                onSuccess={handleSuccess}
                onError={handleError}
                onTriggerExportZip={handleExportZip}
                onRequestDeleteAccount={() => setConfirmDeleteAccount(true)}
              />
            )}

            {activeCategory === 'appearance' && (
              <AppearanceSection onSuccess={handleSuccess} onError={handleError} />
            )}

            {activeCategory === 'notifications' && (
              <NotificationsSection onSuccess={handleSuccess} onError={handleError} />
            )}

            {activeCategory === 'security' && (
              <SecuritySection
                user={user}
                onSuccess={handleSuccess}
                onError={handleError}
                onLogout={logout}
                onRequestDeleteAccount={() => setConfirmDeleteAccount(true)}
              />
            )}

            {activeCategory === 'usage' && <UsageLimitsSection />}

            {activeCategory === 'data' && (
              <DataManagementSection
                onSuccess={handleSuccess}
                onError={handleError}
                onTriggerExportZip={handleExportZip}
                onRequestDeleteAccount={() => setConfirmDeleteAccount(true)}
              />
            )}

            {activeCategory === 'about' && <AboutSection />}
          </div>
        </div>
      </main>

      <ConfirmDialog
        open={confirmDeleteAccount}
        onOpenChange={setConfirmDeleteAccount}
        title="Permanently delete your account?"
        description="This immediately removes your profile, all stored documents, generated visuals, exports, and uploaded images. This cannot be undone."
        confirmLabel="Delete Account"
        destructive
        onConfirm={async () => {
          await apiRequest('/api/settings/account/', { method: 'DELETE' });
          await refreshUser();
          navigate('/');
        }}
      />
    </div>
  );
}
