import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Plus } from 'lucide-react';
import { AppHeader } from '../components/layout/AppHeader';
import { EnhanceWithAIButton, resolveEnhanceWithAIDisabledReason } from '../components/ai/EnhanceWithAIButton';
import { Badge, Button, ConfirmDialog, StatusBanner } from '../components/common/StitchPrimitives';
import { useAuth } from '../features/auth/AuthProvider';
import { apiRequest } from '../services/apiClient';
import { useAIReviewStore } from '../store/aiReviewStore';
import type { DocumentSummary } from '../types/docupolish';

export function DashboardPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('-updated_at');
  const [showTrash, setShowTrash] = useState(false);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<DocumentSummary | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery<{ count: number; results: DocumentSummary[] }>({
    queryKey: ['documents', { search, sort, showTrash }],
    queryFn: () =>
      apiRequest(
        `/api/documents/?q=${encodeURIComponent(search)}&sort=${encodeURIComponent(sort)}&trash=${showTrash}`,
      ),
  });

  const duplicateMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ document: DocumentSummary }>(`/api/documents/${id}/duplicate/`, {
        method: 'POST',
        body: '{}',
      }),
    onSuccess: () => {
      setBanner('Document duplicated.');
      queryClient.invalidateQueries({ queryKey: ['documents'] });
    },
  });

  const renameMutation = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      apiRequest(`/api/documents/${id}/`, {
        method: 'PATCH',
        body: JSON.stringify({ title }),
      }),
    onSuccess: () => {
      setRenameId(null);
      setBanner('Document renamed.');
      queryClient.invalidateQueries({ queryKey: ['documents'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest<void>(`/api/documents/${id}/`, { method: 'DELETE' }),
    onSuccess: () => {
      setBanner('Document moved to trash.');
      queryClient.invalidateQueries({ queryKey: ['documents'] });
    },
  });

  const restoreMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/documents/${id}/restore/`, { method: 'POST', body: '{}' }),
    onSuccess: () => {
      setBanner('Document restored.');
      queryClient.invalidateQueries({ queryKey: ['documents'] });
    },
  });

  const docs = data?.results ?? [];

  return (
    <div className="min-h-screen bg-light-surface flex flex-col">
      <AppHeader
        userEmail={user?.email}
        onLogout={logout}
        rightSlot={
          <Link
            to="/"
            className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs min-h-[36px] rounded bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>New Document</span>
          </Link>
        }
      />

      <main className="flex-1 w-full max-w-[1120px] mx-auto px-gutter-md md:px-page-margin py-gutter-xl flex flex-col gap-gutter-lg">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-gutter-md">
          <div>
            <h1 className="font-headline text-headline-lg text-light-on-surface">Your Documents</h1>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Reopen drafts, duplicate polished reports, or restore earlier versions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <input
              type="search"
              aria-label="Search documents"
              placeholder="Search documents..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-md py-gutter-xs font-body text-body-md text-light-on-surface"
            />
            <select
              aria-label="Sort documents"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-gutter-xs font-label text-label-md text-light-on-surface"
            >
              <option value="-updated_at">Recently updated</option>
              <option value="-last_opened_at">Recently opened</option>
              <option value="title">Title (A-Z)</option>
              <option value="-created_at">Newest created</option>
            </select>
            <Button
              variant={showTrash ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setShowTrash((v) => !v)}
            >
              {showTrash ? 'Viewing Trash' : 'Trash'}
            </Button>
          </div>
        </div>

        {banner && (
          <StatusBanner tone="success" message={banner} onDismiss={() => setBanner(null)} />
        )}
        {isError && (
          <StatusBanner
            tone="error"
            message="Could not load your documents. Refresh the page to try again."
          />
        )}

        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-lg">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-[168px] rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-gutter-lg animate-pulse"
              />
            ))}
          </div>
        ) : docs.length === 0 ? (
          <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-xl text-center flex flex-col items-center gap-gutter-md">
            <FileText className="w-8 h-8 text-light-on-surface-variant" aria-hidden="true" />
            <h2 className="font-title text-title-md text-light-on-surface">
              {showTrash ? 'Trash is empty' : 'No documents yet'}
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant max-w-md">
              {showTrash
                ? 'Deleted documents appear here for recovery.'
                : 'Upload a DOCX, PDF, or TXT file, paste text, or try the built-in sample report.'}
            </p>
            {!showTrash && (
              <Button onClick={() => navigate('/')}>Upload Your First Document</Button>
            )}
          </section>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-lg">
            {docs.map((doc) => (
              <article
                key={doc.id}
                className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col justify-between gap-gutter-md"
              >
                <div className="flex flex-col gap-gutter-xs">
                  <div className="flex items-start justify-between gap-gutter-sm">
                    {renameId === doc.id ? (
                      <form
                        className="flex items-center gap-gutter-xs w-full"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (renameValue.trim()) {
                            renameMutation.mutate({ id: doc.id, title: renameValue.trim() });
                          }
                        }}
                      >
                        <input
                          aria-label="New document title"
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          className="flex-1 rounded border border-light-primary px-gutter-xs py-gutter-xs font-title text-title-sm"
                          autoFocus
                        />
                        <Button type="submit" size="sm">
                          Save
                        </Button>
                      </form>
                    ) : (
                      <h2 className="font-title text-title-md text-light-on-surface line-clamp-2">
                        {doc.title}
                      </h2>
                    )}
                    <Badge
                      variant={
                        doc.status === 'ready'
                          ? 'success'
                          : doc.status === 'failed'
                            ? 'error'
                            : 'status'
                      }
                    >
                      {doc.status}
                    </Badge>
                  </div>
                  <p className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                    {doc.word_count.toLocaleString()} words · v{doc.current_version} ·{' '}
                    {doc.theme?.name || 'Professional'}
                  </p>
                  {doc.last_opened_at && (
                    <p className="font-body text-[11px] text-light-on-surface-variant">
                      Last opened{' '}
                      {new Date(doc.last_opened_at).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                      })}
                    </p>
                  )}
                </div>

                <footer className="flex flex-wrap items-center justify-between gap-gutter-xs pt-gutter-sm border-t border-light-outline-variant">
                  {showTrash ? (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => restoreMutation.mutate(doc.id)}
                    >
                      Restore
                    </Button>
                  ) : (
                    <>
                      <Link
                        to={
                          doc.status === 'processing'
                            ? `/documents/${doc.id}/processing`
                            : `/documents/${doc.id}/editor`
                        }
                        className="inline-flex items-center px-gutter-sm py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
                      >
                        {doc.status === 'processing' ? 'View Status' : 'Open Editor'}
                      </Link>
                      <div className="flex flex-wrap items-center gap-gutter-xs">
                        <EnhanceWithAIButton
                          size="sm"
                          variant="secondary"
                          ariaLabel={`Enhance with AI: ${doc.title}`}
                          disabled={
                            resolveEnhanceWithAIDisabledReason({
                              isDocumentEmpty: doc.word_count === 0,
                              extractionFailed: doc.status === 'failed',
                              isEnhanceMyDocRunning: doc.status === 'processing',
                            }).disabled
                          }
                          disabledReason={
                            resolveEnhanceWithAIDisabledReason({
                              isDocumentEmpty: doc.word_count === 0,
                              extractionFailed: doc.status === 'failed',
                              isEnhanceMyDocRunning: doc.status === 'processing',
                            }).reason
                          }
                          onClick={() => {
                            useAIReviewStore.getState().requestAutoStartFromNavigation(doc.id);
                            navigate(`/documents/${doc.id}/editor?ai_review=1`);
                          }}
                        />
                        <Button
                          size="sm"
                          variant="tertiary"
                          onClick={() => {
                            setRenameId(doc.id);
                            setRenameValue(doc.title);
                          }}
                        >
                          Rename
                        </Button>
                        <Button
                          size="sm"
                          variant="tertiary"
                          onClick={() => duplicateMutation.mutate(doc.id)}
                        >
                          Duplicate
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          aria-label={`Delete ${doc.title}`}
                          onClick={() => setDeleteTarget(doc)}
                        >
                          Delete
                        </Button>
                      </div>
                    </>
                  )}
                </footer>
              </article>
            ))}
          </div>
        )}
      </main>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Move document to trash?"
        description={`"${deleteTarget?.title}" will be moved to Trash and can be restored later.`}
        confirmLabel="Move to Trash"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}
