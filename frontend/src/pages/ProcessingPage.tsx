import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AppHeader } from '../components/layout/AppHeader';
import { Badge, Button, StatusBanner } from '../components/common/StitchPrimitives';
import { useAuth } from '../features/auth/AuthProvider';
import { apiRequest } from '../services/apiClient';
import type { DocumentSummary, ProcessingJob } from '../types/docupolish';

export function ProcessingPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const docQuery = useQuery<{ document: DocumentSummary }>({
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
  const isComplete = job?.status === 'completed';
  const isFailed = job?.status === 'failed' || job?.status === 'cancelled';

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

      <main className="flex-1 w-full max-w-[640px] mx-auto px-gutter-md md:px-page-margin py-section flex flex-col justify-center gap-gutter-lg">
        {job?.ai_notice && <StatusBanner tone="warning" message={job.ai_notice} />}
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

        <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md md:p-gutter-xl flex flex-col gap-gutter-lg md:gap-gutter-xl">
          {/* Document Metadata Header */}
          <div className="flex items-start justify-between gap-gutter-md pb-gutter-lg border-b border-light-outline-variant">
            <div className="flex items-start gap-gutter-md min-w-0">
              <div className="w-[40px] h-[40px] rounded bg-light-surface-container-low border border-light-outline-variant flex items-center justify-center text-light-primary shrink-0">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  description
                </span>
              </div>
              <div className="flex flex-col gap-gutter-xs min-w-0">
                <h1 className="font-headline text-headline-lg-mobile md:text-headline-md text-light-on-surface">
                  {isComplete ? 'Document ready for review' : 'Preparing your document'}
                </h1>
                <p className="font-body text-body-sm text-light-on-surface-variant tabular-nums truncate">
                  {doc ? `${doc.title} · ${doc.word_count.toLocaleString()} words` : 'Loading...'}
                </p>
              </div>
            </div>
            <Badge variant={isComplete ? 'success' : isFailed ? 'error' : 'status'}>
              {isComplete ? 'Ready' : isFailed ? 'Stopped' : 'In progress'}
            </Badge>
          </div>

          {/* 5 Real Backend Stages (No fake percentages) */}
          <ol aria-label="Processing stages" className="flex flex-col gap-gutter-md">
            {(job?.stages_json || []).map((st) => {
              const done = st.status === 'done';
              const working = st.status === 'working';
              return (
                <li
                  key={st.key}
                  className={`flex items-center justify-between gap-gutter-md ${
                    working
                      ? 'p-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant'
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
                            : 'bg-light-surface-container text-light-on-surface-variant border border-light-outline-variant'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        {done ? 'check' : working ? 'autorenew' : 'schedule'}
                      </span>
                    </span>
                    <div className="flex flex-col min-w-0">
                      <span
                        className={`font-title text-title-sm ${
                          done || working ? 'text-light-on-surface' : 'text-light-on-surface-variant'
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
                          : 'text-light-on-surface-variant'
                    }`}
                  >
                    {done ? 'Done' : working ? 'Working' : 'Next'}
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md pt-gutter-md border-t border-light-outline-variant">
            <p className="font-body text-body-sm text-light-on-surface-variant">
              You can leave and return anytime—status persists. Nothing is applied without your
              approval.
            </p>
            <Button
              variant={isComplete ? 'primary' : 'secondary'}
              onClick={() => navigate(`/documents/${id}/editor`)}
              className="shrink-0"
            >
              Open Editor
            </Button>
          </div>
        </section>
      </main>
    </div>
  );
}
