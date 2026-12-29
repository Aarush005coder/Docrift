import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Clock, Eye, GitCompare, History, RotateCcw, X } from 'lucide-react';
import { Badge, Button, StatusBanner } from '../common/StitchPrimitives';
import { apiRequest, ApiError } from '../../services/apiClient';
import type {
  DocumentContent,
  DocumentVersionDetailResponse,
  DocumentVersionMeta,
} from '../../types/docupolish';

interface VersionHistoryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  documentId: string;
  currentVersionNumber: number;
  currentContent: DocumentContent | null;
  versions: DocumentVersionMeta[];
  isLoading: boolean;
  onRestoreSuccess: (res: {
    version_number: number;
    content_json: DocumentContent;
    saved_at?: string;
  }) => Promise<void> | void;
}

const KIND_LABELS: Record<string, string> = {
  original: 'Original',
  auto_enhanced: 'Auto Enhanced',
  manual_edit: 'Manual Edit',
  restore: 'Restored',
};

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return iso;
  }
}

export function VersionHistoryModal({
  open,
  onOpenChange,
  documentId,
  currentVersionNumber,
  currentContent,
  versions,
  isLoading,
  onRestoreSuccess,
}: VersionHistoryModalProps) {
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'diff' | 'compare'>('diff');
  const [confirmRestoreTarget, setConfirmRestoreTarget] = useState<DocumentVersionMeta | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const activeVersionId = selectedVersionId || versions[0]?.id || null;

  const detailQuery = useQuery<DocumentVersionDetailResponse>({
    queryKey: ['version-detail', documentId, activeVersionId],
    queryFn: () =>
      apiRequest<DocumentVersionDetailResponse>(
        `/api/documents/${documentId}/versions/${activeVersionId}/`,
      ),
    enabled: open && Boolean(documentId && activeVersionId),
  });

  const restoreMutation = useMutation({
    mutationFn: (versionId: string) =>
      apiRequest<{
        version_number: number;
        content_json: DocumentContent;
        saved_at?: string;
      }>(`/api/documents/${documentId}/versions/${versionId}/restore/`, {
        method: 'POST',
        body: '{}',
      }),
    onSuccess: async (res) => {
      setRestoreError(null);
      setConfirmRestoreTarget(null);
      await onRestoreSuccess(res);
    },
    onError: (err) => {
      setRestoreError(
        err instanceof ApiError ? err.message : 'Unable to restore the selected version.',
      );
    },
  });

  const detail = detailQuery.data;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setConfirmRestoreTarget(null);
          setRestoreError(null);
        }
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/40 z-40" />
        <Dialog.Content
          aria-label="Document Version History"
          className="fixed inset-4 md:inset-8 lg:inset-12 z-50 bg-light-surface-container-lowest border border-light-outline-variant rounded-md flex flex-col overflow-hidden shadow-xl"
        >
          {/* Header */}
          <div className="px-gutter-lg py-gutter-md border-b border-light-outline-variant flex items-center justify-between gap-gutter-sm shrink-0">
            <div className="flex items-center gap-gutter-sm min-w-0">
              <History className="w-5 h-5 text-light-primary shrink-0" aria-hidden="true" />
              <div>
                <Dialog.Title className="font-headline text-headline-sm text-light-on-surface">
                  Version History
                </Dialog.Title>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Inspect saved checkpoints, compare changes, or restore any revision safely without
                  losing existing versions.
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close version history"
              onClick={() => onOpenChange(false)}
              className="p-2 rounded border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container-low"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {restoreError && (
            <div className="px-gutter-lg pt-gutter-sm">
              <StatusBanner
                tone="error"
                message={restoreError}
                onDismiss={() => setRestoreError(null)}
              />
            </div>
          )}

          {confirmRestoreTarget && (
            <div
              role="alert"
              className="mx-gutter-lg mt-gutter-sm rounded border border-light-primary/40 bg-light-surface-container-low px-gutter-md py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm"
            >
              <div className="flex flex-col">
                <span className="font-title text-title-sm text-light-on-surface">
                  Restore v{confirmRestoreTarget.version_number} as new revision v
                  {currentVersionNumber + 1}?
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Your current v{currentVersionNumber} remains preserved in Version History.
                </span>
              </div>
              <div className="flex items-center gap-gutter-xs">
                <Button
                  size="sm"
                  variant="tertiary"
                  disabled={restoreMutation.isPending}
                  onClick={() => setConfirmRestoreTarget(null)}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={restoreMutation.isPending}
                  onClick={() => restoreMutation.mutate(confirmRestoreTarget.id)}
                >
                  {restoreMutation.isPending ? 'Restoring...' : 'Confirm Restore'}
                </Button>
              </div>
            </div>
          )}

          {/* Split Body: Versions List + Preview/Diff Inspector */}
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)] overflow-hidden">
            {/* Left: Version Timeline */}
            <div className="border-b lg:border-b-0 lg:border-r border-light-outline-variant overflow-y-auto p-gutter-md flex flex-col gap-gutter-xs sidebar-scroll">
              {isLoading ? (
                <p className="font-body text-body-sm text-light-on-surface-variant p-gutter-sm">
                  Loading saved versions...
                </p>
              ) : versions.length === 0 ? (
                <p className="font-body text-body-sm text-light-on-surface-variant p-gutter-sm">
                  No versions saved yet.
                </p>
              ) : (
                versions.map((v) => {
                  const isCurrent = v.version_number === currentVersionNumber;
                  const isSelected = activeVersionId === v.id;
                  return (
                    <div
                      key={v.id}
                      className={`rounded border p-gutter-sm flex flex-col gap-gutter-xs transition-colors ${
                        isSelected
                          ? 'border-light-primary bg-light-surface-container-low'
                          : 'border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-gutter-xs">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-title text-title-sm text-light-on-surface tabular-nums">
                            v{v.version_number}
                          </span>
                          <Badge variant={isCurrent ? 'success' : 'status'}>
                            {isCurrent ? 'Current' : KIND_LABELS[v.kind] || v.kind}
                          </Badge>
                        </div>
                        <span className="font-body text-[11px] text-light-on-surface-variant inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          {formatDateTime(v.created_at)}
                        </span>
                      </div>

                      <p className="font-body text-body-sm text-light-on-surface line-clamp-2">
                        {v.summary || 'Saved checkpoint'}
                      </p>

                      {v.diff_summary && (
                        <p className="font-label text-[11px] text-light-on-surface-variant">
                          Changes: {v.diff_summary}
                          {typeof v.block_count === 'number' ? ` · ${v.block_count} blocks` : ''}
                        </p>
                      )}

                      <div className="flex items-center justify-between gap-gutter-xs pt-1">
                        <Button
                          size="sm"
                          variant="tertiary"
                          onClick={() => setSelectedVersionId(v.id)}
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{isSelected ? 'Inspecting' : 'Preview'}</span>
                        </Button>
                        {!isCurrent && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setConfirmRestoreTarget(v)}
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Restore</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Right: Version Preview & Comparison */}
            <div className="flex flex-col min-h-0 overflow-hidden bg-light-surface">
              <div className="px-gutter-md py-gutter-sm border-b border-light-outline-variant bg-light-surface-container-lowest flex flex-wrap items-center justify-between gap-gutter-sm">
                <div className="flex items-center gap-gutter-xs">
                  <button
                    type="button"
                    onClick={() => setDetailTab('diff')}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded font-label text-label-md ${
                      detailTab === 'diff'
                        ? 'bg-light-primary text-light-on-primary'
                        : 'text-light-on-surface-variant hover:bg-light-surface-container-low'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Version Preview &amp; Changes</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab('compare')}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded font-label text-label-md ${
                      detailTab === 'compare'
                        ? 'bg-light-primary text-light-on-primary'
                        : 'text-light-on-surface-variant hover:bg-light-surface-container-low'
                    }`}
                  >
                    <GitCompare className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Compare vs Current (v{currentVersionNumber})</span>
                  </button>
                </div>

                {detail?.version && detail.version.version_number !== currentVersionNumber && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => setConfirmRestoreTarget(detail.version)}
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Restore v{detail.version.version_number}</span>
                  </Button>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-gutter-lg center-scroll">
                {detailQuery.isLoading ? (
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    Loading version snapshot...
                  </p>
                ) : !detail?.version ? (
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    Select a version on the left to inspect its contents and changes.
                  </p>
                ) : detailTab === 'diff' ? (
                  <div className="flex flex-col gap-gutter-md">
                    {detail.diff_from_previous && (
                      <div className="rounded border border-light-outline-variant bg-light-surface-container-lowest p-gutter-md flex flex-col gap-gutter-xs">
                        <span className="font-title text-title-sm text-light-on-surface">
                          What changed in v{detail.version.version_number}:{' '}
                          {detail.diff_from_previous.summary_text}
                        </span>
                        {detail.diff_from_previous.changes.length > 0 && (
                          <ul className="flex flex-col gap-1 pt-1">
                            {detail.diff_from_previous.changes.map((c, idx) => (
                              <li
                                key={`${c.block_id}-${idx}`}
                                className="flex items-center gap-2 font-body text-body-sm"
                              >
                                <Badge
                                  variant={
                                    c.change_type === 'added'
                                      ? 'success'
                                      : c.change_type === 'removed'
                                        ? 'error'
                                        : 'status'
                                  }
                                >
                                  {c.change_type}
                                </Badge>
                                <span className="text-light-on-surface truncate">{c.label}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                    <div className="rounded border border-light-outline-variant bg-light-surface-container-lowest p-gutter-lg flex flex-col gap-gutter-sm">
                      <h3 className="font-headline text-headline-sm text-light-on-surface border-b border-light-outline-variant pb-gutter-xs">
                        {detail.content_json.title} (v{detail.version.version_number})
                      </h3>
                      {detail.content_json.blocks.map((b) => (
                        <div
                          key={b.id}
                          className="border-b border-light-outline-variant/40 pb-gutter-xs font-body text-body-sm text-light-on-surface"
                        >
                          <span className="font-label text-[11px] uppercase text-light-primary mr-2">
                            [{b.type}]
                          </span>
                          <span>
                            {b.text || b.caption || b.items?.join(', ') || '[Structured Element]'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-gutter-md">
                    {detail.diff_vs_current && (
                      <div className="rounded border border-light-outline-variant bg-light-surface-container-lowest p-gutter-sm font-body text-body-sm">
                        <strong>Diff from v{detail.version.version_number} to Current:</strong>{' '}
                        {detail.diff_vs_current.summary_text}
                      </div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
                      <div className="rounded border border-light-outline-variant bg-light-surface-container-lowest p-gutter-md flex flex-col gap-gutter-xs">
                        <h4 className="font-title text-title-sm text-light-on-surface border-b border-light-outline-variant pb-1">
                          Selected Version (v{detail.version.version_number})
                        </h4>
                        {detail.content_json.blocks.map((b) => (
                          <p
                            key={b.id}
                            className="font-body text-body-sm border-b border-light-outline-variant/30 pb-1"
                          >
                            <strong>[{b.type}]</strong>{' '}
                            {b.text || b.caption || b.items?.join(', ') || '[Visual]'}
                          </p>
                        ))}
                      </div>
                      <div className="rounded border border-light-primary/60 bg-light-surface-container-lowest p-gutter-md flex flex-col gap-gutter-xs">
                        <h4 className="font-title text-title-sm text-light-primary border-b border-light-outline-variant pb-1">
                          Current Working Draft (v{currentVersionNumber})
                        </h4>
                        {(currentContent?.blocks || []).map((b) => (
                          <p
                            key={b.id}
                            className="font-body text-body-sm border-b border-light-outline-variant/30 pb-1"
                          >
                            <strong>[{b.type}]</strong>{' '}
                            {b.text || b.caption || b.items?.join(', ') || '[Visual]'}
                          </p>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
