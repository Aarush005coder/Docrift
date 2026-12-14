import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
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
import { TiptapTextBlock } from '../components/editor/TiptapTextBlock';
import { VisualBlockCard } from '../components/editor/VisualBlockCard';
import { apiRequest, ApiError } from '../services/apiClient';
import { useEditorStore } from '../store/editorStore';
import type {
  DocumentBlock,
  DocumentContent,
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
        className="opacity-0 group-hover:opacity-100 focus:opacity-100 absolute -left-6 top-1 text-light-outline hover:text-light-primary cursor-grab"
      >
        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
          drag_indicator
        </span>
      </button>
      {children}
    </div>
  );
}

export function DocumentEditorPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const {
    selectedBlockId,
    highlightedSourceBlockId,
    autosaveState,
    autosaveError,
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
  const [activeRightTab, setActiveRightTab] = useState<'visuals' | 'images' | 'design'>('visuals');
  const [mobileTab, setMobileTab] = useState<'document' | 'outline' | 'visuals'>('document');
  const [selectedSuggestionIds, setSelectedSuggestionIds] = useState<string[]>([]);
  const [showFindBar, setShowFindBar] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [showCompare, setShowCompare] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showImportReport, setShowImportReport] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [showHealthReport, setShowHealthReport] = useState(false);
  const [showTour, setShowTour] = useState(() => localStorage.getItem('dp_tour_done') !== '1');
  const [currentStyle, setCurrentStyle] = useState<DocumentStyleKey>('professional');
  const [currentAccent, setCurrentAccent] = useState<string>('#3525CD');

  const saveTimerRef = useRef<number | null>(null);
  const latestVersionRef = useRef<number>(1);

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
      setLocalContent(contentQuery.data.content_json);
      setVersionNumber(contentQuery.data.version_number);
      latestVersionRef.current = contentQuery.data.version_number;
      if (contentQuery.data.theme?.style_key) {
        setCurrentStyle(contentQuery.data.theme.style_key);
      }
      const prefAccent = contentQuery.data.preferences?.accent_color;
      if (typeof prefAccent === 'string') {
        setCurrentAccent(prefAccent);
      }
      setAutosaveState('saved');
    }
  }, [contentQuery.data, setAutosaveState]);

  const persistContent = useCallback(
    async (nextContent: DocumentContent, summary = 'Autosave edit') => {
      if (!id) return;
      if (!navigator.onLine) {
        setAutosaveState('offline', 'You appear offline. Changes stay in this browser until reconnected.');
        return;
      }
      setAutosaveState('saving');
      try {
        const res = await apiRequest<{
          version_number: number;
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
        setLocalContent(res.content_json);
        setAutosaveState('saved');
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          setAutosaveState('conflict', err.message);
        } else {
          setAutosaveState(
            'failed',
            err instanceof ApiError ? err.message : 'Autosave failed. Please retry.',
          );
        }
      }
    },
    [id, setAutosaveState],
  );

  const scheduleAutosave = useCallback(
    (nextContent: DocumentContent, summary = 'Autosave edit') => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      setAutosaveState('saving');
      saveTimerRef.current = window.setTimeout(() => {
        void persistContent(nextContent, summary);
      }, 650);
    },
    [persistContent, setAutosaveState],
  );

  const applyLocalMutation = useCallback(
    (updater: (prev: DocumentContent) => DocumentContent, label: string, immediate = false) => {
      setLocalContent((prev) => {
        if (!prev) return prev;
        pushUndo(prev, label);
        const next = updater(prev);
        if (immediate) {
          void persistContent(next, label);
        } else {
          scheduleAutosave(next, label);
        }
        return next;
      });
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
    mutationFn: (sugId: string) =>
      apiRequest<{ version_number: number }>(`/api/suggestions/${sugId}/accept/`, {
        method: 'POST',
        body: '{}',
      }),
    onSuccess: async () => {
      if (localContent) pushUndo(localContent, 'Accept suggestion');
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
      setShowHistory(false);
      await queryClient.invalidateQueries({ queryKey: ['editor-content', id] });
      await queryClient.invalidateQueries({ queryKey: ['versions', id] });
    },
  });

  const updateThemeMutation = useMutation({
    mutationFn: ({ styleKey, accent }: { styleKey: DocumentStyleKey; accent: string }) =>
      apiRequest(`/api/documents/${id}/`, {
        method: 'PATCH',
        body: JSON.stringify({
          theme_slug: styleKey,
          preferences_json: { style: styleKey, accent_color: accent },
        }),
      }),
  });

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
                  diagram_kind: 'flowchart',
                  title: 'Process Workflow',
                  direction: 'LR',
                  nodes: [
                    { id: 'N1', label: 'Step 1' },
                    { id: 'N2', label: 'Step 2' },
                  ],
                  edges: [{ source: 'N1', target: 'N2', label: '' }],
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

  const jumpToSourceBlock = (blockId: string | undefined) => {
    if (!blockId) return;
    setMobileTab('document');
    highlightSourceBlock(blockId);
    const el = document.getElementById(`block-${blockId}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => highlightSourceBlock(null), 2500);
  };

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

  const importWarnings = contentQuery.data?.import_report?.warnings || [];

  return (
    <div className="min-h-screen bg-light-surface-container-low text-light-on-surface flex flex-col">
      {/* Editor Top Toolbar */}
      <header className="w-full border-b border-light-outline-variant bg-light-surface-container-lowest sticky top-0 z-20">
        <div className="w-full px-gutter-sm md:px-gutter-md h-[52px] md:h-[56px] flex items-center justify-between gap-gutter-sm">
          {/* Left: Back + Title + Autosave Badge */}
          <div className="flex items-center gap-gutter-sm min-w-0">
            <Link
              to="/dashboard"
              aria-label="Back to dashboard"
              className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_back
              </span>
              <span className="hidden sm:inline font-label text-label-md">Docs</span>
            </Link>
            <span className="h-[20px] w-[1px] bg-light-outline-variant hidden sm:inline" />
            <span className="font-title text-title-sm text-light-on-surface truncate max-w-[140px] md:max-w-[220px]">
              {localContent.title}
            </span>
            <Badge
              variant={
                autosaveState === 'saved'
                  ? 'status'
                  : autosaveState === 'saving'
                    ? 'numeric'
                    : 'warning'
              }
            >
              {autosaveState === 'saved'
                ? `Saved · v${versionNumber}`
                : autosaveState === 'saving'
                  ? 'Saving...'
                  : autosaveState === 'offline'
                    ? 'Offline'
                    : autosaveState === 'conflict'
                      ? 'Conflict'
                      : 'Failed'}
            </Badge>
          </div>

          {/* Center: Undo/Redo + Quick Insert (Desktop) */}
          <div className="hidden lg:flex items-center gap-gutter-xs">
            <Button
              variant="icon"
              aria-label="Undo last change"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                undo
              </span>
            </Button>
            <Button
              variant="icon"
              aria-label="Redo last change"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                redo
              </span>
            </Button>
            <span className="h-[20px] w-[1px] bg-light-outline-variant mx-gutter-xs" />
            <Link
              to={`/documents/${id}/images`}
              className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded text-light-on-surface-variant hover:bg-light-surface-container-low font-label text-label-md"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                add_photo_alternate
              </span>
              <span>Images</span>
            </Link>
            <button
              type="button"
              onClick={() => insertQuickBlock('chart')}
              className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded text-light-on-surface-variant hover:bg-light-surface-container-low font-label text-label-md"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                bar_chart
              </span>
              <span>Add Chart</span>
            </button>
            <button
              type="button"
              onClick={() => insertQuickBlock('table')}
              className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded text-light-on-surface-variant hover:bg-light-surface-container-low font-label text-label-md"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                table_chart
              </span>
              <span>Add Table</span>
            </button>
            <button
              type="button"
              onClick={() => insertQuickBlock('flowchart')}
              className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded text-light-on-surface-variant hover:bg-light-surface-container-low font-label text-label-md"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                account_tree
              </span>
              <span>Add Flowchart</span>
            </button>
            <button
              type="button"
              onClick={() => insertQuickBlock('page_break')}
              className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded text-light-on-surface-variant hover:bg-light-surface-container-low font-label text-label-md"
            >
              <span>Page Break</span>
            </button>
          </div>

          {/* Right: Compare, Find, History, Export */}
          <div className="flex items-center gap-gutter-xs shrink-0">
            <Button
              variant="tertiary"
              size="sm"
              className="hidden md:inline-flex"
              onClick={() => setShowFindBar((v) => !v)}
            >
              Find
            </Button>
            <Button
              variant="tertiary"
              size="sm"
              className="hidden md:inline-flex"
              onClick={() => setShowCompare(true)}
            >
              Before / After
            </Button>
            <Button
              variant="tertiary"
              size="sm"
              className="hidden md:inline-flex"
              onClick={() => setShowHistory(true)}
            >
              History
            </Button>
            <Button variant="primary" size="sm" onClick={() => navigate(`/documents/${id}/export`)}>
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                download
              </span>
              <span>Export</span>
            </Button>
          </div>
        </div>

        {/* Mobile Tab Strip (Stitch Mobile Editor) */}
        <div
          role="tablist"
          aria-label="Editor views"
          className="grid grid-cols-3 lg:hidden border-t border-light-outline-variant bg-light-surface-container-lowest"
        >
          {(
            [
              { key: 'document', icon: 'description', label: 'Document' },
              { key: 'outline', icon: 'format_list_bulleted', label: 'Outline' },
              { key: 'visuals', icon: 'tune', label: `Visuals (${pendingSuggestions.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={mobileTab === t.key}
              onClick={() => setMobileTab(t.key)}
              className={`inline-flex items-center justify-center gap-gutter-xs py-gutter-sm font-label text-label-md ${
                mobileTab === t.key
                  ? 'border-b-2 border-light-primary text-light-primary'
                  : 'text-light-on-surface-variant'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                {t.icon}
              </span>
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </header>

      {/* Autosave Conflict / Error / Import Notices */}
      <div className="max-w-[960px] mx-auto w-full px-gutter-md pt-gutter-sm flex flex-col gap-gutter-xs">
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
        {importWarnings.length > 0 && (
          <StatusBanner
            tone="warning"
            message={`Import report: ${importWarnings.length} note(s) recorded during extraction so nothing was dropped silently.`}
            action={
              <Button size="sm" variant="secondary" onClick={() => setShowImportReport(true)}>
                View Report
              </Button>
            }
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
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[240px_1fr_320px]">
        {/* LEFT SIDEBAR: Outline & Approximate Pages */}
        <aside
          aria-label="Document outline and pages"
          className={`${
            mobileTab === 'outline' ? 'flex' : 'hidden lg:flex'
          } bg-light-surface-container-lowest border-r border-light-outline-variant p-gutter-md flex-col justify-between gap-gutter-lg`}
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
                  headings.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => jumpToSourceBlock(h.id)}
                      className="text-left px-gutter-sm py-gutter-xs rounded text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-primary font-body text-body-sm truncate"
                    >
                      {h.text}
                    </button>
                  ))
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
          } p-gutter-md md:p-gutter-xl flex-col items-center gap-gutter-lg overflow-y-auto`}
        >
          <article
            aria-label="Document page preview"
            style={{
              fontFamily: currentStyle === 'academic' ? 'Georgia, serif' : undefined,
              borderTop: currentStyle === 'creative' ? `4px solid ${currentAccent}` : undefined,
            }}
            className={`w-full max-w-[660px] bg-light-surface-container-lowest border border-light-outline-variant rounded-sm doc-paper-shadow py-gutter-xl flex flex-col gap-gutter-md ${
              currentStyle === 'minimal' ? 'px-gutter-lg md:px-[64px]' : 'px-gutter-lg md:px-[56px]'
            }`}
          >
            <div className="flex items-center justify-between pb-gutter-sm border-b border-light-outline-variant">
              <span className="font-body text-body-sm text-light-on-surface-variant">
                {localContent.title}
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant capitalize">
                {currentStyle}
              </span>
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
                <div className="flex flex-col gap-gutter-md">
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
                            onSelect={() => selectBlock(blk.id)}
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
                            onReplaceImage={() => setActiveRightTab('images')}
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

        {/* RIGHT SIDEBAR: Suggestions, Images, Design */}
        <aside
          aria-label="Visual suggestions and design settings"
          className={`${
            mobileTab === 'visuals' ? 'flex' : 'hidden lg:flex'
          } bg-light-surface-container-lowest border-l border-light-outline-variant p-gutter-md flex-col gap-gutter-lg`}
        >
          <div
            role="tablist"
            aria-label="Inspector sections"
            className="grid grid-cols-3 bg-light-surface-container p-gutter-xs rounded border border-light-outline-variant"
          >
            {(
              [
                { key: 'visuals', label: 'Visuals' },
                { key: 'images', label: 'Images' },
                { key: 'design', label: 'Design' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                role="tab"
                aria-selected={activeRightTab === tab.key}
                onClick={() => setActiveRightTab(tab.key)}
                className={`px-gutter-sm py-gutter-xs rounded-sm font-label text-label-md transition-colors ${
                  activeRightTab === tab.key
                    ? 'bg-light-surface-container-lowest text-light-on-surface'
                    : 'text-light-on-surface-variant hover:text-light-on-surface'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* PANEL 1: SUGGESTED VISUALS */}
          {activeRightTab === 'visuals' && (
            <div className="flex flex-col gap-gutter-md">
              <div className="flex items-center justify-between">
                <span className="font-title text-title-sm text-light-on-surface">
                  Suggested Visuals
                </span>
                <Badge variant="numeric">{pendingSuggestions.length}</Badge>
              </div>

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

              {pendingSuggestions.length === 0 ? (
                <p className="font-body text-body-sm text-light-on-surface-variant p-gutter-md rounded border border-light-outline-variant bg-light-surface text-center">
                  All visual suggestions reviewed.
                </p>
              ) : (
                <div className="flex flex-col gap-gutter-md">
                  {pendingSuggestions.map((sug) => {
                    const checked = selectedSuggestionIds.includes(sug.id);
                    return (
                      <article
                        key={sug.id}
                        className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-xs"
                      >
                        <header className="flex items-start justify-between gap-gutter-xs">
                          <label className="flex items-start gap-gutter-xs cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedSuggestionIds((prev) =>
                                  checked ? prev.filter((x) => x !== sug.id) : [...prev, sug.id],
                                )
                              }
                              className="mt-1"
                            />
                            <h3 className="font-title text-title-sm text-light-on-surface">
                              {sug.title}
                            </h3>
                          </label>
                          <Badge variant="status">
                            {Math.round(sug.confidence_score * 100)}%
                          </Badge>
                        </header>

                        <p className="font-body text-body-sm text-light-on-surface-variant">
                          <strong>Why this:</strong> {sug.recommendation_reason}
                        </p>

                        {sug.preview_url && (
                          <img
                            src={sug.preview_url}
                            alt={sug.title}
                            className="w-full max-h-[120px] object-contain rounded border border-light-outline-variant bg-white"
                          />
                        )}

                        <div className="flex flex-wrap items-center gap-gutter-xs pt-gutter-xs">
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => acceptSuggestion.mutate(sug.id)}
                          >
                            Accept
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
                            Dismiss
                          </Button>
                        </div>
                      </article>
                    );
                  })}
                </div>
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
                        src={asset.file_url}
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

          {/* PANEL 3: DESIGN & PROPERTIES */}
          {activeRightTab === 'design' && (
            <div className="flex flex-col gap-gutter-md">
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
                  Design Settings
                </span>
                <label className="flex items-center justify-between gap-gutter-sm font-body text-body-sm text-light-on-surface-variant">
                  Document Style
                  <select
                    aria-label="Document style"
                    value={currentStyle}
                    onChange={(e) => {
                      const next = e.target.value as DocumentStyleKey;
                      setCurrentStyle(next);
                      updateThemeMutation.mutate({ styleKey: next, accent: currentAccent });
                    }}
                    className="rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface font-label text-label-md py-gutter-xs px-gutter-sm"
                  >
                    <option value="professional">Professional</option>
                    <option value="academic">Academic</option>
                    <option value="minimal">Minimal</option>
                    <option value="creative">Creative</option>
                  </select>
                </label>

                <div className="flex items-center justify-between gap-gutter-sm">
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
                          updateThemeMutation.mutate({
                            styleKey: currentStyle,
                            accent: sw.hex,
                          });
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

      {/* VERSION HISTORY MODAL */}
      <Dialog.Root open={showHistory} onOpenChange={setShowHistory}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/30 z-40" />
          <Dialog.Content className="fixed right-0 top-0 bottom-0 w-[92vw] max-w-[380px] z-50 bg-light-surface-container-lowest border-l border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-md overflow-y-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-gutter-sm">
              <Dialog.Title className="font-headline text-headline-sm">
                Version History
              </Dialog.Title>
              <Button size="sm" variant="tertiary" onClick={() => setShowHistory(false)}>
                Close
              </Button>
            </div>
            <div className="flex flex-col gap-gutter-sm">
              {(versionsQuery.data?.results || []).map((v) => (
                <div
                  key={v.id}
                  className="border border-light-outline-variant rounded p-gutter-sm flex items-center justify-between gap-gutter-sm"
                >
                  <div>
                    <p className="font-title text-title-sm">
                      v{v.version_number} · {v.kind === 'original' ? 'Original' : 'Edit'}
                    </p>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      {v.summary}
                    </p>
                  </div>
                  {v.version_number !== versionNumber && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => restoreVersionMutation.mutate(v.id)}
                    >
                      Restore
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* IMPORT REPORT MODAL */}
      <Dialog.Root open={showImportReport} onOpenChange={setShowImportReport}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/30 z-40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[92vw] max-w-[480px] z-50 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md">
            <Dialog.Title className="font-headline text-headline-sm">Import Report</Dialog.Title>
            <div className="flex flex-col gap-gutter-xs font-body text-body-sm">
              {importWarnings.map((w, i) => (
                <div key={i} className="p-gutter-sm rounded bg-warning-container text-on-warning-container">
                  <strong>{w.element_type}:</strong> {w.reason}
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <Button size="sm" onClick={() => setShowImportReport(false)}>
                Close
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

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

      {/* [V1] SKIPPABLE FIRST-RUN TOUR */}
      {showTour && (
        <div
          role="dialog"
          aria-label="Quick workspace guide"
          className="fixed bottom-4 right-4 z-30 max-w-[320px] bg-light-surface-container-lowest border-2 border-light-primary rounded-md p-gutter-md shadow-lg flex flex-col gap-gutter-xs"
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
