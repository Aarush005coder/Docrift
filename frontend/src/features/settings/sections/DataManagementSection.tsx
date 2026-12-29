import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, ConfirmDialog } from '../../../components/common/StitchPrimitives';
import { apiRequest, ApiError } from '../../../services/apiClient';
import { type DataUsagePayload, formatBytes, SettingsCard } from '../settingsShared';

export function DataManagementSection({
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
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);

  const dataQuery = useQuery<DataUsagePayload>({
    queryKey: ['settings', 'data-usage'],
    queryFn: () => apiRequest('/api/settings/data-usage/'),
  });

  const clearTempMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ removed_files: number; reclaimed_bytes: number }>('/api/settings/clear-temp/', {
        method: 'POST',
        body: '{}',
      }),
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: ['settings', 'data-usage'] });
      await onSuccess(
        `Cleared ${res.removed_files} temporary file(s) (${formatBytes(res.reclaimed_bytes)}). Original documents and exports were preserved.`,
      );
    },
    onError: (err) =>
      onError(err instanceof ApiError ? err.message : 'Unable to clear temporary files.'),
  });

  const batchDeleteMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ deleted_count: number }>('/api/settings/documents/delete/', {
        method: 'POST',
        body: JSON.stringify({ document_ids: selectedIds, permanent: false }),
      }),
    onSuccess: async (res) => {
      setSelectedIds([]);
      await queryClient.invalidateQueries({ queryKey: ['settings', 'data-usage'] });
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
      await onSuccess(`Moved ${res.deleted_count} selected document(s) to Trash.`);
    },
    onError: (err) =>
      onError(err instanceof ApiError ? err.message : 'Unable to delete selected documents.'),
  });

  const docs = (dataQuery.data?.documents || []).filter((d) => !d.deleted_at);

  const toggleId = (docId: string) => {
    setSelectedIds((prev) =>
      prev.includes(docId) ? prev.filter((x) => x !== docId) : [...prev, docId],
    );
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      <SettingsCard
        title="Storage & Temporary Cache"
        description="Real measured disk footprint across your uploaded originals, visuals, and exports."
        headerRight={<Badge variant="numeric">Owner Isolated</Badge>}
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
          <div className="p-gutter-sm rounded border border-light-outline-variant">
            <div className="font-body text-body-sm text-light-on-surface-variant">
              Stored Documents
            </div>
            <div className="font-headline text-headline-md text-light-on-surface tabular-nums">
              {dataQuery.data?.total_documents ?? 0}
              {dataQuery.data?.trashed_documents
                ? ` (+${dataQuery.data.trashed_documents} in trash)`
                : ''}
            </div>
          </div>
          <div className="p-gutter-sm rounded border border-light-outline-variant">
            <div className="font-body text-body-sm text-light-on-surface-variant">
              Account Disk Usage
            </div>
            <div className="font-headline text-headline-md text-light-on-surface tabular-nums">
              {formatBytes(dataQuery.data?.storage_bytes ?? 0)}
            </div>
          </div>
          <div className="p-gutter-sm rounded border border-light-outline-variant">
            <div className="font-body text-body-sm text-light-on-surface-variant">
              Temp Processing Files
            </div>
            <div className="font-headline text-headline-md text-light-on-surface tabular-nums">
              {dataQuery.data?.temp_files_count ?? 0} ({formatBytes(dataQuery.data?.temp_files_bytes ?? 0)})
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <Button
            size="sm"
            variant="secondary"
            disabled={clearTempMutation.isPending}
            onClick={() => clearTempMutation.mutate()}
          >
            {clearTempMutation.isPending ? 'Clearing...' : 'Clear Temporary Files'}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => void onTriggerExportZip()}>
            Download All User Data (ZIP)
          </Button>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Batch Document Management & Account Deletion"
        description="Select documents to move to Trash without losing recoverability for 30 days."
      >
        {docs.length === 0 ? (
          <p className="font-body text-body-sm text-light-on-surface-variant">
            No active documents to manage.
          </p>
        ) : (
          <ul className="divide-y divide-light-outline-variant border border-light-outline-variant rounded max-h-[240px] overflow-y-auto">
            {docs.map((doc) => (
              <li key={doc.id} className="px-gutter-sm py-2 flex items-center gap-gutter-sm">
                <input
                  type="checkbox"
                  aria-label={`Select ${doc.title}`}
                  checked={selectedIds.includes(doc.id)}
                  onChange={() => toggleId(doc.id)}
                />
                <div className="min-w-0 flex-1 font-body text-body-sm">
                  <div className="font-label text-light-on-surface truncate">{doc.title}</div>
                  <div className="text-light-on-surface-variant text-label-sm">
                    {formatBytes(doc.storage_bytes)} · {doc.status}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant">
          <Button
            size="sm"
            variant="secondary"
            disabled={selectedIds.length === 0 || batchDeleteMutation.isPending}
            onClick={() => setConfirmBatchDelete(true)}
          >
            Delete Selected ({selectedIds.length})
          </Button>
          <Button size="sm" variant="danger" onClick={onRequestDeleteAccount}>
            Permanently Delete Account
          </Button>
        </div>
      </SettingsCard>

      <ConfirmDialog
        open={confirmBatchDelete}
        onOpenChange={setConfirmBatchDelete}
        title="Move selected documents to Trash?"
        description={`${selectedIds.length} document(s) will move to Trash (recoverable for 30 days).`}
        confirmLabel="Move to Trash"
        destructive
        onConfirm={() => batchDeleteMutation.mutate()}
      />
    </div>
  );
}
