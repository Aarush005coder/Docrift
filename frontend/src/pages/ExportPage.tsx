import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCircle2,
  Maximize2,
  Minimize2,
  PanelRightOpen,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { AppHeader } from '../components/layout/AppHeader';
import {
  ExportFormattingSidebar,
  type FormattingTabKey,
} from '../components/editor/ExportFormattingSidebar';
import { FlowchartSvgRenderer } from '../components/editor/FlowchartSvgRenderer';
import { RichSelectionToolbar } from '../components/editor/RichSelectionToolbar';
import {
  TiptapTextBlock,
  type ActiveRichEditorInfo,
} from '../components/editor/TiptapTextBlock';
import {
  VisualInspectModal,
  getVisualStatusInfo,
  getVisualTypeLabel,
} from '../components/editor/VisualInspectModal';
import { useAuth } from '../features/auth/AuthProvider';
import {
  BASE_DOCUMENT_SETTINGS,
  DEFAULT_FORMATTING_BY_STYLE,
  SEMANTIC_STYLE_PRESETS,
  getRecentColors,
  getRecentFonts,
  pushRecentColor,
  pushRecentFont,
  readSelectionFormattingState,
  tiptapDocToBlockUpdate,
} from '../features/formatting/formattingCatalog';
import {
  paginateDocumentBlocks,
  resolvePageGeometryPx,
} from '../features/formatting/pageLayout';
import { apiDownloadBlob, apiRequest, ApiError, resolveApiUrl } from '../services/apiClient';
import { useEditorStore } from '../store/editorStore';
import type {
  DocumentBlock,
  DocumentContent,
  DocumentFormattingSettings,
  DocumentStyleKey,
  DocumentSummary,
  ElementStyleMeta,
  ExportJob,
  ParagraphFormatMeta,
  SemanticTextRole,
  TextAlignment,
} from '../types/docupolish';

interface ChecklistResponse {
  pdf_available: boolean;
  warnings: Array<{ code: string; block_id: string; message: string }>;
}

const SIDEBAR_SESSION_KEY = 'docupolish_export_right_sidebar_open';

