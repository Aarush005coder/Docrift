import { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  Check,
  ChevronDown,
  CircleAlert,
  Edit3,
  Eye,
  FileSearch,
  GitCompare,
  Lightbulb,
  MapPin,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Sparkles,
  WandSparkles,
  X,
} from 'lucide-react';
import type {
  AIReview,
  AIReviewDocumentType,
  AIReviewPreflight,
  AISuggestion,
} from '../../types/docupolish';
import { computeWordDiff } from '../../features/aiReview/diffUtils';
import { Badge, Button, StatusBanner } from '../common/StitchPrimitives';
import { AIProcessingStagesCard } from './AIProcessingStagesCard';
import { AIResultsDashboard } from './AIResultsDashboard';
import { EnhanceWithAIButton, resolveEnhanceWithAIDisabledReason } from './EnhanceWithAIButton';

export const AI_FOCUS_OPTIONS = [
  { key: 'grammar', label: 'Grammar and Spelling' },
  { key: 'clarity', label: 'Clarity and Readability' },
  { key: 'professional_writing', label: 'Professional Writing' },
  { key: 'content', label: 'Content Quality' },
  { key: 'missing_info', label: 'Missing Information' },
  { key: 'repetition', label: 'Repetition' },
  { key: 'structure', label: 'Structure and Organization' },
  { key: 'consistency', label: 'Technical Consistency' },
  { key: 'overall_review', label: 'Overall Document Review' },
] as const;

const DEFAULT_FOCUS_KEYS = AI_FOCUS_OPTIONS.map((o) => o.key);
const PREFS_STORAGE_KEY = 'docrift_ai_review_prefs_v1';

const DOC_TYPES: Array<{ value: AIReviewDocumentType; label: string }> = [
  { value: 'auto', label: 'Auto-detect' },
  { value: 'academic', label: 'Academic' },
  { value: 'professional', label: 'Professional' },
  { value: 'technical', label: 'Technical' },
  { value: 'educational', label: 'Educational' },
  { value: 'creative', label: 'Creative' },
];

export interface DocumentOverviewMeta {
  title: string;
  docTypeLabel: string;
  wordCount: number;
  headingsCount: number;
  paragraphsCount: number;
  listsCount: number;
  lastSavedText: string;
}

export interface AIReviewStartOptions {
  document_type: AIReviewDocumentType;
  focus: string[];
  strictness: 'light' | 'standard' | 'thorough';
  keep_tone: boolean;
  protected_terms: string[];
  mode: 'cloud_with_consent' | 'none';
  max_chunks?: number;
  target_block_ids?: string[];
  selected_text?: string;
}

interface AIReviewPanelProps {
  documentTitle?: string;
  documentMeta?: DocumentOverviewMeta;
  docTypeDefault: AIReviewDocumentType;
  preflight?: AIReviewPreflight;
  reviewsList: AIReview[];
  activeReview?: AIReview | null;
  suggestions: AISuggestion[];
  selectedBlockId?: string | null;
  selectedBlockLabel?: string;
  isLoadingReview?: boolean;
  isStartingReview?: boolean;
  isEnhanceMyDocRunning?: boolean;
  hasNetworkError?: boolean;
  liveBlockHashes: Record<string, string>;
  liveBlockTexts: Record<string, string>;
  onSelectReviewId: (reviewId: string) => void;
  onStartReview: (opts: AIReviewStartOptions) => void;
  onCancelReview: (reviewId: string) => void;
  onRetryFailedChunks: (reviewId: string) => void;
  onRetryReview?: (reviewId: string) => void;
  onClearReview?: (reviewId: string) => void;
  onExportReport?: (reviewId: string) => void;
  onJumpToSuggestion: (sug: AISuggestion) => void;
  onCompareSuggestion: (sug: AISuggestion) => void;
  onApplySuggestion: (sug: AISuggestion, replacementText: string, editedByUser: boolean) => void;
  onRevertSuggestion: (sug: AISuggestion) => void;
  onIgnoreSuggestion: (sug: AISuggestion, undoIgnore?: boolean) => void;
  onRegenerateSuggestion: (sug: AISuggestion, direction?: string) => void;
  onApplyBulk: (sugs: AISuggestion[]) => void;
  onAddMissingSection: (sug: AISuggestion, position: 'before' | 'after' | 'end') => void;
  onOpenImportNotes?: () => void;
}

function loadSavedReviewPrefs(docTypeDefault: AIReviewDocumentType) {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) {
      return {
        docType: docTypeDefault,
        focus: [...DEFAULT_FOCUS_KEYS],
        strictness: 'standard' as const,
        keepTone: false,
      };
    }
    const parsed = JSON.parse(raw) as {
      docType?: AIReviewDocumentType;
      focus?: string[];
      strictness?: 'light' | 'standard' | 'thorough';
      keepTone?: boolean;
    };
    const validFocus = Array.isArray(parsed.focus)
      ? parsed.focus.filter((f) => DEFAULT_FOCUS_KEYS.includes(f as (typeof DEFAULT_FOCUS_KEYS)[number]))
      : [...DEFAULT_FOCUS_KEYS];
    return {
      docType: parsed.docType || docTypeDefault,
      focus: validFocus.length > 0 ? validFocus : [...DEFAULT_FOCUS_KEYS],
      strictness: parsed.strictness || ('standard' as const),
      keepTone: Boolean(parsed.keepTone),
    };
  } catch {
    return {
      docType: docTypeDefault,
      focus: [...DEFAULT_FOCUS_KEYS],
      strictness: 'standard' as const,
      keepTone: false,
    };
  }
}

