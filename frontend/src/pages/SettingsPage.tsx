import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppHeader } from '../components/layout/AppHeader';
import { Badge, Button, ConfirmDialog, StatusBanner } from '../components/common/StitchPrimitives';
import { useAuth } from '../features/auth/AuthProvider';
import { apiRequest, ApiError } from '../services/apiClient';
import type { AIMode, UserPreferences } from '../types/docupolish';

interface AISettingsResponse {
  ai_mode: AIMode;
  consent_granted: boolean;
  consent_text: string;
  ollama_enabled: boolean;
  ollama_installed_models: string[];
  openrouter_enabled: boolean;
  openrouter_active_model: string;
  approved_free_models: string[];
}

interface UsageResponse {
  date: string;
  user_requests_used: number;
  user_daily_limit: number;
  cache_hits: number;
  openrouter_enabled: boolean;
}

export function SettingsPage() {
  const { user, logout, refreshUser } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [aiMode, setAiMode] = useState<AIMode>('none');
  const [consentChecked, setConsentChecked] = useState(false);
  const [style, setStyle] = useState<UserPreferences['default_style']>('professional');
  const [density, setDensity] = useState<UserPreferences['default_density']>('balanced');
  const [pageSize, setPageSize] = useState<UserPreferences['default_page_size']>('A4');
  const [uiTheme, setUiTheme] = useState<'light' | 'dark'>('light');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; msg: string } | null>(null);

  const aiQuery = useQuery<AISettingsResponse>({
    queryKey: ['settings', 'ai'],
    queryFn: () => apiRequest('/api/settings/ai/'),
  });

  const prefQuery = useQuery<{ preferences: UserPreferences }>({
    queryKey: ['settings', 'preferences'],
    queryFn: () => apiRequest('/api/settings/preferences/'),
  });

  const usageQuery = useQuery<UsageResponse>({
    queryKey: ['settings', 'usage'],
    queryFn: () => apiRequest('/api/settings/usage/'),
  });

  useEffect(() => {
    if (aiQuery.data) {
      setAiMode(aiQuery.data.ai_mode);
      setConsentChecked(aiQuery.data.consent_granted);
    }
  }, [aiQuery.data]);

  useEffect(() => {
    if (prefQuery.data) {
      setStyle(prefQuery.data.preferences.default_style);
      setDensity(prefQuery.data.preferences.default_density);
      setPageSize(prefQuery.data.preferences.default_page_size);
      setUiTheme(prefQuery.data.preferences.ui_theme || 'light');
    }
  }, [prefQuery.data]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      await apiRequest('/api/settings/ai/', {
        method: 'PATCH',
        body: JSON.stringify({
          ai_mode: aiMode,
          cloud_consent_granted: consentChecked,
        }),
      });
      await apiRequest('/api/settings/preferences/', {
        method: 'PATCH',
        body: JSON.stringify({
          default_style: style,
          default_density: density,
          default_page_size: pageSize,
          ui_theme: uiTheme,
        }),
      });
      document.documentElement.classList.toggle('dark', uiTheme === 'dark');
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['settings'] });
      await refreshUser();
      setNotice({ tone: 'success', msg: 'Settings and privacy preferences saved.' });
    },
    onError: (err) => {
      setNotice({
        tone: 'error',
        msg: err instanceof ApiError ? err.message : 'Unable to save settings.',
      });
    },
  });

  return (
    <div className="min-h-screen bg-light-surface flex flex-col">
      <AppHeader userEmail={user?.email} onLogout={logout} />
      <main className="flex-1 w-full max-w-[820px] mx-auto px-gutter-md md:px-page-margin py-gutter-xl flex flex-col gap-gutter-lg">
        <div>
          <h1 className="font-headline text-headline-lg text-light-on-surface">
            Settings & AI Privacy
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Account: {user?.email} · Configure default formatting and zero-cost AI controls.
          </p>
        </div>

        {notice && (
          <StatusBanner
            tone={notice.tone}
            message={notice.msg}
            onDismiss={() => setNotice(null)}
          />
        )}

        <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md">
          <h2 className="font-title text-title-md text-light-on-surface">Document Defaults</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
            <label className="flex flex-col gap-gutter-xs font-label text-label-md text-light-on-surface-variant">
              Default style
              <select
                value={style}
                onChange={(e) => setStyle(e.target.value as UserPreferences['default_style'])}
                className="rounded border border-light-outline-variant px-gutter-sm py-gutter-xs text-light-on-surface"
              >
                <option value="professional">Professional</option>
                <option value="academic">Academic</option>
                <option value="minimal">Minimal</option>
                <option value="creative">Creative</option>
              </select>
            </label>
            <label className="flex flex-col gap-gutter-xs font-label text-label-md text-light-on-surface-variant">
              Visual density
              <select
                value={density}
                onChange={(e) => setDensity(e.target.value as UserPreferences['default_density'])}
                className="rounded border border-light-outline-variant px-gutter-sm py-gutter-xs text-light-on-surface"
              >
                <option value="light">Light</option>
                <option value="balanced">Balanced</option>
                <option value="rich">Rich</option>
              </select>
            </label>
            <label className="flex flex-col gap-gutter-xs font-label text-label-md text-light-on-surface-variant">
              Page size
              <select
                value={pageSize}
                onChange={(e) => setPageSize(e.target.value as UserPreferences['default_page_size'])}
                className="rounded border border-light-outline-variant px-gutter-sm py-gutter-xs text-light-on-surface"
              >
                <option value="A4">A4</option>
                <option value="Letter">Letter</option>
              </select>
            </label>
          </div>
        </section>

        <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h2 className="font-title text-title-md text-light-on-surface">AI Mode & Consent</h2>
            <Badge variant="status">Zero Paid APIs</Badge>
          </div>

          <div className="flex flex-col gap-gutter-sm">
            <label className="flex items-start gap-gutter-sm p-gutter-sm rounded border border-light-outline-variant cursor-pointer">
              <input
                type="radio"
                name="ai_mode"
                checked={aiMode === 'none'}
                onChange={() => setAiMode('none')}
                className="mt-1"
              />
              <div>
                <p className="font-title text-title-sm text-light-on-surface">
                  Rule-based only (No AI)
                </p>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  100% offline deterministic analysis. Your document text never leaves this server.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-gutter-sm p-gutter-sm rounded border border-light-outline-variant cursor-pointer">
              <input
                type="radio"
                name="ai_mode"
                checked={aiMode === 'local_only'}
                onChange={() => setAiMode('local_only')}
                className="mt-1"
              />
              <div>
                <p className="font-title text-title-sm text-light-on-surface">
                  Local AI only (Ollama)
                </p>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Uses locally installed Ollama models only (
                  {aiQuery.data?.ollama_installed_models.length
                    ? aiQuery.data.ollama_installed_models.join(', ')
                    : 'none detected or Ollama disabled'}
                  ).
                </p>
              </div>
            </label>

            <label className="flex items-start gap-gutter-sm p-gutter-sm rounded border border-light-outline-variant cursor-pointer">
              <input
                type="radio"
                name="ai_mode"
                checked={aiMode === 'cloud_with_consent'}
                onChange={() => setAiMode('cloud_with_consent')}
                className="mt-1"
              />
              <div>
                <p className="font-title text-title-sm text-light-on-surface">
                  Cloud AI (OpenRouter Free Models with consent)
                </p>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Strictly limited to server-allowlisted :free zero-price models with{' '}
                  <code>data_collection: &quot;deny&quot;</code>.
                </p>
              </div>
            </label>
          </div>

          <label className="flex items-start gap-gutter-sm p-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant cursor-pointer">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="mt-1"
            />
            <span className="font-body text-body-sm text-light-on-surface">
              {aiQuery.data?.consent_text ||
                'I understand that free cloud model providers may log or train on inputs if a zero-collection route is unavailable (DocuPolish requests data_collection: deny and falls back to rule-based analysis).'}
            </span>
          </label>

          {usageQuery.data && (
            <div className="pt-gutter-sm border-t border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm font-body text-body-sm text-light-on-surface-variant">
              <span>
                Today&apos;s Cloud AI Usage:{' '}
                <strong className="text-light-on-surface tabular-nums">
                  {usageQuery.data.user_requests_used} / {usageQuery.data.user_daily_limit}
                </strong>{' '}
                requests
              </span>
              <span className="tabular-nums">Cache hits saved: {usageQuery.data.cache_hits}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <label className="inline-flex items-center gap-gutter-xs font-label text-label-md text-light-on-surface">
              <input
                type="checkbox"
                checked={uiTheme === 'dark'}
                onChange={(e) => {
                  const next = e.target.checked ? 'dark' : 'light';
                  setUiTheme(next);
                  document.documentElement.classList.toggle('dark', next === 'dark');
                }}
              />
              <span>Dark mode app shell [V1]</span>
            </label>
            <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Saving...' : 'Save Preferences'}
            </Button>
          </div>
        </section>

        <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md">
          <h2 className="font-title text-title-md text-light-on-surface">
            Your Data & Account [V1]
          </h2>
          <div className="flex flex-wrap items-center gap-gutter-md">
            <Button
              variant="secondary"
              onClick={async () => {
                const res = await fetch('/api/account/export-data/', {
                  method: 'POST',
                  credentials: 'include',
                });
                if (res.ok) {
                  const blob = await res.blob();
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'docupolish_account_data.zip';
                  a.click();
                  URL.revokeObjectURL(url);
                }
              }}
            >
              Download My Data (ZIP)
            </Button>
            <Button variant="danger" onClick={() => setConfirmDeleteOpen(true)}>
              Delete My Account
            </Button>
          </div>
        </section>
      </main>

      <ConfirmDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title="Permanently delete your account?"
        description="This immediately removes your profile, all documents, and stored files. This cannot be undone."
        confirmLabel="Delete Account"
        destructive
        onConfirm={async () => {
          await apiRequest('/api/account/', { method: 'DELETE' });
          await refreshUser();
          navigate('/');
        }}
      />
    </div>
  );
}
