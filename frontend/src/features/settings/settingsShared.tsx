import type { ReactNode } from 'react';
import { Button } from '../../components/common/StitchPrimitives';
import type { AIMode } from '../../types/docupolish';

export type SettingsCategoryKey =
  | 'profile'
  | 'preferences'
  | 'document-defaults'
  | 'ai-models'
  | 'privacy'
  | 'appearance'
  | 'notifications'
  | 'security'
  | 'usage'
  | 'data'
  | 'about';

export type SettingsSaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

export interface AISettingsPayload {
  ai_mode: AIMode;
  selected_openrouter_model: string;
  selected_ollama_model: string;
  consent_granted: boolean;
  consent_text: string;
  consent_version?: string;
  consent_granted_at?: string | null;
  nvidia_consent_granted: boolean;
  nvidia_notice_text: string;
  nvidia_alternatives_enabled: boolean;
  active_model_is_nvidia: boolean;
  ollama_enabled: boolean;
  ollama_endpoint: string;
  ollama_installed_models: string[];
  openrouter_enabled: boolean;
  openrouter_api_key_configured: boolean;
  openrouter_active_model: string;
  openrouter_connection_status:
    | 'verified_free'
    | 'configured_unverified'
    | 'key_missing'
    | 'model_not_allowlisted'
    | 'disabled';
  openrouter_pricing_verified_free: boolean;
  openrouter_last_verified_at: string | null;
  approved_free_models: string[];
  free_only_notice: string;
  shared_quota_notice: string;
}

export interface UsagePayload {
  date: string;
  total_documents: number;
  total_enhanced: number;
  total_exports: number;
  user_requests_used: number;
  user_daily_limit: number;
  user_remaining_requests: number;
  global_requests_used: number;
  global_daily_limit: number;
  global_remaining_requests?: number;
  cache_hits: number;
  local_ai_requests_today: number;
  openrouter_enabled: boolean;
  ollama_enabled: boolean;
  usage_tracking_note: string;
  recent_activity: Array<{
    id: string;
    document_title: string;
    status: string;
    provider_used: string;
    created_at: string;
  }>;
}

export interface DataUsagePayload {
  total_documents: number;
  trashed_documents: number;
  storage_bytes: number;
  temp_files_count: number;
  temp_files_bytes: number;
  retention_policy: string;
  documents: Array<{
    id: string;
    title: string;
    original_filename: string;
    status: string;
    deleted_at: string | null;
    storage_bytes: number;
    updated_at: string;
  }>;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SettingsCard({
  title,
  description,
  headerRight,
  children,
}: {
  title: string;
  description?: string;
  headerRight?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg shadow-sm flex flex-col gap-gutter-md">
      <div className="flex flex-wrap items-start justify-between gap-gutter-sm border-b border-light-outline-variant pb-gutter-sm">
        <div className="flex flex-col gap-0.5 min-w-0">
          <h2 className="font-title text-title-md text-light-on-surface">{title}</h2>
          {description && (
            <p className="font-body text-body-sm text-light-on-surface-variant">{description}</p>
          )}
        </div>
        {headerRight}
      </div>
      {children}
    </section>
  );
}

export function ToggleSwitchRow({
  id,
  label,
  description,
  checked,
  disabled = false,
  onChange,
}: {
  id: string;
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-gutter-md py-1.5">
      <label htmlFor={id} className="flex flex-col gap-0.5 cursor-pointer min-w-0 flex-1">
        <span className="font-label text-label-lg text-light-on-surface">{label}</span>
        {description && (
          <span className="font-body text-body-sm text-light-on-surface-variant">
            {description}
          </span>
        )}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary disabled:opacity-40 disabled:cursor-not-allowed ${
          checked
            ? 'bg-light-primary border-light-primary'
            : 'bg-light-surface-container-high border-light-outline-variant'
        }`}
      >
        <span
          aria-hidden="true"
          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-200 ease-out ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}

export function SectionActionBar({
  dirty,
  saving,
  onSave,
  onCancel,
  onRestoreDefaults,
  saveLabel = 'Save Changes',
}: {
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  onCancel?: () => void;
  onRestoreDefaults?: () => void;
  saveLabel?: string;
}) {
  return (
    <div className="pt-gutter-md border-t border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
      <div className="flex items-center gap-gutter-sm">
        {onRestoreDefaults && (
          <Button variant="tertiary" size="sm" onClick={onRestoreDefaults} disabled={saving}>
            Restore Defaults
          </Button>
        )}
        {dirty && !saving && (
          <span className="font-label text-label-md text-warning bg-warning-container px-2.5 py-0.5 rounded-full">
            Unsaved Changes
          </span>
        )}
      </div>
      <div className="flex items-center gap-gutter-sm">
        {onCancel && (
          <Button variant="secondary" size="sm" onClick={onCancel} disabled={!dirty || saving}>
            Cancel Changes
          </Button>
        )}
        <Button size="sm" onClick={onSave} disabled={saving}>
          {saving ? 'Saving...' : saveLabel}
        </Button>
      </div>
    </div>
  );
}