function readInitialSidebarState(): boolean {
  try {
    const val = sessionStorage.getItem(SIDEBAR_SESSION_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

function resolveDocSettings(doc: DocumentSummary | undefined): DocumentFormattingSettings {
  const style: DocumentStyleKey = doc?.theme?.style_key || 'professional';
  const prefs = (doc?.preferences_json || {}) as Record<string, unknown>;
  const rawFormat =
    prefs.formatting_settings && typeof prefs.formatting_settings === 'object'
      ? (prefs.formatting_settings as Partial<DocumentFormattingSettings>)
      : {};
  const styleDefaults = DEFAULT_FORMATTING_BY_STYLE[style] || {};

  const legacyMargin = prefs.page_margins;
  const normalizedMargin =
    legacyMargin === 'narrow' ||
    legacyMargin === 'standard' ||
    legacyMargin === 'wide' ||
    legacyMargin === 'normal' ||
    legacyMargin === 'moderate' ||
    legacyMargin === 'custom'
      ? legacyMargin
      : 'normal';

  const rawPageSize = prefs.page_size;
  const normalizedPageSize =
    rawPageSize === 'Letter' || rawPageSize === 'A4' || rawPageSize === 'Custom'
      ? rawPageSize
      : 'A4';

  const rawOrientation =
    rawFormat.orientation ||
    (String(prefs.orientation || 'portrait').toLowerCase() === 'landscape'
      ? 'landscape'
      : 'portrait');

  return {
    ...BASE_DOCUMENT_SETTINGS,
    ...styleDefaults,
    ...rawFormat,
    style,
    orientation: rawOrientation,
    page_size: rawFormat.page_size || normalizedPageSize,
    page_margins: rawFormat.page_margins || normalizedMargin,
    accent_color:
      rawFormat.accent_color ||
      (typeof prefs.accent_color === 'string' ? prefs.accent_color : '') ||
      styleDefaults.accent_color ||
      BASE_DOCUMENT_SETTINGS.accent_color,
    custom_margins_mm:
      rawFormat.custom_margins_mm || BASE_DOCUMENT_SETTINGS.custom_margins_mm,
  };
}

export function ExportPage() {
  const { id } = useParams<{ id: string }>();
  const { user, logout, refreshUser } = useAuth();
  const queryClient = useQueryClient();
  const centerScrollRef = useRef<HTMLDivElement>(null);

  const [activeJob, setActiveJob] = useState<ExportJob | null>(null);
  const [downloadingJobId, setDownloadingJobId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activePage, setActivePage] = useState<number>(1);
  const [rightSidebarOpen, setRightSidebarOpen] = useState<boolean>(readInitialSidebarState);
  const [activeTab, setActiveTab] = useState<FormattingTabKey>('text');
  const [mobilePane, setMobilePane] = useState<'preview' | 'format' | 'outline'>('preview');
  const [applyScope, setApplyScope] = useState<'selection' | 'document'>('selection');

  const [docContent, setDocContent] = useState<DocumentContent | null>(null);
  const docContentRef = useRef<DocumentContent | null>(null);
  const [versionNumber, setVersionNumber] = useState<number>(1);
  const versionRef = useRef<number>(1);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const autosaveTimerRef = useRef<number | null>(null);
  const dirtyContentRef = useRef<DocumentContent | null>(null);

  const [docSettings, setDocSettings] = useState<DocumentFormattingSettings>(BASE_DOCUMENT_SETTINGS);
  const settingsTimerRef = useRef<number | null>(null);
  const dirtySettingsRef = useRef<DocumentFormattingSettings | null>(null);

  const [activeEditorInfo, setActiveEditorInfo] = useState<ActiveRichEditorInfo | null>(null);
  const [selectionTick, setSelectionTick] = useState(0);
  const [recentFonts, setRecentFonts] = useState<string[]>(getRecentFonts);
  const [recentColors, setRecentColors] = useState<string[]>(getRecentColors);
  const [pdfZoomPct, setPdfZoomPct] = useState<number>(100);
  const [pdfZoomMode, setPdfZoomMode] = useState<'manual' | 'fit-width' | 'fit-page'>('manual');
  const [scrollViewportBox, setScrollViewportBox] = useState<{ w: number; h: number }>({
    w: 0,
    h: 0,
  });
  const [isPreviewFullscreen, setIsPreviewFullscreen] = useState<boolean>(false);
  const [inspectBlockId, setInspectBlockId] = useState<string | null>(null);

  const {
    selectedBlockId,
    selectBlock,
    autosaveState,
    lastSavedAt,
    setAutosaveState,
    undoStack,
    redoStack,
    pushUndo,
    popUndo,
    popRedo,
    resetHistory,
  } = useEditorStore();

  useEffect(() => {
    resetHistory();
    return () => {
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
      if (settingsTimerRef.current) window.clearTimeout(settingsTimerRef.current);
    };
  }, [id, resetHistory]);

  const toggleRightSidebar = useCallback((open: boolean) => {
    setRightSidebarOpen(open);
    try {
      sessionStorage.setItem(SIDEBAR_SESSION_KEY, String(open));
    } catch {
      // ignore storage errors
    }
  }, []);

  const docQuery = useQuery<{ document: DocumentSummary }>({
    queryKey: ['document', id],
    queryFn: () => apiRequest(`/api/documents/${id}/`),
    enabled: Boolean(id),
  });

  const contentQuery = useQuery<{
    version_number: number;
    content_json: DocumentContent;
    preferences?: Record<string, unknown>;
  }>({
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

  useEffect(() => {
    if (contentQuery.data && !docContentRef.current) {
      docContentRef.current = contentQuery.data.content_json;
      setDocContent(contentQuery.data.content_json);
      setVersionNumber(contentQuery.data.version_number);
      versionRef.current = contentQuery.data.version_number;
      setAutosaveState('saved', null, new Date().toISOString());
      const contentFmt = contentQuery.data.preferences?.formatting_settings as
        | Partial<DocumentFormattingSettings>
        | undefined;
      if (contentFmt && typeof contentFmt === 'object') {
        setDocSettings((prev) => ({
          ...prev,
          ...contentFmt,
          heading_styles: {
            ...(prev.heading_styles || {}),
            ...(contentFmt.heading_styles || {}),
          },
        }));
      }
    }
  }, [contentQuery.data, setAutosaveState]);

  useEffect(() => {
    if (docQuery.data?.document) {
      setDocSettings(resolveDocSettings(docQuery.data.document));
    }
  }, [docQuery.data]);

  const persistContentNow = useCallback(
    async (nextContent: DocumentContent, summary: string) => {
      if (!id) return;
      dirtyContentRef.current = null;
      const job = saveChainRef.current.then(async () => {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          dirtyContentRef.current = nextContent;
          setAutosaveState('offline', 'Offline — changes stay cached until reconnected.');
          return;
        }
        setAutosaveState('saving');
        try {
          const res = await apiRequest<{
            version_number: number;
            saved_at?: string;
            content_json: DocumentContent;
          }>(`/api/documents/${id}/content/`, {
            method: 'PUT',
            body: JSON.stringify({
              version_number: versionRef.current,
              content_json: nextContent,
              summary,
            }),
          });
          versionRef.current = res.version_number;
          setVersionNumber(res.version_number);
          setAutosaveState('saved', null, res.saved_at || new Date().toISOString());
          queryClient.invalidateQueries({ queryKey: ['export-checklist', id] });
          queryClient.invalidateQueries({ queryKey: ['versions', id] });
          queryClient.invalidateQueries({ queryKey: ['history'] });
        } catch (err) {
          dirtyContentRef.current = nextContent;
          if (err instanceof ApiError && err.status === 409) {
            setAutosaveState('conflict', err.message);
          } else if (typeof navigator !== 'undefined' && !navigator.onLine) {
            setAutosaveState('offline', 'Offline — retry saving when back online.');
          } else {
            setAutosaveState('failed', err instanceof Error ? err.message : 'Autosave failed.');
          }
          throw err;
        }
      });
      saveChainRef.current = job.catch(() => undefined);
      await job;
    },
    [id, queryClient, setAutosaveState],
  );

  const scheduleContentSave = useCallback(
    (nextContent: DocumentContent, summary: string) => {
      dirtyContentRef.current = nextContent;
      setAutosaveState('unsaved');
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = window.setTimeout(() => {
        autosaveTimerRef.current = null;
        void persistContentNow(nextContent, summary);
      }, 450);
    },
    [persistContentNow, setAutosaveState],
  );

  useEffect(() => {
    const onOnline = () => {
      if (dirtyContentRef.current) {
        void persistContentNow(dirtyContentRef.current, 'Reconnected formatting save');
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [persistContentNow]);

  const persistSettingsMutation = useMutation({
    mutationFn: (nextSettings: DocumentFormattingSettings) => {
      const existingPrefs = docQuery.data?.document.preferences_json || {};
      return apiRequest(`/api/documents/${id}/`, {
        method: 'PATCH',
        body: JSON.stringify({
          theme_slug: nextSettings.style,
          preferences_json: {
            ...existingPrefs,
            style: nextSettings.style,
            page_size: nextSettings.page_size,
            page_margins: nextSettings.page_margins,
            accent_color: nextSettings.accent_color,
            body_font_size: Math.round(nextSettings.body_font_size_pt * 1.27),
            section_spacing: nextSettings.section_spacing,
            line_height: nextSettings.default_line_height,
            formatting_settings: nextSettings,
          },
        }),
      });
    },
    onSuccess: () => {
      dirtySettingsRef.current = null;
      queryClient.invalidateQueries({ queryKey: ['document', id] });
    },
  });

  const handleUpdateDocSettings = useCallback(
    (patch: Partial<DocumentFormattingSettings>, applyThemePreset?: DocumentStyleKey) => {
      setDocSettings((prev) => {
        const presetOverrides = applyThemePreset
          ? DEFAULT_FORMATTING_BY_STYLE[applyThemePreset] || {}
          : {};
        const next: DocumentFormattingSettings = {
          ...prev,
          ...presetOverrides,
          ...patch,
          style: applyThemePreset ?? patch.style ?? prev.style,
        };
        dirtySettingsRef.current = next;
        if (settingsTimerRef.current) window.clearTimeout(settingsTimerRef.current);
        settingsTimerRef.current = window.setTimeout(() => {
          settingsTimerRef.current = null;
          persistSettingsMutation.mutate(next);
        }, 300);
        return next;
      });
    },
    [persistSettingsMutation],
  );

  const flushPendingSaves = useCallback(async () => {
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    if (dirtyContentRef.current) {
      await persistContentNow(dirtyContentRef.current, 'Formatting edit before export');
    } else {
      await saveChainRef.current;
    }
    if (settingsTimerRef.current) {
      window.clearTimeout(settingsTimerRef.current);
      settingsTimerRef.current = null;
    }
    if (dirtySettingsRef.current) {
      await persistSettingsMutation.mutateAsync(dirtySettingsRef.current);
    }
  }, [persistContentNow, persistSettingsMutation]);

  const exportMutation = useMutation({
    mutationFn: async (format: 'docx' | 'pdf') => {
      await flushPendingSaves();
      return apiRequest<ExportJob>(`/api/documents/${id}/export/`, {
        method: 'POST',
        body: JSON.stringify({ format }),
      });
    },
    onSuccess: (job) => {
      setErrorMsg(null);
      setActiveJob(job);
      queryClient.invalidateQueries({ queryKey: ['export-history', id] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Export failed. Please try again.');
    },
  });

  const handleDownloadExport = useCallback(
    async (job: ExportJob) => {
      if (!job.download_url) return;
      setErrorMsg(null);
      setDownloadingJobId(job.id);
      try {
        await apiDownloadBlob(
          job.download_url,
          job.output_filename || `document.${job.export_format}`,
        );
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.code === 'not_authenticated')) {
          await refreshUser().catch(() => {});
        }
        setErrorMsg(
          err instanceof ApiError
            ? err.message
            : 'Unable to download exported file. Please try again.',
        );
      } finally {
        setDownloadingJobId(null);
      }
    },
    [refreshUser],
  );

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

  const mutateContent = useCallback(
    (
      updater: (blocks: DocumentBlock[]) => DocumentBlock[],
      label: string,
      skipUndo = false,
    ) => {
      const prev = docContentRef.current;
      if (!prev) return;
      if (!skipUndo) pushUndo(prev, label);
      const next: DocumentContent = {
        ...prev,
        blocks: updater(prev.blocks),
      };
      docContentRef.current = next;
      setDocContent(next);
      scheduleContentSave(next, label);
    },
    [pushUndo, scheduleContentSave],
  );

  const handleUpdateBlock = useCallback(
    (blockId: string, patch: Partial<DocumentBlock>, label = 'Edit block') => {
      mutateContent(
        (blocks) =>
          blocks.map((b) => {
            if (b.id !== blockId) return b;
            const isVisual = [
              'image',
              'table',
              'chart',
              'flowchart',
              'diagram',
              'timeline',
              'callout',
            ].includes(b.type);
            const resetConfirm: Partial<DocumentBlock> =
              isVisual && !('is_confirmed' in patch)
                ? {
                    is_confirmed: false,
                    confirmed_at: null,
                    updated_at: new Date().toISOString(),
                  }
                : { updated_at: new Date().toISOString() };
            return { ...b, ...patch, ...resetConfirm };
          }),
        label,
      );
    },
    [mutateContent],
  );

  const visualBlocks = useMemo(
    () =>
      (docContent?.blocks || []).filter((b) =>
        ['image', 'table', 'chart', 'flowchart', 'diagram', 'timeline', 'callout'].includes(
          b.type,
        ),
      ),
    [docContent],
  );

  const inspectBlock = useMemo(
    () => (docContent?.blocks || []).find((b) => b.id === inspectBlockId) || null,
    [docContent, inspectBlockId],
  );

  const confirmVisualBlock = useCallback(
    (bid: string) => {
      const prev = docContentRef.current;
      if (!prev) return;
      const nowIso = new Date().toISOString();
      pushUndo(prev, 'Confirm visual element');
      const next: DocumentContent = {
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
      };
      docContentRef.current = next;
      setDocContent(next);
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      void persistContentNow(next, 'Confirm visual element');
    },
    [persistContentNow, pushUndo],
  );

  const confirmAllVisuals = useCallback(() => {
    const prev = docContentRef.current;
    if (!prev) return;
    const nowIso = new Date().toISOString();
    pushUndo(prev, 'Confirm all valid visuals');
    const next: DocumentContent = {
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
    };
    docContentRef.current = next;
    setDocContent(next);
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    void persistContentNow(next, 'Confirm all valid visuals');
  }, [persistContentNow, pushUndo]);

  const retryFailedVisual = useCallback(
    (bid: string) => {
      const prev = docContentRef.current;
      if (!prev) return;
      const nowIso = new Date().toISOString();
      const next: DocumentContent = {
        ...prev,
        blocks: prev.blocks.map((b) =>
          b.id === bid
            ? {
                ...b,
                render_status: 'ready',
                is_confirmed: false,
                confirmed_at: null,
                updated_at: nowIso,
              }
            : b,
        ),
      };
      docContentRef.current = next;
      setDocContent(next);
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      void persistContentNow(next, 'Retry visual rendering');
    },
    [persistContentNow],
  );

  useEffect(() => {
    if (!isPreviewFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsPreviewFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isPreviewFullscreen]);

  const handleUndo = useCallback(() => {
    const cur = docContentRef.current;
    if (!cur) return;
    const prev = popUndo(cur);
    if (!prev) return;
    docContentRef.current = prev.content;
    setDocContent(prev.content);
    scheduleContentSave(prev.content, `Undo: ${prev.label}`);
  }, [popUndo, scheduleContentSave]);

  const handleRedo = useCallback(() => {
    const cur = docContentRef.current;
    if (!cur) return;
    const next = popRedo(cur);
    if (!next) return;
    docContentRef.current = next.content;
    setDocContent(next.content);
    scheduleContentSave(next.content, `Redo: ${next.label}`);
  }, [popRedo, scheduleContentSave]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const inTiptap =
        e.target instanceof HTMLElement && Boolean(e.target.closest('.ProseMirror'));
      if (inTiptap) return;
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const blocks = useMemo(() => docContent?.blocks || [], [docContent?.blocks]);
  const docTitle = docContent?.title || docQuery.data?.document.title || 'Document';
  const pages = useMemo(
    () => paginateDocumentBlocks(blocks, docSettings, docTitle),
    [blocks, docSettings, docTitle],
  );

  const selectedBlock = useMemo(
    () => blocks.find((b) => b.id === selectedBlockId) || null,
    [blocks, selectedBlockId],
  );

  const activeEditor = activeEditorInfo?.editor || null;
  const activeBlockForEditor = useMemo(() => {
    if (activeEditorInfo) {
      return blocks.find((b) => b.id === activeEditorInfo.blockId) || null;
    }
    return selectedBlock;
  }, [activeEditorInfo, blocks, selectedBlock]);

  const selectionState = useMemo(() => {
    void selectionTick;
    return readSelectionFormattingState(activeEditor, activeBlockForEditor, docSettings);
  }, [activeEditor, activeBlockForEditor, docSettings, selectionTick]);

  // Execute Tiptap command WITHOUT losing selection or scrolling the viewport
  const runEditorCommand = useCallback(
    (label: string, fn: (ed: NonNullable<ActiveRichEditorInfo['editor']>) => void) => {
      if (!activeEditorInfo || !activeBlockForEditor) return false;
      const { editor: ed, selectionFrom, selectionTo, blockId } = activeEditorInfo;
      const targetBlock = blocks.find((b) => b.id === blockId) || activeBlockForEditor;

      if (docContent) pushUndo(docContent, label);
      ed.chain().focus(null, { scrollIntoView: false }).setTextSelection({
        from: Math.min(selectionFrom, ed.state.doc.content.size),
        to: Math.min(selectionTo, ed.state.doc.content.size),
      });
      fn(ed);

      const newSel = ed.state.selection;
      let coords = activeEditorInfo.coords;
      if (newSel.to > newSel.from) {
        try {
          const s = ed.view.coordsAtPos(newSel.from);
          const e = ed.view.coordsAtPos(newSel.to);
          coords = {
            top: Math.min(s.top, e.top),
            left: (s.left + e.left) / 2,
            bottom: Math.max(s.bottom, e.bottom),
          };
        } catch {
          // keep prior coords
        }
      }
      setActiveEditorInfo({
        blockId,
        editor: ed,
        selectionFrom: newSel.from,
        selectionTo: newSel.to,
        coords,
      });
      setSelectionTick((t) => t + 1);

      const update = tiptapDocToBlockUpdate(targetBlock, ed);
      mutateContent(
        (curBlocks) => curBlocks.map((b) => (b.id === blockId ? { ...b, ...update } : b)),
        label,
        true,
      );
      return true;
    },
    [activeEditorInfo, activeBlockForEditor, blocks, docContent, mutateContent, pushUndo],
  );

  const handleSetFontFamily = (font: string) => {
    setRecentFonts(pushRecentFont(font));
    if (applyScope === 'document' || !activeEditorInfo) {
      handleUpdateDocSettings({ default_font_family: font });
      return;
    }
    runEditorCommand('Change font family', (ed) => ed.chain().setFontFamily(font).run());
  };

  const handleSetFontSizePt = (pt: number) => {
    if (applyScope === 'document' || !activeEditorInfo) {
      handleUpdateDocSettings({ body_font_size_pt: pt });
      return;
    }
    runEditorCommand('Change font size', (ed) => ed.chain().setFontSize(`${pt}pt`).run());
  };

  const handleSetFontWeight = (weight: number) => {
    runEditorCommand('Change font weight', (ed) => {
      if (weight >= 700) {
        ed.chain().setBold().setFontWeight(String(weight)).run();
      } else {
        ed.chain().unsetBold().setFontWeight(String(weight)).run();
      }
    });
  };

  const handleSetColor = (hex: string) => {
    setRecentColors(pushRecentColor(hex));
    if (applyScope === 'document' || !activeEditorInfo) {
      handleUpdateDocSettings({ heading_color: hex });
      return;
    }
    runEditorCommand('Change text color', (ed) => ed.chain().setColor(hex).run());
  };

  const handleApplySemanticRole = (role: SemanticTextRole) => {
    const preset = SEMANTIC_STYLE_PRESETS.find((p) => p.role === role);
    if (!preset || !activeBlockForEditor) return;

    if (preset.blockType === 'callout') {
      mutateContent(
        (cur) =>
          cur.map((b) =>
            b.id === activeBlockForEditor.id
              ? {
                  ...b,
                  type: 'callout',
                  caption: b.caption || 'Key Takeaway',
                  meta: {
                    ...(b.meta || {}),
                    paragraph_format: {
                      ...((b.meta as { paragraph_format?: ParagraphFormatMeta } | undefined)
                        ?.paragraph_format || {}),
                      semantic_role: 'callout',
                    },
                  },
                }
              : b,
          ),
        'Convert to Callout',
      );
      return;
    }

    if (activeEditorInfo && activeBlockForEditor.type !== 'callout') {
      runEditorCommand(`Apply ${preset.label}`, (ed) => {
        const ch = ed.chain();
        if (preset.blockType === 'heading' && preset.level) {
          ch.setHeading({ level: preset.level as 1 | 2 | 3 | 4 | 5 | 6 });
        } else {
          ch.setParagraph();
        }
        ch.setSemanticRole(role)
          .selectAll()
          .setFontSize(`${preset.fontSizePt}pt`)
          .setFontWeight(String(preset.fontWeight))
          .setParagraphSpacing({
            spaceBeforePt: preset.spaceBeforePt,
            spaceAfterPt: preset.spaceAfterPt,
          })
          .setParagraphLineHeight(String(preset.lineSpacing))
          .setParagraphIndent({ indentLeftPt: preset.indentLeftPt || 0 });
        if (preset.italic) ch.setItalic();
        else ch.unsetItalic();
        ch.run();
      });
    } else {
      mutateContent(
        (cur) =>
          cur.map((b) =>
            b.id === activeBlockForEditor.id
              ? {
                  ...b,
                  type: preset.blockType,
                  level: preset.level ?? null,
                  meta: {
                    ...(b.meta || {}),
                    rich_runs: [
                      {
                        text: b.text,
                        font_size_pt: preset.fontSizePt,
                        font_weight: preset.fontWeight,
                        italic: Boolean(preset.italic),
                      },
                    ],
                    paragraph_format: {
                      semantic_role: role,
                      space_before_pt: preset.spaceBeforePt,
                      space_after_pt: preset.spaceAfterPt,
                      line_spacing: preset.lineSpacing,
                      indent_left_pt: preset.indentLeftPt || 0,
                    },
                  },
                }
              : b,
          ),
        `Convert to ${preset.label}`,
      );
    }
  };

  const handleResetBlockStyle = () => {
    if (!activeBlockForEditor) return;
    runEditorCommand('Reset block formatting', (ed) =>
      ed
        .chain()
        .selectAll()
        .unsetAllMarks()
        .setTextAlign('left')
        .setParagraphLineHeight(String(docSettings.default_line_height))
        .setParagraphSpacing({ spaceBeforePt: 0, spaceAfterPt: docSettings.paragraph_spacing_pt })
        .setParagraphIndent({ indentLeftPt: 0, indentRightPt: 0, firstLineIndentPt: 0 })
        .setTextDirection('ltr')
        .run(),
    );
  };

  const handleApplyToEntireDocument = () => {
    mutateContent(
      (cur) =>
        cur.map((b) => {
          if (!['heading', 'paragraph', 'callout'].includes(b.type)) return b;
          const nextMeta = { ...(b.meta || {}) } as Record<string, unknown>;
          delete nextMeta.rich_runs;
          nextMeta.paragraph_format = {
            line_spacing: docSettings.default_line_height,
            space_after_pt: docSettings.paragraph_spacing_pt,
          };
          return { ...b, meta: nextMeta };
        }),
      'Apply document defaults globally',
    );
    setActiveEditorInfo(null);
  };

  const outlineHeadings = useMemo(() => {
    const entries: Array<{ id: string; text: string; pageNumber: number }> = [];
    for (const pg of pages) {
      for (const item of pg.entries) {
        const b = item.block;
        if (b.type === 'heading' && b.text.trim()) {
          entries.push({ id: item.sourceBlockId, text: b.text, pageNumber: pg.pageNumber });
        }
      }
    }
    return entries;
  }, [pages]);

  useEffect(() => {
    const rootEl = centerScrollRef.current;
    if (!rootEl || typeof IntersectionObserver === 'undefined') return;
    const pageEls = rootEl.querySelectorAll<HTMLElement>('[data-export-page]');
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const p = Number(entry.target.getAttribute('data-export-page'));
            if (p >= 1) setActivePage(p);
          }
        }
      },
      { root: rootEl, threshold: 0.45 },
    );
    pageEls.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [pages]);

  const jumpToPage = (pageNum: number) => {
    setActivePage(pageNum);
    const el = document.getElementById(`export-page-${pageNum}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const chartFlowCount = blocks.filter((b) =>
    ['chart', 'flowchart', 'diagram', 'timeline'].includes(b.type),
  ).length;
  const imageCount = blocks.filter((b) => b.type === 'image').length;
  const tableCount = blocks.filter((b) => b.type === 'table').length;
  const pdfAvailable = checklistQuery.data?.pdf_available ?? false;
  const warnings = checklistQuery.data?.warnings || [];
  const isExporting =
    exportMutation.isPending || activeJob?.status === 'queued' || activeJob?.status === 'running';
  const styleLabel = docSettings.style.charAt(0).toUpperCase() + docSettings.style.slice(1);
  const audienceLabel = String(
    docQuery.data?.document.preferences_json?.audience || 'General Readers',
  );

  const appliedTpl = docQuery.data?.document.preferences_json?.applied_template as
    | { name?: string; version?: string }
    | undefined;
  const baseGeom = useMemo(() => resolvePageGeometryPx(docSettings), [docSettings]);
  const basePageW = pages[0]?.geometry.widthPx ?? baseGeom.widthPx;
  const basePageH = pages[0]?.geometry.heightPx ?? baseGeom.heightPx;

  useEffect(() => {
    const el = centerScrollRef.current;
    if (!el) return;
    const measureViewport = () => {
      setScrollViewportBox({ w: el.clientWidth, h: el.clientHeight });
    };
    measureViewport();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measureViewport);
    ro.observe(el);
    return () => ro.disconnect();
  }, [rightSidebarOpen, isPreviewFullscreen, mobilePane]);

  const computePdfFitWidthPct = useCallback(() => {
    if (scrollViewportBox.w <= 120) return 100;
    const availW = Math.max(240, scrollViewportBox.w - 48);
    return Math.max(25, Math.min(180, Math.floor((availW / basePageW) * 100)));
  }, [basePageW, scrollViewportBox.w]);

  const computePdfFitPagePct = useCallback(() => {
    if (scrollViewportBox.w <= 120 || scrollViewportBox.h <= 120) return 75;
    const availW = Math.max(240, scrollViewportBox.w - 48);
    const availH = Math.max(200, scrollViewportBox.h - 110);
    const scale = Math.min(availW / basePageW, availH / basePageH);
    return Math.max(25, Math.min(150, Math.floor(scale * 100)));
  }, [basePageH, basePageW, scrollViewportBox.h, scrollViewportBox.w]);

  useEffect(() => {
    if (pdfZoomMode === 'fit-width') {
      setPdfZoomPct(computePdfFitWidthPct());
    } else if (pdfZoomMode === 'fit-page') {
      setPdfZoomPct(computePdfFitPagePct());
    }
  }, [pdfZoomMode, computePdfFitWidthPct, computePdfFitPagePct]);

  const zoomScale = pdfZoomPct / 100;

  return (
    <div className="min-h-screen overflow-x-clip lg:h-[100dvh] lg:overflow-hidden bg-light-surface-container-low text-light-on-surface flex flex-col">
      <AppHeader
        activeStep={3}
        userEmail={user?.email}
        onLogout={logout}
        rightSlot={
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            {!rightSidebarOpen && (
              <button
                type="button"
                aria-label="Open formatting and export sidebar"
                aria-expanded={false}
                onClick={() => toggleRightSidebar(true)}
                className="hidden lg:inline-flex items-center gap-1.5 px-3 h-9 rounded-md bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container shrink-0 whitespace-nowrap"
              >
                <PanelRightOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Format &amp; Export</span>
              </button>
            )}
            <Link
              to={`/documents/${id}/editor`}
              aria-label="Back to Editor"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 h-9 rounded-md bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-label text-label-md hover:bg-light-surface-container-low shrink-0 whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Back to Editor</span>
              <span className="sm:hidden">Editor</span>
            </Link>
          </div>
        }
      />

      {/* Mobile Tab Switcher (Stitch responsive tabbed layout) */}
      <div className="lg:hidden border-b border-light-outline-variant bg-light-surface-container-lowest px-gutter-md py-gutter-xs grid grid-cols-3 gap-gutter-xs">
        {(
          [
            ['preview', 'Preview'],
            ['format', 'Format & Export'],
            ['outline', 'Outline'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setMobilePane(key)}
            className={`py-1.5 rounded text-label-md font-label ${
              mobilePane === key
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low text-light-on-surface-variant'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Contextual Floating Selection Toolbar */}
      <RichSelectionToolbar
        visible={Boolean(activeEditorInfo && selectionState.hasSelection)}
        coords={activeEditorInfo?.coords || null}
        state={selectionState}
        onToggleBold={() => runEditorCommand('Toggle Bold', (ed) => ed.chain().toggleBold().run())}
        onToggleItalic={() =>
          runEditorCommand('Toggle Italic', (ed) => ed.chain().toggleItalic().run())
        }
        onToggleUnderline={() =>
          runEditorCommand('Toggle Underline', (ed) => ed.chain().toggleUnderline().run())
        }
        onStepFontSize={(delta) =>
          handleSetFontSizePt(Math.max(8, Math.min(72, selectionState.fontSizePt + delta)))
        }
        onChangeColor={handleSetColor}
        onSetAlign={(align) =>
          runEditorCommand('Align text', (ed) => ed.chain().setTextAlign(align).run())
        }
        onOpenMoreFormatting={() => {
          toggleRightSidebar(true);
          setMobilePane('format');
          setActiveTab('text');
        }}
      />

      <main className="flex-1 min-h-0 w-full flex flex-col lg:flex-row lg:overflow-hidden">
        {/* LEFT SIDEBAR: Fixed Outline & Page Thumbnails */}
        <aside
          aria-label="Document outline and page navigation"
          className={`${
            mobilePane === 'outline' ? 'flex' : 'hidden lg:flex'
          } lg:w-[240px] lg:shrink-0 bg-light-surface-container-lowest border-r border-light-outline-variant p-gutter-md flex-col justify-between gap-gutter-lg lg:h-full lg:overflow-y-auto sidebar-scroll min-w-0`}
        >
          <div className="flex flex-col gap-gutter-lg">
            <div className="flex flex-col gap-gutter-sm">
              <span className="font-label text-label-md text-light-on-surface-variant px-gutter-sm">
                Document Outline
              </span>
              <nav aria-label="Document sections" className="flex flex-col gap-gutter-xs">
                {outlineHeadings.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => jumpToPage(1)}
                    className="text-left px-gutter-sm py-gutter-xs rounded bg-light-surface-container-low text-light-primary font-label text-label-md truncate"
                  >
                    {docTitle}
                  </button>
                ) : (
                  outlineHeadings.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => {
                        setMobilePane('preview');
                        jumpToPage(h.pageNumber);
                      }}
                      className={`text-left px-gutter-sm py-gutter-xs rounded transition-colors duration-state-change truncate ${
                        activePage === h.pageNumber
                          ? 'bg-light-surface-container-low text-light-primary font-label text-label-md'
                          : 'text-light-on-surface-variant hover:bg-light-surface-container-low font-body text-body-sm'
                      }`}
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
                  Pages
                </span>
                <span className="font-label text-label-md text-light-on-surface-variant tabular-nums">
                  {activePage} / {pages.length}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-gutter-sm px-gutter-sm">
                {pages.map((pg) => {
                  const isCurrent = activePage === pg.pageNumber;
                  return (
                    <button
                      key={pg.pageNumber}
                      type="button"
                      aria-current={isCurrent ? 'page' : undefined}
                      onClick={() => {
                        setMobilePane('preview');
                        jumpToPage(pg.pageNumber);
                      }}
                      className={`p-gutter-xs rounded flex flex-col items-center gap-gutter-xs transition-colors ${
                        isCurrent
                          ? 'border-2 border-light-primary bg-light-surface-container-low'
                          : 'border border-light-outline-variant bg-light-surface hover:border-light-primary'
                      }`}
                    >
                      <div className="w-full h-[52px] bg-light-surface-container-lowest border border-light-outline-variant rounded-sm p-gutter-xs flex flex-col gap-gutter-xs">
                        <div
                          className={`h-[4px] w-3/4 rounded-full ${
                            isCurrent ? 'bg-light-primary' : 'bg-light-outline-variant'
                          }`}
                        />
                        <div className="h-1 w-full bg-light-surface-container rounded-full" />
                        <div className="h-4 w-full bg-light-surface-container rounded-sm" />
                      </div>
                      <span
                        className={`tabular-nums ${
                          isCurrent
                            ? 'font-label text-label-md text-light-primary'
                            : 'font-body text-body-sm text-light-on-surface-variant'
                        }`}
                      >
                        Page {pg.pageNumber}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="pt-gutter-sm border-t border-light-outline-variant px-gutter-sm flex items-center justify-between">
            <span className="font-body text-body-sm text-light-on-surface-variant capitalize">
              {docSettings.page_size} ({baseGeom.widthMm}×{baseGeom.heightMm}mm) · {docSettings.page_margins}
            </span>
            <span className="font-label text-label-md text-light-on-surface tabular-nums">
              {pdfZoomPct}%
            </span>
          </div>
        </aside>

        {/* CENTER: Editable Multi-Page Tiptap Workspace */}
        <section
          ref={centerScrollRef}
          aria-label="Full document preview"
          tabIndex={0}
          className={`${
            isPreviewFullscreen
              ? 'fixed inset-0 z-50 flex bg-light-surface-container-low overflow-auto'
              : `${
                  mobilePane === 'preview' ? 'flex' : 'hidden lg:flex'
                } flex-1 min-w-0 lg:h-full lg:overflow-auto`
          } center-scroll px-gutter-sm py-gutter-md md:px-gutter-lg md:py-gutter-lg flex-col`}
        >
          <div className="w-full min-h-full flex flex-col gap-gutter-lg">
            <div
              style={{ maxWidth: `${Math.ceil(basePageW * zoomScale)}px` }}
              className="w-full mx-auto flex flex-col gap-gutter-sm shrink-0"
            >
              <div className="w-full flex items-center justify-between gap-gutter-sm flex-wrap">
                <div className="flex items-center gap-gutter-sm">
                  <span className="font-title text-title-sm text-light-on-surface">
                    Interactive Formatting &amp; Export Preview
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    Select any text to format live
                  </span>
                </div>
                <div className="flex items-center gap-gutter-sm">
                  <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                    {pages.length} page{pages.length > 1 ? 's' : ''} · {styleLabel} ·{' '}
                    {docSettings.page_size} {baseGeom.widthMm}×{baseGeom.heightMm}mm · v{versionNumber}
                    {appliedTpl?.name ? ` · Template: ${appliedTpl.name}` : ''}
                  </span>
                  {!rightSidebarOpen && !isPreviewFullscreen && (
                    <button
                      type="button"
                      onClick={() => toggleRightSidebar(true)}
                      className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-primary font-label text-label-md hover:bg-light-surface-container-low"
                    >
                      <PanelRightOpen className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Expand Panel</span>
                    </button>
                  )}
                </div>
              </div>

              {/* PDF Preview Zoom Toolbar */}
              <div
                role="toolbar"
                aria-label="PDF preview zoom controls"
                className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-gutter-xs rounded-md border border-light-outline-variant bg-light-surface-container-lowest/95 backdrop-blur px-gutter-sm py-gutter-xs shadow-sm"
              >
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="PDF zoom out"
                    title="Zoom Out (-15%)"
                    disabled={pdfZoomPct <= 25}
                    onClick={() => {
                      setPdfZoomMode('manual');
                      setPdfZoomPct((z) => Math.max(25, z - 15));
                    }}
                    className="p-1.5 rounded border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-40"
                  >
                    <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <span
                    data-testid="pdf-zoom-percent"
                    className="min-w-[48px] text-center font-label text-label-sm text-light-on-surface tabular-nums"
                  >
                    {pdfZoomPct}%
                  </span>
                  <button
                    type="button"
                    aria-label="PDF zoom in"
                    title="Zoom In (+15%)"
                    disabled={pdfZoomPct >= 200}
                    onClick={() => {
                      setPdfZoomMode('manual');
                      setPdfZoomPct((z) => Math.min(200, z + 15));
                    }}
                    className="p-1.5 rounded border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-40"
                  >
                    <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    aria-pressed={pdfZoomMode === 'fit-width'}
                    onClick={() => {
                      setPdfZoomMode('fit-width');
                      setPdfZoomPct(computePdfFitWidthPct());
                    }}
                    className={`px-2 py-1 rounded border font-label text-[11px] hover:bg-light-surface-container-low ${
                      pdfZoomMode === 'fit-width'
                        ? 'border-light-primary bg-light-surface-container-low text-light-primary'
                        : 'border-light-outline-variant text-light-on-surface'
                    }`}
                  >
                    Fit to Width
                  </button>
                  <button
                    type="button"
                    aria-pressed={pdfZoomMode === 'fit-page'}
                    onClick={() => {
                      setPdfZoomMode('fit-page');
                      setPdfZoomPct(computePdfFitPagePct());
                    }}
                    className={`px-2 py-1 rounded border font-label text-[11px] hover:bg-light-surface-container-low ${
                      pdfZoomMode === 'fit-page'
                        ? 'border-light-primary bg-light-surface-container-low text-light-primary'
                        : 'border-light-outline-variant text-light-on-surface'
                    }`}
                  >
                    Fit to Page
                  </button>
                  <button
                    type="button"
                    aria-pressed={pdfZoomMode === 'manual' && pdfZoomPct === 100}
                    onClick={() => {
                      setPdfZoomMode('manual');
                      setPdfZoomPct(100);
                    }}
                    className={`px-2 py-1 rounded border font-label text-[11px] hover:bg-light-surface-container-low ${
                      pdfZoomMode === 'manual' && pdfZoomPct === 100
                        ? 'border-light-primary bg-light-surface-container-low text-light-primary'
                        : 'border-light-outline-variant text-light-on-surface'
                    }`}
                  >
                    Actual Size (100%)
                  </button>
                  <button
                    type="button"
                    aria-label={isPreviewFullscreen ? 'Exit fullscreen preview' : 'Fullscreen preview'}
                    onClick={() => setIsPreviewFullscreen((f) => !f)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-light-outline-variant font-label text-[11px] text-light-on-surface hover:bg-light-surface-container-low"
                  >
                    {isPreviewFullscreen ? (
                      <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{isPreviewFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="w-full flex flex-col gap-gutter-lg my-auto">
              {pages.map((pg) => {
                const { geometry: g } = pg;
                const scaledW = Math.ceil(g.widthPx * zoomScale);
                const scaledH = Math.ceil(g.heightPx * zoomScale);
                return (
                  <div
                    key={pg.pageNumber}
                    data-export-page-wrapper={pg.pageNumber}
                    data-page-width-mm={g.widthMm}
                    data-page-height-mm={g.heightMm}
                    data-page-orientation={g.orientation}
                    style={{
                      width: `${scaledW}px`,
                      height: `${scaledH}px`,
                    }}
                    className="mx-auto shrink-0 relative overflow-hidden rounded-sm doc-paper-shadow"
                  >
                    <article
                      id={`export-page-${pg.pageNumber}`}
                      data-export-page={pg.pageNumber}
                      data-page-width-mm={g.widthMm}
                      data-page-height-mm={g.heightMm}
                      data-page-orientation={g.orientation}
                      style={{
                        width: `${g.widthPx}px`,
                        height: `${g.heightPx}px`,
                        paddingTop: `${g.marginTopPx}px`,
                        paddingRight: `${g.marginRightPx}px`,
                        paddingBottom: `${g.marginBottomPx}px`,
                        paddingLeft: `${g.marginLeftPx}px`,
                        backgroundColor: docSettings.page_background_color || '#FFFFFF',
                        fontFamily: docSettings.default_font_family,
                        transform: zoomScale === 1 ? undefined : `scale(${zoomScale})`,
                        transformOrigin: 'top left',
                      }}
                      className={`document-page border border-light-outline-variant rounded-sm ${
                        docSettings.style === 'creative' ? 'border-t-4' : ''
                      }`}
                    >
              {docSettings.show_header && (
                <div className="flex items-center justify-between gap-gutter-sm pb-gutter-sm mb-gutter-sm border-b border-light-outline-variant shrink-0">
                  <span className="font-body text-body-sm text-light-on-surface-variant truncate min-w-0">
                    {docSettings.header_text || docTitle}
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant shrink-0">
                    v{versionNumber}
                  </span>
                </div>
              )}

              <div
                style={{
                  gap:
                    docSettings.section_spacing === 'tight'
                      ? '10px'
                      : docSettings.section_spacing === 'relaxed'
                        ? '22px'
                        : '16px',
                }}
                className="document-page-content"
              >
              {pg.pageNumber === 1 && (
                <h1
                  style={{
                    color: docSettings.heading_color,
                    fontFamily: docSettings.heading_font_family,
                  }}
                  className="font-headline text-headline-lg shrink-0"
                >
                  {docTitle}
                </h1>
              )}
                {pg.entries.map((entry) => {
                  const b = entry.block;
                  const sourceId = entry.sourceBlockId;
                  const elStyle = (
                    (b.meta as { element_style?: ElementStyleMeta } | undefined)?.element_style ||
                    {}
                  ) as ElementStyleMeta;
                  const justifyClass =
                    elStyle.align === 'left'
                      ? 'items-start'
                      : elStyle.align === 'right'
                        ? 'items-end'
                        : 'items-center';
                  const isSelected = selectedBlockId === sourceId;

                  if (
                    b.type === 'heading' ||
                    b.type === 'paragraph' ||
                    b.type === 'bullet_list' ||
                    b.type === 'numbered_list'
                  ) {
                    return (
                      <div
                        key={b.id}
                        onClick={() => selectBlock(sourceId)}
                        className={`rounded px-1 -mx-1 transition-colors ${
                          isSelected ? 'ring-1 ring-light-primary/40 bg-light-surface-container-low/30' : ''
                        }`}
                      >
                        <TiptapTextBlock
                          block={b}
                          richMode={true}
                          docDefaults={docSettings}
                          onSelect={() => selectBlock(sourceId)}
                          onActiveEditorChange={(info) => {
                            setActiveEditorInfo(info);
                            setSelectionTick((t) => t + 1);
                          }}
                          onChangeText={(text, items) =>
                            handleUpdateBlock(
                              sourceId,
                              items ? { text, items } : { text },
                              'Edit text block',
                            )
                          }
                          onRichBlockChange={(blockId, patch, lbl) => {
                            mutateContent(
                              (cur) =>
                                cur.map((blk) =>
                                  blk.id === (sourceId || blockId) ? { ...blk, ...patch } : blk,
                                ),
                              lbl || 'Edit rich formatting',
                            );
                          }}
                        />
                      </div>
                    );
                  }

                  if (b.type === 'callout') {
                    const calloutStatus = getVisualStatusInfo(b);
                    return (
                      <div
                        key={b.id}
                        onClick={() => selectBlock(b.id)}
                        style={{
                          backgroundColor: docSettings.callout_color,
                          borderLeftColor: docSettings.primary_color,
                        }}
                        className={`rounded-r border-l-4 p-gutter-md flex flex-col gap-gutter-xs cursor-pointer ${
                          isSelected ? 'ring-2 ring-light-primary' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span
                            style={{ color: docSettings.primary_color }}
                            className="font-label text-label-md"
                          >
                            {b.caption || 'Key Takeaway'}
                          </span>
                          <div className="flex items-center gap-1">
                            <span
                              className={`px-2 py-0.5 rounded-full border font-label text-[10px] font-medium ${calloutStatus.badgeClass}`}
                            >
                              {calloutStatus.label}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInspectBlockId(b.id);
                              }}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-light-outline-variant bg-light-surface-container-lowest text-[10px] font-label hover:bg-light-surface-container-low"
                            >
                              <Maximize2 className="w-3 h-3" aria-hidden="true" />
                              <span>Zoom</span>
                            </button>
                            {calloutStatus.key !== 'failed' && calloutStatus.key !== 'confirmed' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  confirmVisualBlock(b.id);
                                }}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-light-primary text-light-on-primary text-[10px] font-label hover:bg-light-primary-container"
                              >
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                <span>Confirm</span>
                              </button>
                            )}
                          </div>
                        </div>
                        <TiptapTextBlock
                          block={{ ...b, type: 'paragraph' }}
                          richMode={true}
                          docDefaults={docSettings}
                          onSelect={() => selectBlock(b.id)}
                          onActiveEditorChange={(info) => {
                            setActiveEditorInfo({ ...info, blockId: b.id });
                            setSelectionTick((t) => t + 1);
                          }}
                          onChangeText={(text) => handleUpdateBlock(b.id, { text }, 'Edit callout')}
                          onRichBlockChange={(_, patch, lbl) =>
                            handleUpdateBlock(
                              b.id,
                              { text: patch.text ?? b.text, meta: patch.meta ?? b.meta },
                              lbl || 'Format callout text',
                            )
                          }
                        />
                      </div>
                    );
                  }

                  if (b.type === 'table' && b.rows && b.rows.length > 0) {
                    const borderMode = elStyle.table_border_style || 'grid';
                    const cellAlignClass =
                      elStyle.table_cell_align === 'center'
                        ? 'text-center'
                        : elStyle.table_cell_align === 'right'
                          ? 'text-right'
                          : 'text-left';
                    const tblStatus = getVisualStatusInfo(b);
                    return (
                      <figure
                        key={b.id}
                        style={{
                          marginTop: `${docSettings.table_spacing_pt / 2}pt`,
                          marginBottom: `${docSettings.table_spacing_pt / 2}pt`,
                        }}
                        onClick={() => {
                          selectBlock(sourceId);
                          setActiveEditorInfo(null);
                        }}
                        className={`rounded overflow-hidden cursor-pointer ${
                          borderMode === 'minimal'
                            ? 'border-b border-light-outline-variant'
                            : 'border border-light-outline-variant'
                        } ${isSelected ? 'ring-2 ring-light-primary' : ''}`}
                      >
                        <div className="flex items-center justify-between gap-2 px-gutter-sm py-1 bg-light-surface-container-low border-b border-light-outline-variant">
                          <span className="font-label text-[11px] text-light-on-surface-variant">
                            {entry.isTableContinuation ? 'Table (Continued)' : 'Table'}
                          </span>
                          <div className="flex items-center gap-1">
                            <span
                              className={`px-2 py-0.5 rounded-full border font-label text-[10px] font-medium ${tblStatus.badgeClass}`}
                            >
                              {tblStatus.label}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInspectBlockId(sourceId);
                              }}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-light-outline-variant bg-light-surface-container-lowest text-[10px] font-label hover:bg-light-surface-container-low"
                            >
                              <Maximize2 className="w-3 h-3" aria-hidden="true" />
                              <span>Zoom</span>
                            </button>
                            {tblStatus.key !== 'failed' && tblStatus.key !== 'confirmed' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  confirmVisualBlock(sourceId);
                                }}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-light-primary text-light-on-primary text-[10px] font-label hover:bg-light-primary-container"
                              >
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                <span>Confirm Table</span>
                              </button>
                            )}
                          </div>
                        </div>
                        <table className={`w-full border-collapse ${cellAlignClass}`}>
                          {b.has_header !== false && (
                            <thead
                              style={{ backgroundColor: docSettings.table_header_color }}
                              className="border-b border-light-outline-variant"
                            >
                              <tr>
                                {b.rows[0].map((cell, ci) => (
                                  <th
                                    key={ci}
                                    className="px-gutter-md py-gutter-sm font-label text-label-md"
                                  >
                                    {cell}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                          )}
                          <tbody className="divide-y divide-light-outline-variant">
                            {b.rows.slice(b.has_header !== false ? 1 : 0).map((row, ri) => (
                              <tr key={ri}>
                                {row.map((cell, ci) => (
                                  <td key={ci} className="px-gutter-md py-gutter-sm font-body text-body-sm">
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </figure>
                    );
                  }

                  if (['chart', 'flowchart', 'diagram', 'timeline'].includes(b.type)) {
                    const vStatus = getVisualStatusInfo(b);
                    const vLabel = getVisualTypeLabel(b.type);
                    return (
                      <figure
                        key={b.id}
                        style={{
                          marginTop: `${docSettings.image_spacing_pt / 2}pt`,
                          marginBottom: `${docSettings.image_spacing_pt / 2}pt`,
                        }}
                        onClick={() => {
                          selectBlock(b.id);
                          setActiveEditorInfo(null);
                        }}
                        className={`border rounded-md p-gutter-sm bg-light-surface flex flex-col gap-gutter-xs cursor-pointer ${
                          justifyClass
                        } ${
                          isSelected
                            ? 'border-light-primary ring-2 ring-light-primary/40'
                            : 'border-light-outline-variant'
                        }`}
                      >
                        <div className="w-full flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-label text-[11px] text-light-on-surface-variant">
                            {vLabel}
                          </span>
                          <div className="flex items-center gap-1">
                            <span
                              className={`px-2 py-0.5 rounded-full border font-label text-[10px] font-medium ${vStatus.badgeClass}`}
                            >
                              {vStatus.label}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInspectBlockId(b.id);
                              }}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-light-outline-variant bg-light-surface-container-lowest text-[10px] font-label hover:bg-light-surface-container-low"
                            >
                              <Maximize2 className="w-3 h-3" aria-hidden="true" />
                              <span>Zoom</span>
                            </button>
                            {vStatus.key !== 'failed' && vStatus.key !== 'confirmed' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  confirmVisualBlock(b.id);
                                }}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-light-primary text-light-on-primary text-[10px] font-label hover:bg-light-primary-container"
                              >
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                <span>Confirm {vLabel}</span>
                              </button>
                            )}
                          </div>
                        </div>
                        {b.render_status === 'failed' ? (
                          <div className="w-full py-6 text-center rounded border border-rose-200 bg-rose-50 text-rose-800 font-body text-body-sm">
                            Visual failed to render. Use Retry or Remove in the sidebar.
                          </div>
                        ) : (b.type === 'flowchart' || b.type === 'diagram') &&
                          Array.isArray((b.visual_spec as Record<string, unknown> | undefined)?.nodes) &&
                          ((b.visual_spec as Record<string, unknown>).nodes as unknown[]).length > 0 ? (
                          <div className="w-full flex items-center justify-center overflow-hidden">
                            <FlowchartSvgRenderer
                              spec={(b.visual_spec || {}) as Record<string, unknown>}
                              responsive={true}
                              widthPct={b.width_pct || 100}
                              fallbackTitle={b.caption || b.text || 'Flowchart diagram'}
                              className="border border-light-outline-variant/60"
                            />
                          </div>
                        ) : b.visual_id ? (
                          <img
                            src={resolveApiUrl(`/api/visuals/${b.visual_id}/preview/`)}
                            alt={b.alt_text || b.text || 'Generated visual'}
                            style={{ width: `${b.width_pct || 100}%`, maxWidth: '100%' }}
                            className="h-auto object-contain"
                          />
                        ) : (
                          <div className="w-full p-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm text-light-on-surface-variant">
                            {b.text || b.caption || `${vLabel} preview`}
                          </div>
                        )}
                        {b.caption && (
                          <figcaption
                            style={{ marginTop: `${docSettings.caption_spacing_pt / 2}pt` }}
                            className="font-body text-body-sm text-light-on-surface-variant text-center"
                          >
                            {b.caption}
                          </figcaption>
                        )}
                      </figure>
                    );
                  }

                  if (b.type === 'image' && b.asset_id) {
                    const imgStatus = getVisualStatusInfo(b);
                    return (
                      <figure
                        key={b.id}
                        style={{
                          marginTop: `${docSettings.image_spacing_pt / 2}pt`,
                          marginBottom: `${docSettings.image_spacing_pt / 2}pt`,
                        }}
                        onClick={() => {
                          selectBlock(b.id);
                          setActiveEditorInfo(null);
                        }}
                        className={`flex flex-col gap-gutter-xs rounded border border-light-outline-variant/60 p-gutter-xs cursor-pointer ${justifyClass} ${
                          isSelected ? 'ring-2 ring-light-primary' : ''
                        }`}
                      >
                        <div className="w-full flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-label text-[11px] text-light-on-surface-variant">
                            Image
                          </span>
                          <div className="flex items-center gap-1">
                            <span
                              className={`px-2 py-0.5 rounded-full border font-label text-[10px] font-medium ${imgStatus.badgeClass}`}
                            >
                              {imgStatus.label}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInspectBlockId(b.id);
                              }}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-light-outline-variant bg-light-surface-container-lowest text-[10px] font-label hover:bg-light-surface-container-low"
                            >
                              <Maximize2 className="w-3 h-3" aria-hidden="true" />
                              <span>Zoom</span>
                            </button>
                            {imgStatus.key !== 'failed' && imgStatus.key !== 'confirmed' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  confirmVisualBlock(b.id);
                                }}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-light-primary text-light-on-primary text-[10px] font-label hover:bg-light-primary-container"
                              >
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                <span>Confirm Image</span>
                              </button>
                            )}
                          </div>
                        </div>
                        <img
                          src={resolveApiUrl(`/api/assets/${b.asset_id}/file/`)}
                          alt={b.alt_text || 'Embedded image'}
                          style={{
                            width: `${b.width_pct || 100}%`,
                            maxHeight: `${elStyle.height_px || 240}px`,
                          }}
                          className="object-contain rounded-sm"
                        />
                        {b.caption && (
                          <figcaption
                            style={{ marginTop: `${docSettings.caption_spacing_pt / 2}pt` }}
                            className="font-body text-body-sm text-light-on-surface-variant"
                          >
                            {b.caption}
                          </figcaption>
                        )}
                      </figure>
                    );
                  }

                  return (
                    <p key={b.id} className="font-mono text-label-sm text-light-on-surface-variant">
                      {b.text || b.caption || `[${b.type}]`}
                    </p>
                  );
                })}
              </div>

              {docSettings.show_footer && (
                <div className="pt-gutter-sm mt-auto border-t border-light-outline-variant flex items-center justify-between gap-2">
                  <span className="font-body text-body-sm text-light-on-surface-variant truncate">
                    {docSettings.footer_text || pg.headingLabel}
                  </span>
                  {docSettings.page_number_placement !== 'none' && (
                    <span
                      className={`font-body text-body-sm text-light-on-surface-variant tabular-nums shrink-0 ${
                        docSettings.page_number_placement === 'center'
                          ? 'mx-auto'
                          : docSettings.page_number_placement === 'left'
                            ? 'order-first'
                            : ''
                      }`}
                    >
                      Page {pg.pageNumber} of {pages.length}
                    </span>
                  )}
                </div>
              )}
                    </article>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* RIGHT SIDEBAR: Wider, Collapsible Formatting & Export Panel */}
        <aside
          aria-label="Export settings and download"
          aria-hidden={mobilePane !== 'format' && !rightSidebarOpen ? true : undefined}
          className={`${
            mobilePane === 'format' ? 'flex w-full' : 'hidden lg:flex'
          } bg-light-surface-container-lowest border-t lg:border-t-0 lg:shrink-0 lg:h-full sidebar-scroll lg:transition-[width,opacity,padding] lg:duration-200 lg:ease-[cubic-bezier(0.2,0,0,1)] ${
            rightSidebarOpen
              ? 'lg:w-[384px] xl:w-[400px] lg:border-l border-light-outline-variant p-gutter-lg lg:overflow-y-auto opacity-100'
              : 'lg:w-0 lg:p-0 lg:border-l-0 lg:overflow-hidden lg:opacity-0 lg:pointer-events-none'
          }`}
        >
          <div className="w-full lg:min-w-[336px] flex flex-col">
            <ExportFormattingSidebar
              docId={id || ''}
              activeTab={activeTab}
              onChangeTab={setActiveTab}
              onCollapseSidebar={() => toggleRightSidebar(false)}
              autosaveState={autosaveState}
              lastSavedAt={lastSavedAt}
              versionNumber={versionNumber}
              canUndo={undoStack.length > 0}
              canRedo={redoStack.length > 0}
              onUndo={handleUndo}
              onRedo={handleRedo}
              audienceLabel={audienceLabel}
              hasActiveTextEditor={Boolean(activeEditorInfo)}
              selectionState={selectionState}
              selectedBlock={selectedBlock}
              recentFonts={recentFonts}
              recentColors={recentColors}
              applyScope={applyScope}
              onChangeApplyScope={setApplyScope}
              onApplyToEntireDocument={handleApplyToEntireDocument}
              onSetFontFamily={handleSetFontFamily}
              onSetFontSizePt={handleSetFontSizePt}
              onSetFontWeight={handleSetFontWeight}
              onToggleBold={() => runEditorCommand('Toggle Bold', (ed) => ed.chain().toggleBold().run())}
              onToggleItalic={() =>
                runEditorCommand('Toggle Italic', (ed) => ed.chain().toggleItalic().run())
              }
              onToggleUnderline={() =>
                runEditorCommand('Toggle Underline', (ed) => ed.chain().toggleUnderline().run())
              }
              onToggleStrike={() =>
                runEditorCommand('Toggle Strikethrough', (ed) => ed.chain().toggleStrike().run())
              }
              onToggleSuperscript={() =>
                runEditorCommand('Toggle Superscript', (ed) => ed.chain().toggleSuperscript().run())
              }
              onToggleSubscript={() =>
                runEditorCommand('Toggle Subscript', (ed) => ed.chain().toggleSubscript().run())
              }
              onClearFormatting={() =>
                runEditorCommand('Clear formatting', (ed) =>
                  ed.chain().unsetAllMarks().run(),
                )
              }
              onSetColor={handleSetColor}
              onResetColor={() =>
                runEditorCommand('Reset color', (ed) => ed.chain().unsetColor().run())
              }
              onSetHighlight={(hex) =>
                runEditorCommand('Highlight text', (ed) => ed.chain().setHighlight({ color: hex }).run())
              }
              onRemoveHighlight={() =>
                runEditorCommand('Remove highlight', (ed) => ed.chain().unsetHighlight().run())
              }
              onSetTextAlign={(align: TextAlignment) => {
                if (applyScope === 'document' && activeBlockForEditor) {
                  mutateContent(
                    (cur) =>
                      cur.map((b) =>
                        ['heading', 'paragraph', 'callout'].includes(b.type)
                          ? {
                              ...b,
                              meta: {
                                ...(b.meta || {}),
                                paragraph_format: {
                                  ...((b.meta as { paragraph_format?: ParagraphFormatMeta } | undefined)
                                    ?.paragraph_format || {}),
                                  align,
                                },
                              },
                            }
                          : b,
                      ),
                    `Align all ${align}`,
                  );
                  return;
                }
                runEditorCommand(`Align ${align}`, (ed) => ed.chain().setTextAlign(align).run());
              }}
              onSetLineHeight={(lh) => {
                if (applyScope === 'document' || !activeEditorInfo) {
                  handleUpdateDocSettings({ default_line_height: lh });
                  return;
                }
                runEditorCommand('Change line spacing', (ed) =>
                  ed.chain().setParagraphLineHeight(String(lh)).run(),
                );
              }}
              onSetParagraphSpacing={(spaceBeforePt, spaceAfterPt) =>
                runEditorCommand('Change paragraph spacing', (ed) =>
                  ed.chain().setParagraphSpacing({ spaceBeforePt, spaceAfterPt }).run(),
                )
              }
              onAdjustIndent={(patch) =>
                runEditorCommand('Adjust indentation', (ed) =>
                  ed.chain().setParagraphIndent(patch).run(),
                )
              }
              onToggleBulletList={() =>
                runEditorCommand('Toggle bullet list', (ed) => ed.chain().toggleBulletList().run())
              }
              onToggleNumberedList={() =>
                runEditorCommand('Toggle numbered list', (ed) =>
                  ed.chain().toggleOrderedList().run(),
                )
              }
              onSinkListItem={() =>
                runEditorCommand('Increase list level', (ed) =>
                  ed.chain().sinkListItem('listItem').run(),
                )
              }
              onLiftListItem={() =>
                runEditorCommand('Decrease list level', (ed) =>
                  ed.chain().liftListItem('listItem').run(),
                )
              }
              onSetTextDirection={(dir) =>
                runEditorCommand(`Set ${dir.toUpperCase()} direction`, (ed) =>
                  ed.chain().setTextDirection(dir).run(),
                )
              }
              onApplySemanticRole={handleApplySemanticRole}
              onResetBlockStyle={handleResetBlockStyle}
              docSettings={docSettings}
              onUpdateDocSettings={handleUpdateDocSettings}
              onUpdateSelectedBlock={(patch, lbl) => {
                if (selectedBlock) handleUpdateBlock(selectedBlock.id, patch, lbl);
              }}
              onDuplicateSelectedBlock={() => {
                if (!selectedBlock) return;
                const clone = structuredClone(selectedBlock);
                clone.id = crypto.randomUUID();
                clone.is_confirmed = false;
                clone.confirmed_at = null;
                mutateContent((cur) => {
                  const idx = cur.findIndex((b) => b.id === selectedBlock.id);
                  if (idx < 0) return cur;
                  const next = [...cur];
                  next.splice(idx + 1, 0, clone);
                  return next;
                }, `Duplicate ${selectedBlock.type}`);
                selectBlock(clone.id);
              }}
              onDeleteSelectedBlock={() => {
                if (!selectedBlock) return;
                mutateContent(
                  (cur) => cur.filter((b) => b.id !== selectedBlock.id),
                  `Delete ${selectedBlock.type}`,
                );
                selectBlock(null);
              }}
              pdfAvailable={pdfAvailable}
              isExporting={isExporting}
              errorMsg={errorMsg}
              onDismissError={() => setErrorMsg(null)}
              onExport={(fmt) => exportMutation.mutate(fmt)}
              onDownloadExport={handleDownloadExport}
              downloadingJobId={downloadingJobId}
              activeJob={activeJob}
              warnings={warnings}
              chartFlowCount={chartFlowCount}
              imageCount={imageCount}
              tableCount={tableCount}
              exportHistory={historyQuery.data?.results || []}
              visualBlocks={visualBlocks}
              onInspectVisual={(bid) => setInspectBlockId(bid)}
              onConfirmVisual={confirmVisualBlock}
              onConfirmAllVisuals={confirmAllVisuals}
              onRetryFailedVisual={retryFailedVisual}
              onDeleteVisualBlock={(bid) => {
                mutateContent((cur) => cur.filter((b) => b.id !== bid), 'Remove failed visual');
                if (selectedBlockId === bid) selectBlock(null);
              }}
            />
          </div>
        </aside>
      </main>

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
          setActiveTab('layout');
          toggleRightSidebar(true);
        }}
        onReplaceOrRegenerate={(b) => {
          setInspectBlockId(null);
          retryFailedVisual(b.id);
        }}
        onDelete={(bid) => {
          setInspectBlockId(null);
          mutateContent((cur) => cur.filter((b) => b.id !== bid), 'Delete visual');
          if (selectedBlockId === bid) selectBlock(null);
        }}
      />
    </div>
  );
}
