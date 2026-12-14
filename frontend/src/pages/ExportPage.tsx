import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppHeader } from '../components/layout/AppHeader';
import { Badge, Button, StatusBanner } from '../components/common/StitchPrimitives';
import { useAuth } from '../features/auth/AuthProvider';
import { apiRequest, ApiError } from '../services/apiClient';
import type { DocumentContent, DocumentSummary, ExportJob } from '../types/docupolish';

interface ChecklistResponse {
  pdf_available: boolean;
  warnings: Array<{ code: string; block_id: string; message: string }>;
}

export function ExportPage() {
  const { id } = useParams<{ id: string }>();
  const { user, logout } = useAuth();
  const queryClient = useQueryClient();
  const [activeJob, setActiveJob] = useState<ExportJob | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const docQuery = useQuery<{ document: DocumentSummary }>({
    queryKey: ['document', id],
    queryFn: () => apiRequest(`/api/documents/${id}/`),
    enabled: Boolean(id),
  });

  const contentQuery = useQuery<{ version_number: number; content_json: DocumentContent }>({
    queryKey: ['editor-content', id],
    queryFn: () => apiRequest(`/api/documents/${id}/content/`),
    enabled: Boolean(id),
  });

  const checklistQuery = useQuery<ChecklistResponse>({
    queryKey: ['export-checklist', id],
    queryFn: () => apiRequest(`/api/documents/${id}/export/checklist/`),
    enabled: Boolean(id),
  });

  const historyQuery = useQuery<{ count: number; results: ExportJob[] }>({
    queryKey: ['export-history', id],
    queryFn: () => apiRequest(`/api/documents/${id}/exports/`),
    enabled: Boolean(id),
  });

  const exportMutation = useMutation({
    mutationFn: (format: 'docx' | 'pdf') =>
      apiRequest<ExportJob>(`/api/documents/${id}/export/`, {
        method: 'POST',
        body: JSON.stringify({ format }),
      }),
    onSuccess: (job) => {
      setErrorMsg(null);
      setActiveJob(job);
      queryClient.invalidateQueries({ queryKey: ['export-history', id] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Export failed. Please try again.');
    },
  });

  const exportStatusQuery = useQuery<ExportJob>({
    queryKey: ['export-status', activeJob?.id],
    queryFn: () => apiRequest(`/api/exports/${activeJob?.id}/status/`),
    enabled: Boolean(
      activeJob && (activeJob.status === 'queued' || activeJob.status === 'running'),
    ),
    refetchInterval: 800,
  });

  useEffect(() => {
    const polled = exportStatusQuery.data;
    if (!polled) return;
    if (polled.status !== activeJob?.status || polled.download_url !== activeJob?.download_url) {
      setActiveJob(polled);
    }
    if (polled.status === 'completed' || polled.status === 'failed') {
      queryClient.invalidateQueries({ queryKey: ['export-history', id] });
    }
  }, [exportStatusQuery.data, activeJob?.status, activeJob?.download_url, id, queryClient]);

  const blocks = contentQuery.data?.content_json.blocks || [];
  const chartFlowCount = blocks.filter((b) =>
    ['chart', 'flowchart', 'diagram', 'timeline'].includes(b.type),
  ).length;
  const imageCount = blocks.filter((b) => b.type === 'image').length;
  const tableCount = blocks.filter((b) => b.type === 'table').length;
  const pdfAvailable = checklistQuery.data?.pdf_available ?? false;
  const warnings = checklistQuery.data?.warnings || [];

  return (
    <div className="min-h-screen bg-light-surface flex flex-col">
      <AppHeader
        activeStep={3}
        userEmail={user?.email}
        onLogout={logout}
        rightSlot={
          <Link
            to={`/documents/${id}/editor`}
            className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs min-h-[36px] rounded bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-label text-label-md hover:bg-light-surface-container-low"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              arrow_back
            </span>
            <span>Back to Editor</span>
          </Link>
        }
      />

      <main className="flex-1 w-full max-w-[1120px] mx-auto px-gutter-md md:px-page-margin py-gutter-xl grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-gutter-xl items-start">
        {/* Left: Final Document Preview */}
        <section
          aria-label="Full document preview"
          className="bg-light-surface-container-low border border-light-outline-variant rounded-md p-gutter-md md:p-gutter-xl flex flex-col items-center gap-gutter-lg"
        >
          <div className="w-full max-w-[600px] flex items-center justify-between">
            <span className="font-title text-title-sm text-light-on-surface">
              Final Document Preview
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              {docQuery.data?.document.theme?.name || 'Professional'} style · v
              {contentQuery.data?.version_number || 1}
            </span>
          </div>

          <article className="w-full max-w-[600px] bg-light-surface-container-lowest border border-light-outline-variant rounded-sm doc-paper-shadow px-gutter-lg md:px-[48px] py-[40px] flex flex-col gap-gutter-md">
            <h2 className="font-headline text-headline-lg text-light-on-surface">
              {contentQuery.data?.content_json.title || docQuery.data?.document.title}
            </h2>
            {blocks.slice(0, 12).map((b) => (
              <div key={b.id}>
                {b.type === 'heading' ? (
                  <h3 className="font-headline text-headline-sm text-light-on-surface">{b.text}</h3>
                ) : b.type === 'paragraph' ? (
                  <p className="font-body text-body-md text-light-on-surface-variant">{b.text}</p>
                ) : b.type === 'chart' && b.visual_id ? (
                  <img
                    src={`/api/visuals/${b.visual_id}/preview/`}
                    alt={b.alt_text || b.text}
                    className="w-full max-h-[180px] object-contain"
                  />
                ) : b.type === 'image' && b.asset_id ? (
                  <img
                    src={`/api/assets/${b.asset_id}/file/`}
                    alt={b.alt_text || 'Embedded image'}
                    className="w-full max-h-[180px] object-cover rounded-sm"
                  />
                ) : (
                  <p className="font-mono text-label-sm text-light-on-surface-variant">
                    [{b.type}] {b.text || b.caption}
                  </p>
                )}
              </div>
            ))}
            {blocks.length > 12 && (
              <p className="font-body text-body-sm text-light-on-surface-variant italic">
                + {blocks.length - 12} more block(s) included in download.
              </p>
            )}
          </article>
        </section>

        {/* Right: Download Controls, Checklist & Export History */}
        <aside className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-lg">
          <div className="flex flex-col gap-gutter-xs">
            <h1 className="font-headline text-headline-md text-light-on-surface">
              Export your document
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Charts and diagrams are exported as crisp embedded images inside DOCX and PDF;
              headings and tables remain natively editable in Word.
            </p>
          </div>

          {errorMsg && <StatusBanner tone="error" message={errorMsg} />}

          <div className="flex flex-col gap-gutter-sm">
            <Button
              variant="primary"
              size="lg"
              disabled={!pdfAvailable || exportMutation.isPending}
              onClick={() => exportMutation.mutate('pdf')}
              className="w-full"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                picture_as_pdf
              </span>
              <span>Download as PDF</span>
            </Button>
            {!pdfAvailable && (
              <p className="font-body text-body-sm text-warning bg-warning-container p-gutter-sm rounded">
                PDF export requires LibreOffice on the server. Use DOCX export now, or configure{' '}
                <code>LIBREOFFICE_PATH</code>.
              </p>
            )}

            <Button
              variant="secondary"
              size="lg"
              disabled={exportMutation.isPending}
              onClick={() => exportMutation.mutate('docx')}
              className="w-full"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                description
              </span>
              <span>Download as DOCX</span>
            </Button>
          </div>

          {activeJob && (
            <div
              className={`rounded-md p-gutter-md flex flex-col gap-gutter-sm ${
                activeJob.status === 'completed'
                  ? 'bg-success-container text-on-success-container'
                  : activeJob.status === 'failed'
                    ? 'bg-light-error-container text-light-on-error-container'
                    : 'bg-light-surface-container-low text-light-on-surface'
              }`}
            >
              <div className="flex items-center justify-between gap-gutter-sm">
                <span className="font-title text-title-sm">
                  {activeJob.status === 'completed'
                    ? `${activeJob.export_format.toUpperCase()} export complete`
                    : activeJob.status === 'failed'
                      ? 'Export failed'
                      : 'Preparing export...'}
                </span>
                <Badge variant={activeJob.status === 'completed' ? 'success' : 'status'}>
                  {activeJob.status}
                </Badge>
              </div>
              <p className="font-body text-body-sm tabular-nums">
                {activeJob.status === 'completed' && activeJob.file_size_bytes
                  ? `${activeJob.output_filename} (${(activeJob.file_size_bytes / 1024).toFixed(1)} KB)`
                  : activeJob.error_message || 'Packaging formatted document...'}
              </p>
              {activeJob.download_url && (
                <a
                  href={activeJob.download_url}
                  download={activeJob.output_filename}
                  className="inline-flex items-center justify-center px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
                >
                  Save File Now
                </a>
              )}
            </div>
          )}

          {/* Pre-export checklist */}
          <div className="pt-gutter-md border-t border-light-outline-variant flex flex-col gap-gutter-xs">
            <span className="font-title text-title-sm text-light-on-surface">
              Pre-export Checklist
            </span>
            {warnings.length === 0 ? (
              <p className="font-body text-body-sm text-success">
                All blocks have captions, alt text, and valid content.
              </p>
            ) : (
              <ul className="flex flex-col gap-gutter-xs font-body text-body-sm text-warning">
                {warnings.slice(0, 5).map((w, idx) => (
                  <li key={idx}>• {w.message}</li>
                ))}
              </ul>
            )}
          </div>

          {/* Summary counts */}
          <div className="pt-gutter-md border-t border-light-outline-variant flex flex-col gap-gutter-sm">
            <span className="font-title text-title-sm text-light-on-surface">
              Included in export
            </span>
            <ul className="flex flex-col gap-gutter-xs text-light-on-surface-variant font-body text-body-sm tabular-nums">
              <li className="flex justify-between">
                <span>Charts & diagrams</span>
                <span className="text-light-on-surface">{chartFlowCount}</span>
              </li>
              <li className="flex justify-between">
                <span>Embedded images</span>
                <span className="text-light-on-surface">{imageCount}</span>
              </li>
              <li className="flex justify-between">
                <span>Structured tables</span>
                <span className="text-light-on-surface">{tableCount}</span>
              </li>
            </ul>
          </div>

          {/* Export History */}
          {(historyQuery.data?.results || []).length > 0 && (
            <div className="pt-gutter-md border-t border-light-outline-variant flex flex-col gap-gutter-xs">
              <span className="font-title text-title-sm text-light-on-surface">
                Export History
              </span>
              <ul className="flex flex-col gap-gutter-xs">
                {(historyQuery.data?.results || []).slice(0, 5).map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-gutter-xs font-body text-body-sm"
                  >
                    <span className="truncate">
                      {item.export_format.toUpperCase()} · v{item.version_number}
                    </span>
                    {item.download_url ? (
                      <a
                        href={item.download_url}
                        className="font-label text-label-md text-light-primary hover:underline"
                      >
                        Download
                      </a>
                    ) : (
                      <span className="text-light-on-surface-variant">{item.status}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}
