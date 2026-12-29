import {
  CheckCircle2,
  ChevronDown,
  Download,
  RefreshCw,
  Trash2,
  WandSparkles,
} from 'lucide-react';
import { useState } from 'react';
import type { AIReview, AISuggestion } from '../../types/docupolish';
import { Badge, Button } from '../common/StitchPrimitives';

interface AIResultsDashboardProps {
  review: AIReview;
  suggestions: AISuggestion[];
  canAnalyzeSelectedText?: boolean;
  onReanalyze: () => void;
  onAnalyzeSelectedText?: () => void;
  onExportReport?: (reviewId: string) => void;
  onClearReview?: (reviewId: string) => void;
}

export function AIResultsDashboard({
  review,
  suggestions,
  canAnalyzeSelectedText = false,
  onReanalyze,
  onAnalyzeSelectedText,
  onExportReport,
  onClearReview,
}: AIResultsDashboardProps) {
  const [summaryExpanded, setSummaryExpanded] = useState(true);

  const byType = review.summary_json?.by_type || {
    grammar: suggestions.filter((s) => s.issue_type === 'grammar').length,
    clarity: suggestions.filter((s) => s.issue_type === 'clarity').length,
    content: suggestions.filter((s) => s.issue_type === 'content').length,
    structure: suggestions.filter((s) => s.issue_type === 'structure').length,
    consistency: suggestions.filter((s) => s.issue_type === 'consistency').length,
    missing_content: suggestions.filter((s) => s.issue_type === 'missing_content').length,
  };
  const byPrio = review.summary_json?.by_priority || {
    high: suggestions.filter((s) => s.priority === 'high').length,
    medium: suggestions.filter((s) => s.priority === 'medium').length,
    low: suggestions.filter((s) => s.priority === 'low').length,
  };
  const totalCount = review.summary_json?.total ?? suggestions.length;
  const highCount = byPrio.high ?? 0;

  const goodPoints = review.summary_json?.good_points || [];
  const mainProblems = review.summary_json?.main_problems || [];
  const topRecs = review.summary_json?.top_recommendations || [];
  const needsInfo = review.summary_json?.needs_more_info || [];
  const hasInsights =
    Boolean(review.overall_assessment) ||
    goodPoints.length > 0 ||
    mainProblems.length > 0 ||
    topRecs.length > 0 ||
    needsInfo.length > 0;

  const metrics: Array<{ label: string; value: number; highlight?: 'error' | 'primary' }> = [
    { label: 'Total', value: totalCount, highlight: 'primary' },
    { label: 'High Priority', value: highCount, highlight: 'error' },
    { label: 'Grammar', value: byType.grammar ?? 0 },
    { label: 'Clarity', value: byType.clarity ?? 0 },
    { label: 'Content', value: (byType.content ?? 0) + (byType.missing_content ?? 0) },
    { label: 'Structure', value: byType.structure ?? 0 },
    { label: 'Consistency', value: byType.consistency ?? 0 },
  ];

  return (
    <section className="rounded-lg border border-light-outline-variant bg-light-surface-container-lowest dark:bg-[#171c26] p-3 flex flex-col gap-3">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0">
            <h3 className="font-title text-title-sm text-light-on-surface">
              Your AI Review Is Ready
            </h3>
            <p className="text-[11px] font-body text-light-on-surface-variant">
              Here&apos;s what Docrift found and how you can improve your document.
            </p>
          </div>
        </div>
        <Badge variant={review.provider_used === 'no_ai' ? 'status' : 'success'}>
          {review.provider_used === 'no_ai'
            ? 'Basic checks (no AI)'
            : review.model_id || 'OpenRouter Free'}
        </Badge>
      </div>

      {/* Real Validated Counts Grid (Zero fabricated quality scores) */}
      <div className="grid grid-cols-4 sm:grid-cols-4 gap-1.5 text-center">
        {metrics.slice(0, 4).map((m) => (
          <div
            key={m.label}
            className="rounded-md border border-light-outline-variant bg-light-surface p-1.5"
          >
            <span
              className={`block font-label text-label-md tabular-nums ${
                m.highlight === 'error' && m.value > 0
                  ? 'text-light-error'
                  : m.highlight === 'primary'
                    ? 'text-light-primary'
                    : 'text-light-on-surface'
              }`}
            >
              {m.value}
            </span>
            <span className="text-[10px] text-light-on-surface-variant block truncate">{m.label}</span>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-1.5 text-center">
        {metrics.slice(4).map((m) => (
          <div
            key={m.label}
            className="rounded-md border border-light-outline-variant bg-light-surface p-1.5"
          >
            <span className="block font-label text-label-md text-light-on-surface tabular-nums">
              {m.value}
            </span>
            <span className="text-[10px] text-light-on-surface-variant block truncate">{m.label}</span>
          </div>
        ))}
      </div>

      {review.summary_json?.reading_order_uncertain && (
        <p className="text-[11px] bg-warning-container/60 text-on-warning-container rounded px-2.5 py-1.5">
          PDF reading order was inferred; double-check structure and consistency suggestions.
        </p>
      )}

      {/* Expandable Review Summary */}
      {hasInsights && (
        <div className="rounded-md border border-light-outline-variant bg-light-surface-container-low/60 p-2.5 flex flex-col gap-2">
          <button
            type="button"
            aria-expanded={summaryExpanded}
            onClick={() => setSummaryExpanded((v) => !v)}
            className="flex items-center justify-between gap-2 w-full text-left font-label text-label-sm text-light-on-surface"
          >
            <span>Review Summary · v{review.version_number}</span>
            <ChevronDown
              className={`w-4 h-4 transition-transform ${summaryExpanded ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>

          {summaryExpanded && (
            <div className="flex flex-col gap-2 text-[12px] font-body text-light-on-surface-variant">
              {review.overall_assessment && (
                <p className="text-light-on-surface leading-relaxed">{review.overall_assessment}</p>
              )}
              {goodPoints.length > 0 && (
                <div>
                  <span className="block text-[10px] font-label uppercase text-emerald-700 dark:text-emerald-400">
                    What is already good
                  </span>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                    {goodPoints.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
              {mainProblems.length > 0 && (
                <div>
                  <span className="block text-[10px] font-label uppercase text-light-error">
                    Main problems identified
                  </span>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                    {mainProblems.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
              {topRecs.length > 0 && (
                <div>
                  <span className="block text-[10px] font-label uppercase text-light-primary">
                    Most important improvements
                  </span>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                    {topRecs.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
              {needsInfo.length > 0 && (
                <div>
                  <span className="block text-[10px] font-label uppercase text-warning">
                    Needs additional information
                  </span>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                    {needsInfo.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Overall Review Action Bar */}
      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-light-outline-variant/60">
        <Button size="sm" variant="secondary" onClick={onReanalyze}>
          <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Re-analyze</span>
        </Button>
        {onAnalyzeSelectedText && (
          <Button
            size="sm"
            variant="secondary"
            disabled={!canAnalyzeSelectedText}
            title={
              canAnalyzeSelectedText
                ? 'Analyze only the selected block or paragraph'
                : 'Select a paragraph or block in the document first'
            }
            onClick={onAnalyzeSelectedText}
          >
            <WandSparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Analyze Selected</span>
          </Button>
        )}
        {onExportReport && (
          <Button size="sm" variant="tertiary" onClick={() => onExportReport(review.id)}>
            <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Export Report</span>
          </Button>
        )}
        {onClearReview && (
          <Button
            size="sm"
            variant="tertiary"
            onClick={() => onClearReview(review.id)}
            className="text-light-error ml-auto"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Clear</span>
          </Button>
        )}
      </div>

      {review.sections_skipped_json?.length > 0 && (
        <details className="text-[11px] text-light-on-surface-variant">
          <summary className="cursor-pointer font-label text-light-on-surface">
            Not reviewed ({review.sections_skipped_json.length} non-prose or skipped elements)
          </summary>
          <ul className="mt-1 pl-4 list-disc space-y-0.5">
            {review.sections_skipped_json.slice(0, 8).map((sk, idx) => (
              <li key={`${sk.block_id}-${idx}`}>
                {sk.section_title} ({sk.block_type}): {sk.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
