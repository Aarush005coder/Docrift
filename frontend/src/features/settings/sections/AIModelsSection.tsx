import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, StatusBanner } from '../../../components/common/StitchPrimitives';
import { apiRequest, ApiError } from '../../../services/apiClient';
import type { AIMode } from '../../../types/docupolish';
import {
  type AISettingsPayload,
  type UsagePayload,
  SectionActionBar,
  SettingsCard,
} from '../settingsShared';

interface ConnectionTestResponse {
  provider: 'openrouter' | 'ollama';
  status: string;
  connection_state?: string;
  category?: string;
  reason: string;
  configured_model?: string;
  returned_model?: string;
  fallback_used?: boolean;
  pricing_verified_free?: boolean;
  installed_models?: string[];
  endpoint?: string;
}

export function AIModelsSection({
  onSuccess,
  onError,
}: {
  onSuccess: (msg: string) => Promise<void> | void;
  onError: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const [aiMode, setAiMode] = useState<AIMode>('none');
  const [selectedOR, setSelectedOR] = useState('');
  const [selectedOllama, setSelectedOllama] = useState('');
  const [consentGranted, setConsentGranted] = useState(false);
  const [nvidiaConsent, setNvidiaConsent] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [orTestResult, setOrTestResult] = useState<ConnectionTestResponse | null>(null);
  const [ollamaTestResult, setOllamaTestResult] = useState<ConnectionTestResponse | null>(null);

  const aiQuery = useQuery<AISettingsPayload>({
    queryKey: ['settings', 'ai'],
    queryFn: () => apiRequest('/api/settings/ai/'),
  });

  const modelsQuery = useQuery<{
    openrouter_models: Array<{
      id: string;
      is_free_verified: boolean;
      requires_nvidia_consent: boolean;
      server_enabled: boolean;
      notes: string;
    }>;
    ollama_status: string;
    ollama_models: string[];
    ollama_endpoint: string;
  }>({
    queryKey: ['settings', 'ai-models'],
    queryFn: () => apiRequest('/api/settings/ai/models/'),
  });

  const usageQuery = useQuery<UsagePayload>({
    queryKey: ['settings', 'usage'],
    queryFn: () => apiRequest('/api/settings/ai/usage/'),
  });

  useEffect(() => {
    if (aiQuery.data) {
      setAiMode(aiQuery.data.ai_mode);
      setSelectedOR(aiQuery.data.selected_openrouter_model || aiQuery.data.openrouter_active_model);
      setSelectedOllama(aiQuery.data.selected_ollama_model || '');
      setConsentGranted(aiQuery.data.consent_granted);
      setNvidiaConsent(aiQuery.data.nvidia_consent_granted);
      setDirty(false);
    }
  }, [aiQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/settings/ai/', {
        method: 'PATCH',
        body: JSON.stringify({
          ai_mode: aiMode,
          selected_openrouter_model: selectedOR,
          selected_ollama_model: selectedOllama,
          cloud_consent_granted: consentGranted,
          nvidia_consent_granted: nvidiaConsent,
        }),
      }),
    onSuccess: async () => {
      setDirty(false);
      await queryClient.invalidateQueries({ queryKey: ['settings'] });
      await onSuccess('AI provider and model configuration saved.');
    },
    onError: (err) =>
      onError(err instanceof ApiError ? err.message : 'Unable to save AI settings.'),
  });

  const testConnectionMutation = useMutation({
    mutationFn: (provider: 'openrouter' | 'ollama') =>
      apiRequest<ConnectionTestResponse>('/api/settings/ai/test-connection/', {
        method: 'POST',
        body: JSON.stringify({ provider }),
      }),
    onSuccess: (res) => {
      if (res.provider === 'ollama') setOllamaTestResult(res);
      else setOrTestResult(res);
      queryClient.invalidateQueries({ queryKey: ['settings', 'ai'] });
    },
    onError: (err) =>
      onError(err instanceof ApiError ? err.message : 'Connection diagnostic request failed.'),
  });

  const ollamaModels = modelsQuery.data?.ollama_models || aiQuery.data?.ollama_installed_models || [];

  return (
    <div className="flex flex-col gap-gutter-lg">
      <SettingsCard
        title="AI Processing Mode"
        description="Choose how Docrift analyzes structure. Zero paid APIs are ever permitted."
        headerRight={<Badge variant="status">Free-Only Architecture</Badge>}
      >
        <div className="flex flex-col gap-gutter-sm">
          {(
            [
              {
                key: 'none' as const,
                title: 'Rule-Based Processing Only (NoAIProvider)',
                desc: 'Always available offline. Deterministic heading classification, tables, timelines, local vector illustrations & Matplotlib charts without sending text to any LLM.',
              },
              {
                key: 'local_only' as const,
                title: 'Local Only (Ollama)',
                desc: 'Runs exclusively against your locally installed Ollama models. Private document text never leaves your machine.',
              },
              {
                key: 'cloud_with_consent' as const,
                title: 'OpenRouter Free Models (Consent Required)',
                desc: 'Uses only verified $0.00 :free allowlisted models with data_collection: "deny" and allow_fallbacks=false.',
              },
              {
                key: 'local_with_cloud_fallback' as const,
                title: 'Local AI with Approved Free Cloud Fallback (Consent Required)',
                desc: 'Prefers local Ollama first; falls back to an approved OpenRouter :free model only if local Ollama is unavailable and consent is granted.',
              },
            ] as const
          ).map((opt) => (
            <label
              key={opt.key}
              className={`flex items-start gap-gutter-sm p-gutter-sm rounded border cursor-pointer transition-colors ${
                aiMode === opt.key
                  ? 'border-light-primary bg-light-surface-container-low/60'
                  : 'border-light-outline-variant hover:border-light-primary/60'
              }`}
            >
              <input
                type="radio"
                name="settings_ai_mode"
                checked={aiMode === opt.key}
                onChange={() => {
                  setAiMode(opt.key);
                  setDirty(true);
                }}
                className="mt-1"
              />
              <div>
                <p className="font-title text-title-sm text-light-on-surface">{opt.title}</p>
                <p className="font-body text-body-sm text-light-on-surface-variant">{opt.desc}</p>
              </div>
            </label>
          ))}
        </div>
      </SettingsCard>

      <SettingsCard
        title="OpenRouter Free-Only Configuration"
        description="API keys stay strictly in backend/.env and are never exposed or entered in the browser."
        headerRight={
          <div className="flex items-center gap-gutter-xs">
            <Badge variant={aiQuery.data?.openrouter_enabled ? 'success' : 'status'}>
              {aiQuery.data?.openrouter_enabled ? 'Enabled' : 'Disabled'}
            </Badge>
            <Badge variant={aiQuery.data?.openrouter_api_key_configured ? 'success' : 'error'}>
              API Key: {aiQuery.data?.openrouter_api_key_configured ? 'Configured' : 'Missing'}
            </Badge>
          </div>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md font-body text-body-sm">
          <div>
            <span className="text-light-on-surface-variant">Connection Status: </span>
            <strong className="text-light-on-surface">
              {aiQuery.data?.openrouter_connection_status || 'checking'}
            </strong>
          </div>
          <div>
            <span className="text-light-on-surface-variant">Pricing Verified: </span>
            <strong className="text-light-on-surface">
              {aiQuery.data?.openrouter_pricing_verified_free ? 'Verified $0.00 Free' : 'Unverified'}
            </strong>
          </div>
          <div>
            <span className="text-light-on-surface-variant">Daily Usage: </span>
            <strong className="text-light-on-surface tabular-nums">
              {usageQuery.data?.user_requests_used ?? 0} / {usageQuery.data?.user_daily_limit ?? 15}{' '}
              ({usageQuery.data?.user_remaining_requests ?? 15} remaining)
            </strong>
          </div>
          <div>
            <span className="text-light-on-surface-variant">Last Verified: </span>
            <strong className="text-light-on-surface">
              {aiQuery.data?.openrouter_last_verified_at
                ? new Date(aiQuery.data.openrouter_last_verified_at).toLocaleString()
                : 'Not yet verified'}
            </strong>
          </div>
        </div>

        {!aiQuery.data?.openrouter_api_key_configured && (
          <div className="rounded bg-warning-container p-gutter-sm font-body text-body-sm text-on-warning-container">
            To enable OpenRouter, add <code>OPENROUTER_ENABLED=true</code> and{' '}
            <code>OPENROUTER_API_KEY=...</code> inside <code>backend/.env</code> and restart Django +
            Huey. Never enter keys in frontend forms.
          </div>
        )}

        <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
          Verified Free Allowlist Model (:free only)
          <select
            aria-label="OpenRouter approved free model"
            value={selectedOR}
            onChange={(e) => {
              setSelectedOR(e.target.value);
              setDirty(true);
            }}
            className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-mono text-label-md text-light-on-surface"
          >
            {(modelsQuery.data?.openrouter_models || []).map((m) => (
              <option key={m.id} value={m.id} disabled={!m.server_enabled}>
                {m.id} {m.requires_nvidia_consent && !m.server_enabled ? '(Server policy disabled)' : ''}
              </option>
            ))}
          </select>
        </label>

        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <span className="font-body text-body-sm text-light-on-surface-variant">
            {aiQuery.data?.free_only_notice}
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={testConnectionMutation.isPending}
            onClick={() => testConnectionMutation.mutate('openrouter')}
          >
            {testConnectionMutation.isPending ? 'Testing...' : 'Test OpenRouter Connection'}
          </Button>
        </div>

        {orTestResult && (
          <StatusBanner
            tone={orTestResult.connection_state === 'connected' ? 'success' : 'warning'}
            message={`${(orTestResult.connection_state || orTestResult.status).toUpperCase()}: ${orTestResult.reason}${
              orTestResult.returned_model ? ` (Model: ${orTestResult.returned_model})` : ''
            }${orTestResult.fallback_used ? ' [Verified Free Fallback]' : ''}`}
            onDismiss={() => setOrTestResult(null)}
          />
        )}
      </SettingsCard>

      <SettingsCard
        title="Ollama Local Provider"
        description="Run models completely offline on your computer. Docrift never downloads models without permission."
        headerRight={
          <Badge variant={ollamaModels.length > 0 ? 'success' : 'status'}>
            {aiQuery.data?.ollama_enabled
              ? `${ollamaModels.length} Installed`
              : 'Disabled'}
          </Badge>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md font-body text-body-sm">
          <div>
            <span className="text-light-on-surface-variant">Local Endpoint: </span>
            <code className="font-mono text-label-sm">{aiQuery.data?.ollama_endpoint}</code>
          </div>
          <div>
            <span className="text-light-on-surface-variant">Daemon Status: </span>
            <strong className="text-light-on-surface">
              {modelsQuery.data?.ollama_status || 'not checked'}
            </strong>
          </div>
        </div>

        <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
          Selected Installed Ollama Model
          <select
            aria-label="Selected Ollama model"
            value={selectedOllama}
            onChange={(e) => {
              setSelectedOllama(e.target.value);
              setDirty(true);
            }}
            className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-mono text-label-md text-light-on-surface"
          >
            <option value="">Use backend default (OLLAMA_MODEL)</option>
            {ollamaModels.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>

        {ollamaModels.length === 0 && (
          <p className="font-body text-body-sm text-light-on-surface-variant">
            If Ollama is unavailable: set <code>OLLAMA_ENABLED=true</code> in{' '}
            <code>backend/.env</code>, start <code>ollama serve</code> locally, and pull a model such
            as <code>ollama pull llama3.1:8b</code>.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-gutter-sm">
          <Button
            size="sm"
            variant="secondary"
            disabled={testConnectionMutation.isPending}
            onClick={() => testConnectionMutation.mutate('ollama')}
          >
            Test Ollama Connection
          </Button>
          <Button
            size="sm"
            variant="tertiary"
            onClick={() => {
              modelsQuery.refetch();
              aiQuery.refetch();
            }}
          >
            Refresh Models
          </Button>
        </div>

        {ollamaTestResult && (
          <StatusBanner
            tone={ollamaTestResult.status === 'connected' ? 'success' : 'warning'}
            message={`${ollamaTestResult.status.toUpperCase()}: ${ollamaTestResult.reason}`}
            onDismiss={() => setOllamaTestResult(null)}
          />
        )}
      </SettingsCard>

      <SettingsCard
        title="Cloud AI Processing Consent & NoAI Fallback"
        description="Cloud AI remains off unless you explicitly review and consent."
        headerRight={<Badge variant="success">NoAIProvider Always Ready</Badge>}
      >
        <p className="font-body text-body-sm text-light-on-surface-variant">
          Even with all AI providers disabled, document upload, formatting, Tiptap editing, local
          illustrations, Matplotlib charts, Mermaid diagrams, and DOCX/PDF export keep working
          normally via deterministic NoAI rules.
        </p>

        <label className="flex items-start gap-gutter-sm p-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant cursor-pointer">
          <input
            type="checkbox"
            checked={consentGranted}
            onChange={(e) => {
              setConsentGranted(e.target.checked);
              setDirty(true);
            }}
            className="mt-1"
          />
          <div className="font-body text-body-sm text-light-on-surface flex flex-col gap-1">
            <span>{aiQuery.data?.consent_text}</span>
            <span className="text-light-on-surface-variant text-label-md">
              Transmitted data when enabled: extracted document headings/paragraphs for layout &amp;
              visual structure analysis to OpenRouter free endpoint. You can revoke consent anytime
              here or under Privacy &amp; Data.
            </span>
          </div>
        </label>

        {aiQuery.data?.nvidia_alternatives_enabled && (
          <label className="flex items-start gap-gutter-sm p-gutter-sm rounded border border-light-outline-variant cursor-pointer font-body text-body-sm">
            <input
              type="checkbox"
              checked={nvidiaConsent}
              onChange={(e) => {
                setNvidiaConsent(e.target.checked);
                setDirty(true);
              }}
              className="mt-1"
            />
            <span>{aiQuery.data.nvidia_notice_text}</span>
          </label>
        )}

        <SectionActionBar
          dirty={dirty}
          saving={saveMutation.isPending}
          onCancel={() => {
            if (aiQuery.data) {
              setAiMode(aiQuery.data.ai_mode);
              setSelectedOR(aiQuery.data.selected_openrouter_model);
              setSelectedOllama(aiQuery.data.selected_ollama_model);
              setConsentGranted(aiQuery.data.consent_granted);
              setNvidiaConsent(aiQuery.data.nvidia_consent_granted);
            }
            setDirty(false);
          }}
          onSave={() => saveMutation.mutate()}
        />
      </SettingsCard>
    </div>
  );
}
