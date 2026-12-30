import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Dialog from '@radix-ui/react-dialog';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Badge, Button, StatusBanner } from '../components/common/StitchPrimitives';
import {
  ChartNoAxesCombined,
  GraduationCap,
  GripVertical,
  Image as ImageIcon,
  Lightbulb,
  SlidersHorizontal,
  Workflow,
  X,
} from 'lucide-react';
import { AIReviewConsentDialog } from '../components/ai/AIReviewConsentDialog';
import {
  AIReviewPanel,
  type DocumentOverviewMeta,
} from '../components/ai/AIReviewPanel';
import { resolveEnhanceWithAIDisabledReason } from '../components/ai/EnhanceWithAIButton';
import { useEnhanceWithAI } from '../features/aiReview/useEnhanceWithAI';
import { useAIReviewStore } from '../store/aiReviewStore';
import { EditorHeader } from '../components/editor/EditorHeader';
import { SuggestionCompareModal } from '../components/ai/SuggestionCompareModal';
import { ChartSidebarPanel } from '../components/editor/ChartSidebarPanel';
import { FlowchartSidebarPanel } from '../components/editor/FlowchartSidebarPanel';
import {
  ImportReportBanner,
  getActiveExtractionNotes,
} from '../components/editor/ImportReportBanner';
import { ImportReportModal } from '../components/editor/ImportReportModal';
import { TiptapTextBlock } from '../components/editor/TiptapTextBlock';
import { VisualBlockCard } from '../components/editor/VisualBlockCard';
import { VisualInspectModal, getVisualStatusInfo } from '../components/editor/VisualInspectModal';
import { VersionHistoryModal } from '../components/editor/VersionHistoryModal';
import { AudienceSelector } from '../components/upload/AudienceSelector';
import {
  applyMultipleSuggestionsSafely,
  applySurgicalReplacementToBlock,
  blockPlainText as aiBlockPlainText,
  detectFormattingSpanWarning,
  sha256BlockHash,
} from '../features/aiReview/diffUtils';
import {
  DEFAULT_AUDIENCE_PROFILE,
  formatAudienceLabel,
  getAudienceFormattingProfile,
} from '../features/audience/audienceCatalog';
import { extractVisualOpportunities } from '../features/editor/visualDataExtractor';
import {
  BASE_DOCUMENT_SETTINGS,
  DEFAULT_FORMATTING_BY_STYLE,
} from '../features/formatting/formattingCatalog';
import { apiRequest, ApiError, resolveApiUrl } from '../services/apiClient';
import { useEditorStore } from '../store/editorStore';
import type {
  AIReview,
  AIReviewDocumentType,
  AISuggestion,
  AudienceProfile,
  DocumentBlock,
  DocumentContent,
  DocumentFormattingSettings,
  DocumentStyleKey,
  DocumentTheme,
  DocumentVersionMeta,
  ImportReport,
  UploadedAsset,
  VisualSuggestion,
} from '../types/docupolish';

interface ContentResponse {
  document_id: string;
  title: string;
  version_number: number;
  updated_at?: string;
  content_json: DocumentContent;
  original_content_json?: DocumentContent;
  import_report: ImportReport;
  theme: DocumentTheme | null;
  preferences: Record<string, unknown>;
}

const ACCENT_SWATCHES = [
  { hex: '#3525CD', label: 'Indigo accent' },
  { hex: '#58579B', label: 'Slate accent' },
  { hex: '#302F39', label: 'Charcoal accent' },
  { hex: '#166534', label: 'Forest accent' },
];

const VISUAL_BADGE_LABELS: Record<string, string> = {
  chart: 'Bar Chart',
  flowchart: 'Flowchart',
  diagram: 'SVG Diagram',
  timeline: 'Timeline',
  table: 'Table',
  callout: 'Key Takeaway',
  visual_summary: 'Summary Card',
  image_placement: 'Image Fit',
};

function SuggestionMiniPreview({ suggestion }: { suggestion: VisualSuggestion }) {
  if (suggestion.preview_url) {
    return (
      <div className="rounded-sm border border-light-outline-variant bg-light-surface p-gutter-sm flex items-center justify-center">
        <img
          src={resolveApiUrl(suggestion.preview_url)}
          alt={suggestion.title}
          className="w-full max-h-[100px] object-contain"
        />
      </div>
    );
  }
  return (
    <div className="rounded-sm border border-light-outline-variant bg-light-surface p-gutter-sm flex items-center justify-center">
      {suggestion.visual_type === 'chart' ? (
        <svg viewBox="0 0 220 48" className="w-full h-[44px]" aria-hidden="true">
          <rect x="10" y="8" width="136" height="10" rx="3" fill="#3525CD" />
          <rect x="10" y="26" width="96" height="10" rx="3" fill="#B6B4FF" />
        </svg>
      ) : suggestion.visual_type === 'flowchart' || suggestion.visual_type === 'timeline' ? (
        <svg viewBox="0 0 220 44" className="w-full h-[40px]" aria-hidden="true">
          <rect x="6" y="10" width="54" height="24" rx="4" fill="#FFFFFF" stroke="#C7C4D8" />
          <path d="M63 22 L77 22" stroke="#3525CD" strokeWidth="1.5" />
          <rect x="80" y="10" width="58" height="24" rx="4" fill="#FFFFFF" stroke="#C7C4D8" />
          <path d="M141 22 L155 22" stroke="#3525CD" strokeWidth="1.5" />
          <rect x="158" y="10" width="56" height="24" rx="4" fill="#3525CD" />
        </svg>
      ) : suggestion.visual_type === 'diagram' ? (
        <svg viewBox="0 0 220 52" className="w-full h-[44px]" aria-hidden="true">
          <g stroke="#C7C4D8" strokeWidth="1.2">
            <line x1="40" y1="14" x2="110" y2="26" />
            <line x1="40" y1="38" x2="110" y2="26" />
            <line x1="110" y1="26" x2="180" y2="26" />
          </g>
          <circle cx="40" cy="14" r="6" fill="#FFFFFF" stroke="#3525CD" strokeWidth="1.5" />
          <circle cx="40" cy="38" r="6" fill="#FFFFFF" stroke="#3525CD" strokeWidth="1.5" />
          <circle cx="110" cy="26" r="7" fill="#B6B4FF" />
          <circle cx="180" cy="26" r="7" fill="#3525CD" />
        </svg>
      ) : (
        <svg viewBox="0 0 220 44" className="w-full h-[40px]" aria-hidden="true">
          <rect x="10" y="8" width="200" height="8" rx="2" fill="#E3E0F4" />
          <rect x="10" y="21" width="160" height="6" rx="2" fill="#C7C4D8" />
          <rect x="10" y="32" width="120" height="6" rx="2" fill="#C7C4D8" />
        </svg>
      )}
    </div>
  );
}

function SortableBlockWrapper({
  id,
  highlighted,
  children,
}: {
  id: string;
  highlighted: boolean;
  children: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
      id={`block-${id}`}
      className={`group relative rounded transition-colors ${
        highlighted ? 'ring-2 ring-light-primary bg-light-surface-container-low/60 p-1' : ''
      }`}
    >
      <button
        type="button"
        aria-label="Drag to reorder block"
        {...attributes}
        {...listeners}
        className="opacity-0 group-hover:opacity-100 focus:opacity-100 absolute -left-6 top-1 text-light-on-surface-variant hover:text-light-primary cursor-grab"
      >
        <GripVertical className="w-4 h-4" aria-hidden="true" />
      </button>
      {children}
    </div>
  );
}

