import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, ApiError } from '../../services/apiClient';
import { useAIReviewStore } from '../../store/aiReviewStore';
import type {
  AIReview,
  AIReviewDocumentType,
  AIReviewPreflight,
  AISuggestion,
} from '../../types/docupolish';
import type { AIReviewStartOptions } from '../../components/ai/AIReviewPanel';
import type { AIButtonVisualState } from '../../components/ai/EnhanceWithAIButton';
import { useOptionalAuth } from '../auth/AuthProvider';

const PREFS_STORAGE_KEY = 'docrift_ai_review_prefs_v1';

export function readDefaultAIReviewOptions(
  docTypeDefault: AIReviewDocumentType = 'auto',
  cloudConfigured = true,
): AIReviewStartOptions {
  let focus: string[] = [
    'grammar',
    'clarity',
    'professional_writing',
    'content',
    'missing_info',
    'repetition',
    'structure',
    'consistency',
    'overall_review',
  ];
  let document_type: AIReviewDocumentType = docTypeDefault;
  let strictness: 'light' | 'standard' | 'thorough' = 'standard';
  let keep_tone = false;

  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<{
        focus: string[];
        docType: AIReviewDocumentType;
        strictness: 'light' | 'standard' | 'thorough';
        keepTone: boolean;
      }>;
      if (Array.isArray(parsed.focus) && parsed.focus.length > 0) focus = parsed.focus;
      if (parsed.docType) document_type = parsed.docType;
      if (parsed.strictness) strictness = parsed.strictness;
      if (typeof parsed.keepTone === 'boolean') keep_tone = parsed.keepTone;
    }
  } catch {
    // ignore storage errors
  }

  return {
    document_type,
    focus,
    strictness,
    keep_tone,
    protected_terms: [],
    mode: cloudConfigured ? 'cloud_with_consent' : 'none',
  };
}

interface UseEnhanceWithAIParams {
  documentId?: string;
  currentVersion: number;
  extractionFailed?: boolean;
  isDirtyOrSaving?: boolean;
  onSaveBeforeReview?: () => Promise<number | null>;
  onOpenSuggestionsTab?: () => void;
  onNotice?: (notice: { tone: 'info' | 'success' | 'warning' | 'error'; msg: string }) => void;
  docTypeDefault?: AIReviewDocumentType;
}