export function AIReviewPanel({
  documentTitle,
  documentMeta,
  docTypeDefault,
  preflight,
  reviewsList,
  activeReview,
  suggestions,
  selectedBlockId,
  selectedBlockLabel,
  isLoadingReview = false,
  isStartingReview = false,
  isEnhanceMyDocRunning = false,
  hasNetworkError = false,
  liveBlockHashes,
  liveBlockTexts,
  onSelectReviewId,
  onStartReview,
  onCancelReview,
  onRetryFailedChunks,
  onRetryReview,
  onClearReview,
  onExportReport,
  onJumpToSuggestion,
  onCompareSuggestion,
  onApplySuggestion,
  onRevertSuggestion,
  onIgnoreSuggestion,
  onRegenerateSuggestion,
  onApplyBulk,
  onAddMissingSection,
  onOpenImportNotes,
}: AIReviewPanelProps) {
  const initialPrefs = useMemo(() => loadSavedReviewPrefs(docTypeDefault), [docTypeDefault]);
  const [docType, setDocType] = useState<AIReviewDocumentType>(initialPrefs.docType);
  const [focus, setFocus] = useState<string[]>(initialPrefs.focus);
  const [strictness, setStrictness] = useState<'light' | 'standard' | 'thorough'>(initialPrefs.strictness);
  const [keepTone, setKeepTone] = useState(initialPrefs.keepTone);
  const [protectedTermsInput, setProtectedTermsInput] = useState('');
  const [showAdvancedOpts, setShowAdvancedOpts] = useState(false);

  const isRunning = Boolean(
    activeReview &&
      (activeReview.status === 'queued' ||
        activeReview.status === 'running' ||
        activeReview.status === 'validating'),
  );
  const hasCompletedResults = Boolean(
    activeReview &&
      !isRunning &&
      (activeReview.status === 'completed' || activeReview.status === 'partial'),
  );

  const [optionsExpanded, setOptionsExpanded] = useState(!hasCompletedResults);
  const [overviewExpanded, setOverviewExpanded] = useState(!hasCompletedResults);
  const [filterType, setFilterType] = useState<string>('all');
  const [filterPriority, setFilterPriority] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterSection, setFilterSection] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'priority' | 'order' | 'type'>('priority');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedDiffIds, setExpandedDiffIds] = useState<Record<string, boolean>>({});
  const [collapsedCards, setCollapsedCards] = useState<Record<string, boolean>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editedDrafts, setEditedDrafts] = useState<Record<string, string>>({});
  const [regenDirections, setRegenDirections] = useState<Record<string, string>>({});
  const [insertPosBySug, setInsertPosBySug] = useState<Record<string, 'before' | 'after' | 'end'>>({});
  const [confirmBulkSugs, setConfirmBulkSugs] = useState<AISuggestion[] | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        PREFS_STORAGE_KEY,
        JSON.stringify({ docType, focus, strictness, keepTone }),
      );
    } catch {
      // ignore quota errors
    }
  }, [docType, focus, strictness, keepTone]);

  useEffect(() => {
    if (isRunning || hasCompletedResults) {
      setOptionsExpanded(false);
      setOverviewExpanded(false);
    }
  }, [isRunning, hasCompletedResults]);

  const isDocEmpty = preflight ? preflight.reviewable_blocks === 0 : false;
  const disabledState = resolveEnhanceWithAIDisabledReason({
    isDocumentEmpty: isDocEmpty,
    isReviewRunning: isRunning || isStartingReview,
    isEnhanceMyDocRunning,
    aiConfigured: preflight?.cloud_configured,
    dailyLimitReached:
      preflight ? preflight.remaining_daily_requests <= 0 && preflight.cloud_configured : false,
  });

  const computedSuggestions = useMemo(() => {
    return suggestions.map((s) => {
      if (s.status === 'pending' || s.status === 'needs_input') {
        const curHash = liveBlockHashes[s.block_id];
        const curText = liveBlockTexts[s.block_id] || '';
        const hashMismatch = Boolean(
          curHash && s.original_block_hash && curHash !== s.original_block_hash,
        );
        const origMissing = Boolean(s.original_text && curText && !curText.includes(s.original_text));
        if (hashMismatch || origMissing) {
          return { ...s, status: 'stale' as const };
        }
      }
      return s;
    });
  }, [suggestions, liveBlockHashes, liveBlockTexts]);

  const regularSuggestions = useMemo(
    () =>
      computedSuggestions.filter(
        (s) => s.issue_type !== 'missing_content' && s.change_type !== 'add_section',
      ),
    [computedSuggestions],
  );
  const missingContentSuggestions = useMemo(
    () =>
      computedSuggestions.filter(
        (s) => s.issue_type === 'missing_content' || s.change_type === 'add_section',
      ),
    [computedSuggestions],
  );

  const filteredAndSortedRegular = useMemo(() => {
    const filtered = regularSuggestions.filter((s) => {
      if (filterType !== 'all' && s.issue_type !== filterType) return false;
      if (filterPriority !== 'all' && s.priority !== filterPriority) return false;
      if (filterStatus !== 'all' && s.status !== filterStatus) return false;
      if (filterSection !== 'all' && s.section_title !== filterSection) return false;
      return true;
    });
    const prioWeight: Record<string, number> = { high: 0, medium: 1, low: 2 };
    return [...filtered].sort((a, b) => {
      if (sortBy === 'priority') {
        const diff = (prioWeight[a.priority] ?? 9) - (prioWeight[b.priority] ?? 9);
        if (diff !== 0) return diff;
        return a.block_position - b.block_position;
      }
      if (sortBy === 'order') {
        return a.block_position - b.block_position;
      }
      const tDiff = a.issue_type.localeCompare(b.issue_type);
      return tDiff !== 0 ? tDiff : a.block_position - b.block_position;
    });
  }, [regularSuggestions, filterType, filterPriority, filterStatus, filterSection, sortBy]);

  const groupedByPriority = useMemo(() => {
    return {
      high: filteredAndSortedRegular.filter((s) => s.priority === 'high'),
      medium: filteredAndSortedRegular.filter((s) => s.priority === 'medium'),
      low: filteredAndSortedRegular.filter((s) => s.priority === 'low'),
    };
  }, [filteredAndSortedRegular]);

  const sectionList = useMemo(
    () => Array.from(new Set(regularSuggestions.map((s) => s.section_title).filter(Boolean))),
    [regularSuggestions],
  );

  const parseProtectedTerms = () =>
    protectedTermsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const eligibleForApplyAll = useMemo(
    () =>
      regularSuggestions.filter(
        (s) =>
          s.status === 'pending' &&
          !s.has_conflict &&
          !s.requires_user_information &&
          s.change_type !== 'flag_only',
      ),
    [regularSuggestions],
  );

  const bulkOverlapCount = useMemo(() => {
    if (!confirmBulkSugs) return 0;
    const seenByBlock = new Map<string, number>();
    let overlaps = 0;
    for (const s of confirmBulkSugs) {
      const cnt = (seenByBlock.get(s.block_id) || 0) + 1;
      seenByBlock.set(s.block_id, cnt);
      if (cnt > 1 || s.has_conflict) overlaps += 1;
    }
    return overlaps;
  }, [confirmBulkSugs]);

  const triggerStart = (
    mode: 'cloud_with_consent' | 'none',
    opts?: { maxChunks?: number; scopedToSelectedBlock?: boolean },
  ) => {
    const activeFocus = focus.length > 0 ? focus : [...DEFAULT_FOCUS_KEYS];
    const targetIds =
      opts?.scopedToSelectedBlock && selectedBlockId ? [selectedBlockId] : undefined;
    const selSnippet =
      opts?.scopedToSelectedBlock && selectedBlockId
        ? (liveBlockTexts[selectedBlockId] || '').slice(0, 1200)
        : undefined;
    onStartReview({
      document_type: docType,
      focus: activeFocus,
      strictness,
      keep_tone: keepTone,
      protected_terms: parseProtectedTerms(),
      mode,
      max_chunks: opts?.maxChunks,
      target_block_ids: targetIds,
      selected_text: selSnippet,
    });
  };

  const statusPillLabel = isRunning
    ? 'Analyzing'
    : activeReview?.status === 'completed'
      ? 'Ready'
      : activeReview?.status === 'partial'
        ? 'Partial'
        : activeReview?.status === 'failed'
          ? 'Failed'
          : activeReview?.status === 'cancelled'
            ? 'Cancelled'
            : preflight?.cloud_configured
              ? 'AI Ready'
              : 'Basic Mode';

  const statusPillVariant = isRunning
    ? 'numeric'
    : activeReview?.status === 'completed'
      ? 'success'
      : activeReview?.status === 'failed'
        ? 'error'
        : activeReview?.status === 'partial' || activeReview?.status === 'cancelled'
          ? 'warning'
          : 'status';

  const lastAnalyzedAt = activeReview?.finished_at || activeReview?.created_at;
  const displayTitle = documentMeta?.title || documentTitle || 'Current Document';

  return (
    <div className="flex flex-col gap-3" aria-live="polite">
      {/* A. AI Header */}
      <section className="rounded-lg border border-light-outline-variant bg-light-surface-container-lowest dark:bg-[#171c26] p-3 flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <div className="w-7 h-7 rounded-md bg-[#F5F2FF] dark:bg-indigo-950/60 border border-light-primary/30 flex items-center justify-center shrink-0">
              <BrainCircuit className="w-4 h-4 text-light-primary" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="font-title text-title-sm text-light-on-surface">
                  AI Document Review
                </h2>
                <Badge variant={statusPillVariant} className="text-[10px] px-2 py-0.5">
                  {statusPillLabel}
                </Badge>
              </div>
              <p className="text-[11px] font-body text-light-on-surface-variant leading-snug">
                Analyze your document and discover ways to improve its quality.
              </p>
            </div>
          </div>
          {activeReview && !isRunning && (
            <Button
              size="sm"
              variant="secondary"
              disabled={disabledState.disabled}
              onClick={() =>
                triggerStart(preflight?.cloud_configured ? 'cloud_with_consent' : 'none')
              }
              className="shrink-0 text-[11px]"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              <span>Re-analyze</span>
            </Button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-light-on-surface-variant pt-1 border-t border-light-outline-variant/60 flex-wrap">
          <span className="truncate font-medium text-light-on-surface" title={displayTitle}>
            {displayTitle}
          </span>
          {lastAnalyzedAt && (
            <span className="tabular-nums shrink-0">
              Last run:{' '}
              {new Date(lastAnalyzedAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          )}
        </div>

        {reviewsList.length > 1 && (
          <select
            aria-label="Past AI reviews"
            value={activeReview?.id || ''}
            onChange={(e) => onSelectReviewId(e.target.value)}
            className="w-full rounded-md border border-light-outline-variant bg-light-surface px-2 py-1 text-[11px] font-label text-light-on-surface"
          >
            {reviewsList.map((rv) => (
              <option key={rv.id} value={rv.id}>
                v{rv.version_number} · {rv.provider_used === 'no_ai' ? 'Basic checks' : 'Cloud AI'} ({rv.status})
              </option>
            ))}
          </select>
        )}
      </section>

      {/* D. Live 8-Stage Processing Screen (prioritized right beneath AI Header while running) */}
      {isRunning && activeReview && (
        <AIProcessingStagesCard
          review={activeReview}
          documentTitle={displayTitle}
          hasNetworkError={hasNetworkError}
          onCancel={onCancelReview}
        />
      )}

      {/* E2. Cancelled State */}
      {activeReview?.status === 'cancelled' && (
        <StatusBanner
          tone="warning"
          message="AI analysis was cancelled. No document changes were applied."
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                triggerStart(preflight?.cloud_configured ? 'cloud_with_consent' : 'none')
              }
            >
              Run Again
            </Button>
          }
        />
      )}

      {/* E3. Failure Banner with Retry + Fallback Action */}
      {activeReview?.status === 'failed' && (() => {
        const isTransientBusy =
          activeReview.error_code === 'provider_rate_limited' ||
          activeReview.error_code === 'rate_limited' ||
          activeReview.error_code === 'quota_reached';
        const bannerTitle =
          activeReview.error_code === 'provider_rate_limited' ||
          activeReview.error_code === 'rate_limited'
            ? 'Free AI providers are temporarily busy. Your document is safe and unchanged.'
            : activeReview.error_code === 'quota_reached'
              ? "Today's free AI request quota was reached. Your document is safe and unchanged."
              : "AI analysis couldn't be completed. Your document is safe and unchanged.";
        return (
          <div className="rounded-lg border border-light-error/40 bg-light-error-container/50 p-3 flex flex-col gap-2">
            <div className="flex items-start gap-2 text-light-on-error-container">
              <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-[12px] font-body">
                <strong className="block font-label">{bannerTitle}</strong>
                {activeReview.error_message && (
                  <span className="text-[11px] opacity-90 block">{activeReview.error_message}</span>
                )}
                {isTransientBusy && (
                  <span className="text-[10px] opacity-80 block mt-0.5">
                    You can retry in a moment or run Basic checks (no AI) without leaving the editor.
                  </span>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {onRetryReview && (
                <Button size="sm" variant="primary" onClick={() => onRetryReview(activeReview.id)}>
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retry Analysis</span>
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => triggerStart('none')}>
                Run Basic checks (no AI)
              </Button>
            </div>
          </div>
        );
      })()}

      {/* Partial Warning & Retry */}
      {activeReview?.status === 'partial' && (
        <StatusBanner
          tone="warning"
          message={`Partial results shown: ${activeReview.failed_chunks_json.length} section(s) failed during analysis.`}
          action={
            <Button size="sm" variant="secondary" onClick={() => onRetryFailedChunks(activeReview.id)}>
              Retry failed sections
            </Button>
          }
        />
      )}

      {isLoadingReview && (
        <div className="flex flex-col gap-2" aria-label="Loading review results">
          <div className="h-20 rounded-md border border-light-outline-variant bg-light-surface animate-pulse" />
          <div className="h-28 rounded-md border border-light-outline-variant bg-light-surface animate-pulse" />
        </div>
      )}

      {/* F. AI Results Dashboard */}
      {hasCompletedResults && activeReview && (
        <>
          {activeReview.provider_used === 'openrouter' &&
            preflight?.active_model &&
            activeReview.model_id &&
            activeReview.model_id !== preflight.active_model && (
              <StatusBanner
                tone="info"
                message={`Completed with verified free fallback model ${activeReview.model_id} because ${preflight.active_model} was temporarily busy.`}
              />
            )}
          <AIResultsDashboard
            review={activeReview}
            suggestions={computedSuggestions}
            canAnalyzeSelectedText={Boolean(selectedBlockId)}
            onReanalyze={() =>
              triggerStart(preflight?.cloud_configured ? 'cloud_with_consent' : 'none')
            }
            onAnalyzeSelectedText={
              selectedBlockId
                ? () =>
                    triggerStart(preflight?.cloud_configured ? 'cloud_with_consent' : 'none', {
                      scopedToSelectedBlock: true,
                    })
                : undefined
            }
            onExportReport={onExportReport}
            onClearReview={onClearReview}
          />
        </>
      )}

      {/* B. Document Overview (Real metadata only, never fabricated scores) */}
      {documentMeta && !isRunning && (
        <section className="rounded-lg border border-light-outline-variant bg-light-surface p-2.5 flex flex-col gap-2">
          <button
            type="button"
            aria-expanded={overviewExpanded}
            onClick={() => setOverviewExpanded((v) => !v)}
            className="flex items-center justify-between gap-2 w-full text-left"
          >
            <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-light-on-surface">
              <FileSearch className="w-3.5 h-3.5 text-light-primary" aria-hidden="true" />
              <span>Document Overview</span>
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-light-on-surface-variant transition-transform ${
                overviewExpanded ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>
          {overviewExpanded && (
            <div className="grid grid-cols-2 gap-1.5 text-[11px] text-light-on-surface-variant">
              <div className="rounded border border-light-outline-variant/70 bg-light-surface-container-lowest px-2 py-1">
                <span className="block text-[10px]">Type</span>
                <strong className="text-light-on-surface">{documentMeta.docTypeLabel}</strong>
              </div>
              <div className="rounded border border-light-outline-variant/70 bg-light-surface-container-lowest px-2 py-1 tabular-nums">
                <span className="block text-[10px]">Total Words</span>
                <strong className="text-light-on-surface">
                  {documentMeta.wordCount.toLocaleString()}
                </strong>
              </div>
              <div className="rounded border border-light-outline-variant/70 bg-light-surface-container-lowest px-2 py-1 tabular-nums">
                <span className="block text-[10px]">Structure</span>
                <strong className="text-light-on-surface">
                  {documentMeta.headingsCount} headings · {documentMeta.paragraphsCount} paras ·{' '}
                  {documentMeta.listsCount} lists
                </strong>
              </div>
              <div className="rounded border border-light-outline-variant/70 bg-light-surface-container-lowest px-2 py-1">
                <span className="block text-[10px]">Save State</span>
                <strong className="text-light-on-surface">{documentMeta.lastSavedText}</strong>
              </div>
            </div>
          )}
        </section>
      )}

      {/* E1. Empty Document & Disabled Cloud AI Notices */}
      {isDocEmpty && (
        <StatusBanner
          tone="warning"
          message="Add document content before starting AI analysis."
        />
      )}

      {preflight && !preflight.cloud_configured && (
        <StatusBanner
          tone="info"
          message="AI review is currently unavailable. Check AI provider settings. Basic rule checks are still ready below."
        />
      )}

      {/* C. AI Analysis Options */}
      {!isRunning && (
        <section className="rounded-lg border border-light-outline-variant bg-light-surface p-2.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              aria-expanded={optionsExpanded}
              onClick={() => setOptionsExpanded((v) => !v)}
              className="flex items-center gap-1.5 font-label text-label-sm text-light-on-surface text-left"
            >
              <Lightbulb className="w-3.5 h-3.5 text-light-primary" aria-hidden="true" />
              <span>AI Analysis Options ({focus.length}/{AI_FOCUS_OPTIONS.length})</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-light-on-surface-variant transition-transform ${
                  optionsExpanded ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>
            {optionsExpanded && (
              <div className="flex items-center gap-2 text-[11px] font-label">
                <button
                  type="button"
                  onClick={() => setFocus([...DEFAULT_FOCUS_KEYS])}
                  className="text-light-primary hover:underline"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() => setFocus([])}
                  className="text-light-on-surface-variant hover:underline"
                >
                  Clear Selection
                </button>
              </div>
            )}
          </div>

          {optionsExpanded && (
            <>
              <label className="flex flex-col gap-1 font-label text-label-sm text-light-on-surface-variant">
                Document type
                <select
                  aria-label="Review document type"
                  value={docType}
                  onChange={(e) => setDocType(e.target.value as AIReviewDocumentType)}
                  className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 text-body-sm text-light-on-surface"
                >
                  {DOC_TYPES.map((dt) => (
                    <option key={dt.value} value={dt.value}>
                      {dt.label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="flex flex-col gap-1.5">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Review focus
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {AI_FOCUS_OPTIONS.map((opt) => {
                    const checked = focus.includes(opt.key);
                    return (
                      <label
                        key={opt.key}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-label cursor-pointer transition-colors ${
                          checked
                            ? 'border-light-primary/50 bg-[#F5F2FF]/80 dark:bg-indigo-950/40 text-light-on-surface'
                            : 'border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setFocus((prev) =>
                              checked ? prev.filter((k) => k !== opt.key) : [...prev, opt.key],
                            )
                          }
                        />
                        <span className="truncate">{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowAdvancedOpts((v) => !v)}
                className="text-left text-[11px] font-label text-light-primary hover:underline w-fit"
              >
                {showAdvancedOpts
                  ? 'Hide strictness, tone & protected terms'
                  : 'Strictness, tone & protected terms'}
              </button>

              {showAdvancedOpts && (
                <div className="flex flex-col gap-2 pt-2 border-t border-light-outline-variant/60">
                  <label className="flex flex-col gap-1 text-[11px] font-label text-light-on-surface-variant">
                    Strictness
                    <select
                      aria-label="Review strictness"
                      value={strictness}
                      onChange={(e) =>
                        setStrictness(e.target.value as 'light' | 'standard' | 'thorough')
                      }
                      className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 text-[12px] text-light-on-surface"
                    >
                      <option value="light">Light touch (clear errors only)</option>
                      <option value="standard">Standard</option>
                      <option value="thorough">Thorough</option>
                    </select>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[12px] font-body text-light-on-surface cursor-pointer">
                    <input
                      type="checkbox"
                      checked={keepTone}
                      onChange={(e) => setKeepTone(e.target.checked)}
                    />
                    <span>Keep my existing tone and voice</span>
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] font-label text-light-on-surface-variant">
                    Protected terms (comma-separated, never altered)
                    <input
                      type="text"
                      aria-label="Protected terms"
                      placeholder="e.g. Docrift, IEC 61724, Dr. Rao"
                      value={protectedTermsInput}
                      onChange={(e) => setProtectedTermsInput(e.target.value)}
                      className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 text-[12px] text-light-on-surface"
                    />
                  </label>
                </div>
              )}
            </>
          )}

          {preflight && (
            <div className="text-[11px] text-light-on-surface-variant font-body border-t border-light-outline-variant/60 pt-2">
              <span>
                {preflight.sections_count} {preflight.sections_count === 1 ? 'section' : 'sections'} ·{' '}
                {preflight.cloud_configured
                  ? `~${preflight.estimated_requests} AI req (${preflight.remaining_daily_requests} left today)`
                  : 'Rule-based checks ready'}
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <EnhanceWithAIButton
              variant="primary"
              size="sm"
              disabled={disabledState.disabled}
              disabledReason={disabledState.reason}
              onClick={() =>
                triggerStart(preflight?.cloud_configured ? 'cloud_with_consent' : 'none')
              }
            />
            {selectedBlockId && (
              <Button
                variant="secondary"
                size="sm"
                disabled={isStartingReview}
                title={selectedBlockLabel || 'Analyze selected paragraph or section'}
                onClick={() =>
                  triggerStart(preflight?.cloud_configured ? 'cloud_with_consent' : 'none', {
                    scopedToSelectedBlock: true,
                  })
                }
              >
                <WandSparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Analyze Selected Text</span>
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              disabled={
                isStartingReview || (preflight ? preflight.reviewable_blocks === 0 : false)
              }
              onClick={() => triggerStart('none')}
            >
              Basic checks (no AI)
            </Button>
            {preflight?.exceeds_remaining && preflight.remaining_daily_requests > 0 && (
              <Button
                variant="tertiary"
                size="sm"
                onClick={() =>
                  triggerStart('cloud_with_consent', {
                    maxChunks: preflight.remaining_daily_requests,
                  })
                }
              >
                Review first {preflight.remaining_daily_requests} sections
              </Button>
            )}
          </div>
        </section>
      )}

      {/* G. Filters, Sorting & Bulk Apply */}
      {regularSuggestions.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-[11px] font-label text-light-on-surface-variant px-0.5">
            <span>
              {filteredAndSortedRegular.length}{' '}
              {filteredAndSortedRegular.length === 1 ? 'suggestion' : 'suggestions'} found ·{' '}
              {groupedByPriority.high.length} high priority
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <select
              aria-label="Filter by issue type"
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 text-[11px]"
            >
              <option value="all">All categories</option>
              <option value="grammar">Grammar</option>
              <option value="clarity">Clarity</option>
              <option value="content">Content quality</option>
              <option value="structure">Structure</option>
              <option value="consistency">Consistency</option>
            </select>
            <select
              aria-label="Filter by priority"
              value={filterPriority}
              onChange={(e) => setFilterPriority(e.target.value)}
              className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 text-[11px]"
            >
              <option value="all">All priorities</option>
              <option value="high">High priority</option>
              <option value="medium">Medium priority</option>
              <option value="low">Low priority</option>
            </select>
            <select
              aria-label="Filter by status"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 text-[11px]"
            >
              <option value="all">All statuses</option>
              <option value="pending">Pending</option>
              <option value="applied">Applied</option>
              <option value="ignored">Ignored</option>
              <option value="stale">Stale</option>
              <option value="needs_input">Needs input</option>
            </select>
            <select
              aria-label="Sort suggestions"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'priority' | 'order' | 'type')}
              className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 text-[11px]"
            >
              <option value="priority">Sort: Priority</option>
              <option value="order">Sort: Document order</option>
              <option value="type">Sort: Category</option>
            </select>
            {sectionList.length > 1 && (
              <select
                aria-label="Filter by section"
                value={filterSection}
                onChange={(e) => setFilterSection(e.target.value)}
                className="col-span-2 rounded-md border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 text-[11px]"
              >
                <option value="all">All sections</option>
                {sectionList.map((sec) => (
                  <option key={sec} value={sec}>
                    {sec}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-light-surface-container-low p-2 rounded-md border border-light-outline-variant">
            <Button
              size="sm"
              variant="tertiary"
              disabled={eligibleForApplyAll.length === 0}
              onClick={() =>
                setSelectedIds((prev) =>
                  prev.length === eligibleForApplyAll.length
                    ? []
                    : eligibleForApplyAll.map((s) => s.id),
                )
              }
              className="text-[11px]"
            >
              {selectedIds.length === eligibleForApplyAll.length && eligibleForApplyAll.length > 0
                ? 'Clear selection'
                : 'Select eligible'}
            </Button>
            {selectedIds.length > 0 && (
              <Button
                size="sm"
                variant="primary"
                onClick={() =>
                  setConfirmBulkSugs(
                    regularSuggestions.filter(
                      (s) => selectedIds.includes(s.id) && s.status === 'pending',
                    ),
                  )
                }
              >
                Apply selected ({selectedIds.length})
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              disabled={eligibleForApplyAll.length === 0}
              onClick={() => setConfirmBulkSugs(eligibleForApplyAll)}
              className="ml-auto"
            >
              Apply all ({eligibleForApplyAll.length})
            </Button>
          </div>
        </div>
      )}

      {/* No issues found */}
      {hasCompletedResults && computedSuggestions.length === 0 && (
        <div className="font-body text-body-sm text-light-on-surface-variant p-4 rounded-lg border border-light-outline-variant bg-light-surface text-center flex flex-col items-center gap-1.5">
          <Sparkles className="w-5 h-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <p className="font-label text-light-on-surface">
            Your document looks good. No major improvements were identified.
          </p>
        </div>
      )}

      {/* Grouped Suggestion Cards */}
      {(['high', 'medium', 'low'] as const).map((prio) => {
        const list = groupedByPriority[prio];
        if (list.length === 0) return null;
        return (
          <section key={prio} className="flex flex-col gap-2">
            <h3 className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant px-0.5">
              {prio} priority ({list.length})
            </h3>
            {list.map((sug) => {
              const isStale = sug.status === 'stale';
              const isApplied = sug.status === 'applied';
              const isIgnored = sug.status === 'ignored';
              const isEditing = editingId === sug.id;
              const isCollapsed = Boolean(collapsedCards[sug.id]);
              const showInlineDiff = Boolean(expandedDiffIds[sug.id]);
              const currentDraft =
                editedDrafts[sug.id] ??
                (sug.edited_by_user && sug.edited_text ? sug.edited_text : sug.suggested_text);
              const diffTokens = showInlineDiff
                ? computeWordDiff(sug.original_text, currentDraft || '')
                : [];

              return (
                <article
                  key={sug.id}
                  className={`rounded-lg border p-3 flex flex-col gap-2 bg-light-surface-container-lowest dark:bg-[#171c26] transition-colors ${
                    isStale
                      ? 'border-warning/50 opacity-85'
                      : isIgnored
                        ? 'border-light-outline-variant opacity-60'
                        : 'border-light-outline-variant'
                  }`}
                >
                  <header className="flex items-start justify-between gap-2">
                    <label className="inline-flex items-start gap-1.5 cursor-pointer min-w-0">
                      <input
                        type="checkbox"
                        disabled={
                          sug.status !== 'pending' ||
                          sug.has_conflict ||
                          sug.requires_user_information
                        }
                        checked={selectedIds.includes(sug.id)}
                        onChange={() =>
                          setSelectedIds((prev) =>
                            prev.includes(sug.id)
                              ? prev.filter((x) => x !== sug.id)
                              : [...prev, sug.id],
                          )
                        }
                        className="mt-1 shrink-0"
                      />
                      <span className="font-title text-title-sm text-light-on-surface capitalize">
                        {sug.issue_type.replace('_', ' ')}
                      </span>
                    </label>
                    <div className="flex items-center gap-1 flex-wrap justify-end shrink-0">
                      {sug.edited_by_user && <Badge variant="status">Edited</Badge>}
                      <Badge
                        variant={
                          isApplied
                            ? 'success'
                            : isStale || sug.requires_user_information
                              ? 'warning'
                              : sug.priority === 'high'
                                ? 'error'
                                : 'status'
                        }
                      >
                        {isApplied || isStale || sug.requires_user_information
                          ? sug.status.replace('_', ' ')
                          : sug.priority}
                      </Badge>
                      <button
                        type="button"
                        aria-label={isCollapsed ? 'Expand suggestion' : 'Collapse suggestion'}
                        onClick={() =>
                          setCollapsedCards((prev) => ({ ...prev, [sug.id]: !isCollapsed }))
                        }
                        className="p-0.5 rounded hover:bg-light-surface-container-low text-light-on-surface-variant"
                      >
                        <ChevronDown
                          className={`w-4 h-4 transition-transform ${
                            isCollapsed ? '' : 'rotate-180'
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                    </div>
                  </header>

                  {/* Location Jump Link */}
                  <button
                    type="button"
                    onClick={() => onJumpToSuggestion(sug)}
                    className="inline-flex items-center gap-1 text-[11px] font-label text-light-primary hover:underline w-fit text-left"
                  >
                    <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>
                      {sug.page_number != null ? `Page ${sug.page_number} · ` : ''}
                      {sug.section_title || 'Document'} · Block #{sug.block_position + 1}
                    </span>
                  </button>

                  {!isCollapsed && (
                    <>
                      {sug.extraction_warning && (
                        <div className="rounded bg-warning-container/60 text-on-warning-container px-2 py-1 text-[11px] flex items-center justify-between gap-2">
                          <span>
                            <AlertTriangle className="w-3 h-3 inline mr-1" aria-hidden="true" />
                            {sug.extraction_warning}
                          </span>
                          {onOpenImportNotes && (
                            <button
                              type="button"
                              onClick={onOpenImportNotes}
                              className="underline font-label shrink-0"
                            >
                              Review
                            </button>
                          )}
                        </div>
                      )}

                      {isStale && (
                        <p className="text-[11px] font-body text-warning">
                          This text changed after the analysis. Regenerate or review this suggestion.
                        </p>
                      )}

                      {/* Original Text */}
                      <div className="text-[12px] bg-light-surface border border-light-outline-variant rounded-md p-2">
                        <span className="block text-[10px] font-label uppercase text-light-on-surface-variant mb-0.5">
                          Original Text
                        </span>
                        <p className="font-body text-light-on-surface whitespace-pre-wrap break-words">
                          {sug.original_text}
                        </p>
                      </div>

                      {/* Recommended Version */}
                      {isEditing ? (
                        <div className="flex flex-col gap-1.5">
                          <textarea
                            aria-label="Edit suggested replacement"
                            rows={3}
                            value={currentDraft}
                            onChange={(e) =>
                              setEditedDrafts((prev) => ({ ...prev, [sug.id]: e.target.value }))
                            }
                            className="w-full rounded-md border border-light-primary bg-light-surface-container-lowest p-2 text-[12px] font-body"
                          />
                          <div className="flex gap-1.5">
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={isStale}
                              onClick={() => {
                                onApplySuggestion(sug, currentDraft, true);
                                setEditingId(null);
                              }}
                            >
                              Apply edited text
                            </Button>
                            <Button size="sm" variant="tertiary" onClick={() => setEditingId(null)}>
                              Cancel edit
                            </Button>
                          </div>
                        </div>
                      ) : (
                        currentDraft && (
                          <div className="text-[12px] bg-light-surface-container-low border border-light-primary/30 rounded-md p-2">
                            <span className="inline-flex items-center gap-1 text-[10px] font-label uppercase text-light-primary mb-0.5">
                              <ArrowRight className="w-3 h-3" aria-hidden="true" />
                              Recommended Version
                            </span>
                            <p className="font-body text-light-on-surface whitespace-pre-wrap break-words">
                              {currentDraft}
                            </p>
                          </div>
                        )
                      )}

                      <p className="text-[12px] font-body text-light-on-surface">
                        {sug.explanation}
                      </p>

                      {sug.why_better && (
                        <p className="text-[11px] font-body text-light-on-surface-variant">
                          <strong className="text-light-on-surface">Why Improve It?</strong>{' '}
                          {sug.why_better}
                        </p>
                      )}

                      {/* Inline Expandable Word-Level Diff View */}
                      {currentDraft && sug.original_text && (
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedDiffIds((prev) => ({
                                ...prev,
                                [sug.id]: !showInlineDiff,
                              }))
                            }
                            className="text-[11px] font-label text-light-primary hover:underline"
                          >
                            {showInlineDiff ? 'Hide word changes' : 'Show before & after diff'}
                          </button>
                          {showInlineDiff && (
                            <div className="mt-1.5 rounded-md border border-light-outline-variant bg-light-surface p-2 text-[12px] leading-relaxed whitespace-pre-wrap break-words">
                              {diffTokens.map((tok, i) => {
                                if (tok.kind === 'remove') {
                                  return (
                                    <del
                                      key={i}
                                      className="bg-light-error-container text-light-error line-through decoration-2 px-0.5 rounded-sm"
                                    >
                                      {tok.text}
                                    </del>
                                  );
                                }
                                if (tok.kind === 'add') {
                                  return (
                                    <ins
                                      key={i}
                                      className="bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 underline decoration-2 px-0.5 rounded-sm font-medium"
                                    >
                                      {tok.text}
                                    </ins>
                                  );
                                }
                                return <span key={i}>{tok.text}</span>;
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Card Actions */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-light-outline-variant/60">
                        {!isApplied && !isIgnored && (
                          <>
                            {sug.change_type !== 'flag_only' && !sug.requires_user_information && (
                              <Button
                                size="sm"
                                variant="primary"
                                title="Apply Suggestion"
                                disabled={
                                  isStale || (!currentDraft && sug.change_type !== 'delete')
                                }
                                onClick={() =>
                                  onApplySuggestion(
                                    sug,
                                    currentDraft,
                                    Boolean(editedDrafts[sug.id] || sug.edited_by_user),
                                  )
                                }
                              >
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Apply</span>
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setEditingId(isEditing ? null : sug.id)}
                            >
                              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Edit</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => onCompareSuggestion(sug)}
                            >
                              <GitCompare className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Compare</span>
                            </Button>
                          </>
                        )}

                        {isApplied && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => onRevertSuggestion(sug)}
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Revert</span>
                          </Button>
                        )}

                        {!isIgnored ? (
                          <Button
                            size="sm"
                            variant="tertiary"
                            onClick={() => onIgnoreSuggestion(sug, false)}
                          >
                            Ignore
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="tertiary"
                            onClick={() => onIgnoreSuggestion(sug, true)}
                          >
                            Restore
                          </Button>
                        )}

                        {!isApplied && (
                          <div className="inline-flex items-center gap-1 ml-auto">
                            <select
                              aria-label={`Regenerate direction for ${sug.id}`}
                              value={regenDirections[sug.id] || ''}
                              onChange={(e) =>
                                setRegenDirections((prev) => ({
                                  ...prev,
                                  [sug.id]: e.target.value,
                                }))
                              }
                              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-1.5 py-0.5 text-[10px]"
                            >
                              <option value="">Retry</option>
                              <option value="shorter">Shorter</option>
                              <option value="simpler">Simpler</option>
                              <option value="more_formal">More formal</option>
                              <option value="keep_wording">Keep wording</option>
                            </select>
                            <Button
                              size="sm"
                              variant="tertiary"
                              title="Regenerate suggestion (uses 1 AI request)"
                              onClick={() =>
                                onRegenerateSuggestion(sug, regenDirections[sug.id])
                              }
                            >
                              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </article>
              );
            })}
          </section>
        );
      })}

      {/* Missing Content Opportunities */}
      {missingContentSuggestions.length > 0 && (
        <section className="flex flex-col gap-2 pt-2 border-t border-light-outline-variant">
          <h3 className="font-title text-title-sm text-light-on-surface flex items-center gap-1.5">
            <Eye className="w-4 h-4 text-light-primary" aria-hidden="true" />
            <span>Content Improvement Opportunities ({missingContentSuggestions.length})</span>
          </h3>
          {missingContentSuggestions.map((sug) => {
            const posChoice = insertPosBySug[sug.id] || 'after';
            const appliedOrIgnored = sug.status === 'applied' || sug.status === 'ignored';
            return (
              <article
                key={sug.id}
                className="rounded-lg border border-light-outline-variant bg-light-surface p-3 flex flex-col gap-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-title text-title-sm text-light-on-surface">
                    {sug.section_title || 'Missing section idea'}
                  </span>
                  <Badge variant="warning">{sug.status.replace('_', ' ')}</Badge>
                </div>
                <p className="text-[12px] font-body text-light-on-surface">{sug.explanation}</p>
                {sug.evidence_checked && (
                  <p className="text-[11px] font-body text-light-on-surface-variant">
                    <strong>Inspected:</strong> {sug.evidence_checked}
                  </p>
                )}
                {sug.suggested_outline_json?.length > 0 && (
                  <ul className="list-disc pl-4 text-[11px] text-light-on-surface space-y-0.5">
                    {sug.suggested_outline_json.map((pt, i) => (
                      <li key={i}>{pt}</li>
                    ))}
                  </ul>
                )}
                {sug.suggested_text && (
                  <p className="text-[12px] bg-light-surface-container-lowest border border-dashed border-warning/50 rounded p-2 whitespace-pre-wrap">
                    {sug.suggested_text}
                  </p>
                )}
                {!appliedOrIgnored && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <select
                      aria-label="Insert position"
                      value={posChoice}
                      onChange={(e) =>
                        setInsertPosBySug((prev) => ({
                          ...prev,
                          [sug.id]: e.target.value as 'before' | 'after' | 'end',
                        }))
                      }
                      className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 text-[11px]"
                    >
                      <option value="after">After section</option>
                      <option value="before">Before section</option>
                      <option value="end">End of document</option>
                    </select>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => onAddMissingSection(sug, posChoice)}
                    >
                      <PlusCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Add to document</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="tertiary"
                      onClick={() => onIgnoreSuggestion(sug, false)}
                    >
                      Ignore
                    </Button>
                  </div>
                )}
              </article>
            );
          })}
        </section>
      )}

      {/* Confirmation Dialog for Apply Selected / Apply All */}
      <Dialog.Root
        open={Boolean(confirmBulkSugs)}
        onOpenChange={(o) => !o && setConfirmBulkSugs(null)}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/40 z-40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[92vw] max-w-[440px] z-50 bg-light-surface-container-lowest dark:bg-[#171c26] border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md shadow-xl">
            <div className="flex items-start justify-between">
              <Dialog.Title className="font-headline text-headline-sm text-light-on-surface">
                Confirm Bulk Apply
              </Dialog.Title>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close bulk confirm"
                  className="p-1 rounded hover:bg-light-surface-container-low"
                >
                  <X className="w-4 h-4" />
                </button>
              </Dialog.Close>
            </div>
            {confirmBulkSugs && (
              <div className="text-body-sm text-light-on-surface flex flex-col gap-2">
                <p>
                  Apply <strong>{confirmBulkSugs.length}</strong> suggestion(s) across{' '}
                  <strong>{new Set(confirmBulkSugs.map((s) => s.section_title)).size}</strong>{' '}
                  section(s) in one undoable revision.
                </p>
                {bulkOverlapCount > 0 && (
                  <p className="text-[12px] rounded bg-warning-container/70 text-on-warning-container px-2.5 py-1.5">
                    {bulkOverlapCount} overlapping edit(s) detected on the same paragraph; only
                    non-conflicting replacements will be committed safely.
                  </p>
                )}
                {regularSuggestions.length > confirmBulkSugs.length && (
                  <p className="text-[12px] text-light-on-surface-variant">
                    {regularSuggestions.length - confirmBulkSugs.length} stale, conflicting,
                    ignored, already applied, or user-input item(s) will be skipped.
                  </p>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <Button size="sm" variant="tertiary" onClick={() => setConfirmBulkSugs(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  if (confirmBulkSugs) onApplyBulk(confirmBulkSugs);
                  setConfirmBulkSugs(null);
                  setSelectedIds([]);
                }}
              >
                Apply Changes
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