export function DocumentEditorPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const {
    selectedBlockId,
    highlightedSourceBlockId,
    autosaveState,
    autosaveError,
    lastSavedAt,
    undoStack,
    redoStack,
    selectBlock,
    highlightSourceBlock,
    setAutosaveState,
    pushUndo,
    popUndo,
    popRedo,
    resetHistory,
  } = useEditorStore();

  const [localContent, setLocalContent] = useState<DocumentContent | null>(null);
  const [versionNumber, setVersionNumber] = useState<number>(1);
  const [activeRightTab, setActiveRightTab] = useState<
    'suggestions' | 'images' | 'charts' | 'flowcharts' | 'properties'
  >('suggestions');
  const [rightSidebarOpen, setRightSidebarOpen] = useState(true);
  const [builderCreateMode, setBuilderCreateMode] = useState<'chart' | 'flowchart' | null>(null);
  const [insertionAnchorId, setInsertionAnchorId] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<'document' | 'outline' | 'visuals'>('document');
  const [selectedSuggestionIds, setSelectedSuggestionIds] = useState<string[]>([]);
  const [showFindBar, setShowFindBar] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [showCompare, setShowCompare] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showImportReport, setShowImportReport] = useState(false);
  const [importBannerDismissed, setImportBannerDismissed] = useState(false);
  const [suggestionsSubTab, setSuggestionsSubTab] = useState<'content' | 'visuals'>(() =>
    searchParams.get('ai_review') === '1' ? 'content' : 'visuals',
  );
  const [compareSuggestion, setCompareSuggestion] = useState<AISuggestion | null>(null);
  const [highlightedQuote, setHighlightedQuote] = useState<{
    blockId: string;
    quote: string;
  } | null>(null);
  const [aiNotice, setAiNotice] = useState<{ tone: 'info' | 'success' | 'warning' | 'error'; msg: string } | null>(
    null,
  );
  const [liveBlockHashes, setLiveBlockHashes] = useState<Record<string, string>>({});
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [showHealthReport, setShowHealthReport] = useState(false);
  const [showTour, setShowTour] = useState(() => localStorage.getItem('dp_tour_done') !== '1');
  const [currentStyle, setCurrentStyle] = useState<DocumentStyleKey>('professional');
  const [currentAccent, setCurrentAccent] = useState<string>('#3525CD');
  const [headingStyle, setHeadingStyle] = useState<'sans' | 'serif'>('sans');
  const [bodyTextSize, setBodyTextSize] = useState<'13' | '14' | '15'>('14');
  const [sectionSpacing, setSectionSpacing] = useState<'tight' | 'balanced' | 'relaxed'>('balanced');
  const [pageMargins, setPageMargins] = useState<'narrow' | 'standard' | 'wide'>('standard');
  const [audienceProfile, setAudienceProfile] = useState<AudienceProfile>(DEFAULT_AUDIENCE_PROFILE);
  const [pendingAudienceProfile, setPendingAudienceProfile] =
    useState<AudienceProfile>(DEFAULT_AUDIENCE_PROFILE);
  const [audienceNotice, setAudienceNotice] = useState<string | null>(null);
  const [visualTypeFilter, setVisualTypeFilter] = useState<string>('all');
  const [editingSuggestionId, setEditingSuggestionId] = useState<string | null>(null);
  const [editedTitles, setEditedTitles] = useState<Record<string, string>>({});
  const [inspectBlockId, setInspectBlockId] = useState<string | null>(null);
  const [recoveredDraft, setRecoveredDraft] = useState<{
    content: DocumentContent;
    versionNumber: number;
    savedLocallyAt: string;
  } | null>(null);

  const saveTimerRef = useRef<number | null>(null);
  const latestVersionRef = useRef<number>(1);
  const savingInFlightRef = useRef<boolean>(false);
  const pendingSaveRef = useRef<{ content: DocumentContent; summary: string } | null>(null);
  const hydratedDocIdRef = useRef<string | null>(null);
  const latestContentRef = useRef<DocumentContent | null>(null);

  useEffect(() => {
    latestContentRef.current = localContent;
  }, [localContent]);

  const contentQuery = useQuery<ContentResponse>({
    queryKey: ['editor-content', id],
    queryFn: () => apiRequest(`/api/documents/${id}/content/?include_original=true`),
    enabled: Boolean(id),
  });

  const suggestionsQuery = useQuery<{ count: number; results: VisualSuggestion[] }>({
    queryKey: ['suggestions', id],
    queryFn: () => apiRequest(`/api/documents/${id}/suggestions/`),
    enabled: Boolean(id),
  });

  const assetsQuery = useQuery<{ count: number; results: UploadedAsset[] }>({
    queryKey: ['assets', id],
    queryFn: () => apiRequest(`/api/documents/${id}/assets/`),
    enabled: Boolean(id),
  });

  const versionsQuery = useQuery<{ count: number; results: DocumentVersionMeta[] }>({
    queryKey: ['versions', id],
    queryFn: () => apiRequest(`/api/documents/${id}/versions/`),
    enabled: Boolean(id) && showHistory,
  });

  const healthQuery = useQuery<{
    flesch_reading_ease: number;
    flesch_kincaid_grade: number;
    word_count: number;
    issue_count: number;
    issues: Array<{ code: string; severity: string; block_id: string; message: string }>;
  }>({
    queryKey: ['health-report', id],
    queryFn: () => apiRequest(`/api/documents/${id}/health/`),
    enabled: Boolean(id) && showHealthReport,
  });

  const importNoteMutation = useMutation({
    mutationFn: (payload: { action: 'mark_reviewed' | 'dismiss' | 'dismiss_banner' | 'restore_banner'; note_id?: string }) =>
      apiRequest<{ import_report: ContentResponse['import_report'] }>(
        `/api/documents/${id}/import-notes/`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      ),
    onSuccess: (res) => {
      queryClient.setQueryData<ContentResponse | undefined>(['editor-content', id], (old) =>
        old ? { ...old, import_report: res.import_report } : old,
      );
    },
  });

  const autoStartedForDocRef = useRef<string | null>(null);
  const pendingAutoStartDocId = useAIReviewStore((s) => s.pendingAutoStartDocId);
  const clearPendingAutoStart = useAIReviewStore((s) => s.clearPendingAutoStart);

  useEffect(() => {
    if (searchParams.get('ai_review') === '1' || (id && pendingAutoStartDocId === id)) {
      setActiveRightTab('suggestions');
      setSuggestionsSubTab('content');
      setRightSidebarOpen(true);
      setMobileTab('visuals');
    }
  }, [id, pendingAutoStartDocId, searchParams]);

  useEffect(() => {
    if (!localContent?.blocks?.length) return;
    let cancelled = false;
    void Promise.all(
      localContent.blocks.map(async (b) => [b.id, await sha256BlockHash(b)] as const),
    ).then((pairs) => {
      if (!cancelled) {
        const next: Record<string, string> = {};
        for (const [k, v] of pairs) next[k] = v;
        setLiveBlockHashes(next);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [localContent?.blocks]);

  const liveBlockTexts = useMemo(() => {
    const out: Record<string, string> = {};
    for (const b of localContent?.blocks || []) {
      out[b.id] = aiBlockPlainText(b);
    }
    return out;
  }, [localContent?.blocks]);

  const convertVisualMutation = useMutation({
    mutationFn: ({ blockId, targetType }: { blockId: string; targetType: string }) =>
      apiRequest(`/api/documents/${id}/blocks/${blockId}/convert/`, {
        method: 'POST',
        body: JSON.stringify({ target_type: targetType, version_number: latestVersionRef.current }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['editor-content', id] });
    },
  });

  useEffect(() => {
    resetHistory();
  }, [id, resetHistory]);

  useEffect(() => {
    if (contentQuery.data) {
      const incomingVer = contentQuery.data.version_number;
      const isInitialDoc = hydratedDocIdRef.current !== contentQuery.data.document_id;
      if (isInitialDoc || (!savingInFlightRef.current && incomingVer > latestVersionRef.current)) {
        hydratedDocIdRef.current = contentQuery.data.document_id;
        latestContentRef.current = contentQuery.data.content_json;
        setLocalContent(contentQuery.data.content_json);
        setVersionNumber(incomingVer);
        latestVersionRef.current = incomingVer;
        try {
          const rawDraft = localStorage.getItem(`docrift_draft_${contentQuery.data.document_id}`);
          if (rawDraft) {
            const parsed = JSON.parse(rawDraft) as {
              versionNumber?: number;
              content?: DocumentContent;
              savedLocallyAt?: string;
            };
            if (
              parsed?.content &&
              parsed.versionNumber === incomingVer &&
              JSON.stringify(parsed.content) !== JSON.stringify(contentQuery.data.content_json)
            ) {
              setRecoveredDraft({
                content: parsed.content,
                versionNumber: parsed.versionNumber,
                savedLocallyAt: parsed.savedLocallyAt || new Date().toISOString(),
              });
            }
          }
        } catch {
          // ignore local cache errors
        }
      }
      if (contentQuery.data.theme?.style_key) {
        setCurrentStyle(contentQuery.data.theme.style_key);
      }
      const prefAccent = contentQuery.data.preferences?.accent_color;
      if (typeof prefAccent === 'string') {
        setCurrentAccent(prefAccent);
      }
      const pHeading = contentQuery.data.preferences?.heading_style;
      if (pHeading === 'sans' || pHeading === 'serif') setHeadingStyle(pHeading);
      const pBody = String(contentQuery.data.preferences?.body_font_size || '');
      if (pBody === '13' || pBody === '14' || pBody === '15') setBodyTextSize(pBody);
      const pSpacing = contentQuery.data.preferences?.section_spacing;
      if (pSpacing === 'tight' || pSpacing === 'balanced' || pSpacing === 'relaxed') {
        setSectionSpacing(pSpacing);
      }
      const pMargins = contentQuery.data.preferences?.page_margins;
      if (pMargins === 'narrow' || pMargins === 'standard' || pMargins === 'wide') {
        setPageMargins(pMargins);
      }
      const pAudience = contentQuery.data.preferences?.audience_profile as
        | Partial<AudienceProfile>
        | undefined;
      if (pAudience && typeof pAudience === 'object' && pAudience.audience_type) {
        const mergedAudience: AudienceProfile = {
          ...DEFAULT_AUDIENCE_PROFILE,
          ...pAudience,
        };
        setAudienceProfile(mergedAudience);
        setPendingAudienceProfile(mergedAudience);
      }
      setAutosaveState('saved', null, contentQuery.data.updated_at || new Date().toISOString());
    }
  }, [contentQuery.data, setAutosaveState]);

  const persistContent = useCallback(
    async (nextContent: DocumentContent, summary = 'Autosave edit'): Promise<number | null> => {
      if (!id) return null;
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      try {
        localStorage.setItem(
          `docrift_draft_${id}`,
          JSON.stringify({
            versionNumber: latestVersionRef.current,
            content: nextContent,
            savedLocallyAt: new Date().toISOString(),
          }),
        );
      } catch {
        // ignore quota errors
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setAutosaveState(
          'offline',
          'You appear offline. Unsaved changes are cached in this browser and will sync on reconnect.',
        );
        return null;
      }
      if (savingInFlightRef.current) {
        pendingSaveRef.current = { content: latestContentRef.current || nextContent, summary };
        return null;
      }
      savingInFlightRef.current = true;
      setAutosaveState('saving');
      let shouldRetry = false;
      try {
        const res = await apiRequest<{
          version_number: number;
          saved_at?: string;
          content_json: DocumentContent;
        }>(`/api/documents/${id}/content/`, {
          method: 'PUT',
          body: JSON.stringify({
            version_number: latestVersionRef.current,
            content_json: nextContent,
            summary,
          }),
        });
        latestVersionRef.current = res.version_number;
        setVersionNumber(res.version_number);
        try {
          localStorage.removeItem(`docrift_draft_${id}`);
          setRecoveredDraft(null);
        } catch {
          // ignore
        }
        if (!pendingSaveRef.current && !saveTimerRef.current) {
          const idByBlockId = new Map(
            res.content_json.blocks.map((b) => [b.id, b.visual_id]),
          );
          const syncIds = (doc: DocumentContent): DocumentContent => ({
            ...doc,
            blocks: doc.blocks.map((b) =>
              idByBlockId.has(b.id) ? { ...b, visual_id: idByBlockId.get(b.id) ?? b.visual_id } : b,
            ),
          });
          if (latestContentRef.current) {
            latestContentRef.current = syncIds(latestContentRef.current);
          }
          setLocalContent((prev) => (prev ? syncIds(prev) : prev));
          setAutosaveState('saved', null, res.saved_at || new Date().toISOString());
          queryClient.invalidateQueries({ queryKey: ['versions', id] });
          queryClient.invalidateQueries({ queryKey: ['history'] });
        }
        return res.version_number;
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          setAutosaveState('conflict', err.message);
        } else if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setAutosaveState(
            'offline',
            'Connection dropped. Your unsaved edits remain safely in this browser.',
          );
        } else {
          setAutosaveState(
            'failed',
            err instanceof ApiError ? err.message : 'Save failed. Your edits are kept locally—please retry.',
          );
        }
      } finally {
        savingInFlightRef.current = false;
        const queued = pendingSaveRef.current;
        if (queued) {
          pendingSaveRef.current = null;
          shouldRetry = true;
          void persistContent(latestContentRef.current || queued.content, queued.summary);
        }
        if (!shouldRetry && saveTimerRef.current) {
          setAutosaveState('unsaved');
        }
      }
      return null;
    },
    [id, queryClient, setAutosaveState],
  );

  const scheduleAutosave = useCallback(
    (nextContent: DocumentContent, summary = 'Autosave edit') => {
      if (!id) return;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      try {
        localStorage.setItem(
          `docrift_draft_${id}`,
          JSON.stringify({
            versionNumber: latestVersionRef.current,
            content: nextContent,
            savedLocallyAt: new Date().toISOString(),
          }),
        );
      } catch {
        // ignore quota errors
      }
      setAutosaveState('unsaved');
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void persistContent(nextContent, summary);
      }, 650);
    },
    [id, persistContent, setAutosaveState],
  );

  useEffect(() => {
    const onOnline = () => {
      if (
        (autosaveState === 'offline' || autosaveState === 'failed' || autosaveState === 'unsaved') &&
        latestContentRef.current
      ) {
        void persistContent(latestContentRef.current, 'Reconnected autosave');
      }
    };
    const onOffline = () => {
      if (autosaveState === 'unsaved' || autosaveState === 'saving') {
        setAutosaveState('offline', 'You are offline. Changes stay cached until reconnected.');
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [autosaveState, persistContent, setAutosaveState]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (['unsaved', 'saving', 'offline', 'failed'].includes(autosaveState)) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [autosaveState]);

  const enhanceAI = useEnhanceWithAI({
    documentId: id,
    currentVersion: versionNumber,
    extractionFailed: contentQuery.data?.import_report?.import_state === 'failed',
    isDirtyOrSaving: autosaveState === 'unsaved' || savingInFlightRef.current,
    onSaveBeforeReview: async () => {
      if (!latestContentRef.current) return null;
      return persistContent(latestContentRef.current, 'Pin version for AI review');
    },
    onOpenSuggestionsTab: () => {
      setBuilderCreateMode(null);
      setActiveRightTab('suggestions');
      setSuggestionsSubTab('content');
      setRightSidebarOpen(true);
      setMobileTab('visuals');
    },
    onNotice: setAiNotice,
    docTypeDefault: (
      currentStyle === 'academic'
        ? 'academic'
        : currentStyle === 'creative'
          ? 'creative'
          : 'auto'
    ) as AIReviewDocumentType,
  });

  const {
    preflightQuery: aiPreflightQuery,
    reviewsListQuery: aiReviewsListQuery,
    detailQuery: aiReviewDetailQuery,
    effectiveReviewId,
    setSelectedReviewId,
    isSavingBeforeReview,
    isStartingReview: isStartingAIReview,
    startReview: startAIReviewRun,
    grantConsentAndStart: handleGrantConsentAndStart,
    cancelReview: handleCancelAIReview,
    retryReview: handleRetryAIReview,
  } = enhanceAI;

  useEffect(() => {
    if (!id || !localContent) return;
    const wantsAutoStart =
      pendingAutoStartDocId === id || searchParams.get('ai_review') === '1';
    if (!wantsAutoStart) return;
    if (autoStartedForDocRef.current === id) return;
    if (aiPreflightQuery.isLoading || aiReviewsListQuery.isLoading) return;
    autoStartedForDocRef.current = id;
    if (pendingAutoStartDocId === id) {
      clearPendingAutoStart(id);
    }
    void startAIReviewRun(undefined, { openExistingIfCurrent: true });
  }, [
    aiPreflightQuery.isLoading,
    aiReviewsListQuery.isLoading,
    clearPendingAutoStart,
    id,
    localContent,
    pendingAutoStartDocId,
    searchParams,
    startAIReviewRun,
  ]);

  const handleApplyAISuggestion = useCallback(
    async (sug: AISuggestion, replacementText: string, editedByUser: boolean) => {
      if (!id || !localContent || !effectiveReviewId) return;
      const targetBlock = localContent.blocks.find((b) => b.id === sug.block_id);
      if (!targetBlock) {
        setAiNotice({ tone: 'error', msg: 'Target block is no longer present in this document.' });
        return;
      }
      const curHash = liveBlockHashes[sug.block_id];
      const curText = aiBlockPlainText(targetBlock);
      if (
        (curHash && sug.original_block_hash && curHash !== sug.original_block_hash) ||
        (sug.original_text && !curText.includes(sug.original_text))
      ) {
        await apiRequest(
          `/api/documents/${id}/ai-review/${effectiveReviewId}/suggestions/${sug.id}/`,
          { method: 'PATCH', body: JSON.stringify({ status: 'stale' }) },
        );
        await queryClient.invalidateQueries({ queryKey: ['ai-review-detail', id, effectiveReviewId] });
        setAiNotice({
          tone: 'warning',
          msg: 'This text changed after the analysis. Regenerate or review this suggestion.',
        });
        return;
      }

      const { updatedBlock, applied } = applySurgicalReplacementToBlock(
        targetBlock,
        sug.original_text,
        replacementText,
      );
      if (!applied) {
        setAiNotice({
          tone: 'warning',
          msg: 'Could not locate exact original text in this block; please apply manually.',
        });
        return;
      }

      const nextContent: DocumentContent = {
        ...localContent,
        blocks: localContent.blocks.map((b) => (b.id === targetBlock.id ? updatedBlock : b)),
      };
      pushUndo(localContent, `AI Edit (${sug.issue_type})`);
      latestContentRef.current = nextContent;
      setLocalContent(nextContent);
      const savedVersion = await persistContent(nextContent, `Applied AI suggestion (${sug.issue_type})`);

      await apiRequest(
        `/api/documents/${id}/ai-review/${effectiveReviewId}/suggestions/${sug.id}/`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'applied',
            edited_text: editedByUser ? replacementText : undefined,
            applied_in_version: savedVersion ?? latestVersionRef.current,
          }),
        },
      );
      await queryClient.invalidateQueries({ queryKey: ['ai-review-detail', id, effectiveReviewId] });
      setAiNotice({ tone: 'success', msg: 'Applied suggestion and saved new revision.' });
    },
    [effectiveReviewId, id, liveBlockHashes, localContent, persistContent, pushUndo, queryClient],
  );

  const handleRevertAISuggestion = useCallback(
    async (sug: AISuggestion) => {
      if (!id || !localContent || !effectiveReviewId) return;
      const targetBlock = localContent.blocks.find((b) => b.id === sug.block_id);
      const appliedText = sug.edited_by_user && sug.edited_text ? sug.edited_text : sug.suggested_text;
      if (!targetBlock || !appliedText || !aiBlockPlainText(targetBlock).includes(appliedText)) {
        setAiNotice({
          tone: 'info',
          msg: 'This block changed further since apply. Use Version History in the toolbar to restore an earlier version.',
        });
        setShowHistory(true);
        return;
      }
      const { updatedBlock, applied } = applySurgicalReplacementToBlock(
        targetBlock,
        appliedText,
        sug.original_text,
      );
      if (!applied) return;
      const nextContent: DocumentContent = {
        ...localContent,
        blocks: localContent.blocks.map((b) => (b.id === targetBlock.id ? updatedBlock : b)),
      };
      pushUndo(localContent, 'Revert AI suggestion');
      latestContentRef.current = nextContent;
      setLocalContent(nextContent);
      await persistContent(nextContent, 'Reverted AI suggestion');
      await apiRequest(
        `/api/documents/${id}/ai-review/${effectiveReviewId}/suggestions/${sug.id}/`,
        { method: 'PATCH', body: JSON.stringify({ status: 'reverted' }) },
      );
      await queryClient.invalidateQueries({ queryKey: ['ai-review-detail', id, effectiveReviewId] });
      setAiNotice({ tone: 'info', msg: 'Reverted suggestion back to original wording.' });
    },
    [effectiveReviewId, id, localContent, persistContent, pushUndo, queryClient],
  );

  const handleBulkApplyAISuggestions = useCallback(
    async (sugs: AISuggestion[]) => {
      if (!id || !localContent || !effectiveReviewId) return;
      const { nextBlocks, appliedIds, skippedIds, conflictingIds } = applyMultipleSuggestionsSafely(
        localContent.blocks,
        sugs,
        liveBlockHashes,
      );
      if (appliedIds.length === 0) {
        setAiNotice({
          tone: 'warning',
          msg: `No eligible non-conflicting suggestions could be applied (${skippedIds.length} skipped).`,
        });
        return;
      }
      const nextContent: DocumentContent = { ...localContent, blocks: nextBlocks };
      pushUndo(localContent, `Bulk apply ${appliedIds.length} AI suggestion(s)`);
      latestContentRef.current = nextContent;
      setLocalContent(nextContent);
      const savedVer = await persistContent(
        nextContent,
        `Bulk applied ${appliedIds.length} AI suggestions`,
      );
      await apiRequest(`/api/documents/${id}/ai-review/${effectiveReviewId}/suggestions/bulk/`, {
        method: 'POST',
        body: JSON.stringify({
          status: 'applied',
          suggestion_ids: appliedIds,
          applied_in_version: savedVer ?? latestVersionRef.current,
        }),
      });
      await queryClient.invalidateQueries({ queryKey: ['ai-review-detail', id, effectiveReviewId] });
      setAiNotice({
        tone: 'success',
        msg: `Applied ${appliedIds.length} suggestion(s) in one undoable step${
          skippedIds.length ? ` (${skippedIds.length} skipped, ${conflictingIds.length} overlapping)` : ''
        }.`,
      });
    },
    [effectiveReviewId, id, liveBlockHashes, localContent, persistContent, pushUndo, queryClient],
  );

  const handleAddMissingSection = useCallback(
    async (sug: AISuggestion, position: 'before' | 'after' | 'end') => {
      if (!id || !localContent || !effectiveReviewId) return;
      const headingText = sug.section_title || 'Added Section';
      const draftBody =
        sug.suggested_text ||
        (sug.suggested_outline_json?.length
          ? sug.suggested_outline_json.map((p) => `[Add: ${p}]`).join('\n\n')
          : `[Add: ${sug.explanation}]`);

      const newBlocksToInsert: DocumentBlock[] = [
        {
          id: crypto.randomUUID(),
          type: 'heading',
          level: 2,
          text: headingText,
          origin: 'user',
        },
        {
          id: crypto.randomUUID(),
          type: 'paragraph',
          text: draftBody,
          origin: 'user',
        },
      ];

      const anchorIdx = localContent.blocks.findIndex((b) => b.id === sug.block_id);
      let nextBlocks: DocumentBlock[];
      if (position === 'end' || anchorIdx === -1) {
        nextBlocks = [...localContent.blocks, ...newBlocksToInsert];
      } else {
        const insertAt = position === 'before' ? anchorIdx : anchorIdx + 1;
        nextBlocks = [
          ...localContent.blocks.slice(0, insertAt),
          ...newBlocksToInsert,
          ...localContent.blocks.slice(insertAt),
        ];
      }

      const nextContent: DocumentContent = { ...localContent, blocks: nextBlocks };
      pushUndo(localContent, `Insert section: ${headingText}`);
      latestContentRef.current = nextContent;
      setLocalContent(nextContent);
      const savedVer = await persistContent(nextContent, `Added section opportunity: ${headingText}`);
      await apiRequest(
        `/api/documents/${id}/ai-review/${effectiveReviewId}/suggestions/${sug.id}/`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'applied',
            applied_in_version: savedVer ?? latestVersionRef.current,
          }),
        },
      );
      await queryClient.invalidateQueries({ queryKey: ['ai-review-detail', id, effectiveReviewId] });
      setAiNotice({
        tone: 'success',
        msg: 'Section template added with placeholders. Fill in "[Add: ...]" notes before final export.',
      });
    },
    [effectiveReviewId, id, localContent, persistContent, pushUndo, queryClient],
  );

  const applyLocalMutation = useCallback(
    (updater: (prev: DocumentContent) => DocumentContent, label: string, immediate = false) => {
      const prev = latestContentRef.current;
      if (!prev) return;
      pushUndo(prev, label);
      const next = updater(prev);
      latestContentRef.current = next;
      setLocalContent(next);
      if (immediate) {
        void persistContent(next, label);
      } else {
        scheduleAutosave(next, label);
      }
    },
    [persistContent, pushUndo, scheduleAutosave],
  );

  const handleUndo = useCallback(() => {
    if (!localContent) return;
    const prev = popUndo(localContent);
    if (prev) {
      setLocalContent(prev.content);
      void persistContent(prev.content, `Undo: ${prev.label}`);
    }
  }, [localContent, persistContent, popUndo]);

  const handleRedo = useCallback(() => {
    if (!localContent) return;
    const next = popRedo(localContent);
    if (next) {
      setLocalContent(next.content);
      void persistContent(next.content, `Redo: ${next.label}`);
    }
  }, [localContent, persistContent, popRedo]);

  // Keyboard shortcuts: Ctrl+Z / Ctrl+F / Ctrl+K
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowCommandPalette((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setShowFindBar((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
          e.preventDefault();
          handleUndo();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id || !localContent) return;
    const oldIdx = localContent.blocks.findIndex((b) => b.id === active.id);
    const newIdx = localContent.blocks.findIndex((b) => b.id === over.id);
    if (oldIdx < 0 || newIdx < 0) return;
    applyLocalMutation(
      (prev) => ({ ...prev, blocks: arrayMove(prev.blocks, oldIdx, newIdx) }),
      'Reorder block',
      true,
    );
  };

  // Suggestion mutations
  const acceptSuggestion = useMutation({
    mutationFn: ({ sugId, editedTitle }: { sugId: string; editedTitle?: string }) =>
      apiRequest<{ version_number: number }>(`/api/suggestions/${sugId}/accept/`, {
        method: 'POST',
        body: JSON.stringify(editedTitle ? { edited_title: editedTitle } : {}),
      }),
    onSuccess: async () => {
      if (localContent) pushUndo(localContent, 'Accept suggestion');
      setEditingSuggestionId(null);
      await queryClient.invalidateQueries({ queryKey: ['editor-content', id] });
      await queryClient.invalidateQueries({ queryKey: ['suggestions', id] });
    },
  });

  const rejectSuggestion = useMutation({
    mutationFn: (sugId: string) =>
      apiRequest(`/api/suggestions/${sugId}/reject/`, { method: 'POST', body: '{}' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['suggestions', id] }),
  });

  const regenerateSuggestion = useMutation({
    mutationFn: (sugId: string) =>
      apiRequest(`/api/suggestions/${sugId}/regenerate/`, { method: 'POST', body: '{}' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['suggestions', id] }),
  });

  const bulkSuggestionMutation = useMutation({
    mutationFn: ({ action, ids }: { action: 'accept' | 'reject'; ids: string[] }) =>
      apiRequest(`/api/documents/${id}/suggestions/bulk/`, {
        method: 'POST',
        body: JSON.stringify({ action, suggestion_ids: ids }),
      }),
    onSuccess: async () => {
      if (localContent) pushUndo(localContent, 'Bulk suggestion review');
      setSelectedSuggestionIds([]);
      await queryClient.invalidateQueries({ queryKey: ['editor-content', id] });
      await queryClient.invalidateQueries({ queryKey: ['suggestions', id] });
    },
  });

  const restoreVersionMutation = useMutation({
    mutationFn: (versionId: string) =>
      apiRequest(`/api/documents/${id}/versions/${versionId}/restore/`, {
        method: 'POST',
        body: '{}',
      }),
    onSuccess: async () => {
      hydratedDocIdRef.current = null;
      setShowHistory(false);
      await queryClient.invalidateQueries({ queryKey: ['editor-content', id] });
      await queryClient.invalidateQueries({ queryKey: ['versions', id] });
      await queryClient.invalidateQueries({ queryKey: ['history'] });
    },
  });
  void restoreVersionMutation;

  const updateThemeMutation = useMutation({
    mutationFn: (patch: {
      styleKey?: DocumentStyleKey;
      accent?: string;
      heading?: 'sans' | 'serif';
      bodySize?: '13' | '14' | '15';
      spacing?: 'tight' | 'balanced' | 'relaxed';
      margins?: 'narrow' | 'standard' | 'wide';
      audienceProfile?: AudienceProfile;
    }) => {
      const styleKey = patch.styleKey ?? currentStyle;
      const nextAudience = patch.audienceProfile ?? audienceProfile;
      return apiRequest(`/api/documents/${id}/`, {
        method: 'PATCH',
        body: JSON.stringify({
          theme_slug: styleKey,
          preferences_json: {
            style: styleKey,
            accent_color: patch.accent ?? currentAccent,
            heading_style: patch.heading ?? headingStyle,
            body_font_size: Number(patch.bodySize ?? bodyTextSize),
            section_spacing: patch.spacing ?? sectionSpacing,
            page_margins: patch.margins ?? pageMargins,
            audience: formatAudienceLabel(nextAudience),
            audience_profile: nextAudience,
          },
        }),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['editor-content', id] });
      void queryClient.invalidateQueries({ queryKey: ['document', id] });
    },
  });

  const insertBlockAfterAnchor = useCallback(
    (newBlk: DocumentBlock, afterBlockId: string | null) => {
      applyLocalMutation(
        (prev) => {
          if (!afterBlockId) {
            return { ...prev, blocks: [...prev.blocks, newBlk] };
          }
          const idx = prev.blocks.findIndex((b) => b.id === afterBlockId);
          if (idx === -1) {
            return { ...prev, blocks: [...prev.blocks, newBlk] };
          }
          return {
            ...prev,
            blocks: [
              ...prev.blocks.slice(0, idx + 1),
              newBlk,
              ...prev.blocks.slice(idx + 1),
            ],
          };
        },
        `Insert ${newBlk.type}`,
        true,
      );
      setBuilderCreateMode(null);
      setActiveRightTab('properties');
      selectBlock(newBlk.id);
    },
    [applyLocalMutation, selectBlock],
  );

  const openChartSidebar = useCallback(() => {
    setInsertionAnchorId(selectedBlockId);
    setBuilderCreateMode('chart');
    setActiveRightTab('charts');
    setRightSidebarOpen(true);
    setMobileTab('visuals');
  }, [selectedBlockId]);

  const openFlowchartSidebar = useCallback(() => {
    setInsertionAnchorId(selectedBlockId);
    setBuilderCreateMode('flowchart');
    setActiveRightTab('flowcharts');
    setRightSidebarOpen(true);
    setMobileTab('visuals');
  }, [selectedBlockId]);

  const handleUpdateBlockProps = useCallback(
    (bid: string, patch: Partial<DocumentBlock>, label = 'Update visual properties') => {
      const resetsConfirmation = !('is_confirmed' in patch);
      const confirmationPatch: Partial<DocumentBlock> = resetsConfirmation
        ? { is_confirmed: false, confirmed_at: null, updated_at: new Date().toISOString() }
        : { updated_at: new Date().toISOString() };
      applyLocalMutation(
        (prev) => ({
          ...prev,
          blocks: prev.blocks.map((b) =>
            b.id === bid ? { ...b, ...patch, ...confirmationPatch } : b,
          ),
        }),
        label,
        true,
      );
    },
    [applyLocalMutation],
  );

  const visualBlocks = useMemo(
    () =>
      (localContent?.blocks || []).filter((b) =>
        ['image', 'table', 'chart', 'flowchart', 'diagram', 'timeline', 'callout'].includes(
          b.type,
        ),
      ),
    [localContent],
  );

  const inspectBlock = useMemo(
    () => (localContent?.blocks || []).find((b) => b.id === inspectBlockId) || null,
    [localContent, inspectBlockId],
  );

  const visualSummary = useMemo(() => {
    const total = visualBlocks.length;
    const confirmed = visualBlocks.filter((b) => getVisualStatusInfo(b).key === 'confirmed').length;
    const unconfirmedValid = visualBlocks.filter(
      (b) => b.render_status !== 'failed' && !b.is_confirmed,
    ).length;
    return { total, confirmed, unconfirmedValid };
  }, [visualBlocks]);

  const confirmVisualBlock = useCallback(
    (bid: string) => {
      const nowIso = new Date().toISOString();
      applyLocalMutation(
        (prev) => ({
          ...prev,
          blocks: prev.blocks.map((b) => {
            if (b.id !== bid || b.render_status === 'failed') return b;
            return {
              ...b,
              is_confirmed: true,
              confirmed_at: nowIso,
              render_status: 'ready',
              updated_at: nowIso,
            };
          }),
        }),
        'Confirm visual element',
        true,
      );
    },
    [applyLocalMutation],
  );

  const docFormattingDefaults = useMemo<DocumentFormattingSettings>(() => {
    const prefs = (contentQuery.data?.preferences || {}) as Record<string, unknown>;
    const rawStyle = (currentStyle ||
      String(prefs.style || 'professional').toLowerCase()) as DocumentStyleKey;
    const styleOverrides = DEFAULT_FORMATTING_BY_STYLE[rawStyle] || {};
    const fmt = (prefs.formatting_settings || {}) as Partial<DocumentFormattingSettings>;
    const bodyPtFromSize =
      bodyTextSize === '15' ? 12 : bodyTextSize === '13' ? 10.5 : fmt.body_font_size_pt ?? 11;
    return {
      ...BASE_DOCUMENT_SETTINGS,
      ...styleOverrides,
      ...fmt,
      style: rawStyle in DEFAULT_FORMATTING_BY_STYLE ? rawStyle : 'professional',
      body_font_size_pt: bodyPtFromSize,
      accent_color: currentAccent || fmt.accent_color || BASE_DOCUMENT_SETTINGS.accent_color,
      heading_font_family:
        headingStyle === 'serif'
          ? 'Georgia'
          : fmt.heading_font_family || styleOverrides.heading_font_family || BASE_DOCUMENT_SETTINGS.heading_font_family,
      heading_styles: {
        ...BASE_DOCUMENT_SETTINGS.heading_styles,
        ...(fmt.heading_styles || {}),
      },
    };
  }, [contentQuery.data?.preferences, currentStyle, currentAccent, headingStyle, bodyTextSize]);

  const confirmAllVisuals = useCallback(() => {
    const nowIso = new Date().toISOString();
    applyLocalMutation(
      (prev) => ({
        ...prev,
        blocks: prev.blocks.map((b) => {
          const isVisual = [
            'image',
            'table',
            'chart',
            'flowchart',
            'diagram',
            'timeline',
            'callout',
          ].includes(b.type);
          if (!isVisual || b.render_status === 'failed' || b.is_confirmed) return b;
          return {
            ...b,
            is_confirmed: true,
            confirmed_at: nowIso,
            render_status: 'ready',
            updated_at: nowIso,
          };
        }),
      }),
      'Confirm all valid visuals',
      true,
    );
  }, [applyLocalMutation]);

  const handleDuplicateVisualBlock = useCallback(
    (blk: DocumentBlock) => {
      const prevBlocks = latestContentRef.current?.blocks || [];
      const idx = prevBlocks.findIndex((b) => b.id === blk.id);
      const newId = crypto.randomUUID();
      const clonedSpec = blk.visual_spec
        ? (JSON.parse(JSON.stringify(blk.visual_spec)) as Record<string, unknown>)
        : undefined;
      if (clonedSpec && typeof clonedSpec === 'object') {
        clonedSpec.id = crypto.randomUUID();
      }
      const copy: DocumentBlock = {
        ...JSON.parse(JSON.stringify(blk)),
        id: newId,
        visual_id: null,
        visual_spec: clonedSpec,
      };
      applyLocalMutation(
        (prev) => ({
          ...prev,
          blocks: [
            ...prev.blocks.slice(0, idx >= 0 ? idx + 1 : prev.blocks.length),
            copy,
            ...prev.blocks.slice(idx >= 0 ? idx + 1 : prev.blocks.length),
          ],
        }),
        `Duplicate ${blk.type}`,
        true,
      );
      selectBlock(newId);
    },
    [applyLocalMutation, selectBlock],
  );

  const handleDeleteVisualBlock = useCallback(
    (bid: string) => {
      applyLocalMutation(
        (prev) => ({
          ...prev,
          blocks: prev.blocks.filter((b) => b.id !== bid),
        }),
        'Delete block',
        true,
      );
      selectBlock(null);
    },
    [applyLocalMutation, selectBlock],
  );

  const insertQuickBlock = (type: DocumentBlock['type']) => {
    const newBlk: DocumentBlock =
      type === 'chart'
        ? {
            id: crypto.randomUUID(),
            type: 'chart',
            text: 'Metric Comparison',
            caption: 'Figure — Custom Comparison Chart',
            alt_text: 'Custom Comparison Chart',
            origin: 'user',
            visual_spec: {
              chart_type: 'bar',
              title: 'Metric Comparison',
              labels: ['Item A', 'Item B'],
              series: [{ name: 'Value', values: [40, 65] }],
              unit: '',
            },
          }
        : type === 'table'
          ? {
              id: crypto.randomUUID(),
              type: 'table',
              text: 'Comparison Table',
              rows: [
                ['Category', 'Value'],
                ['Row 1', '10'],
                ['Row 2', '20'],
              ],
              has_header: true,
              origin: 'user',
            }
          : type === 'flowchart'
            ? {
                id: crypto.randomUUID(),
                type: 'flowchart',
                text: 'Process Workflow',
                caption: 'Diagram — Process Workflow',
                alt_text: 'Process Workflow',
                origin: 'user',
                visual_spec: {
                  id: crypto.randomUUID(),
                  diagram_kind: 'flowchart',
                  title: 'Process Workflow',
                  direction: 'LR',
                  orientation: 'horizontal',
                  layout: 'linear',
                  nodes: [
                    { id: 'N1', label: 'Start', shape: 'terminator', color: '#F5F2FF', text_align: 'center' },
                    { id: 'N2', label: 'Process Step', shape: 'rounded', color: '#FFFFFF', text_align: 'center' },
                  ],
                  edges: [{ id: 'E1', source: 'N1', target: 'N2', label: '' }],
                },
              }
            : type === 'timeline'
              ? {
                  id: crypto.randomUUID(),
                  type: 'timeline',
                  text: 'Project Timeline',
                  caption: 'Timeline — Project Milestones',
                  alt_text: 'Project Timeline',
                  origin: 'user',
                  visual_spec: {
                    id: crypto.randomUUID(),
                    diagram_kind: 'timeline',
                    title: 'Project Timeline',
                    direction: 'LR',
                    events: [
                      { id: 'ev-1', period: 'Phase 1', title: 'Discovery', description: '' },
                      { id: 'ev-2', period: 'Phase 2', title: 'Delivery', description: '' },
                    ],
                    nodes: [
                      { id: 'T1', label: 'Phase 1: Discovery' },
                      { id: 'T2', label: 'Phase 2: Delivery' },
                    ],
                    edges: [{ id: 'E1', source: 'T1', target: 'T2', label: '' }],
                  },
                }
              : {
                  id: crypto.randomUUID(),
                  type: 'page_break',
                  text: '',
                  origin: 'user',
                };

    applyLocalMutation(
      (prev) => ({ ...prev, blocks: [...prev.blocks, newBlk] }),
      `Insert ${type}`,
      true,
    );
    selectBlock(newBlk.id);
  };

  const insertAssetIntoDoc = (asset: UploadedAsset) => {
    const imgBlock: DocumentBlock = {
      id: crypto.randomUUID(),
      type: 'image',
      text: asset.original_filename,
      asset_id: asset.id,
      alt_text: asset.alt_text || asset.original_filename,
      caption: asset.caption || `Figure — ${asset.original_filename}`,
      width_pct: 100,
      origin: 'user',
    };
    applyLocalMutation(
      (prev) => ({ ...prev, blocks: [...prev.blocks, imgBlock] }),
      `Insert ${asset.original_filename}`,
      true,
    );
    selectBlock(imgBlock.id);
  };

  const handleFindReplaceAll = () => {
    if (!findText || !localContent) return;
    applyLocalMutation(
      (prev) => ({
        ...prev,
        blocks: prev.blocks.map((b) => ({
          ...b,
          text: b.text ? b.text.split(findText).join(replaceText) : b.text,
          items: b.items ? b.items.map((it) => it.split(findText).join(replaceText)) : b.items,
        })),
      }),
      `Replace "${findText}"`,
      true,
    );
  };

  const pendingSuggestions = useMemo(
    () => (suggestionsQuery.data?.results || []).filter((s) => s.review_status === 'pending'),
    [suggestionsQuery.data],
  );

  const headings = useMemo(
    () => (localContent?.blocks || []).filter((b) => b.type === 'heading'),
    [localContent],
  );

  const selectedBlock = useMemo(
    () => (localContent?.blocks || []).find((b) => b.id === selectedBlockId) || null,
    [localContent, selectedBlockId],
  );

  const visualOpportunities = useMemo(
    () => extractVisualOpportunities(localContent?.blocks || []),
    [localContent],
  );

  // Approximate page markers (~8 blocks per page or explicit page_break)
  const approxPages = useMemo(() => {
    const blocks = localContent?.blocks || [];
    let count = 1;
    let sinceBreak = 0;
    for (const b of blocks) {
      if (b.type === 'page_break') {
        count += 1;
        sinceBreak = 0;
      } else {
        sinceBreak += 1;
        if (sinceBreak >= 8) {
          count += 1;
          sinceBreak = 0;
        }
      }
    }
    return Math.max(1, count);
  }, [localContent]);

  const jumpToSourceBlock = useCallback(
    (blockId: string | undefined) => {
      if (!blockId) return;
      setMobileTab('document');
      highlightSourceBlock(blockId);
      const el = document.getElementById(`block-${blockId}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.setTimeout(() => highlightSourceBlock(null), 2500);
    },
    [highlightSourceBlock],
  );

  const handleJumpToAISuggestion = useCallback(
    (sug: AISuggestion) => {
      jumpToSourceBlock(sug.block_id);
      if (sug.original_text) {
        setHighlightedQuote({ blockId: sug.block_id, quote: sug.original_text });
        window.setTimeout(() => setHighlightedQuote(null), 3500);
      }
    },
    [jumpToSourceBlock],
  );

  const documentOverviewMeta = useMemo<DocumentOverviewMeta | undefined>(() => {
    if (!localContent) return undefined;
    const blocks = localContent.blocks || [];
    let wordCount = 0;
    let headingsCount = 0;
    let paragraphsCount = 0;
    let listsCount = 0;
    for (const b of blocks) {
      const txt = aiBlockPlainText(b).trim();
      if (txt) wordCount += txt.split(/\s+/).length;
      if (b.type === 'heading') headingsCount += 1;
      else if (b.type === 'paragraph') paragraphsCount += 1;
      else if (b.type === 'bullet_list' || b.type === 'numbered_list') listsCount += 1;
    }
    return {
      title: localContent.title,
      docTypeLabel: `${currentStyle.charAt(0).toUpperCase()}${currentStyle.slice(1)}`,
      wordCount,
      headingsCount,
      paragraphsCount,
      listsCount,
      lastSavedText:
        autosaveState === 'saved'
          ? `Saved · v${versionNumber}`
          : autosaveState === 'saving'
            ? 'Saving...'
            : autosaveState === 'offline'
              ? 'Offline'
              : 'Unsaved edits',
    };
  }, [autosaveState, currentStyle, localContent, versionNumber]);

  const handleOpenEnhanceFromHeader = useCallback(() => {
    void startAIReviewRun(undefined, { openExistingIfCurrent: true });
  }, [startAIReviewRun]);

  if (contentQuery.isLoading) {
    return (
      <div className="min-h-screen bg-light-surface-container-low flex items-center justify-center font-body text-body-md text-light-on-surface-variant">
        Loading document editor...
      </div>
    );
  }

  if (contentQuery.isError || !localContent) {
    return (
      <div className="min-h-screen bg-light-surface-container-low flex flex-col items-center justify-center gap-gutter-md p-gutter-lg">
        <StatusBanner tone="error" message="Unable to load this document in the editor." />
        <Button onClick={() => navigate('/dashboard')}>Return to Dashboard</Button>
      </div>
    );
  }

  const importReport = contentQuery.data?.import_report;
  const activeImportNotes = getActiveExtractionNotes(importReport);
  const enhancementWarnings = importReport?.enhancement_warnings || [];

  return (
    <div className="min-h-screen bg-light-surface-container-low text-light-on-surface flex flex-col">
      <EditorHeader
        title={localContent.title}
        autosaveState={autosaveState}
        versionNumber={versionNumber}
        lastSavedAt={lastSavedAt}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        activeRightTab={activeRightTab}
        rightSidebarOpen={rightSidebarOpen}
        mobileTab={mobileTab}
        pendingSuggestionsCount={pendingSuggestions.length}
        importNotesCount={activeImportNotes.length}
        showFindBar={showFindBar}
        enhanceWithAIDisabled={
          resolveEnhanceWithAIDisabledReason({
            isDocumentEmpty: (aiPreflightQuery.data?.reviewable_blocks ?? 1) === 0,
            extractionFailed: importReport?.import_state === 'failed',
            isReviewRunning:
              Boolean(aiPreflightQuery.data?.review_running) ||
              isStartingAIReview ||
              isSavingBeforeReview ||
              enhanceAI.isJobRunning,
            isEnhanceMyDocRunning: Boolean(aiPreflightQuery.data?.enhance_my_doc_running),
          }).disabled
        }
        enhanceWithAIDisabledReason={
          resolveEnhanceWithAIDisabledReason({
            isDocumentEmpty: (aiPreflightQuery.data?.reviewable_blocks ?? 1) === 0,
            extractionFailed: importReport?.import_state === 'failed',
            isReviewRunning:
              Boolean(aiPreflightQuery.data?.review_running) ||
              isStartingAIReview ||
              isSavingBeforeReview ||
              enhanceAI.isJobRunning,
            isEnhanceMyDocRunning: Boolean(aiPreflightQuery.data?.enhance_my_doc_running),
          }).reason
        }
        enhanceWithAIState={enhanceAI.buttonVisualState}
        enhanceWithAICount={enhanceAI.suggestionCount}
        onOpenSuggestions={() => {
          setBuilderCreateMode(null);
          setActiveRightTab('suggestions');
          setRightSidebarOpen(true);
          setMobileTab('visuals');
        }}
        onOpenEnhanceWithAI={handleOpenEnhanceFromHeader}
        onOpenCharts={openChartSidebar}
        onOpenFlowcharts={openFlowchartSidebar}
        onInsertTable={() => insertQuickBlock('table')}
        onInsertTimeline={() => insertQuickBlock('timeline')}
        onInsertPageBreak={() => insertQuickBlock('page_break')}
        onOpenImages={() => navigate(`/documents/${id}/images`)}
        onOpenImportNotes={() => setShowImportReport(true)}
        onToggleFindBar={() => setShowFindBar((v) => !v)}
        onOpenCompare={() => setShowCompare(true)}
        onOpenHistory={() => setShowHistory(true)}
        onToggleRightSidebar={() => setRightSidebarOpen((v) => !v)}
        onExport={() => navigate(`/documents/${id}/export`)}
        onSetMobileTab={setMobileTab}
      />

      {/* Autosave Conflict / Offline / Draft Recovery / Import Notices */}
      <div className="max-w-[960px] mx-auto w-full px-gutter-md pt-gutter-sm flex flex-col gap-gutter-xs">
        {recoveredDraft && (
          <StatusBanner
            tone="warning"
            message={`Recovered unsaved edits from this browser (${new Date(
              recoveredDraft.savedLocallyAt,
            ).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}).`}
            action={
              <div className="flex items-center gap-gutter-xs">
                <Button
                  size="sm"
                  variant="tertiary"
                  onClick={() => {
                    if (id) localStorage.removeItem(`docrift_draft_${id}`);
                    setRecoveredDraft(null);
                  }}
                >
                  Discard
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    latestContentRef.current = recoveredDraft.content;
                    setLocalContent(recoveredDraft.content);
                    void persistContent(recoveredDraft.content, 'Recovered offline edits');
                  }}
                >
                  Apply &amp; Save
                </Button>
              </div>
            }
          />
        )}
        {autosaveError && (
          <StatusBanner
            tone="error"
            message={autosaveError}
            action={
              <Button
                size="sm"
                onClick={() => {
                  if (autosaveState === 'conflict') {
                    contentQuery.refetch();
                  } else if (localContent) {
                    void persistContent(localContent, 'Manual retry save');
                  }
                }}
              >
                {autosaveState === 'conflict' ? 'Reload Latest' : 'Retry Save'}
              </Button>
            }
          />
        )}
        {aiNotice && (
          <StatusBanner
            tone={aiNotice.tone}
            message={aiNotice.msg}
            onDismiss={() => setAiNotice(null)}
          />
        )}
        {importReport && (
          <ImportReportBanner
            report={importReport}
            localDismissed={importBannerDismissed}
            onViewDetails={() => setShowImportReport(true)}
            onDismiss={() => {
              setImportBannerDismissed(true);
              if (activeImportNotes.length > 0) {
                importNoteMutation.mutate({ action: 'dismiss_banner' });
              }
            }}
          />
        )}
        {enhancementWarnings.length > 0 && (
          <StatusBanner
            tone="info"
            message={`Enhancement notice: ${enhancementWarnings.join(' · ')}`}
          />
        )}
        {showFindBar && (
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-sm flex flex-wrap items-center gap-gutter-sm">
            <input
              aria-label="Find text"
              placeholder="Find..."
              value={findText}
              onChange={(e) => setFindText(e.target.value)}
              className="rounded border border-light-outline-variant px-gutter-sm py-gutter-xs text-body-sm"
            />
            <input
              aria-label="Replace with"
              placeholder="Replace with..."
              value={replaceText}
              onChange={(e) => setReplaceText(e.target.value)}
              className="rounded border border-light-outline-variant px-gutter-sm py-gutter-xs text-body-sm"
            />
            <Button size="sm" onClick={handleFindReplaceAll}>
              Replace All
            </Button>
            <Button size="sm" variant="tertiary" onClick={() => setShowFindBar(false)}>
              Close
            </Button>
          </div>
        )}
      </div>

      {/* Three-Column Desktop Workspace / Tabbed Mobile Workspace */}
      <div
        className={`flex-1 grid grid-cols-1 transition-[grid-template-columns] duration-200 ease-out motion-reduce:transition-none ${
          rightSidebarOpen
            ? 'lg:grid-cols-[220px_1fr_390px] xl:grid-cols-[240px_1fr_440px]'
            : 'lg:grid-cols-[220px_1fr_0px] xl:grid-cols-[240px_1fr_0px]'
        }`}
      >
        {/* LEFT SIDEBAR: Outline & Approximate Pages */}
        <aside
          aria-label="Document outline and pages"
          className={`${
            mobileTab === 'outline' ? 'flex' : 'hidden lg:flex'
          } bg-light-surface-container-lowest border-b lg:border-b-0 lg:border-r border-light-outline-variant p-gutter-md flex-col justify-between gap-gutter-lg lg:sticky lg:top-[56px] lg:h-[calc(100vh-56px)] lg:overflow-y-auto`}
        >
          <div className="flex flex-col gap-gutter-lg">
            <div className="flex flex-col gap-gutter-sm">
              <span className="font-label text-label-md text-light-on-surface-variant px-gutter-sm">
                Document Outline
              </span>
              <nav aria-label="Sections and headings" className="flex flex-col gap-gutter-xs">
                {headings.length === 0 ? (
                  <span className="px-gutter-sm font-body text-body-sm text-light-on-surface-variant">
                    No headings detected
                  </span>
                ) : (
                  headings.map((h) => {
                    const role = (
                      h.meta as { paragraph_format?: { semantic_role?: string } } | undefined
                    )?.paragraph_format?.semantic_role;
                    const depth = role === 'title' ? 0 : Math.min(Math.max(h.level || 2, 1), 4) - 1;
                    const indentPx = depth * 12;
                    const weightCls =
                      role === 'title' || depth === 0
                        ? 'font-semibold text-light-on-surface'
                        : depth === 1
                          ? 'font-medium text-light-on-surface'
                          : 'font-normal text-xs text-light-on-surface-variant';
                    return (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => jumpToSourceBlock(h.id)}
                        style={{ paddingLeft: `${8 + indentPx}px` }}
                        className={`text-left pr-gutter-sm py-gutter-xs rounded hover:bg-light-surface-container-low hover:text-light-primary font-body text-body-sm truncate ${weightCls}`}
                        title={h.text}
                      >
                        {role === 'title' ? 'Title · ' : depth > 0 ? '└ ' : ''}
                        {h.text}
                      </button>
                    );
                  })
                )}
              </nav>
            </div>

            <div className="flex flex-col gap-gutter-sm pt-gutter-md border-t border-light-outline-variant">
              <div className="flex items-center justify-between px-gutter-sm">
                <span className="font-label text-label-md text-light-on-surface-variant">
                  Pages (Approx.)
                </span>
                <span className="font-label text-label-md text-light-on-surface-variant tabular-nums">
                  {approxPages}
                </span>
              </div>
              <p className="px-gutter-sm font-body text-body-sm text-light-on-surface-variant">
                On-screen breaks are approximate; PDF export is authoritative.
              </p>
            </div>
          </div>

          <div className="pt-gutter-sm border-t border-light-outline-variant flex items-center justify-between px-gutter-sm">
            <span className="font-body text-body-sm text-light-on-surface-variant capitalize">
              Style: {currentStyle}
            </span>
            <span className="font-label text-label-md text-light-on-surface tabular-nums">100%</span>
          </div>
        </aside>

        {/* CENTER: Realistic Document Paper Preview */}
        <main
          className={`${
            mobileTab === 'document' ? 'flex' : 'hidden lg:flex'
          } min-w-0 p-gutter-md md:p-gutter-xl flex-col items-center gap-gutter-lg overflow-y-auto`}
        >
          <article
            aria-label="Document page preview"
            style={{
              fontFamily:
                headingStyle === 'serif' || currentStyle === 'academic'
                  ? 'Georgia, serif'
                  : undefined,
              fontSize: `${bodyTextSize}px`,
              gap:
                sectionSpacing === 'tight'
                  ? '16px'
                  : sectionSpacing === 'relaxed'
                    ? '32px'
                    : '24px',
              paddingLeft:
                pageMargins === 'narrow'
                  ? '36px'
                  : pageMargins === 'wide'
                    ? '72px'
                    : undefined,
              paddingRight:
                pageMargins === 'narrow'
                  ? '36px'
                  : pageMargins === 'wide'
                    ? '72px'
                    : undefined,
              borderTop: currentStyle === 'creative' ? `4px solid ${currentAccent}` : undefined,
            }}
            className={`w-full max-w-[660px] bg-light-surface-container-lowest border border-light-outline-variant rounded-sm doc-paper-shadow py-gutter-lg md:py-[48px] flex flex-col ${
              pageMargins === 'standard'
                ? currentStyle === 'minimal'
                  ? 'px-gutter-lg md:px-[64px]'
                  : 'px-gutter-lg md:px-[56px]'
                : ''
            }`}
          >
            <div className="flex items-center justify-between gap-gutter-sm pb-gutter-sm border-b border-light-outline-variant">
              <span className="font-body text-body-sm text-light-on-surface-variant truncate min-w-0">
                {localContent.title}
              </span>
              <div className="flex items-center gap-gutter-sm shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setActiveRightTab('properties');
                    setRightSidebarOpen(true);
                    setMobileTab('visuals');
                  }}
                  title="Edit Audience & Formatting profile"
                  className="inline-flex items-center gap-gutter-xs rounded px-gutter-sm py-[2px] bg-light-surface-container-low border border-light-outline-variant text-light-on-surface-variant font-label text-label-md hover:border-light-primary hover:text-light-primary"
                >
                  <GraduationCap className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{formatAudienceLabel(audienceProfile)}</span>
                </button>
                <span className="font-body text-body-sm text-light-on-surface-variant capitalize">
                  {currentStyle}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-gutter-xs pb-gutter-sm border-b border-light-outline-variant">
              <span className="font-label text-label-md text-light-primary capitalize">
                {currentStyle} Publication
              </span>
              <h1
                style={{ fontFamily: headingStyle === 'serif' ? 'Georgia, serif' : undefined }}
                className="font-headline text-headline-lg text-light-on-surface"
              >
                {localContent.title}
              </h1>
            </div>

            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={localContent.blocks.map((b) => b.id)}
                strategy={verticalListSortingStrategy}
              >
                <div className="flex flex-col gap-gutter-sm">
                  {localContent.blocks.map((blk, idx) => {
                    const isTextBlock = [
                      'heading',
                      'paragraph',
                      'bullet_list',
                      'numbered_list',
                    ].includes(blk.type);
                    const isHighlighted = highlightedSourceBlockId === blk.id;
                    return (
                      <SortableBlockWrapper key={blk.id} id={blk.id} highlighted={isHighlighted}>
                        {isTextBlock ? (
                          <div className="flex items-start justify-between gap-gutter-xs">
                            <div className="flex-1 min-w-0">
                              <TiptapTextBlock
                                block={blk}
                                docDefaults={docFormattingDefaults}
                                highlightSnippet={
                                  highlightedQuote?.blockId === blk.id
                                    ? highlightedQuote.quote
                                    : null
                                }
                                onSelect={() => selectBlock(blk.id)}
                                onChangeText={(text, items) => {
                                  applyLocalMutation(
                                    (prev) => ({
                                      ...prev,
                                      blocks: prev.blocks.map((b) =>
                                        b.id === blk.id
                                          ? { ...b, text, items: items ?? b.items }
                                          : b,
                                      ),
                                    }),
                                    'Edit text',
                                  );
                                }}
                              />
                            </div>
                          </div>
                        ) : (
                          <VisualBlockCard
                            block={blk}
                            selected={selectedBlockId === blk.id}
                            onSelect={() => {
                              selectBlock(blk.id);
                              setBuilderCreateMode(null);
                              if (
                                blk.type === 'chart' ||
                                blk.type === 'flowchart' ||
                                blk.type === 'diagram' ||
                                blk.type === 'image'
                              ) {
                                setActiveRightTab('properties');
                                setRightSidebarOpen(true);
                              }
                            }}
                            onMoveUp={() => {
                              if (idx === 0) return;
                              applyLocalMutation(
                                (prev) => ({
                                  ...prev,
                                  blocks: arrayMove(prev.blocks, idx, idx - 1),
                                }),
                                'Move block up',
                                true,
                              );
                            }}
                            onMoveDown={() => {
                              if (idx >= localContent.blocks.length - 1) return;
                              applyLocalMutation(
                                (prev) => ({
                                  ...prev,
                                  blocks: arrayMove(prev.blocks, idx, idx + 1),
                                }),
                                'Move block down',
                                true,
                              );
                            }}
                            onDuplicate={() => {
                              const newBlockId = crypto.randomUUID();
                              const clonedSpec = blk.visual_spec
                                ? (JSON.parse(JSON.stringify(blk.visual_spec)) as Record<
                                    string,
                                    unknown
                                  >)
                                : undefined;
                              if (clonedSpec && typeof clonedSpec === 'object') {
                                clonedSpec.id = crypto.randomUUID();
                              }
                              const copyBlock: DocumentBlock = {
                                ...JSON.parse(JSON.stringify(blk)),
                                id: newBlockId,
                                visual_id: undefined,
                                visual_spec: clonedSpec,
                              };
                              applyLocalMutation(
                                (prev) => ({
                                  ...prev,
                                  blocks: [
                                    ...prev.blocks.slice(0, idx + 1),
                                    copyBlock,
                                    ...prev.blocks.slice(idx + 1),
                                  ],
                                }),
                                `Duplicate ${blk.type}`,
                                true,
                              );
                              selectBlock(newBlockId);
                            }}
                            onDelete={() => {
                              applyLocalMutation(
                                (prev) => ({
                                  ...prev,
                                  blocks: prev.blocks.filter((b) => b.id !== blk.id),
                                }),
                                'Delete block',
                                true,
                              );
                              selectBlock(null);
                            }}
                            onUpdate={(patch) => {
                              applyLocalMutation(
                                (prev) => ({
                                  ...prev,
                                  blocks: prev.blocks.map((b) =>
                                    b.id === blk.id ? { ...b, ...patch } : b,
                                  ),
                                }),
                                'Update visual block',
                              );
                            }}
                            onReplaceImage={() => {
                              setActiveRightTab('images');
                              setRightSidebarOpen(true);
                            }}
                            onInspect={() => setInspectBlockId(blk.id)}
                            onConfirm={() => confirmVisualBlock(blk.id)}
                          />
                        )}
                      </SortableBlockWrapper>
                    );
                  })}
                </div>
              </SortableContext>
            </DndContext>

            <footer className="pt-gutter-md border-t border-light-outline-variant flex items-center justify-between">
              <span className="font-body text-body-sm text-light-on-surface-variant">
                Original content preserved · Manual edits prioritized
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                ~{approxPages} page{approxPages > 1 ? 's' : ''}
              </span>
            </footer>
          </article>
        </main>

        {/* RIGHT SIDEBAR: Suggestions, Images, Charts, Flowcharts, Properties */}
        <aside
          aria-label="Visual suggestions and design settings"
          className={`${
            mobileTab === 'visuals'
              ? 'flex fixed inset-0 z-30 lg:static lg:inset-auto lg:z-auto'
              : rightSidebarOpen
                ? 'hidden lg:flex'
                : 'hidden'
          } bg-light-surface-container-lowest border-t lg:border-t-0 lg:border-l border-light-outline-variant p-gutter-md flex-col gap-gutter-md overflow-y-auto lg:sticky lg:top-[56px] lg:h-[calc(100vh-56px)]`}
        >
          <div className="flex items-center justify-between gap-2 lg:hidden pb-1 border-b border-light-outline-variant">
            <span className="font-title text-title-sm text-light-on-surface">Visual Studio</span>
            <button
              type="button"
              aria-label="Close contextual sidebar"
              onClick={() => setMobileTab('document')}
              className="p-1.5 rounded border border-light-outline-variant text-light-on-surface-variant"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="overflow-x-auto shrink-0">
            <div
              role="tablist"
              aria-label="Inspector sections"
              className="grid grid-cols-5 gap-1 min-w-[340px] bg-light-surface-container p-1 rounded border border-light-outline-variant"
            >
              {(
                [
                  { key: 'suggestions', label: 'Suggestions', Icon: Lightbulb },
                  { key: 'images', label: 'Images', Icon: ImageIcon },
                  { key: 'charts', label: 'Charts', Icon: ChartNoAxesCombined },
                  { key: 'flowcharts', label: 'Flowcharts', Icon: Workflow },
                  { key: 'properties', label: 'Properties', Icon: SlidersHorizontal },
                ] as const
              ).map(({ key, label, Icon }, idx, arr) => (
                <button
                  key={key}
                  role="tab"
                  aria-selected={activeRightTab === key}
                  onClick={() => {
                    setActiveRightTab(key);
                    if (key === 'charts') setBuilderCreateMode('chart');
                    else if (key === 'flowcharts') setBuilderCreateMode('flowchart');
                    else setBuilderCreateMode(null);
                  }}
                  onKeyDown={(e) => {
                    let next = idx;
                    if (e.key === 'ArrowRight') next = (idx + 1) % arr.length;
                    else if (e.key === 'ArrowLeft') next = (idx - 1 + arr.length) % arr.length;
                    else if (e.key === 'Home') next = 0;
                    else if (e.key === 'End') next = arr.length - 1;
                    else return;
                    e.preventDefault();
                    setActiveRightTab(arr[next].key);
                    const sibling = e.currentTarget.parentElement?.children[next] as HTMLElement | undefined;
                    sibling?.focus();
                  }}
                  className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-sm font-label text-[10.5px] leading-tight whitespace-nowrap min-h-[46px] border transition-colors ${
                    activeRightTab === key
                      ? 'bg-[#F5F2FF] text-light-primary border-light-primary/35 shadow-xs'
                      : 'text-light-on-surface-variant border-transparent hover:text-light-on-surface hover:bg-light-surface-container-lowest/60'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate max-w-full">{label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* PANEL 1: SUGGESTIONS (AI Content Review + Visual Suggestions) */}
          {activeRightTab === 'suggestions' && (
            <div className="flex flex-col gap-gutter-md">
              <div
                role="tablist"
                aria-label="Suggestion mode"
                className="grid grid-cols-2 gap-1 bg-light-surface-container p-1 rounded border border-light-outline-variant"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={suggestionsSubTab === 'content'}
                  onClick={() => setSuggestionsSubTab('content')}
                  className={`py-1 px-2 rounded text-[12px] font-label transition-colors ${
                    suggestionsSubTab === 'content'
                      ? 'bg-light-surface-container-lowest text-light-primary shadow-sm'
                      : 'text-light-on-surface-variant'
                  }`}
                >
                  AI Content Review
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={suggestionsSubTab === 'visuals'}
                  onClick={() => setSuggestionsSubTab('visuals')}
                  className={`py-1 px-2 rounded text-[12px] font-label transition-colors ${
                    suggestionsSubTab === 'visuals'
                      ? 'bg-light-surface-container-lowest text-light-primary shadow-sm'
                      : 'text-light-on-surface-variant'
                  }`}
                >
                  Visuals ({pendingSuggestions.length})
                </button>
              </div>

              {suggestionsSubTab === 'content' ? (
                <AIReviewPanel
                  documentTitle={localContent.title}
                  documentMeta={documentOverviewMeta}
                  docTypeDefault={
                    (currentStyle === 'academic'
                      ? 'academic'
                      : currentStyle === 'creative'
                        ? 'creative'
                        : 'auto') as AIReviewDocumentType
                  }
                  preflight={aiPreflightQuery.data}
                  reviewsList={aiReviewsListQuery.data?.results || []}
                  activeReview={aiReviewDetailQuery.data?.review || aiReviewsListQuery.data?.results?.[0]}
                  suggestions={aiReviewDetailQuery.data?.suggestions || []}
                  selectedBlockId={selectedBlock?.id || null}
                  selectedBlockLabel={
                    selectedBlock ? aiBlockPlainText(selectedBlock).slice(0, 60) : undefined
                  }
                  isLoadingReview={aiReviewDetailQuery.isLoading}
                  isStartingReview={isStartingAIReview}
                  isEnhanceMyDocRunning={Boolean(aiPreflightQuery.data?.enhance_my_doc_running)}
                  hasNetworkError={aiReviewDetailQuery.isError}
                  liveBlockHashes={liveBlockHashes}
                  liveBlockTexts={liveBlockTexts}
                  onSelectReviewId={(rid) => setSelectedReviewId(rid)}
                  onStartReview={(opts) => void startAIReviewRun(opts)}
                  onCancelReview={(rid) => {
                    void handleCancelAIReview(rid);
                  }}
                  onRetryFailedChunks={(rid) => {
                    void apiRequest<AIReview>(`/api/documents/${id}/ai-review/`, {
                      method: 'POST',
                      body: JSON.stringify({ retry_failed_review_id: rid }),
                    }).then((rev) => {
                      setSelectedReviewId(rev.id);
                      void queryClient.invalidateQueries({ queryKey: ['ai-reviews', id] });
                    });
                  }}
                  onRetryReview={(rid) => {
                    void handleRetryAIReview(rid);
                  }}
                  onClearReview={(rid) => {
                    void apiRequest(`/api/documents/${id}/ai-review/${rid}/`, {
                      method: 'DELETE',
                    }).then(() => {
                      setSelectedReviewId('');
                      void queryClient.invalidateQueries({ queryKey: ['ai-reviews', id] });
                    });
                  }}
                  onExportReport={(rid) => {
                    const link = document.createElement('a');
                    link.href = resolveApiUrl(`/api/documents/${id}/ai-review/${rid}/export/`);
                    link.download = `ai-review-${id}.md`;
                    document.body.appendChild(link);
                    link.click();
                    link.remove();
                  }}
                  onJumpToSuggestion={handleJumpToAISuggestion}
                  onCompareSuggestion={(sug) => setCompareSuggestion(sug)}
                  onApplySuggestion={(sug, txt, edited) =>
                    void handleApplyAISuggestion(sug, txt, edited)
                  }
                  onRevertSuggestion={(sug) => void handleRevertAISuggestion(sug)}
                  onIgnoreSuggestion={(sug, undoIgnore) => {
                    if (!effectiveReviewId) return;
                    void apiRequest(
                      `/api/documents/${id}/ai-review/${effectiveReviewId}/suggestions/${sug.id}/`,
                      {
                        method: 'PATCH',
                        body: JSON.stringify({ status: undoIgnore ? 'pending' : 'ignored' }),
                      },
                    ).then(() =>
                      queryClient.invalidateQueries({
                        queryKey: ['ai-review-detail', id, effectiveReviewId],
                      }),
                    );
                  }}
                  onRegenerateSuggestion={(sug, direction) => {
                    if (!effectiveReviewId) return;
                    void apiRequest(
                      `/api/documents/${id}/ai-review/${effectiveReviewId}/suggestions/${sug.id}/regenerate/`,
                      {
                        method: 'POST',
                        body: JSON.stringify({ direction }),
                      },
                    )
                      .then(() =>
                        queryClient.invalidateQueries({
                          queryKey: ['ai-review-detail', id, effectiveReviewId],
                        }),
                      )
                      .catch((err) => {
                        setAiNotice({
                          tone: 'error',
                          msg: err instanceof ApiError ? err.message : 'Unable to regenerate suggestion.',
                        });
                      });
                  }}
                  onApplyBulk={(sugs) => void handleBulkApplyAISuggestions(sugs)}
                  onAddMissingSection={(sug, pos) => void handleAddMissingSection(sug, pos)}
                  onOpenImportNotes={() => setShowImportReport(true)}
                />
              ) : (
                <>
              <div className="flex items-center justify-between">
                <span className="font-title text-title-sm text-light-on-surface">
                  Suggested Visuals
                </span>
                <Badge variant="numeric">{pendingSuggestions.length}</Badge>
              </div>

              {visualSummary.total > 0 && (
                <div className="flex items-center justify-between gap-gutter-xs rounded border border-light-outline-variant bg-light-surface-container-low px-gutter-sm py-gutter-xs">
                  <div className="flex flex-col">
                    <span className="font-label text-label-sm font-medium text-light-on-surface">
                      Visual Review
                    </span>
                    <span className="font-body text-[11px] text-light-on-surface-variant">
                      {visualSummary.confirmed}/{visualSummary.total} confirmed
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={visualSummary.unconfirmedValid === 0}
                    onClick={confirmAllVisuals}
                  >
                    Confirm All Visuals
                  </Button>
                </div>
              )}

              {pendingSuggestions.length > 1 && (
                <div className="flex items-center justify-between gap-gutter-xs bg-light-surface-container-low p-gutter-xs rounded border border-light-outline-variant">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() =>
                      bulkSuggestionMutation.mutate({
                        action: 'accept',
                        ids:
                          selectedSuggestionIds.length > 0
                            ? selectedSuggestionIds
                            : pendingSuggestions.map((s) => s.id),
                      })
                    }
                  >
                    {selectedSuggestionIds.length > 0
                      ? `Accept (${selectedSuggestionIds.length})`
                      : 'Accept All'}
                  </Button>
                  <Button
                    size="sm"
                    variant="tertiary"
                    onClick={() =>
                      bulkSuggestionMutation.mutate({
                        action: 'reject',
                        ids:
                          selectedSuggestionIds.length > 0
                            ? selectedSuggestionIds
                            : pendingSuggestions.map((s) => s.id),
                      })
                    }
                  >
                    Dismiss All
                  </Button>
                </div>
              )}

              {pendingSuggestions.length > 0 && (
                <div className="rounded border border-light-outline-variant bg-light-surface p-gutter-sm flex items-center justify-between gap-gutter-sm">
                  <label
                    htmlFor="visual-type-filter"
                    className="font-label text-label-md text-light-on-surface-variant shrink-0"
                  >
                    Filter Visuals
                  </label>
                  <select
                    id="visual-type-filter"
                    value={visualTypeFilter}
                    onChange={(e) => setVisualTypeFilter(e.target.value)}
                    className="flex-1 min-w-0 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface font-label text-label-md py-gutter-xs px-gutter-sm"
                  >
                    <option value="all">All types ({pendingSuggestions.length})</option>
                    {Array.from(new Set(pendingSuggestions.map((s) => s.visual_type))).map((vt) => (
                      <option key={vt} value={vt}>
                        {VISUAL_BADGE_LABELS[vt] || vt.replace('_', ' ')}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {pendingSuggestions.length === 0 ? (
                <p className="font-body text-body-sm text-light-on-surface-variant p-gutter-md rounded border border-light-outline-variant bg-light-surface text-center">
                  All visual suggestions reviewed.
                </p>
              ) : (
                <div className="flex flex-col gap-gutter-md">
                  {pendingSuggestions
                    .filter((s) => visualTypeFilter === 'all' || s.visual_type === visualTypeFilter)
                    .map((sug) => {
                      const checked = selectedSuggestionIds.includes(sug.id);
                      const isEditingTitle = editingSuggestionId === sug.id;
                      const displayTitle = editedTitles[sug.id] ?? sug.title;
                      return (
                        <article
                          key={sug.id}
                          className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm transition-colors duration-state-change"
                        >
                          <SuggestionMiniPreview suggestion={sug} />

                          <header className="flex items-start justify-between gap-gutter-xs">
                            <label className="flex items-start gap-gutter-xs cursor-pointer min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setSelectedSuggestionIds((prev) =>
                                    checked ? prev.filter((x) => x !== sug.id) : [...prev, sug.id],
                                  )
                                }
                                className="mt-1 shrink-0"
                              />
                              <h3 className="font-title text-title-sm text-light-on-surface">
                                {displayTitle}
                              </h3>
                            </label>
                            <div className="flex items-center gap-gutter-xs shrink-0">
                              <span className="px-gutter-xs py-[2px] rounded bg-light-surface-container-low text-light-primary font-label text-label-md">
                                {VISUAL_BADGE_LABELS[sug.visual_type] || sug.visual_type}
                              </span>
                              <Badge variant="status">
                                {Math.round(sug.confidence_score * 100)}%
                              </Badge>
                            </div>
                          </header>

                          <p className="font-body text-body-sm text-light-on-surface-variant">
                            <strong>Why this:</strong> {sug.recommendation_reason}
                          </p>

                          {isEditingTitle && (
                            <div className="flex items-center gap-gutter-xs">
                              <input
                                type="text"
                                aria-label="Edit visual title"
                                value={displayTitle}
                                onChange={(e) =>
                                  setEditedTitles((prev) => ({
                                    ...prev,
                                    [sug.id]: e.target.value,
                                  }))
                                }
                                className="flex-1 min-w-0 rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-gutter-xs font-body text-body-sm text-light-on-surface"
                              />
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setEditingSuggestionId(null)}
                              >
                                Save
                              </Button>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-gutter-xs pt-gutter-xs">
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() =>
                                acceptSuggestion.mutate({
                                  sugId: sug.id,
                                  editedTitle: editedTitles[sug.id],
                                })
                              }
                            >
                              Accept
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                setEditingSuggestionId(isEditingTitle ? null : sug.id)
                              }
                            >
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => jumpToSourceBlock(sug.source_block_ids[0])}
                            >
                              Show source
                            </Button>
                            <Button
                              size="sm"
                              variant="tertiary"
                              onClick={() => regenerateSuggestion.mutate(sug.id)}
                            >
                              Regenerate
                            </Button>
                            <Button
                              size="sm"
                              variant="tertiary"
                              onClick={() => rejectSuggestion.mutate(sug.id)}
                            >
                              Reject
                            </Button>
                          </div>
                        </article>
                      );
                    })}
                </div>
              )}
                </>
              )}
            </div>
          )}

          {/* PANEL 2: IMAGES */}
          {activeRightTab === 'images' && (
            <div className="flex flex-col gap-gutter-md">
              <div className="flex items-center justify-between">
                <span className="font-title text-title-sm text-light-on-surface">
                  Uploaded Images
                </span>
                <Link
                  to={`/documents/${id}/images`}
                  className="font-label text-label-md text-light-primary hover:underline"
                >
                  Manage All
                </Link>
              </div>
              {(assetsQuery.data?.results || []).length === 0 ? (
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  No images uploaded yet. Use Manage All to upload PNG, JPG, or WebP assets.
                </p>
              ) : (
                <div className="flex flex-col gap-gutter-sm">
                  {(assetsQuery.data?.results || []).map((asset) => (
                    <div
                      key={asset.id}
                      className="border border-light-outline-variant rounded-md p-gutter-sm flex items-center gap-gutter-sm"
                    >
                      <img
                        src={resolveApiUrl(asset.file_url)}
                        alt={asset.alt_text || asset.original_filename}
                        className="w-12 h-12 rounded-sm object-cover shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="font-label text-label-md truncate">
                          {asset.original_filename}
                        </p>
                        <p className="font-body text-body-sm text-light-primary truncate">
                          {asset.recommendation_reason || 'Ready to insert'}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => insertAssetIntoDoc(asset)}
                      >
                        Insert
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* PANEL 3: CHARTS BUILDER */}
          {activeRightTab === 'charts' && (
            <ChartSidebarPanel
              blocks={localContent.blocks}
              extractedDatasets={visualOpportunities.datasets}
              selectedChartBlock={
                builderCreateMode === 'chart'
                  ? null
                  : selectedBlock?.type === 'chart'
                    ? selectedBlock
                    : null
              }
              insertionAnchorId={insertionAnchorId}
              onJumpToBlock={(bid) => jumpToSourceBlock(bid)}
              onInsertChart={(blk, afterId) => insertBlockAfterAnchor(blk, afterId)}
              onUpdateChartBlock={(bid, patch) => handleUpdateBlockProps(bid, patch, 'Update chart properties')}
              onDuplicateBlock={handleDuplicateVisualBlock}
              onDeleteBlock={handleDeleteVisualBlock}
              onCancel={() => {
                setBuilderCreateMode(null);
                setMobileTab('document');
                if (window.innerWidth < 1024) setRightSidebarOpen(false);
              }}
            />
          )}

          {/* PANEL 4: FLOWCHARTS BUILDER */}
          {activeRightTab === 'flowcharts' && (
            <FlowchartSidebarPanel
              blocks={localContent.blocks}
              extractedFlows={visualOpportunities.flowcharts}
              selectedFlowchartBlock={
                builderCreateMode === 'flowchart'
                  ? null
                  : selectedBlock?.type === 'flowchart' || selectedBlock?.type === 'diagram'
                    ? selectedBlock
                    : null
              }
              insertionAnchorId={insertionAnchorId}
              onInsertFlowchart={(blk, afterId) => insertBlockAfterAnchor(blk, afterId)}
              onUpdateFlowchartBlock={(bid, patch) =>
                handleUpdateBlockProps(bid, patch, 'Update flowchart properties')
              }
              onDuplicateBlock={handleDuplicateVisualBlock}
              onDeleteBlock={handleDeleteVisualBlock}
              onCancel={() => {
                setBuilderCreateMode(null);
                setMobileTab('document');
                if (window.innerWidth < 1024) setRightSidebarOpen(false);
              }}
            />
          )}

          {/* PANEL 5: PROPERTIES & DESIGN (Selected Visual Editor + Document Formatting) */}
          {activeRightTab === 'properties' && (
            <div className="flex flex-col gap-gutter-md">
              {selectedBlock?.type === 'chart' && (
                <div className="pb-gutter-md border-b border-light-outline-variant">
                  <ChartSidebarPanel
                    blocks={localContent.blocks}
                    extractedDatasets={visualOpportunities.datasets}
                    selectedChartBlock={selectedBlock}
                    insertionAnchorId={insertionAnchorId}
                    onJumpToBlock={(bid) => jumpToSourceBlock(bid)}
                    onInsertChart={(blk, afterId) => insertBlockAfterAnchor(blk, afterId)}
                    onUpdateChartBlock={(bid, patch) => handleUpdateBlockProps(bid, patch, 'Update chart properties')}
                    onDuplicateBlock={handleDuplicateVisualBlock}
                    onDeleteBlock={handleDeleteVisualBlock}
                    onCancel={() => selectBlock(null)}
                  />
                </div>
              )}

              {(selectedBlock?.type === 'flowchart' || selectedBlock?.type === 'diagram') && (
                <div className="pb-gutter-md border-b border-light-outline-variant">
                  <FlowchartSidebarPanel
                    blocks={localContent.blocks}
                    extractedFlows={visualOpportunities.flowcharts}
                    selectedFlowchartBlock={selectedBlock}
                    insertionAnchorId={insertionAnchorId}
                    onInsertFlowchart={(blk, afterId) => insertBlockAfterAnchor(blk, afterId)}
                    onUpdateFlowchartBlock={(bid, patch) =>
                      handleUpdateBlockProps(bid, patch, 'Update flowchart properties')
                    }
                    onDuplicateBlock={handleDuplicateVisualBlock}
                    onDeleteBlock={handleDeleteVisualBlock}
                    onCancel={() => selectBlock(null)}
                  />
                </div>
              )}

              {selectedBlock?.type === 'image' && (
                <div className="rounded-md border border-light-outline-variant bg-light-surface p-gutter-sm flex flex-col gap-2">
                  <span className="font-title text-title-sm text-light-on-surface">
                    Image Properties
                  </span>
                  <label className="flex flex-col gap-0.5 text-[12px]">
                    Width %
                    <select
                      aria-label="Image width percentage"
                      value={String(selectedBlock.width_pct || 100)}
                      onChange={(e) =>
                        handleUpdateBlockProps(selectedBlock.id, { width_pct: Number(e.target.value) })
                      }
                      className="rounded border border-light-outline-variant px-2 py-1 bg-light-surface-container-lowest text-[12px]"
                    >
                      <option value="25">25%</option>
                      <option value="50">50%</option>
                      <option value="75">75%</option>
                      <option value="100">100%</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-0.5 text-[12px]">
                    Caption
                    <input
                      aria-label="Selected image caption"
                      value={selectedBlock.caption || ''}
                      onChange={(e) =>
                        handleUpdateBlockProps(selectedBlock.id, { caption: e.target.value })
                      }
                      className="rounded border border-light-outline-variant px-2 py-1 bg-light-surface-container-lowest text-[12px]"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5 text-[12px]">
                    Alt Text
                    <input
                      aria-label="Selected image alt text"
                      value={selectedBlock.alt_text || ''}
                      onChange={(e) =>
                        handleUpdateBlockProps(selectedBlock.id, { alt_text: e.target.value })
                      }
                      className="rounded border border-light-outline-variant px-2 py-1 bg-light-surface-container-lowest text-[12px]"
                    />
                  </label>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <Button size="sm" variant="secondary" onClick={() => setActiveRightTab('images')}>
                      Replace Image
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => handleDuplicateVisualBlock(selectedBlock)}
                    >
                      Duplicate
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => handleDeleteVisualBlock(selectedBlock.id)}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              )}
              <div className="flex flex-col gap-gutter-xs pb-gutter-md border-b border-light-outline-variant">
                <span className="font-title text-title-sm text-light-on-surface">
                  Selected Block
                </span>
                <span className="font-body text-body-sm text-light-primary">
                  {selectedBlock
                    ? `${selectedBlock.type.replace('_', ' ')} (${selectedBlock.id.slice(0, 8)})`
                    : 'Click any block in the document'}
                </span>
                {selectedBlock &&
                  (['table', 'chart', 'bullet_list', 'numbered_list', 'flowchart'].includes(
                    selectedBlock.type,
                  )) && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        const target =
                          selectedBlock.type === 'table'
                            ? 'chart'
                            : selectedBlock.type === 'chart'
                              ? 'table'
                              : selectedBlock.type === 'flowchart'
                                ? 'bullet_list'
                                : 'flowchart';
                        convertVisualMutation.mutate({
                          blockId: selectedBlock.id,
                          targetType: target,
                        });
                      }}
                    >
                      Convert to{' '}
                      {selectedBlock.type === 'table'
                        ? 'Chart'
                        : selectedBlock.type === 'chart'
                          ? 'Table'
                          : selectedBlock.type === 'flowchart'
                            ? 'List'
                            : 'Flowchart'}
                    </Button>
                  )}
                <div className="flex flex-wrap gap-gutter-xs pt-gutter-xs">
                  <Button size="sm" variant="tertiary" onClick={() => setShowHealthReport(true)}>
                    Document Health
                  </Button>
                  <Button size="sm" variant="tertiary" onClick={() => setShowCommandPalette(true)}>
                    Commands (Ctrl+K)
                  </Button>
                </div>
              </div>

              <div className="flex flex-col gap-gutter-sm">
                <span className="font-title text-title-sm text-light-on-surface">
                  Document Formatting
                </span>
                <label className="flex items-center justify-between gap-gutter-sm font-body text-body-sm text-light-on-surface-variant">
                  Document Style
                  <select
                    aria-label="Document style"
                    value={currentStyle}
                    onChange={(e) => {
                      const next = e.target.value as DocumentStyleKey;
                      setCurrentStyle(next);
                      updateThemeMutation.mutate({ styleKey: next });
                    }}
                    className="rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface font-label text-label-md py-gutter-xs px-gutter-sm"
                  >
                    <option value="professional">Professional</option>
                    <option value="academic">Academic</option>
                    <option value="minimal">Minimal</option>
                    <option value="creative">Creative</option>
                  </select>
                </label>

                <label className="flex items-center justify-between gap-gutter-sm font-body text-body-sm text-light-on-surface-variant">
                  Heading Style
                  <select
                    aria-label="Heading style"
                    value={headingStyle}
                    onChange={(e) => {
                      const next = e.target.value as 'sans' | 'serif';
                      setHeadingStyle(next);
                      updateThemeMutation.mutate({ heading: next });
                    }}
                    className="rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface font-label text-label-md py-gutter-xs px-gutter-sm"
                  >
                    <option value="sans">Geometric Sans</option>
                    <option value="serif">Editorial Serif</option>
                  </select>
                </label>

                <label className="flex items-center justify-between gap-gutter-sm font-body text-body-sm text-light-on-surface-variant">
                  Body Text Size
                  <select
                    aria-label="Body text size"
                    value={bodyTextSize}
                    onChange={(e) => {
                      const next = e.target.value as '13' | '14' | '15';
                      setBodyTextSize(next);
                      updateThemeMutation.mutate({ bodySize: next });
                    }}
                    className="rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface font-label text-label-md py-gutter-xs px-gutter-sm"
                  >
                    <option value="13">Compact (13px)</option>
                    <option value="14">Standard (14px)</option>
                    <option value="15">Comfortable (15px)</option>
                  </select>
                </label>

                <label className="flex items-center justify-between gap-gutter-sm font-body text-body-sm text-light-on-surface-variant">
                  Section Spacing
                  <select
                    aria-label="Section spacing"
                    value={sectionSpacing}
                    onChange={(e) => {
                      const next = e.target.value as 'tight' | 'balanced' | 'relaxed';
                      setSectionSpacing(next);
                      updateThemeMutation.mutate({ spacing: next });
                    }}
                    className="rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface font-label text-label-md py-gutter-xs px-gutter-sm"
                  >
                    <option value="tight">Tight</option>
                    <option value="balanced">Balanced</option>
                    <option value="relaxed">Relaxed</option>
                  </select>
                </label>

                <label className="flex items-center justify-between gap-gutter-sm font-body text-body-sm text-light-on-surface-variant">
                  Page Margins
                  <select
                    aria-label="Page margins"
                    value={pageMargins}
                    onChange={(e) => {
                      const next = e.target.value as 'narrow' | 'standard' | 'wide';
                      setPageMargins(next);
                      updateThemeMutation.mutate({ margins: next });
                    }}
                    className="rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface font-label text-label-md py-gutter-xs px-gutter-sm"
                  >
                    <option value="narrow">Narrow</option>
                    <option value="standard">Standard (A4)</option>
                    <option value="wide">Wide</option>
                  </select>
                </label>

                <div className="flex items-center justify-between gap-gutter-sm pt-gutter-xs">
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    Accent Color
                  </span>
                  <div className="flex items-center gap-gutter-xs">
                    {ACCENT_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        aria-label={sw.label}
                        onClick={() => {
                          setCurrentAccent(sw.hex);
                          updateThemeMutation.mutate({ accent: sw.hex });
                        }}
                        style={{ backgroundColor: sw.hex }}
                        className={`w-[20px] h-[20px] rounded-full ${
                          currentAccent === sw.hex ? 'ring-2 ring-offset-2 ring-light-primary' : ''
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Audience Profile Editor (Non-destructive formatting preview & apply) */}
              <div className="flex flex-col gap-gutter-sm pt-gutter-md border-t border-light-outline-variant">
                <div className="flex items-center justify-between gap-gutter-xs">
                  <span className="font-title text-title-sm text-light-on-surface">
                    Audience Profile
                  </span>
                  <Badge variant="numeric">{formatAudienceLabel(audienceProfile)}</Badge>
                </div>
                <AudienceSelector
                  compact
                  value={pendingAudienceProfile}
                  onChange={(next) => {
                    setPendingAudienceProfile(next);
                    setAudienceNotice(null);
                  }}
                />
                {formatAudienceLabel(pendingAudienceProfile) !== formatAudienceLabel(audienceProfile) && (
                  <div className="rounded border border-light-primary/30 bg-light-surface-container-low p-gutter-sm flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md text-light-primary">
                      Formatting Preview: {formatAudienceLabel(pendingAudienceProfile)}
                    </span>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      Applies {getAudienceFormattingProfile(pendingAudienceProfile).body_font_size}px
                      body text,{' '}
                      {getAudienceFormattingProfile(pendingAudienceProfile).section_spacing} spacing,
                      and {getAudienceFormattingProfile(pendingAudienceProfile).visual_density}{' '}
                      visual profile without changing your edited text.
                    </p>
                  </div>
                )}
                {audienceNotice && (
                  <StatusBanner tone="info" message={audienceNotice} />
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={updateThemeMutation.isPending}
                  onClick={() => {
                    const preset = getAudienceFormattingProfile(pendingAudienceProfile);
                    const nextSize: '13' | '14' | '15' =
                      preset.body_font_size >= 15
                        ? '15'
                        : preset.body_font_size <= 13
                          ? '13'
                          : '14';
                    const nextHeading: 'sans' | 'serif' =
                      pendingAudienceProfile.audience_type === 'college' ? 'serif' : 'sans';
                    setAudienceProfile(pendingAudienceProfile);
                    setBodyTextSize(nextSize);
                    setSectionSpacing(preset.section_spacing);
                    setHeadingStyle(nextHeading);
                    updateThemeMutation.mutate({
                      audienceProfile: pendingAudienceProfile,
                      bodySize: nextSize,
                      spacing: preset.section_spacing,
                      heading: nextHeading,
                    });
                    setAudienceNotice(
                      `Applied formatting for ${formatAudienceLabel(pendingAudienceProfile)}. Your document text was preserved.`,
                    );
                  }}
                >
                  Apply Audience Formatting
                </Button>
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* BEFORE / AFTER MODAL */}
      <Dialog.Root open={showCompare} onOpenChange={setShowCompare}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/30 z-40" />
          <Dialog.Content className="fixed inset-4 md:inset-10 z-50 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md overflow-hidden">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-gutter-sm">
              <Dialog.Title className="font-headline text-headline-sm">
                Before & After Comparison
              </Dialog.Title>
              <Button size="sm" variant="tertiary" onClick={() => setShowCompare(false)}>
                Close
              </Button>
            </div>
            <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-gutter-lg overflow-y-auto">
              <div className="border border-light-outline-variant rounded p-gutter-md bg-light-surface">
                <h3 className="font-title text-title-sm mb-gutter-sm">
                  Original Extracted (Immutable v1)
                </h3>
                <div className="flex flex-col gap-gutter-sm font-body text-body-sm">
                  {(contentQuery.data?.original_content_json?.blocks || []).map((b) => (
                    <p key={b.id} className="border-b border-light-outline-variant/40 pb-1">
                      <strong>[{b.type}]</strong> {b.text || b.items?.join(', ') || '[Structured]'}
                    </p>
                  ))}
                </div>
              </div>
              <div className="border border-light-primary rounded p-gutter-md bg-light-surface-container-lowest">
                <h3 className="font-title text-title-sm mb-gutter-sm text-light-primary">
                  Current Enhanced (v{versionNumber})
                </h3>
                <div className="flex flex-col gap-gutter-sm font-body text-body-sm">
                  {localContent.blocks.map((b) => (
                    <p key={b.id} className="border-b border-light-outline-variant/40 pb-1">
                      <strong>[{b.type}]</strong> {b.text || b.caption || b.items?.join(', ')}
                    </p>
                  ))}
                </div>
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* ENHANCED VERSION HISTORY MODAL */}
      <VersionHistoryModal
        open={showHistory}
        onOpenChange={setShowHistory}
        documentId={id || ''}
        currentVersionNumber={versionNumber}
        currentContent={localContent}
        versions={versionsQuery.data?.results || []}
        isLoading={versionsQuery.isLoading}
        onRestoreSuccess={async (res) => {
          if (id) {
            localStorage.removeItem(`docrift_draft_${id}`);
          }
          latestContentRef.current = res.content_json;
          setLocalContent(res.content_json);
          latestVersionRef.current = res.version_number;
          setVersionNumber(res.version_number);
          setAutosaveState('saved', null, res.saved_at || new Date().toISOString());
          hydratedDocIdRef.current = null;
          setShowHistory(false);
          await queryClient.invalidateQueries({ queryKey: ['editor-content', id] });
          await queryClient.invalidateQueries({ queryKey: ['versions', id] });
          await queryClient.invalidateQueries({ queryKey: ['history'] });
        }}
      />

      {/* IMPORT REPORT DETAILS MODAL / MOBILE SHEET */}
      <ImportReportModal
        open={showImportReport}
        onOpenChange={setShowImportReport}
        report={importReport}
        onViewBlock={(blockId) => jumpToSourceBlock(blockId)}
        onMarkReviewed={(noteId) => importNoteMutation.mutate({ action: 'mark_reviewed', note_id: noteId })}
        onDismissNote={(noteId) => importNoteMutation.mutate({ action: 'dismiss', note_id: noteId })}
      />

      {/* CLOUD AI PRIVACY CONSENT MODAL */}
      <AIReviewConsentDialog
        open={enhanceAI.consentModalOpen}
        onOpenChange={(open) => {
          if (!open) enhanceAI.closeConsentModal();
        }}
        activeModel={aiPreflightQuery.data?.active_model || 'google/gemma-4-26b-a4b-it:free'}
        consentText={aiPreflightQuery.data?.consent_text || ''}
        sectionsCount={aiPreflightQuery.data?.sections_count || 0}
        estimatedRequests={aiPreflightQuery.data?.estimated_requests || 0}
        remainingToday={aiPreflightQuery.data?.remaining_daily_requests || 0}
        busy={isStartingAIReview}
        onGrantAndStart={() => void handleGrantConsentAndStart()}
        onRunBasicChecks={() => {
          enhanceAI.closeConsentModal();
          if (enhanceAI.pendingOpts) {
            void startAIReviewRun({ ...enhanceAI.pendingOpts, mode: 'none' }, { forceRestart: true });
          }
        }}
      />

      {/* SUGGESTION COMPARE DIFF MODAL */}
      <SuggestionCompareModal
        open={Boolean(compareSuggestion)}
        onOpenChange={(o) => !o && setCompareSuggestion(null)}
        suggestion={compareSuggestion}
        formattingWarning={
          compareSuggestion && localContent
            ? (() => {
                const blk = localContent.blocks.find((b) => b.id === compareSuggestion.block_id);
                if (!blk) return null;
                const rep =
                  compareSuggestion.edited_by_user && compareSuggestion.edited_text
                    ? compareSuggestion.edited_text
                    : compareSuggestion.suggested_text;
                return detectFormattingSpanWarning(blk, compareSuggestion.original_text, rep);
              })()
            : null
        }
        onApply={(sug, rep, edited) => void handleApplyAISuggestion(sug, rep, edited)}
        onIgnore={(sug) => {
          if (!effectiveReviewId) return;
          void apiRequest(
            `/api/documents/${id}/ai-review/${effectiveReviewId}/suggestions/${sug.id}/`,
            { method: 'PATCH', body: JSON.stringify({ status: 'ignored' }) },
          ).then(() =>
            queryClient.invalidateQueries({
              queryKey: ['ai-review-detail', id, effectiveReviewId],
            }),
          );
        }}
      />

      {/* [V1] DOCUMENT HEALTH REPORT MODAL */}
      <Dialog.Root open={showHealthReport} onOpenChange={setShowHealthReport}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/30 z-40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[92vw] max-w-[520px] z-50 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md">
            <Dialog.Title className="font-headline text-headline-sm">
              Document Health Report [V1]
            </Dialog.Title>
            {healthQuery.data ? (
              <div className="flex flex-col gap-gutter-sm font-body text-body-sm">
                <div className="grid grid-cols-3 gap-gutter-sm bg-light-surface-container-low p-gutter-sm rounded">
                  <div>
                    <span className="text-light-on-surface-variant block">Readability</span>
                    <strong className="tabular-nums">{healthQuery.data.flesch_reading_ease}</strong>
                  </div>
                  <div>
                    <span className="text-light-on-surface-variant block">Grade Level</span>
                    <strong className="tabular-nums">{healthQuery.data.flesch_kincaid_grade}</strong>
                  </div>
                  <div>
                    <span className="text-light-on-surface-variant block">Notes</span>
                    <strong className="tabular-nums">{healthQuery.data.issue_count}</strong>
                  </div>
                </div>
                <div className="max-h-[260px] overflow-y-auto flex flex-col gap-gutter-xs">
                  {healthQuery.data.issues.length === 0 ? (
                    <p className="text-success">No structural or readability issues detected.</p>
                  ) : (
                    healthQuery.data.issues.map((iss, idx) => (
                      <div
                        key={idx}
                        className="p-gutter-xs rounded border border-light-outline-variant bg-light-surface"
                      >
                        <strong>{iss.code.replace(/_/g, ' ')}:</strong> {iss.message}
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <p className="font-body text-body-sm">Analyzing document health...</p>
            )}
            <div className="flex justify-end">
              <Button size="sm" onClick={() => setShowHealthReport(false)}>
                Close
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* [V1] COMMAND PALETTE (Ctrl+K) */}
      <Dialog.Root open={showCommandPalette} onOpenChange={setShowCommandPalette}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/30 z-40" />
          <Dialog.Content className="fixed left-1/2 top-24 -translate-x-1/2 w-[92vw] max-w-[480px] z-50 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm shadow-xl">
            <Dialog.Title className="sr-only">Command Palette</Dialog.Title>
            <input
              autoFocus
              aria-label="Search commands"
              placeholder="Type a command (e.g., Cover Page, TOC, Health, Export)..."
              value={cmdQuery}
              onChange={(e) => setCmdQuery(e.target.value)}
              className="w-full rounded border border-light-outline-variant px-gutter-md py-gutter-sm font-body text-body-md"
            />
            <div className="flex flex-col gap-1 max-h-[240px] overflow-y-auto">
              {[
                { label: 'Insert Cover Page [V1]', run: () => insertQuickBlock('cover_page') },
                { label: 'Insert Table of Contents [V1]', run: () => insertQuickBlock('table_of_contents') },
                { label: 'Insert List of Figures [V1]', run: () => insertQuickBlock('list_of_figures') },
                { label: 'Insert Chart', run: () => insertQuickBlock('chart') },
                { label: 'Insert Flowchart', run: () => insertQuickBlock('flowchart') },
                { label: 'Insert Page Break', run: () => insertQuickBlock('page_break') },
                { label: 'Open Document Health Report', run: () => setShowHealthReport(true) },
                { label: 'Open Before / After Comparison', run: () => setShowCompare(true) },
                { label: 'Open Version History', run: () => setShowHistory(true) },
                { label: 'Go to Export', run: () => navigate(`/documents/${id}/export`) },
              ]
                .filter((c) => c.label.toLowerCase().includes(cmdQuery.toLowerCase()))
                .map((cmd) => (
                  <button
                    key={cmd.label}
                    type="button"
                    onClick={() => {
                      cmd.run();
                      setShowCommandPalette(false);
                      setCmdQuery('');
                    }}
                    className="text-left px-gutter-sm py-gutter-xs rounded hover:bg-light-surface-container-low font-label text-label-md"
                  >
                    {cmd.label}
                  </button>
                ))}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <VisualInspectModal
        block={inspectBlock}
        open={Boolean(inspectBlock)}
        onOpenChange={(open) => {
          if (!open) setInspectBlockId(null);
        }}
        onConfirm={confirmVisualBlock}
        onEdit={(b) => {
          setInspectBlockId(null);
          selectBlock(b.id);
          setRightSidebarOpen(true);
          if (b.type === 'chart') setActiveRightTab('charts');
          else if (b.type === 'flowchart' || b.type === 'diagram') setActiveRightTab('flowcharts');
          else setActiveRightTab('properties');
        }}
        onReplaceOrRegenerate={(b) => {
          setInspectBlockId(null);
          selectBlock(b.id);
          setRightSidebarOpen(true);
          if (b.type === 'image') setActiveRightTab('images');
          else if (b.type === 'chart') setActiveRightTab('charts');
          else if (b.type === 'flowchart' || b.type === 'diagram') setActiveRightTab('flowcharts');
          else setActiveRightTab('properties');
        }}
        onDelete={(bid) => {
          setInspectBlockId(null);
          handleDeleteVisualBlock(bid);
        }}
      />

      {/* [V1] SKIPPABLE FIRST-RUN TOUR */}
      {showTour && (
        <div
          role="dialog"
          aria-label="Quick workspace guide"
          className="fixed bottom-4 left-4 lg:left-[264px] z-30 max-w-[320px] bg-light-surface-container-lowest border-2 border-light-primary rounded-md p-gutter-md shadow-lg flex flex-col gap-gutter-xs"
        >
          <span className="font-title text-title-sm text-light-primary">Quick Guide</span>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Review grounded suggestions on the right, click <strong>Show source</strong> to jump to
            the exact text, or press <code>Ctrl+K</code> for commands.
          </p>
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                localStorage.setItem('dp_tour_done', '1');
                setShowTour(false);
              }}
            >
              Got it
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
