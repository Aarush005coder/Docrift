import { Loader2, Sparkles } from 'lucide-react';
import { Button } from '../common/StitchPrimitives';

export type AIButtonVisualState =
  | 'idle'
  | 'saving'
  | 'analyzing'
  | 'review_ready'
  | 'review_again'
  | 'try_again'
  | 'unavailable';

export interface EnhanceWithAIDisabledState {
  disabled: boolean;
  reason?: string;
}

export function resolveEnhanceWithAIDisabledReason(params: {
  isAuthenticated?: boolean;
  aiConfigured?: boolean;
  isDocumentEmpty?: boolean;
  extractionFailed?: boolean;
  isReviewRunning?: boolean;
  isEnhanceMyDocRunning?: boolean;
  dailyLimitReached?: boolean;
}): EnhanceWithAIDisabledState {
  if (params.isAuthenticated === false) {
    return { disabled: true, reason: 'Sign in to run an AI content review.' };
  }
  if (params.isDocumentEmpty) {
    return { disabled: true, reason: 'Add or upload document text first.' };
  }
  if (params.extractionFailed) {
    return { disabled: true, reason: 'Document extraction failed; upload a readable file first.' };
  }
  if (params.isReviewRunning) {
    return { disabled: true, reason: 'An AI content review is already running.' };
  }
  if (params.isEnhanceMyDocRunning) {
    return { disabled: true, reason: 'Disabled while Enhance My Doc formatting is running.' };
  }
  if (params.dailyLimitReached && params.aiConfigured !== false) {
    return { disabled: true, reason: "Today's free AI limit reached (basic checks still work in the panel)." };
  }
  return { disabled: false };
}

export function EnhanceWithAIButton({
  onClick,
  disabled = false,
  disabledReason,
  variant = 'secondary',
  size = 'sm',
  aiState = 'idle',
  reviewCount,
  showSupportingText = false,
  compact = false,
  stableWidth = false,
  className = '',
  ariaLabel,
}: {
  onClick: () => void;
  disabled?: boolean;
  disabledReason?: string;
  variant?: 'primary' | 'secondary' | 'tertiary';
  size?: 'sm' | 'md' | 'lg';
  aiState?: AIButtonVisualState;
  reviewCount?: number;
  showSupportingText?: boolean;
  compact?: boolean;
  stableWidth?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  const isBusy = aiState === 'saving' || aiState === 'analyzing';
  const effectiveDisabled = disabled || isBusy;

  const stateLabel =
    aiState === 'saving'
      ? 'Saving…'
      : aiState === 'analyzing'
        ? 'Analyzing…'
        : aiState === 'review_ready'
          ? 'Review ready'
          : aiState === 'review_again'
            ? 'Review again'
            : aiState === 'try_again'
              ? 'Try again'
              : 'Enhance with AI';

  const iconColorCls =
    variant === 'primary'
      ? 'text-light-on-primary'
      : 'text-light-primary dark:text-[#818cf8]';

  const secondaryTintCls =
    variant === 'secondary'
      ? 'bg-[#F5F2FF]/80 border-light-primary/35 text-light-on-surface hover:bg-[#ECE7FF] dark:bg-indigo-950/40 dark:border-indigo-400/35 dark:text-[#f5f7fa] dark:hover:bg-indigo-950/70'
      : '';

  const widthStabilityCls = stableWidth
    ? 'xl:min-w-[164px] justify-center'
    : '';

  const tooltip =
    effectiveDisabled && disabledReason
      ? disabledReason
      : aiState === 'review_ready'
        ? 'View completed AI suggestions'
        : 'Analyze your content and get improvement suggestions.';

  const computedAriaLabel =
    ariaLabel ||
    (aiState === 'review_ready' && typeof reviewCount === 'number'
      ? `Enhance with AI — ${stateLabel} (${reviewCount})`
      : stateLabel === 'Enhance with AI'
        ? 'Enhance with AI'
        : `Enhance with AI — ${stateLabel}`);

  const buttonEl = (
    <Button
      variant={variant}
      size={size}
      disabled={effectiveDisabled}
      aria-label={computedAriaLabel}
      title={tooltip}
      onClick={onClick}
      className={`whitespace-nowrap ${compact ? 'h-9 min-h-[36px] px-2.5 sm:px-3' : 'min-h-[44px] sm:min-h-[36px]'} ${secondaryTintCls} ${widthStabilityCls} ${className}`}
    >
      {isBusy ? (
        <Loader2
          className={`w-4 h-4 shrink-0 animate-spin ${iconColorCls}`}
          aria-hidden="true"
        />
      ) : (
        <Sparkles className={`w-4 h-4 shrink-0 ${iconColorCls}`} aria-hidden="true" />
      )}
      <span className={compact ? 'hidden xl:inline' : ''}>{stateLabel}</span>
      {aiState === 'review_ready' && typeof reviewCount === 'number' && reviewCount > 0 && (
        <span
          className={`inline-flex items-center justify-center rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums leading-4 ${
            variant === 'primary'
              ? 'bg-white/20 text-white'
              : 'bg-light-primary text-light-on-primary'
          }`}
        >
          {reviewCount}
        </span>
      )}
    </Button>
  );

  if (compact) {
    return (
      <>
        {buttonEl}
        <span className="sr-only" aria-live="polite">
          {isBusy || aiState !== 'idle' ? stateLabel : ''}
        </span>
      </>
    );
  }

  return (
    <div className={`inline-flex flex-col gap-1 ${className}`}>
      {buttonEl}
      <span className="sr-only" aria-live="polite">
        {isBusy ? stateLabel : ''}
      </span>
      {showSupportingText && !disabledReason && (
        <span className="font-body text-[12px] text-light-on-surface-variant">
          Analyze your content and get intelligent improvement suggestions.
        </span>
      )}
      {effectiveDisabled && disabledReason && (
        <span className="font-body text-[11px] text-light-on-surface-variant" role="status">
          {disabledReason}
        </span>
      )}
    </div>
  );
}
