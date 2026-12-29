import { useEffect, useState } from 'react';
import { BrainCircuit, CheckCircle2, CircleAlert, CircleDashed, RefreshCw } from 'lucide-react';
import type { AIReview } from '../../types/docupolish';
import { Button } from '../common/StitchPrimitives';

interface AIProcessingStagesCardProps {
  review: AIReview;
  documentTitle?: string;
  hasNetworkError?: boolean;
  onCancel: (reviewId: string) => void;
}

function formatElapsed(startedIso: string | null, createdIso: string): string {
  const origin = startedIso || createdIso;
  const ms = Math.max(0, Date.now() - new Date(origin).getTime());
  if (!Number.isFinite(ms)) return '00:00';
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function AIProcessingStagesCard({
  review,
  documentTitle,
  hasNetworkError = false,
  onCancel,
}: AIProcessingStagesCardProps) {
  const [elapsed, setElapsed] = useState(() => formatElapsed(review.started_at, review.created_at));

  useEffect(() => {
    setElapsed(formatElapsed(review.started_at, review.created_at));
    const timer = window.setInterval(() => {
      setElapsed(formatElapsed(review.started_at, review.created_at));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [review.started_at, review.created_at]);

  const stages = Array.isArray(review.stages_json) ? review.stages_json : [];
  const hasStages = stages.length > 0;
  const activeIdx = stages.findIndex((s) => s.status === 'running');
  const completedCount = stages.filter((s) => s.status === 'completed').length;
  const currentStageNum =
    activeIdx >= 0 ? activeIdx + 1 : Math.min(stages.length, Math.max(1, completedCount + 1));
  const activeStageLabel =
    (activeIdx >= 0 ? stages[activeIdx]?.label : '') ||
    review.progress_message ||
    'AI analysis is running';

  const startTimeFormatted = new Date(review.started_at || review.created_at).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <section
      role="status"
      aria-live="polite"
      className="rounded-lg border border-light-primary/35 bg-light-surface-container-lowest dark:bg-[#171c26] p-3.5 flex flex-col gap-3 shadow-sm"
    >
      {/* Top animated AI badge & Cancel */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#F5F2FF] dark:bg-indigo-950/60 border border-light-primary/30 flex items-center justify-center shrink-0">
            <BrainCircuit
              className="w-4 h-4 text-light-primary motion-safe:animate-pulse"
              aria-hidden="true"
            />
          </div>
          <div className="min-w-0">
            <h3 className="font-title text-title-sm text-light-on-surface">
              Analyzing your document...
            </h3>
            <p className="text-[12px] font-body text-light-on-surface-variant leading-snug mt-0.5">
              Docrift AI is reviewing your document and looking for improvements.
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="tertiary"
          onClick={() => onCancel(review.id)}
          className="shrink-0 text-[12px]"
        >
          Cancel Analysis
        </Button>
      </div>

      {hasNetworkError && (
        <div className="rounded-md bg-warning-container/70 text-on-warning-container px-2.5 py-1.5 text-[11px] font-body">
          Connection interrupted. Reconnecting to the analysis service...
        </div>
      )}

      {/* Honest Active Stage Headline + Live Counters */}
      <div className="rounded-md border border-light-outline-variant bg-light-surface-container-low/70 p-2.5 flex flex-col gap-1">
        <span className="text-[10px] font-label uppercase tracking-wider text-light-on-surface-variant">
          AI DOCUMENT ANALYSIS
        </span>
        <span className="text-[13px] font-semibold text-light-on-surface">
          {activeStageLabel}
        </span>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-light-on-surface-variant tabular-nums">
          <span>
            {hasStages
              ? `Current stage: ${currentStageNum} of ${stages.length}`
              : 'AI analysis is running'}
          </span>
          <span>Elapsed: {elapsed}</span>
        </div>
      </div>

      {/* Document & Timing Metadata */}
      <div className="grid grid-cols-2 gap-1.5 text-[11px] text-light-on-surface-variant bg-light-surface rounded-md border border-light-outline-variant/70 px-2.5 py-1.5">
        <div className="truncate col-span-2">
          <strong className="text-light-on-surface">Document:</strong>{' '}
          {documentTitle || 'Current Document'} (v{review.version_number})
        </div>
        <div>
          <strong className="text-light-on-surface">Started:</strong> {startTimeFormatted}
        </div>
        <div className="text-right tabular-nums">
          {review.chunks_total > 0
            ? `${review.chunks_completed}/${review.chunks_total} sections`
            : review.progress_message || 'In progress'}
        </div>
      </div>

      {/* Honest Sequential Stage List */}
      {hasStages ? (
        <ol aria-label="AI analysis stages" className="flex flex-col gap-1.5">
          {stages.map((st) => {
            const isDone = st.status === 'completed';
            const isActive = st.status === 'running';
            const isFail = st.status === 'failed';
            return (
              <li
                key={st.key}
                className={`flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-[12px] border transition-colors ${
                  isActive
                    ? 'border-light-primary/40 bg-[#F5F2FF]/70 dark:bg-indigo-950/30 text-light-on-surface font-medium'
                    : isDone
                      ? 'border-transparent bg-light-surface text-light-on-surface'
                      : isFail
                        ? 'border-light-error/40 bg-light-error-container/50 text-light-error'
                        : 'border-transparent text-light-on-surface-variant opacity-75'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {isDone ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  ) : isActive ? (
                    <RefreshCw
                      className="w-3.5 h-3.5 text-light-primary motion-safe:animate-spin shrink-0"
                      aria-hidden="true"
                    />
                  ) : isFail ? (
                    <CircleAlert className="w-3.5 h-3.5 text-light-error shrink-0" aria-hidden="true" />
                  ) : (
                    <CircleDashed className="w-3.5 h-3.5 text-light-outline shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">{st.label}</span>
                </div>
                <span className="text-[10px] font-label uppercase shrink-0">
                  {st.status}
                </span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-[12px] text-light-on-surface-variant">
          {review.progress_message || 'AI analysis is running'}
        </p>
      )}

      <p className="text-[11px] text-light-on-surface-variant font-body">
        You can continue scrolling and editing other sections while analysis runs.
      </p>
    </section>
  );
}
