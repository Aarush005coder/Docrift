import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  BarChart3,
  Brain,
  Check,
  FileCheck2,
  FileText,
  Heading,
  ImagePlus,
  Lightbulb,
} from 'lucide-react';
import { AppHeader } from '../components/layout/AppHeader';
import { Badge, Button, StatusBanner } from '../components/common/StitchPrimitives';
import { useAuth } from '../features/auth/AuthProvider';
import { apiRequest } from '../services/apiClient';
import type { DocumentSummary, ImportReport, ProcessingJob } from '../types/docupolish';

export function ProcessingPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const docQuery = useQuery<{ document: DocumentSummary; import_report?: ImportReport }>({
    queryKey: ['document', id],
    queryFn: () => apiRequest(`/api/documents/${id}/`),
    enabled: Boolean(id),
  });

  const statusQuery = useQuery<ProcessingJob>({
    queryKey: ['processing', id],
    queryFn: () => apiRequest(`/api/documents/${id}/status/`),
    enabled: Boolean(id),
    refetchInterval: (q) => {
      const st = q.state.data?.status;
      return st === 'queued' || st === 'running' ? 1200 : false;
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/documents/${id}/cancel/`, { method: 'POST', body: '{}' }),
    onSuccess: () => navigate('/'),
  });

  const retryMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/documents/${id}/analyze/`, {
        method: 'POST',
        body: JSON.stringify({ force_refresh: true }),
      }),
    onSuccess: () => statusQuery.refetch(),
  });

  const job = statusQuery.data;
  const doc = docQuery.data?.document;
  const importReport = docQuery.data?.import_report;
  const ocrMeta = (doc?.preferences_json?.source_pdf_metadata || {}) as {
    is_scanned?: boolean;
    ocr_used?: boolean;
    ocr_page_count?: number;
    scanned_page_count?: number;
    ocr_languages_used?: string[];
    ocr_status?: string;
  };
  const ocrIsScanned = Boolean(importReport?.is_scanned ?? ocrMeta.is_scanned);
  const ocrUsed = Boolean(importReport?.ocr_used ?? ocrMeta.ocr_used);
  const ocrPageCount = Number(importReport?.ocr_page_count ?? ocrMeta.ocr_page_count ?? 0);
  const scannedPageCount = Number(importReport?.scanned_page_count ?? ocrMeta.scanned_page_count ?? 0);
  const ocrLangs = (importReport?.ocr_languages_used || ocrMeta.ocr_languages_used || []).filter(Boolean);
  const ocrStatus = importReport?.ocr_status || ocrMeta.ocr_status || 'not_needed';
  const isComplete = job?.status === 'completed';
  const isFailed = job?.status === 'failed' || job?.status === 'cancelled';
  const stages = job?.stages_json || [];
  const doneCount = stages.filter((s) => s.status === 'done').length;
  const progressPct = stages.length > 0 ? Math.round((doneCount / stages.length) * 100) : 0;
  const activeStage = stages.find((s) => s.status === 'working');

  useEffect(() => {
    if (!isComplete || !id) return;
    const timer = window.setTimeout(() => {
      navigate(`/documents/${id}/editor`, { replace: true });
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [isComplete, id, navigate]);

  return (
    <div className="min-h-screen bg-light-surface flex flex-col">
      <AppHeader
        activeStep={2}
        userEmail={user?.email}
        onLogout={logout}
        rightSlot={
          <Button
            variant="tertiary"
            size="sm"
            onClick={() => cancelMutation.mutate()}
            disabled={isComplete}
          >
            Cancel
          </Button>
        }
      />

      <main className="flex-1 w-full max-w-[640px] mx-auto px-gutter-md md:px-page-margin py-gutter-xl md:py-section flex flex-col justify-center gap-gutter-lg">
        {job?.ai_notice && <StatusBanner tone="warning" message={job.ai_notice} />}
        {ocrIsScanned && (
          <StatusBanner
            tone={ocrUsed && ocrStatus === 'applied' ? 'info' : 'warning'}
            message={
              ocrUsed
                ? `OCR applied to ${ocrPageCount || 1} scanned page(s)${
                    scannedPageCount > ocrPageCount ? ` of ${scannedPageCount}` : ''
                  }${ocrLangs.length > 0 ? ` using ${ocrLangs.join(', ')}` : ''}. Original PDF preserved.`
                : ocrStatus === 'unavailable'
                  ? 'Scanned PDF pages detected, but local Tesseract OCR was unavailable on this server.'
                  : 'Scanned PDF pages detected; OCR extraction reported issues needing manual review.'
            }
          />
        )}
        {isFailed && (
          <StatusBanner
            tone="error"
            message={
              job?.error_message ||
              'Document processing stopped. You can retry analysis or open the editor directly.'
            }
            action={
              <Button size="sm" onClick={() => retryMutation.mutate()}>
                Retry
              </Button>
            }
          />
        )}

        <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg md:p-gutter-xl flex flex-col gap-gutter-lg md:gap-gutter-xl">
          {/* Document Metadata Header */}
          <div className="flex items-start justify-between gap-gutter-md pb-gutter-lg border-b border-light-outline-variant flex-wrap">
            <div className="flex items-start gap-gutter-md min-w-0">
              <div className="w-[40px] h-[40px] rounded bg-light-surface-container-low border border-light-outline-variant flex items-center justify-center text-light-primary shrink-0">
                <FileText className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="flex flex-col gap-gutter-xs min-w-0">
                <h1 className="font-headline text-headline-lg-mobile md:text-headline-md text-light-on-surface">
                  {isComplete ? 'Document ready for review' : 'Preparing your document'}
                </h1>
                <p className="font-body text-body-sm text-light-on-surface-variant tabular-nums truncate">
                  {doc
                    ? `${doc.title} · ${doc.word_count.toLocaleString()} words · ${String(
                        doc.preferences_json?.audience || 'General Readers',
                      )}`
                    : 'Loading...'}
                </p>
              </div>
            </div>
            <Badge
              variant={isComplete ? 'success' : isFailed ? 'error' : 'status'}
              aria-live="polite"
            >
              {isComplete ? 'Ready' : isFailed ? 'Stopped' : 'In progress'}
            </Badge>
          </div>

          {/* 7 Sequential Real Backend Stages */}
          <ol aria-label="Processing stages" className="flex flex-col gap-gutter-md">
            {(job?.stages_json || []).map((st, idx) => {
              const stageIconComponents = [
                FileText,
                Brain,
                Heading,
                Lightbulb,
                BarChart3,
                ImagePlus,
                FileCheck2,
              ];
              const StageIcon = stageIconComponents[idx] || FileText;
              const done = st.status === 'done';
              const working = st.status === 'working';
              const failed = st.status === 'failed';
              return (
                <li
                  key={st.key}
                  className={`flex items-center justify-between gap-gutter-md transition-colors duration-state-change ${
                    working
                      ? 'p-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant'
                      : failed
                        ? 'p-gutter-md rounded bg-light-error-container border border-light-error'
                        : 'py-gutter-xs'
                  }`}
                >
                  <div className="flex items-center gap-gutter-md min-w-0">
                    <span
                      className={`w-[28px] h-[28px] rounded-full inline-flex items-center justify-center shrink-0 ${
                        done
                          ? 'bg-success-container text-on-success-container'
                          : working
                            ? 'bg-light-primary text-light-on-primary'
                            : failed
                              ? 'bg-light-error text-light-on-error'
                              : 'bg-light-surface-container text-light-on-surface-variant border border-light-outline-variant'
                      }`}
                    >
                      {done ? (
                        <Check className="w-4 h-4" aria-hidden="true" />
                      ) : failed ? (
                        <AlertCircle className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <StageIcon className="w-4 h-4" aria-hidden="true" />
                      )}
                    </span>
                    <div className="flex flex-col min-w-0">
                      <span
                        className={`font-title text-title-sm ${
                          failed
                            ? 'text-light-error'
                            : done || working
                              ? 'text-light-on-surface'
                              : 'text-light-on-surface-variant'
                        }`}
                      >
                        {st.label}
                      </span>
                      <span className="font-body text-body-sm text-light-on-surface-variant">
                        {st.detail}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`font-label text-label-md shrink-0 ${
                      done
                        ? 'text-success'
                        : working
                          ? 'text-light-primary'
                          : failed
                            ? 'text-light-error'
                            : 'text-light-on-surface-variant'
                    }`}
                  >
                    {done ? 'Done' : working ? 'Working' : failed ? 'Failed' : 'Pending'}
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="flex flex-col gap-gutter-sm pt-gutter-md border-t border-light-outline-variant">
            <div
              role="progressbar"
              aria-label="Document processing progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressPct}
              className="w-full h-[4px] rounded-full bg-light-surface-container overflow-hidden"
            >
              <div
                style={{ width: `${progressPct}%` }}
                className="h-full bg-light-primary rounded-full transition-[width] duration-300"
              />
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {isComplete
                  ? 'Opening the Document Editor with your enhanced draft...'
                  : 'You can leave and return anytime—status persists.'}
              </p>
              <Button
                variant={isComplete ? 'primary' : 'secondary'}
                onClick={() => navigate(`/documents/${id}/editor`)}
                className="shrink-0"
              >
                Open Editor
              </Button>
            </div>
          </div>
        </section>
      </main>
      <div className="sr-only" aria-live="polite">
        {isComplete
          ? 'Document is ready to edit.'
          : isFailed
            ? 'Document processing stopped.'
            : activeStage
              ? `${activeStage.label}.`
              : ''}
      </div>
    </div>
  );
}
