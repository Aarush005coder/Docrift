import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { AudienceSelector } from '../../../components/upload/AudienceSelector';
import {
  DEFAULT_AUDIENCE_PROFILE,
  formatAudienceLabel,
} from '../../audience/audienceCatalog';
import { apiRequest, ApiError } from '../../../services/apiClient';
import type {
  AudienceProfile,
  DocumentStyleKey,
  GeneralSettings,
  UserPreferences,
} from '../../../types/docupolish';
import { SectionActionBar, SettingsCard, ToggleSwitchRow } from '../settingsShared';

const DEFAULT_GENERAL: GeneralSettings = {
  default_language: 'en',
  default_landing_page: '/dashboard',
  default_processing_mode: 'auto',
  autosave_enabled: true,
  confirm_before_delete: true,
};

export function GeneralPreferencesSection({
  prefs,
  onSuccess,
  onError,
}: {
  prefs: UserPreferences;
  onSuccess: (msg: string) => Promise<void> | void;
  onError: (msg: string) => void;
}) {
  const [style, setStyle] = useState<DocumentStyleKey>(prefs.default_style);
  const [density, setDensity] = useState<UserPreferences['default_density']>(prefs.default_density);
  const [audienceProfile, setAudienceProfile] = useState<AudienceProfile>(
    prefs.audience_profile_json?.audience_type
      ? prefs.audience_profile_json
      : DEFAULT_AUDIENCE_PROFILE,
  );
  const [general, setGeneral] = useState<GeneralSettings>({
    ...DEFAULT_GENERAL,
    ...(prefs.general_settings_json || {}),
  });
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setStyle(prefs.default_style);
    setDensity(prefs.default_density);
    if (prefs.audience_profile_json?.audience_type) {
      setAudienceProfile(prefs.audience_profile_json);
    }
    setGeneral({ ...DEFAULT_GENERAL, ...(prefs.general_settings_json || {}) });
    setDirty(false);
  }, [prefs]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/settings/preferences/', {
        method: 'PATCH',
        body: JSON.stringify({
          default_style: style,
          default_density: density,
          default_audience: formatAudienceLabel(audienceProfile),
          audience_profile_json: audienceProfile,
          general_settings_json: general,
        }),
      }),
    onSuccess: async () => {
      setDirty(false);
      await onSuccess('General preferences saved for upcoming documents.');
    },
    onError: (err) =>
      onError(err instanceof ApiError ? err.message : 'Failed to save preferences.'),
  });

  const resetMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/settings/preferences/reset/', { method: 'POST', body: '{}' }),
    onSuccess: async () => {
      setDirty(false);
      await onSuccess('General preferences restored to defaults.');
    },
    onError: (err) =>
      onError(err instanceof ApiError ? err.message : 'Failed to reset preferences.'),
  });

  return (
    <div className="flex flex-col gap-gutter-lg">
      <SettingsCard
        title="General Application Behaviour"
        description="Customize defaults used when uploading new documents. Existing documents remain unchanged."
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
          <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
            Default Interface Language
            <select
              aria-label="Default language"
              value={general.default_language}
              onChange={(e) => {
                setGeneral((g) => ({
                  ...g,
                  default_language: e.target.value as GeneralSettings['default_language'],
                }));
                setDirty(true);
              }}
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
            >
              <option value="en">English</option>
              <option value="hi">Hindi / Devanagari</option>
              <option value="es">Spanish</option>
              <option value="fr">French</option>
              <option value="de">German</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
            Default Landing Page After Sign-In
            <select
              aria-label="Default landing page"
              value={general.default_landing_page}
              onChange={(e) => {
                setGeneral((g) => ({
                  ...g,
                  default_landing_page: e.target.value as GeneralSettings['default_landing_page'],
                }));
                setDirty(true);
              }}
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
            >
              <option value="/dashboard">Dashboard</option>
              <option value="/">Home &amp; Upload</option>
              <option value="/templates">Templates</option>
              <option value="/settings">Settings</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
            Default Processing Mode
            <select
              aria-label="Default document processing mode"
              value={general.default_processing_mode}
              onChange={(e) => {
                setGeneral((g) => ({
                  ...g,
                  default_processing_mode: e.target.value as 'auto' | 'manual',
                }));
                setDirty(true);
              }}
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
            >
              <option value="auto">Automatically Enhance Document</option>
              <option value="manual">Suggest Visuals for Manual Review</option>
            </select>
          </label>

          <div className="grid grid-cols-2 gap-gutter-sm">
            <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
              Default Theme Style
              <select
                aria-label="Default document style"
                value={style}
                onChange={(e) => {
                  setStyle(e.target.value as DocumentStyleKey);
                  setDirty(true);
                }}
                className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
              >
                <option value="professional">Professional</option>
                <option value="academic">Academic</option>
                <option value="minimal">Minimal</option>
                <option value="creative">Creative</option>
              </select>
            </label>

            <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
              Visual Density
              <select
                aria-label="Default visual density"
                value={density}
                onChange={(e) => {
                  setDensity(e.target.value as UserPreferences['default_density']);
                  setDirty(true);
                }}
                className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
              >
                <option value="light">Text Focused (Light)</option>
                <option value="balanced">Balanced</option>
                <option value="rich">More Visuals (Rich)</option>
              </select>
            </label>
          </div>
        </div>

        <div className="pt-gutter-sm border-t border-light-outline-variant flex flex-col gap-1">
          <ToggleSwitchRow
            id="pref-autosave"
            label="Autosave document edits"
            description="Automatically persist text edits, visual positions, and formatting versions."
            checked={general.autosave_enabled}
            onChange={(val) => {
              setGeneral((g) => ({ ...g, autosave_enabled: val }));
              setDirty(true);
            }}
          />
          <ToggleSwitchRow
            id="pref-confirm-delete"
            label="Confirm before deleting content"
            description="Require explicit confirmation before removing blocks, visuals, or documents."
            checked={general.confirm_before_delete}
            onChange={(val) => {
              setGeneral((g) => ({ ...g, confirm_before_delete: val }));
              setDirty(true);
            }}
          />
        </div>
      </SettingsCard>

      <SettingsCard
        title="Default Education Level & Audience"
        description="Pre-selects your target audience when creating or uploading new documents."
      >
        <AudienceSelector
          compact
          value={audienceProfile}
          onChange={(next) => {
            setAudienceProfile(next);
            setDirty(true);
          }}
        />

        <SectionActionBar
          dirty={dirty}
          saving={saveMutation.isPending || resetMutation.isPending}
          onRestoreDefaults={() => resetMutation.mutate()}
          onCancel={() => {
            setStyle(prefs.default_style);
            setDensity(prefs.default_density);
            setGeneral({ ...DEFAULT_GENERAL, ...(prefs.general_settings_json || {}) });
            if (prefs.audience_profile_json?.audience_type) {
              setAudienceProfile(prefs.audience_profile_json);
            }
            setDirty(false);
          }}
          onSave={() => saveMutation.mutate()}
        />
      </SettingsCard>
    </div>
  );
}
