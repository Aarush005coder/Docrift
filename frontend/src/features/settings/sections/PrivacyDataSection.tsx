import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { Badge, Button, ConfirmDialog } from '../../../components/common/StitchPrimitives';
import { apiRequest, ApiError } from '../../../services/apiClient';
import {
  type DataUsagePayload,
  formatBytes,
  SettingsCard,
  ToggleSwitchRow,
} from '../settingsShared';

interface PrivacyPayload {
  ai_mode: string;
  local_only: boolean;
  consent_granted: boolean;
  consent_text: string;
  consent_granted_at: string | null;
  nvidia_consent_granted: boolean;
  retention_summary: string;
  temp_cleanup_summary: string;
}

export function PrivacyDataSection({
  onSuccess,
  onError,
  onTriggerExportZip,
  onRequestDeleteAccount,
}: {
  onSuccess: (msg: string) => Promise<void> | void;
  onError: (msg: string) => void;
  onTriggerExportZip: () => Promise<void>;
  onRequestDeleteAccount: () => void;
}) {
  const queryClient = useQueryClient();
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);

  const privacyQuery = useQuery<PrivacyPayload>({
    queryKey: ['settings', 'privacy'],
    queryFn: () => apiRequest('/api/settings/privacy/'),
  });

  const dataQuery = useQuery<DataUsagePayload>({
    queryKey: ['settings', 'data-usage'],
    queryFn: () => apiRequest('/api/settings/data-usage/'),
  });

  const localOnlyMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/settings/privacy/', {
        method: 'PATCH',
        body: JSON.stringify({ local_only: true }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['settings'] });
      await onSuccess('Switched to strictly local processing.');
    },
    onError: (err) => onError(err instanceof ApiError ? err.message : 'Unable to update privacy.'),
  });

  const revokeConsentMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/settings/privacy/revoke-consent/', { method: 'POST', body: '{}' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['settings'] });
      await onSuccess('Cloud AI processing consent revoked. Future cloud calls are blocked.');
    },
    onError: (err) => onError(err instanceof ApiError ? err.message : 'Unable to revoke consent.'),
  });

  const deleteDocMutation = useMutation({
    mutationFn: (docId: string) =>
      apiRequest(`/api/documents/${docId}/`, { method: 'DELETE' }),
    onSuccess: async () => {
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['settings', 'data-usage'] });
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
      await onSuccess('Document moved to trash cleanly.');
    },
    onError: (err) => onError(err instanceof ApiError ? err.message : 'Unable to delete document.'),
  });

  const activeDocs = (dataQuery.data?.documents || []).filter((d) => !d.deleted_at);

  return (
    <div className="flex flex-col gap-gutter-lg">
      <SettingsCard
        title="Cloud AI Consent & Local-Only Processing"
        description="Control whether extracted document text is ever transmitted outside your server."
        headerRight={
          <Badge variant={privacyQuery.data?.consent_granted ? 'status' : 'success'}>
            {privacyQuery.data?.consent_granted ? 'Cloud Consent Active' : 'Cloud Disabled'}
          </Badge>
        }
      >
        <div className="rounded bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-xs font-body text-body-sm">
          <div>
            <strong>Consent Status: </strong>
            {privacyQuery.data?.consent_granted
              ? `Granted on ${
                  privacyQuery.data.consent_granted_at
                    ? new Date(privacyQuery.data.consent_granted_at).toLocaleString()
                    : 'record'
                }`
              : 'Not granted — external cloud AI calls are blocked.'}
          </div>
          <p className="text-light-on-surface-variant">{privacyQuery.data?.consent_text}</p>
        </div>

        <ToggleSwitchRow
          id="privacy-local-only"
          label="Enforce Local-Only Processing"
          description="Turns off cloud AI fallback immediately while preserving Ollama and NoAI rule-based tools."
          checked={Boolean(privacyQuery.data?.local_only)}
          onChange={(checked) => {
            if (checked) localOnlyMutation.mutate();
          }}
        />

        {privacyQuery.data?.consent_granted && (
          <div className="flex items-center justify-end">
            <Button
              size="sm"
              variant="danger"
              disabled={revokeConsentMutation.isPending}
              onClick={() => revokeConsentMutation.mutate()}
            >
              {revokeConsentMutation.isPending ? 'Revoking...' : 'Revoke Cloud AI Consent'}
            </Button>
          </div>
        )}
      </SettingsCard>

      <SettingsCard
        title="Retention, Individual Documents & Account Data"
        description="Manage stored documents, download a full archive, or permanently remove your account."
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm font-body text-body-sm text-light-on-surface-variant">
          <div className="p-gutter-sm rounded border border-light-outline-variant">
            <strong className="text-light-on-surface">Retention Policy: </strong>
            {privacyQuery.data?.retention_summary}
          </div>
          <div className="p-gutter-sm rounded border border-light-outline-variant">
            <strong className="text-light-on-surface">Temporary Cleanup: </strong>
            {privacyQuery.data?.temp_cleanup_summary}
          </div>
        </div>

        <div className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md text-light-on-surface">
            Your Active Documents ({activeDocs.length})
          </span>
          {activeDocs.length === 0 ? (
            <p className="font-body text-body-sm text-light-on-surface-variant">
              No active documents stored under this account.
            </p>
          ) : (
            <ul className="divide-y divide-light-outline-variant border border-light-outline-variant rounded max-h-[240px] overflow-y-auto">
              {activeDocs.map((doc) => (
                <li
                  key={doc.id}
                  className="px-gutter-sm py-2 flex items-center justify-between gap-gutter-sm font-body text-body-sm"
                >
                  <div className="min-w-0">
                    <div className="font-label text-light-on-surface truncate">{doc.title}</div>
                    <div className="text-light-on-surface-variant text-label-sm">
                      {formatBytes(doc.storage_bytes)} · {doc.status}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete document ${doc.title}`}
                    onClick={() => setDeleteTarget({ id: doc.id, title: doc.title })}
                    className="p-1.5 rounded text-light-error hover:bg-light-error-container shrink-0"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="pt-gutter-sm border-t border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
          <Button variant="secondary" size="sm" onClick={() => void onTriggerExportZip()}>
            Export Personal Data (ZIP)
          </Button>
          <Button variant="danger" size="sm" onClick={onRequestDeleteAccount}>
            Delete Account
          </Button>
        </div>
      </SettingsCard>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete document?"
        description={`"${deleteTarget?.title || ''}" and its visual workspace will be moved to Trash and purged after 30 days.`}
        confirmLabel="Move to Trash"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteDocMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}
