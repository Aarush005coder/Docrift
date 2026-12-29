import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { apiRequest, ApiError } from '../../../services/apiClient';
import type { AppearanceSettings } from '../../../types/docupolish';
import { applyAppearanceToDom, DEFAULT_APPEARANCE_SETTINGS } from '../appearanceRuntime';
import { SectionActionBar, SettingsCard, ToggleSwitchRow } from '../settingsShared';

export function AppearanceSection({
  onSuccess,
  onError,
}: {
  onSuccess: (msg: string) => Promise<void> | void;
  onError: (msg: string) => void;
}) {
  const [form, setForm] = useState<AppearanceSettings>(DEFAULT_APPEARANCE_SETTINGS);
  const [dirty, setDirty] = useState(false);

  const appearanceQuery = useQuery<{ appearance: AppearanceSettings }>({
    queryKey: ['settings', 'appearance'],
    queryFn: () => apiRequest('/api/settings/appearance/'),
  });

  useEffect(() => {
    if (appearanceQuery.data?.appearance && !dirty) {
      const next = { ...DEFAULT_APPEARANCE_SETTINGS, ...appearanceQuery.data.appearance };
      setForm(next);
      applyAppearanceToDom(next);
    }
  }, [appearanceQuery.data, dirty]);

  const updateAndPreview = <K extends keyof AppearanceSettings>(
    key: K,
    val: AppearanceSettings[K],
  ) => {
    const next = { ...form, [key]: val };
    setForm(next);
    applyAppearanceToDom(next);
    setDirty(true);
  };

  const saveMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ appearance: AppearanceSettings }>('/api/settings/appearance/', {
        method: 'PATCH',
        body: JSON.stringify({ appearance: form }),
      }),
    onSuccess: async (res) => {
      setDirty(false);
      applyAppearanceToDom(res.appearance);
      await appearanceQuery.refetch();
      await onSuccess('Appearance preferences saved cleanly.');
    },
    onError: (err) =>
      onError(err instanceof ApiError ? err.message : 'Unable to save appearance settings.'),
  });

  return (
      <div
        data-appearance-loaded={appearanceQuery.isFetched ? 'true' : 'false'}
        className="flex flex-col gap-gutter-lg"
      >
      <SettingsCard
        title="Theme & Interface Appearance"
        description="Customize your workspace theme while preserving Docrift typography and contrast."
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-sm">
          {(
            [
              ['light', 'Light Mode', 'Crisp white & soft lilac surfaces'],
              ['dark', 'Dark Mode', 'Low-glare charcoal indigo surfaces'],
              ['system', 'System Default', 'Matches your OS color scheme'],
            ] as const
          ).map(([mode, title, desc]) => (
            <button
              key={mode}
              type="button"
              aria-pressed={form.theme_mode === mode}
              onClick={() => updateAndPreview('theme_mode', mode)}
              className={`text-left p-gutter-sm rounded border transition-colors ${
                form.theme_mode === mode
                  ? 'border-light-primary bg-light-surface-container-low text-light-primary'
                  : 'border-light-outline-variant text-light-on-surface hover:border-light-primary/60'
              }`}
            >
              <div className="font-title text-title-sm">{title}</div>
              <div className="font-body text-body-sm text-light-on-surface-variant">{desc}</div>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md pt-gutter-sm border-t border-light-outline-variant">
          <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
            Layout Density
            <select
              aria-label="Layout density"
              value={form.layout_density}
              onChange={(e) =>
                updateAndPreview('layout_density', e.target.value as 'comfortable' | 'compact')
              }
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
            >
              <option value="comfortable">Comfortable</option>
              <option value="compact">Compact</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
            Interface Scaling
            <select
              aria-label="Interface scale"
              value={form.interface_scale}
              onChange={(e) =>
                updateAndPreview('interface_scale', Number(e.target.value) as 90 | 100 | 110)
              }
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
            >
              <option value={90}>90% (Compact UI)</option>
              <option value={100}>100% (Default)</option>
              <option value={110}>110% (Larger Text)</option>
            </select>
          </label>
        </div>

        <div className="divide-y divide-light-outline-variant">
          <ToggleSwitchRow
            id="app-sidebar-collapsed"
            label="Collapse formatting sidebar by default"
            description="Opens the Export & Formatting workspace with extra preview room on desktop."
            checked={form.sidebar_collapsed_default}
            onChange={(v) => {
              updateAndPreview('sidebar_collapsed_default', v);
              try {
                sessionStorage.setItem('docupolish_export_right_sidebar_open', String(!v));
              } catch {
                // ignore storage errors
              }
            }}
          />
          <ToggleSwitchRow
            id="app-reduced-motion"
            label="Reduce interface motion"
            description="Disables UI slide and pulse animations across panels."
            checked={form.reduced_motion}
            onChange={(v) => updateAndPreview('reduced_motion', v)}
          />
        </div>

        <SectionActionBar
          dirty={dirty}
          saving={saveMutation.isPending}
          onRestoreDefaults={() => {
            setForm(DEFAULT_APPEARANCE_SETTINGS);
            applyAppearanceToDom(DEFAULT_APPEARANCE_SETTINGS);
            setDirty(true);
          }}
          onCancel={() => {
            if (appearanceQuery.data?.appearance) {
              setForm(appearanceQuery.data.appearance);
              applyAppearanceToDom(appearanceQuery.data.appearance);
            }
            setDirty(false);
          }}
          onSave={() => saveMutation.mutate()}
        />
      </SettingsCard>
    </div>
  );
}