export function useEnhanceWithAI({
  documentId,
  currentVersion,
  extractionFailed = false,
  isDirtyOrSaving = false,
  onSaveBeforeReview,
  onOpenSuggestionsTab,
  onNotice,
  docTypeDefault = 'auto',
}: UseEnhanceWithAIParams) {
  const authCtx = useOptionalAuth();
  const isSignedIn = authCtx === null ? true : Boolean(authCtx.user);
  const queryClient = useQueryClient();
  const docId = documentId || '';

  const selectedReviewId = useAIReviewStore((s) => (docId ? s.selectedReviewIdByDoc[docId] || '' : ''));
  const savingDocId = useAIReviewStore((s) => s.savingDocId);
  const startingDocId = useAIReviewStore((s) => s.startingDocId);
  const consentModalDocId = useAIReviewStore((s) => s.consentModalDocId);
  const pendingOpts = useAIReviewStore((s) => (docId ? s.pendingOptsByDoc[docId] || null : null));
  const storeError = useAIReviewStore((s) => (docId ? s.errorByDoc[docId] || null : null));

  const setSelectedReviewId = useAIReviewStore((s) => s.setSelectedReviewId);
  const setSavingDocId = useAIReviewStore((s) => s.setSavingDocId);
  const setStartingDocId = useAIReviewStore((s) => s.setStartingDocId);
  const setError = useAIReviewStore((s) => s.setError);
  const openConsentModal = useAIReviewStore((s) => s.openConsentModal);
  const closeConsentModal = useAIReviewStore((s) => s.closeConsentModal);

  const pollAttemptsRef = useRef(0);
  const [isTabHidden, setIsTabHidden] = useState(
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false,
  );

  useEffect(() => {
    const onVis = () => setIsTabHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const preflightQuery = useQuery<AIReviewPreflight>({
    queryKey: ['ai-review-preflight', docId],
    queryFn: () => apiRequest(`/api/documents/${docId}/ai-review/preflight/`),
    enabled: Boolean(docId),
  });

  const reviewsListQuery = useQuery<{
    count: number;
    latest_review?: AIReview | null;
    results: AIReview[];
  }>({
    queryKey: ['ai-reviews', docId],
    queryFn: () => apiRequest(`/api/documents/${docId}/ai-review/`),
    enabled: Boolean(docId),
  });

  const effectiveReviewId =
    selectedReviewId ||
    reviewsListQuery.data?.latest_review?.id ||
    reviewsListQuery.data?.results?.[0]?.id ||
    '';

  const detailQuery = useQuery<{
    review: AIReview;
    count: number;
    suggestions: AISuggestion[];
  }>({
    queryKey: ['ai-review-detail', docId, effectiveReviewId],
    queryFn: () => apiRequest(`/api/documents/${docId}/ai-review/${effectiveReviewId}/`),
    enabled: Boolean(docId) && Boolean(effectiveReviewId),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchInterval: (q) => {
      if (isTabHidden) return false;
      const st = q.state.data?.review?.status;
      if (st === 'queued' || st === 'running' || st === 'validating') {
        pollAttemptsRef.current += 1;
        return Math.min(5000, 1500 + pollAttemptsRef.current * 400);
      }
      pollAttemptsRef.current = 0;
      return false;
    },
  });

  const activeReview =
    detailQuery.data?.review ||
    reviewsListQuery.data?.results?.find((r) => r.id === effectiveReviewId) ||
    reviewsListQuery.data?.latest_review ||
    reviewsListQuery.data?.results?.[0] ||
    null;

  const isJobRunning = Boolean(
    activeReview &&
      (activeReview.status === 'queued' ||
        activeReview.status === 'running' ||
        activeReview.status === 'validating'),
  );

  // Sync review list & preflight when a running job transitions into terminal state
  const prevStatusRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const st = activeReview?.status;
    if (
      prevStatusRef.current &&
      ['queued', 'running', 'validating'].includes(prevStatusRef.current) &&
      st &&
      ['completed', 'partial', 'failed', 'cancelled'].includes(st)
    ) {
      void queryClient.invalidateQueries({ queryKey: ['ai-reviews', docId] });
      void queryClient.invalidateQueries({ queryKey: ['ai-review-preflight', docId] });
    }
    prevStatusRef.current = st;
  }, [activeReview?.status, docId, queryClient]);

  const startReview = useCallback(
    async (
      explicitOpts?: AIReviewStartOptions,
      config?: { openExistingIfCurrent?: boolean; forceRestart?: boolean },
    ) => {
      if (!docId || !isSignedIn) {
        onNotice?.({ tone: 'error', msg: 'Sign in and open a document to run AI review.' });
        return;
      }
      if (savingDocId === docId || startingDocId === docId) return;

      onOpenSuggestionsTab?.();
      setError(docId, null);

      // Section 2.3: If results already exist for this saved version, clicking header opens them without a new API request
      if (
        config?.openExistingIfCurrent &&
        !config?.forceRestart &&
        activeReview &&
        (activeReview.status === 'completed' || activeReview.status === 'partial') &&
        activeReview.version_number === currentVersion
      ) {
        return;
      }

      if (isJobRunning) {
        return;
      }

      // Step 4: Save pending changes FIRST & wait for backend confirmation (halt on failure!)
      if (isDirtyOrSaving && onSaveBeforeReview) {
        setSavingDocId(docId);
        const savedVer = await onSaveBeforeReview();
        setSavingDocId(null);
        if (savedVer === null) {
          const msg =
            'Could not save your pending changes before running AI review. Your edits remain safe in this browser.';
          setError(docId, msg);
          onNotice?.({ tone: 'error', msg });
          return;
        }
      }

      // Step 3: Ask backend if AI review is available BEFORE prompting for consent
      setStartingDocId(docId);
      try {
        const pf = await apiRequest<AIReviewPreflight>(`/api/documents/${docId}/ai-review/preflight/`);
        const opts =
          explicitOpts || readDefaultAIReviewOptions(docTypeDefault, pf.cloud_configured);

        if (opts.mode !== 'none' && pf.disabled_reasons?.length > 0) {
          const reason = pf.disabled_reasons[0];
          setError(docId, reason);
          onNotice?.({ tone: 'warning', msg: reason });
          return;
        }

        // Step 5: Check cloud-AI consent ONLY after availability passed
        if (opts.mode === 'cloud_with_consent' && pf.cloud_configured && !pf.consent_granted) {
          openConsentModal(docId, opts);
          return;
        }

        pollAttemptsRef.current = 0;
        const created = await apiRequest<AIReview>(`/api/documents/${docId}/ai-review/`, {
          method: 'POST',
          body: JSON.stringify(opts),
        });
        setSelectedReviewId(docId, created.id);
        await queryClient.invalidateQueries({ queryKey: ['ai-reviews', docId] });
        await queryClient.invalidateQueries({ queryKey: ['ai-review-detail', docId, created.id] });
      } catch (err) {
        if (err instanceof ApiError && err.code === 'consent_required') {
          const fallbackOpts =
            explicitOpts || readDefaultAIReviewOptions(docTypeDefault, true);
          openConsentModal(docId, fallbackOpts);
          return;
        }
        const msg = err instanceof ApiError ? err.message : 'Unable to start AI content review.';
        setError(docId, msg);
        onNotice?.({ tone: 'error', msg });
      } finally {
        setStartingDocId(null);
      }
    },
    [
      activeReview,
      currentVersion,
      docId,
      docTypeDefault,
      isDirtyOrSaving,
      isJobRunning,
      onNotice,
      onOpenSuggestionsTab,
      onSaveBeforeReview,
      openConsentModal,
      queryClient,
      savingDocId,
      setError,
      setSavingDocId,
      setSelectedReviewId,
      setStartingDocId,
      startingDocId,
      isSignedIn,
    ],
  );

  const grantConsentAndStart = useCallback(async () => {
    if (!docId || !pendingOpts) return;
    setStartingDocId(docId);
    setError(docId, null);
    try {
      await apiRequest('/api/settings/ai/', {
        method: 'PATCH',
        body: JSON.stringify({
          cloud_consent_granted: true,
          ai_mode: 'cloud_with_consent',
        }),
      });
      closeConsentModal();
      await queryClient.invalidateQueries({ queryKey: ['ai-review-preflight', docId] });
      pollAttemptsRef.current = 0;
      const created = await apiRequest<AIReview>(`/api/documents/${docId}/ai-review/`, {
        method: 'POST',
        body: JSON.stringify(pendingOpts),
      });
      setSelectedReviewId(docId, created.id);
      await queryClient.invalidateQueries({ queryKey: ['ai-reviews', docId] });
      await queryClient.invalidateQueries({ queryKey: ['ai-review-detail', docId, created.id] });
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'Could not save consent or start AI review.';
      setError(docId, msg);
      onNotice?.({ tone: 'error', msg });
    } finally {
      setStartingDocId(null);
    }
  }, [
    closeConsentModal,
    docId,
    onNotice,
    pendingOpts,
    queryClient,
    setError,
    setSelectedReviewId,
    setStartingDocId,
  ]);

  const cancelReview = useCallback(
    async (reviewId: string) => {
      if (!docId || !reviewId) return;
      await apiRequest(`/api/documents/${docId}/ai-review/${reviewId}/cancel/`, {
        method: 'POST',
        body: '{}',
      });
      await queryClient.invalidateQueries({ queryKey: ['ai-review-detail', docId, reviewId] });
      await queryClient.invalidateQueries({ queryKey: ['ai-reviews', docId] });
      await queryClient.invalidateQueries({ queryKey: ['ai-review-preflight', docId] });
    },
    [docId, queryClient],
  );

  const retryReview = useCallback(
    async (reviewId: string) => {
      if (!docId || !reviewId) return;
      pollAttemptsRef.current = 0;
      const rev = await apiRequest<AIReview>(`/api/documents/${docId}/ai-review/${reviewId}/retry/`, {
        method: 'POST',
        body: '{}',
      });
      setSelectedReviewId(docId, rev.id);
      await queryClient.invalidateQueries({ queryKey: ['ai-reviews', docId] });
      await queryClient.invalidateQueries({ queryKey: ['ai-review-detail', docId, rev.id] });
    },
    [docId, queryClient, setSelectedReviewId],
  );

  const buttonVisualState = useMemo<AIButtonVisualState>(() => {
    if (savingDocId === docId) return 'saving';
    if (startingDocId === docId || isJobRunning || preflightQuery.data?.review_running) {
      return 'analyzing';
    }
    if ((preflightQuery.data?.reviewable_blocks ?? 1) === 0 || extractionFailed || preflightQuery.data?.enhance_my_doc_running) {
      return 'unavailable';
    }
    if (activeReview?.status === 'failed') return 'try_again';
    if (activeReview?.status === 'completed' || activeReview?.status === 'partial') {
      if (activeReview.version_number !== currentVersion) return 'review_again';
      return 'review_ready';
    }
    return 'idle';
  }, [
    activeReview?.status,
    activeReview?.version_number,
    currentVersion,
    docId,
    extractionFailed,
    isJobRunning,
    preflightQuery.data?.enhance_my_doc_running,
    preflightQuery.data?.review_running,
    preflightQuery.data?.reviewable_blocks,
    savingDocId,
    startingDocId,
  ]);

  const suggestionCount =
    detailQuery.data?.suggestions?.filter((s) => s.status === 'pending').length ??
    activeReview?.summary_json?.total ??
    0;

  return {
    preflightQuery,
    reviewsListQuery,
    detailQuery,
    effectiveReviewId,
    activeReview,
    isJobRunning,
    isSavingBeforeReview: savingDocId === docId,
    isStartingReview: startingDocId === docId,
    buttonVisualState,
    suggestionCount,
    storeError,
    consentModalOpen: consentModalDocId === docId,
    setSelectedReviewId: (rid: string) => setSelectedReviewId(docId, rid),
    closeConsentModal,
    pendingOpts,
    startReview,
    grantConsentAndStart,
    cancelReview,
    retryReview,
  };
}
