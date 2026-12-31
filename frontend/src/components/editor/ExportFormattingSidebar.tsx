import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Eraser,
  FileDown,
  FileText,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  Lock,
  Maximize2,
  Minus,
  PanelRightClose,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  Strikethrough,
  Subscript,
  Superscript,
  Trash2,
  Underline,
  Undo2,
  Unlock,
} from 'lucide-react';
import { Badge, Button, StatusBanner } from '../common/StitchPrimitives';
import { getVisualStatusInfo, getVisualTypeLabel } from './VisualInspectModal';
import { apiDownloadBlob, ApiError } from '../../services/apiClient';
import {
  DOCUMENT_FONTS,
  FONT_SIZE_PRESETS,
  FONT_WEIGHT_OPTIONS,
  HIGHLIGHT_SWATCHES,
  LINE_SPACING_PRESETS,
  MARGIN_PRESETS_MM,
  SEMANTIC_STYLE_PRESETS,
  TEXT_COLOR_SWATCHES,
  type SelectionFormattingState,
} from '../../features/formatting/formattingCatalog';
import type {
  AutosaveState,
  DocumentBlock,
  DocumentFormattingSettings,
  DocumentStyleKey,
  ElementAlignment,
  ElementStyleMeta,
  ExportJob,
  SemanticTextRole,
  TextAlignment,
} from '../../types/docupolish';

export type FormattingTabKey = 'text' | 'paragraph' | 'style' | 'layout' | 'page';

interface ChecklistWarning {
  code: string;
  block_id: string;
  message: string;
}

export interface ExportFormattingSidebarProps {
  docId: string;
  activeTab: FormattingTabKey;
  onChangeTab: (tab: FormattingTabKey) => void;
  onCollapseSidebar: () => void;
  autosaveState: AutosaveState;
  lastSavedAt?: string | null;
  versionNumber: number;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  audienceLabel: string;

  // Text selection & active block
  hasActiveTextEditor: boolean;
  selectionState: SelectionFormattingState;
  selectedBlock: DocumentBlock | null;
  recentFonts: string[];
  recentColors: string[];
  applyScope: 'selection' | 'document';
  onChangeApplyScope: (scope: 'selection' | 'document') => void;
  onApplyToEntireDocument: () => void;

  // Text & Paragraph commands
  onSetFontFamily: (font: string) => void;
  onSetFontSizePt: (pt: number) => void;
  onSetFontWeight: (weight: number) => void;
  onToggleBold: () => void;
  onToggleItalic: () => void;
  onToggleUnderline: () => void;
  onToggleStrike: () => void;
  onToggleSuperscript: () => void;
  onToggleSubscript: () => void;
  onClearFormatting: () => void;
  onSetColor: (hex: string) => void;
  onResetColor: () => void;
  onSetHighlight: (hex: string) => void;
  onRemoveHighlight: () => void;

  // Paragraph formatting commands
  onSetTextAlign: (align: TextAlignment) => void;
  onSetLineHeight: (lh: number) => void;
  onSetParagraphSpacing: (spaceBeforePt: number, spaceAfterPt: number) => void;
  onAdjustIndent: (patch: {
    indentLeftPt?: number;
    indentRightPt?: number;
    firstLineIndentPt?: number;
  }) => void;
  onToggleBulletList: () => void;
  onToggleNumberedList: () => void;
  onSinkListItem: () => void;
  onLiftListItem: () => void;
  onSetTextDirection: (dir: 'ltr' | 'rtl') => void;
  onApplySemanticRole: (role: SemanticTextRole) => void;
  onResetBlockStyle: () => void;

  // Document-wide formatting & page settings
  docSettings: DocumentFormattingSettings;
  onUpdateDocSettings: (
    patch: Partial<DocumentFormattingSettings>,
    applyThemePreset?: DocumentStyleKey,
  ) => void;

  // Selected element properties
  onUpdateSelectedBlock: (patch: Partial<DocumentBlock>, label?: string) => void;
  onDuplicateSelectedBlock: () => void;
  onDeleteSelectedBlock: () => void;

  // Export actions & history
  pdfAvailable: boolean;
  isExporting: boolean;
  errorMsg: string | null;
  onDismissError: () => void;
  onExport: (format: 'pdf' | 'docx') => void;
  onDownloadExport?: (job: ExportJob) => void | Promise<void>;
  downloadingJobId?: string | null;
  activeJob: ExportJob | null;
  warnings: ChecklistWarning[];
  chartFlowCount: number;
  imageCount: number;
  tableCount: number;
  exportHistory: ExportJob[];

  // Visual Review & Confirmation
  visualBlocks?: DocumentBlock[];
  onInspectVisual?: (blockId: string) => void;
  onConfirmVisual?: (blockId: string) => void;
  onConfirmAllVisuals?: () => void;
  onRetryFailedVisual?: (blockId: string) => void;
  onDeleteVisualBlock?: (blockId: string) => void;
}

function CollapsibleSection({
  title,
  defaultOpen = true,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-t border-light-outline-variant pt-gutter-sm flex flex-col gap-gutter-sm">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between text-left py-0.5 text-light-on-surface hover:text-light-primary transition-colors"
      >
        <span className="font-title text-title-sm">{title}</span>
        {open ? (
          <ChevronDown className="w-4 h-4 text-light-on-surface-variant" aria-hidden="true" />
        ) : (
          <ChevronRight className="w-4 h-4 text-light-on-surface-variant" aria-hidden="true" />
        )}
      </button>
      {open && <div className="flex flex-col gap-gutter-sm">{children}</div>}
    </div>
  );
}

export function ExportFormattingSidebar(props: ExportFormattingSidebarProps) {
  const {
    docId,
    activeTab,
    onChangeTab,
    onCollapseSidebar,
    autosaveState,
    lastSavedAt,
    versionNumber,
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    audienceLabel,
    hasActiveTextEditor,
    selectionState,
    selectedBlock,
    recentFonts,
    recentColors,
    applyScope,
    onChangeApplyScope,
    onApplyToEntireDocument,
    onSetFontFamily,
    onSetFontSizePt,
    onSetFontWeight,
    onToggleBold,
    onToggleItalic,
    onToggleUnderline,
    onToggleStrike,
    onToggleSuperscript,
    onToggleSubscript,
    onClearFormatting,
    onSetColor,
    onResetColor,
    onSetHighlight,
    onRemoveHighlight,
    onSetTextAlign,
    onSetLineHeight,
    onSetParagraphSpacing,
    onAdjustIndent,
    onToggleBulletList,
    onToggleNumberedList,
    onSinkListItem,
    onLiftListItem,
    onSetTextDirection,
    onApplySemanticRole,
    onResetBlockStyle,
    docSettings,
    onUpdateDocSettings,
    onUpdateSelectedBlock,
    onDuplicateSelectedBlock,
    onDeleteSelectedBlock,
    pdfAvailable,
    isExporting,
    errorMsg,
    onDismissError,
    onExport,
    onDownloadExport,
    downloadingJobId = null,
    activeJob,
    warnings,
    chartFlowCount,
    imageCount,
    tableCount,
    exportHistory,
    visualBlocks = [],
    onInspectVisual,
    onConfirmVisual,
    onConfirmAllVisuals,
    onRetryFailedVisual,
    onDeleteVisualBlock,
  } = props;

  const visualStats = useMemo(() => {
    let confirmed = 0;
    let unconfirmedValid = 0;
    let failed = 0;
    for (const blk of visualBlocks) {
      const st = getVisualStatusInfo(blk).key;
      if (st === 'confirmed') confirmed += 1;
      else if (st === 'failed') failed += 1;
      else unconfirmedValid += 1;
    }
    return {
      total: visualBlocks.length,
      confirmed,
      unconfirmedValid,
      failed,
    };
  }, [visualBlocks]);

  const [localDownloadError, setLocalDownloadError] = useState<string | null>(null);
  const [localDownloadingId, setLocalDownloadingId] = useState<string | null>(null);

  const effectiveDownloadingId = downloadingJobId || localDownloadingId;
  const effectiveErrorMsg = errorMsg || localDownloadError;

  const triggerDownload = async (job: ExportJob) => {
    if (!job.download_url) return;
    setLocalDownloadError(null);
    if (onDownloadExport) {
      await onDownloadExport(job);
      return;
    }
    setLocalDownloadingId(job.id);
    try {
      await apiDownloadBlob(
        job.download_url,
        job.output_filename || `document.${job.export_format}`,
      );
    } catch (err) {
      setLocalDownloadError(
        err instanceof ApiError ? err.message : 'Unable to download exported file.',
      );
    } finally {
      setLocalDownloadingId(null);
    }
  };

  const [fontSearch, setFontSearch] = useState('');
  const [customLineInput, setCustomLineInput] = useState(
    String(selectionState.lineHeight || docSettings.default_line_height),
  );
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  const filteredFonts = useMemo(() => {
    const q = fontSearch.trim().toLowerCase();
    if (!q) return DOCUMENT_FONTS;
    return DOCUMENT_FONTS.filter(
      (f) => f.label.toLowerCase().includes(q) || f.value.toLowerCase().includes(q),
    );
  }, [fontSearch]);

  const preserveEditorSelection = (e: React.MouseEvent) => {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLSelectElement ||
      e.target instanceof HTMLTextAreaElement
    ) {
      return;
    }
    e.preventDefault();
  };

  const elementMeta = ((selectedBlock?.meta as { element_style?: ElementStyleMeta } | undefined)
    ?.element_style || {}) as ElementStyleMeta;
  const isVisualElement = Boolean(
    selectedBlock &&
      ['image', 'chart', 'flowchart', 'diagram', 'timeline', 'table'].includes(selectedBlock.type),
  );

  const savedTimeStr = lastSavedAt
    ? new Date(lastSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '';
  const saveStatusText =
    autosaveState === 'saving'
      ? 'Saving...'
      : autosaveState === 'unsaved'
        ? 'Unsaved Changes'
        : autosaveState === 'failed'
          ? 'Save failed'
          : autosaveState === 'conflict'
            ? 'Version conflict'
            : autosaveState === 'offline'
              ? 'Unsaved (Offline)'
              : `Saved · v${versionNumber}${savedTimeStr ? ` · ${savedTimeStr}` : ''}`;

  return (
    <div
      onMouseDown={preserveEditorSelection}
      className="flex flex-col gap-gutter-md text-light-on-surface"
    >
      {/* Top Header + Collapse Toggle + History + Autosave Status */}
      <div className="flex items-start justify-between gap-gutter-sm">
        <div className="min-w-0">
          <h2 className="font-headline text-headline-sm text-light-on-surface leading-tight">
            Format &amp; Export
          </h2>
          <div className="mt-1 flex items-center gap-gutter-xs flex-wrap">
            <span
              role="status"
              aria-live="polite"
              className={`font-label text-label-sm px-2 py-0.5 rounded-full ${
                autosaveState === 'failed' || autosaveState === 'conflict'
                  ? 'bg-light-error-container text-light-on-error-container'
                  : autosaveState === 'saving'
                    ? 'bg-warning-container text-on-warning-container'
                    : 'bg-light-surface-container-low text-light-on-surface-variant'
              }`}
            >
              {saveStatusText}
            </span>
            <Badge variant="numeric">{audienceLabel}</Badge>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            title="Undo formatting change"
            aria-label="Undo"
            disabled={!canUndo}
            onClick={onUndo}
            className="p-1.5 rounded border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-40"
          >
            <Undo2 className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            title="Redo formatting change"
            aria-label="Redo"
            disabled={!canRedo}
            onClick={onRedo}
            className="p-1.5 rounded border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-40"
          >
            <Redo2 className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            title="Collapse formatting & export sidebar"
            aria-label="Collapse right sidebar"
            aria-expanded={true}
            onClick={onCollapseSidebar}
            className="hidden lg:inline-flex p-1.5 rounded border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low"
          >
            <PanelRightClose className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Primary Download Buttons */}
      <div className="grid grid-cols-2 gap-gutter-sm">
        <Button
          variant="primary"
          size="md"
          aria-label="Download as PDF"
          disabled={!pdfAvailable || isExporting}
          aria-busy={isExporting}
          onClick={() => onExport('pdf')}
          className="w-full disabled:opacity-50"
        >
          <FileDown className="w-4 h-4" aria-hidden="true" />
          <span>PDF</span>
        </Button>
        <Button
          variant="secondary"
          size="md"
          aria-label="Download as DOCX"
          disabled={isExporting}
          aria-busy={isExporting}
          onClick={() => onExport('docx')}
          className="w-full disabled:opacity-50"
        >
          <FileText className="w-4 h-4" aria-hidden="true" />
          <span>DOCX</span>
        </Button>
      </div>

      {!pdfAvailable && (
        <p className="font-body text-body-sm text-warning bg-warning-container p-gutter-sm rounded">
          PDF export requires LibreOffice on the server. DOCX export works cleanly; configure{' '}
          <code>LIBREOFFICE_PATH</code> for PDF.
        </p>
      )}

      {visualStats.total > 0 && (visualStats.unconfirmedValid > 0 || visualStats.failed > 0) && (
        <div
          role="note"
          className="rounded border border-amber-300 bg-amber-50 px-gutter-sm py-gutter-xs text-[11px] font-body text-amber-900 flex items-start gap-1.5"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
          <span>
            {visualStats.failed > 0
              ? `${visualStats.failed} visual(s) failed to render and ${visualStats.unconfirmedValid} remain unconfirmed. `
              : `${visualStats.unconfirmedValid} visual(s) are not yet confirmed. `}
            Inspect and confirm below before final export.
          </span>
        </div>
      )}

      {effectiveErrorMsg && (
        <StatusBanner
          tone="error"
          message={effectiveErrorMsg}
          onDismiss={() => {
            setLocalDownloadError(null);
            onDismissError();
          }}
        />
      )}

      {activeJob && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-md p-gutter-sm flex flex-col gap-gutter-xs ${
            activeJob.status === 'completed'
              ? 'bg-success-container text-on-success-container'
              : activeJob.status === 'failed'
                ? 'bg-light-error-container text-light-on-error-container'
                : 'bg-light-surface-container-low text-light-on-surface'
          }`}
        >
          <div className="flex items-center justify-between gap-gutter-xs">
            <span className="font-label text-label-md">
              {activeJob.status === 'completed'
                ? `${activeJob.export_format.toUpperCase()} export complete`
                : activeJob.status === 'failed'
                  ? 'Export failed'
                  : 'Preparing export...'}
            </span>
            <Badge variant={activeJob.status === 'completed' ? 'success' : 'status'}>
              {activeJob.status}
            </Badge>
          </div>
          <p className="font-body text-body-sm tabular-nums truncate">
            {activeJob.status === 'completed' && activeJob.file_size_bytes
              ? `${activeJob.output_filename} (${(activeJob.file_size_bytes / 1024).toFixed(1)} KB)`
              : activeJob.error_message || 'Packaging formatted document...'}
          </p>
          {activeJob.status === 'failed' && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onExport(activeJob.export_format as 'docx' | 'pdf')}
            >
              Retry
            </Button>
          )}
          {activeJob.download_url && (
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={effectiveDownloadingId === activeJob.id}
              onClick={() => {
                void triggerDownload(activeJob);
              }}
              className="w-full justify-center"
            >
              {effectiveDownloadingId === activeJob.id ? 'Downloading...' : 'Save File Now'}
            </Button>
          )}
        </div>
      )}

      {/* Selection / Document-Wide Scope Indicator */}
      <div className="rounded-md bg-light-surface-container-low border border-light-outline-variant p-gutter-sm flex flex-col gap-gutter-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="font-label text-label-md text-light-primary">
            {isVisualElement && selectedBlock
              ? `Selected ${selectedBlock.type.replace('_', ' ')}`
              : selectionState.hasSelection
                ? 'Selected Text'
                : hasActiveTextEditor
                  ? 'Active Paragraph'
                  : 'Document-Wide Defaults'}
          </span>
          {hasActiveTextEditor && (
            <div
              role="group"
              aria-label="Formatting target scope"
              className="inline-flex rounded border border-light-outline-variant bg-light-surface-container-lowest p-0.5"
            >
              <button
                type="button"
                onClick={() => onChangeApplyScope('selection')}
                className={`px-2 py-0.5 rounded text-label-sm font-label transition-colors ${
                  applyScope === 'selection'
                    ? 'bg-light-primary text-light-on-primary'
                    : 'text-light-on-surface-variant'
                }`}
              >
                Selection
              </button>
              <button
                type="button"
                onClick={() => onChangeApplyScope('document')}
                className={`px-2 py-0.5 rounded text-label-sm font-label transition-colors ${
                  applyScope === 'document'
                    ? 'bg-light-primary text-light-on-primary'
                    : 'text-light-on-surface-variant'
                }`}
              >
                Whole Doc
              </button>
            </div>
          )}
        </div>
        <p className="font-body text-body-sm text-light-on-surface-variant truncate">
          {isVisualElement && selectedBlock
            ? selectedBlock.caption || selectedBlock.text || 'Adjust element layout & data below'
            : selectionState.hasSelection
              ? `“${selectionState.selectedPreview}”`
              : hasActiveTextEditor
                ? `Cursor inside ${selectionState.semanticRole.toUpperCase()} block · ${selectionState.fontFamily} ${selectionState.fontSizePt}pt`
                : 'Select text in any page to format directly, or adjust global defaults below.'}
        </p>
      </div>

      {/* Contextual Selected Visual Element Properties (Image / Chart / Flowchart / Table) */}
      {isVisualElement && selectedBlock && (
        <div className="rounded-md border border-light-primary/40 bg-light-surface-container-low/50 p-gutter-sm flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between">
            <span className="font-title text-title-sm text-light-primary capitalize">
              {selectedBlock.type.replace('_', ' ')} Properties
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="Duplicate selected element"
                aria-label="Duplicate element"
                onClick={onDuplicateSelectedBlock}
                className="p-1 rounded hover:bg-light-surface-container text-light-on-surface"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                title="Delete selected element"
                aria-label="Delete element"
                onClick={onDeleteSelectedBlock}
                className="p-1 rounded hover:bg-light-error-container text-light-error"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {['image', 'chart', 'flowchart', 'diagram', 'timeline'].includes(selectedBlock.type) && (
            <>
              <div className="grid grid-cols-2 gap-gutter-xs">
                <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                  Width ({selectedBlock.width_pct || 100}%)
                  <input
                    type="range"
                    aria-label="Element width percent"
                    min={25}
                    max={100}
                    step={5}
                    value={selectedBlock.width_pct || 100}
                    onChange={(e) =>
                      onUpdateSelectedBlock(
                        { width_pct: Number(e.target.value) },
                        'Resize visual width',
                      )
                    }
                  />
                </label>
                <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                  Alignment
                  <select
                    aria-label="Element alignment"
                    value={elementMeta.align || 'center'}
                    onChange={(e) =>
                      onUpdateSelectedBlock(
                        {
                          meta: {
                            ...(selectedBlock.meta || {}),
                            element_style: {
                              ...elementMeta,
                              align: e.target.value as ElementAlignment,
                            },
                          },
                        },
                        'Change visual alignment',
                      )
                    }
                    className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 text-light-on-surface font-label text-label-md"
                  >
                    <option value="left">Left</option>
                    <option value="center">Center</option>
                    <option value="right">Right</option>
                  </select>
                </label>
              </div>

              {selectedBlock.type === 'image' && (
                <div className="grid grid-cols-2 gap-gutter-xs items-end">
                  <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                    Max Height (px)
                    <input
                      type="number"
                      aria-label="Image height pixels"
                      min={80}
                      max={520}
                      value={elementMeta.height_px ?? 240}
                      onChange={(e) =>
                        onUpdateSelectedBlock(
                          {
                            meta: {
                              ...(selectedBlock.meta || {}),
                              element_style: {
                                ...elementMeta,
                                height_px: Number(e.target.value || 240),
                              },
                            },
                          },
                          'Resize image height',
                        )
                      }
                      className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 text-light-on-surface font-body text-body-sm"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSelectedBlock(
                        {
                          meta: {
                            ...(selectedBlock.meta || {}),
                            element_style: {
                              ...elementMeta,
                              lock_aspect: elementMeta.lock_aspect === false ? true : false,
                            },
                          },
                        },
                        'Toggle aspect ratio lock',
                      )
                    }
                    className="inline-flex items-center justify-center gap-1 rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 font-label text-label-md text-light-on-surface"
                  >
                    {elementMeta.lock_aspect === false ? (
                      <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{elementMeta.lock_aspect === false ? 'Unlocked' : 'Aspect Locked'}</span>
                  </button>
                </div>
              )}

              <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                Caption
                <input
                  type="text"
                  aria-label="Selected element caption"
                  value={selectedBlock.caption || ''}
                  onChange={(e) =>
                    onUpdateSelectedBlock({ caption: e.target.value }, 'Update caption')
                  }
                  className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 text-light-on-surface font-body text-body-sm"
                />
              </label>

              {selectedBlock.type === 'image' && (
                <>
                  <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                    Alt Text
                    <input
                      type="text"
                      aria-label="Image alt text"
                      value={selectedBlock.alt_text || ''}
                      onChange={(e) =>
                        onUpdateSelectedBlock({ alt_text: e.target.value }, 'Update alt text')
                      }
                      className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 text-light-on-surface font-body text-body-sm"
                    />
                  </label>
                  <Link
                    to={`/documents/${docId}/images`}
                    className="inline-flex items-center justify-center rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 font-label text-label-md text-light-primary hover:bg-light-surface-container-low"
                  >
                    Replace in Image Manager
                  </Link>
                </>
              )}

              {selectedBlock.type === 'chart' && selectedBlock.visual_spec && (
                <div className="flex flex-col gap-gutter-xs">
                  <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                    Chart Title
                    <input
                      type="text"
                      aria-label="Chart title"
                      value={String(selectedBlock.visual_spec.title || '')}
                      onChange={(e) =>
                        onUpdateSelectedBlock(
                          { visual_spec: { ...selectedBlock.visual_spec, title: e.target.value } },
                          'Edit chart title',
                        )
                      }
                      className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 text-light-on-surface font-body text-body-sm"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-gutter-xs items-end">
                    <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                      Chart Type
                      <select
                        aria-label="Selected chart type"
                        value={String(selectedBlock.visual_spec.chart_type || 'bar')}
                        onChange={(e) =>
                          onUpdateSelectedBlock(
                            {
                              visual_spec: {
                                ...selectedBlock.visual_spec,
                                chart_type: e.target.value,
                              },
                            },
                            'Change chart type',
                          )
                        }
                        className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 text-light-on-surface font-label text-label-md"
                      >
                        <option value="bar">Bar</option>
                        <option value="horizontal_bar">Horizontal Bar</option>
                        <option value="line">Line</option>
                        <option value="area">Area</option>
                        <option value="pie">Pie</option>
                        <option value="donut">Donut</option>
                        <option value="scatter">Scatter</option>
                      </select>
                    </label>
                    <Link
                      to={`/documents/${docId}/editor`}
                      className="inline-flex items-center justify-center rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 font-label text-label-md text-light-primary hover:bg-light-surface-container-low"
                    >
                      Full Data Editor
                    </Link>
                  </div>
                </div>
              )}

              {(selectedBlock.type === 'flowchart' ||
                selectedBlock.type === 'diagram' ||
                selectedBlock.type === 'timeline') &&
                selectedBlock.visual_spec && (
                  <div className="flex items-center justify-between gap-2">
                    {selectedBlock.type !== 'timeline' && (
                      <label className="flex-1 flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                        Orientation
                        <select
                          aria-label="Flowchart orientation"
                          value={String(selectedBlock.visual_spec.orientation || 'vertical')}
                          onChange={(e) =>
                            onUpdateSelectedBlock(
                              {
                                visual_spec: {
                                  ...selectedBlock.visual_spec,
                                  orientation: e.target.value,
                                },
                              },
                              'Change flowchart orientation',
                            )
                          }
                          className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 text-light-on-surface font-label text-label-md"
                        >
                          <option value="vertical">Vertical</option>
                          <option value="horizontal">Horizontal</option>
                        </select>
                      </label>
                    )}
                    <Link
                      to={`/documents/${docId}/editor`}
                      className="mt-4 inline-flex items-center justify-center rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 font-label text-label-md text-light-primary hover:bg-light-surface-container-low"
                    >
                      Edit Nodes
                    </Link>
                  </div>
                )}
            </>
          )}

          {selectedBlock.type === 'table' && selectedBlock.rows && (
            <div className="flex flex-col gap-gutter-xs">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const cols = selectedBlock.rows?.[0]?.length || 2;
                    onUpdateSelectedBlock(
                      {
                        rows: [
                          ...(selectedBlock.rows || []),
                          Array.from({ length: cols }, (_, i) => `Cell ${i + 1}`),
                        ],
                      },
                      'Add table row',
                    );
                  }}
                  className="px-2 py-1 rounded border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-sm hover:border-light-primary"
                >
                  + Add Row
                </button>
                <button
                  type="button"
                  disabled={(selectedBlock.rows?.length || 0) <= 1}
                  onClick={() =>
                    onUpdateSelectedBlock(
                      { rows: (selectedBlock.rows || []).slice(0, -1) },
                      'Remove table row',
                    )
                  }
                  className="px-2 py-1 rounded border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-sm disabled:opacity-40 hover:border-light-primary"
                >
                  - Remove Row
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSelectedBlock(
                      {
                        rows: (selectedBlock.rows || []).map((r, ri) => [
                          ...r,
                          ri === 0 ? `Column ${r.length + 1}` : '',
                        ]),
                      },
                      'Add table column',
                    )
                  }
                  className="px-2 py-1 rounded border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-sm hover:border-light-primary"
                >
                  + Add Column
                </button>
                <button
                  type="button"
                  disabled={(selectedBlock.rows?.[0]?.length || 0) <= 1}
                  onClick={() =>
                    onUpdateSelectedBlock(
                      { rows: (selectedBlock.rows || []).map((r) => r.slice(0, -1)) },
                      'Remove table column',
                    )
                  }
                  className="px-2 py-1 rounded border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-sm disabled:opacity-40 hover:border-light-primary"
                >
                  - Remove Column
                </button>
              </div>
              <div className="grid grid-cols-2 gap-gutter-xs items-center pt-1">
                <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                  Cell Alignment
                  <select
                    aria-label="Table cell alignment"
                    value={elementMeta.table_cell_align || 'left'}
                    onChange={(e) =>
                      onUpdateSelectedBlock(
                        {
                          meta: {
                            ...(selectedBlock.meta || {}),
                            element_style: {
                              ...elementMeta,
                              table_cell_align: e.target.value as ElementAlignment,
                            },
                          },
                        },
                        'Change table alignment',
                      )
                    }
                    className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 text-light-on-surface font-label text-label-md"
                  >
                    <option value="left">Left</option>
                    <option value="center">Center</option>
                    <option value="right">Right</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                  Borders
                  <select
                    aria-label="Table border style"
                    value={elementMeta.table_border_style || 'grid'}
                    onChange={(e) =>
                      onUpdateSelectedBlock(
                        {
                          meta: {
                            ...(selectedBlock.meta || {}),
                            element_style: {
                              ...elementMeta,
                              table_border_style: e.target.value as
                                | 'grid'
                                | 'horizontal'
                                | 'minimal',
                            },
                          },
                        },
                        'Change table borders',
                      )
                    }
                    className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 text-light-on-surface font-label text-label-md"
                  >
                    <option value="grid">Full Grid</option>
                    <option value="horizontal">Horizontal Rows</option>
                    <option value="minimal">Minimal</option>
                  </select>
                </label>
              </div>
              <label className="inline-flex items-center gap-2 font-body text-body-sm text-light-on-surface">
                <input
                  type="checkbox"
                  checked={selectedBlock.has_header !== false}
                  onChange={(e) =>
                    onUpdateSelectedBlock(
                      { has_header: e.target.checked },
                      'Toggle table header styling',
                    )
                  }
                />
                <span>Styled Header Row</span>
              </label>
            </div>
          )}
        </div>
      )}

      {/* 5 Organized Formatting Tabs */}
      <div
        role="tablist"
        aria-label="Formatting categories"
        className="grid grid-cols-5 gap-1 rounded-md bg-light-surface-container-low p-1 border border-light-outline-variant"
      >
        {(
          [
            ['text', 'Text'],
            ['paragraph', 'Para'],
            ['style', 'Style'],
            ['layout', 'Layout'],
            ['page', 'Page'],
          ] as Array<[FormattingTabKey, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={activeTab === key}
            onClick={() => onChangeTab(key)}
            className={`py-1.5 rounded text-label-md font-label transition-colors ${
              activeTab === key
                ? 'bg-light-surface-container-lowest text-light-primary shadow-sm'
                : 'text-light-on-surface-variant hover:text-light-on-surface'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: TEXT FORMATTING */}
      {activeTab === 'text' && (
        <div role="tabpanel" aria-label="Text formatting" className="flex flex-col gap-gutter-sm">
          <CollapsibleSection title="Font Family & Size" defaultOpen={true}>
            <input
              type="search"
              aria-label="Search fonts"
              placeholder="Search fonts (e.g. Georgia, Aptos)..."
              value={fontSearch}
              onChange={(e) => setFontSearch(e.target.value)}
              className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-1.5 font-body text-body-sm text-light-on-surface"
            />
            <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
              Font Family
              <select
                aria-label="Font family"
                value={selectionState.fontFamily}
                onChange={(e) => onSetFontFamily(e.target.value)}
                className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-1.5 font-label text-label-md text-light-on-surface"
              >
                {recentFonts.length > 0 && (
                  <optgroup label="Recently Used">
                    {recentFonts.map((rf) => (
                      <option key={`recent-${rf}`} value={rf}>
                        {rf}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Available Fonts">
                  {filteredFonts.map((font) => (
                    <option key={font.value} value={font.value}>
                      {font.label}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>

            <div className="grid grid-cols-[1fr_110px] gap-gutter-xs items-end">
              <div className="flex flex-col gap-1">
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Size (pt)
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Decrease font size"
                    title="Decrease font size"
                    onClick={() => onSetFontSizePt(Math.max(8, selectionState.fontSizePt - 1))}
                    className="p-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low"
                  >
                    <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <input
                    type="number"
                    aria-label="Font size in points"
                    min={8}
                    max={72}
                    step={0.5}
                    value={selectionState.fontSizePt}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (val >= 6 && val <= 96) onSetFontSizePt(val);
                    }}
                    className="w-full text-center rounded border border-light-outline-variant bg-light-surface-container-lowest py-1 font-label text-label-md tabular-nums"
                  />
                  <button
                    type="button"
                    aria-label="Increase font size"
                    title="Increase font size"
                    onClick={() => onSetFontSizePt(Math.min(72, selectionState.fontSizePt + 1))}
                    className="p-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                Presets
                <select
                  aria-label="Preset font sizes"
                  value={
                    FONT_SIZE_PRESETS.includes(selectionState.fontSizePt as (typeof FONT_SIZE_PRESETS)[number])
                      ? selectionState.fontSizePt
                      : ''
                  }
                  onChange={(e) => {
                    if (e.target.value) onSetFontSizePt(Number(e.target.value));
                  }}
                  className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 font-label text-label-md"
                >
                  <option value="">Custom</option>
                  {FONT_SIZE_PRESETS.map((sz) => (
                    <option key={sz} value={sz}>
                      {sz} pt
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
              Font Weight
              <select
                aria-label="Font weight"
                value={selectionState.fontWeight}
                onChange={(e) => onSetFontWeight(Number(e.target.value))}
                className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-1.5 font-label text-label-md text-light-on-surface"
              >
                {FONT_WEIGHT_OPTIONS.map((w) => (
                  <option key={w.value} value={w.value}>
                    {w.label}
                  </option>
                ))}
              </select>
            </label>
          </CollapsibleSection>

          <CollapsibleSection title="Text Styling" defaultOpen={true}>
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { label: 'Bold', active: selectionState.bold, onClick: onToggleBold, Icon: Bold },
                {
                  label: 'Italic',
                  active: selectionState.italic,
                  onClick: onToggleItalic,
                  Icon: Italic,
                },
                {
                  label: 'Underline',
                  active: selectionState.underline,
                  onClick: onToggleUnderline,
                  Icon: Underline,
                },
                {
                  label: 'Strikethrough',
                  active: selectionState.strike,
                  onClick: onToggleStrike,
                  Icon: Strikethrough,
                },
                {
                  label: 'Superscript',
                  active: selectionState.superscript,
                  onClick: onToggleSuperscript,
                  Icon: Superscript,
                },
                {
                  label: 'Subscript',
                  active: selectionState.subscript,
                  onClick: onToggleSubscript,
                  Icon: Subscript,
                },
              ].map(({ label, active, onClick, Icon }) => (
                <button
                  key={label}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={active}
                  onClick={onClick}
                  className={`p-2 rounded border transition-colors ${
                    active
                      ? 'border-light-primary bg-light-primary text-light-on-primary'
                      : 'border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low'
                  }`}
                >
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </button>
              ))}
              <button
                type="button"
                title="Clear inline formatting"
                aria-label="Clear formatting"
                onClick={onClearFormatting}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant hover:text-light-on-surface font-label text-label-md"
              >
                <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Clear</span>
              </button>
            </div>
          </CollapsibleSection>

          <CollapsibleSection title="Text Color & Highlight" defaultOpen={true}>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Text Color
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Custom text color"
                    value={selectionState.color.startsWith('#') ? selectionState.color : '#1B1B24'}
                    onChange={(e) => onSetColor(e.target.value)}
                    className="w-6 h-6 rounded border border-light-outline-variant cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={onResetColor}
                    className="font-label text-label-sm text-light-primary hover:underline"
                  >
                    Reset
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {TEXT_COLOR_SWATCHES.map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    title={sw.label}
                    aria-label={`Color ${sw.label}`}
                    onClick={() => onSetColor(sw.hex)}
                    style={{ backgroundColor: sw.hex }}
                    className={`w-6 h-6 rounded-full border-2 ${
                      selectionState.color.toUpperCase() === sw.hex.toUpperCase()
                        ? 'border-light-primary ring-2 ring-light-secondary-container'
                        : 'border-light-outline-variant'
                    }`}
                  />
                ))}
                {recentColors
                  .filter((rc) => !TEXT_COLOR_SWATCHES.some((s) => s.hex.toUpperCase() === rc.toUpperCase()))
                  .map((rc) => (
                    <button
                      key={`rc-${rc}`}
                      type="button"
                      title={`Recent ${rc}`}
                      aria-label={`Recent color ${rc}`}
                      onClick={() => onSetColor(rc)}
                      style={{ backgroundColor: rc }}
                      className="w-5 h-5 rounded-full border border-light-outline-variant"
                    />
                  ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5 pt-1">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 font-body text-body-sm text-light-on-surface-variant">
                  <Highlighter className="w-3.5 h-3.5" aria-hidden="true" />
                  Highlight
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Custom highlight color"
                    value={selectionState.highlight || '#FEF08A'}
                    onChange={(e) => onSetHighlight(e.target.value)}
                    className="w-6 h-6 rounded border border-light-outline-variant cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={onRemoveHighlight}
                    className="font-label text-label-sm text-light-on-surface-variant hover:text-light-error"
                  >
                    Remove
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {HIGHLIGHT_SWATCHES.map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    title={sw.label}
                    aria-label={`Highlight ${sw.label}`}
                    onClick={() => onSetHighlight(sw.hex)}
                    style={{ backgroundColor: sw.hex }}
                    className={`w-6 h-6 rounded border-2 ${
                      selectionState.highlight.toUpperCase() === sw.hex.toUpperCase()
                        ? 'border-light-primary'
                        : 'border-light-outline-variant'
                    }`}
                  />
                ))}
              </div>
            </div>
          </CollapsibleSection>
        </div>
      )}

      {/* TAB 2: PARAGRAPH FORMATTING */}
      {activeTab === 'paragraph' && (
        <div
          role="tabpanel"
          aria-label="Paragraph formatting"
          className="flex flex-col gap-gutter-sm"
        >
          <CollapsibleSection title="Alignment & Direction" defaultOpen={true}>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  ['left', AlignLeft, 'Align Left'],
                  ['center', AlignCenter, 'Align Center'],
                  ['right', AlignRight, 'Align Right'],
                  ['justify', AlignJustify, 'Justify'],
                ] as const
              ).map(([alignKey, Icon, label]) => (
                <button
                  key={alignKey}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={selectionState.textAlign === alignKey}
                  onClick={() => onSetTextAlign(alignKey)}
                  className={`flex items-center justify-center py-2 rounded border transition-colors ${
                    selectionState.textAlign === alignKey
                      ? 'border-light-primary bg-light-primary text-light-on-primary'
                      : 'border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low'
                  }`}
                >
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                aria-pressed={selectionState.direction === 'ltr'}
                onClick={() => onSetTextDirection('ltr')}
                className={`py-1.5 px-2 rounded border font-label text-label-md ${
                  selectionState.direction === 'ltr'
                    ? 'border-light-primary bg-light-surface-container-low text-light-primary'
                    : 'border-light-outline-variant text-light-on-surface-variant'
                }`}
              >
                Left-to-Right (LTR)
              </button>
              <button
                type="button"
                aria-pressed={selectionState.direction === 'rtl'}
                onClick={() => onSetTextDirection('rtl')}
                className={`py-1.5 px-2 rounded border font-label text-label-md ${
                  selectionState.direction === 'rtl'
                    ? 'border-light-primary bg-light-surface-container-low text-light-primary'
                    : 'border-light-outline-variant text-light-on-surface-variant'
                }`}
              >
                Right-to-Left (RTL)
              </button>
            </div>
          </CollapsibleSection>

          <CollapsibleSection title="Line & Paragraph Spacing" defaultOpen={true}>
            <div className="flex flex-wrap gap-1.5 items-center">
              {LINE_SPACING_PRESETS.map((lh) => (
                <button
                  key={lh}
                  type="button"
                  onClick={() => {
                    setCustomLineInput(String(lh));
                    onSetLineHeight(lh);
                  }}
                  className={`px-2.5 py-1 rounded border font-label text-label-md tabular-nums ${
                    Math.abs(selectionState.lineHeight - lh) < 0.03
                      ? 'border-light-primary bg-light-primary text-light-on-primary'
                      : 'border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface'
                  }`}
                >
                  {lh}
                </button>
              ))}
              <input
                type="number"
                aria-label="Custom line spacing"
                min={0.9}
                max={3.0}
                step={0.05}
                value={customLineInput}
                onChange={(e) => {
                  setCustomLineInput(e.target.value);
                  const num = Number(e.target.value);
                  if (num >= 0.9 && num <= 3.0) onSetLineHeight(num);
                }}
                className="w-[70px] rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 font-label text-label-md tabular-nums"
              />
            </div>

            <div className="grid grid-cols-2 gap-gutter-sm">
              <div className="flex flex-col gap-1">
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Space Before (pt)
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Decrease space before"
                    onClick={() =>
                      onSetParagraphSpacing(
                        Math.max(0, selectionState.spaceBeforePt - 2),
                        selectionState.spaceAfterPt,
                      )
                    }
                    className="p-1 rounded border border-light-outline-variant"
                  >
                    <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <input
                    type="number"
                    aria-label="Space before points"
                    min={0}
                    max={72}
                    value={selectionState.spaceBeforePt}
                    onChange={(e) =>
                      onSetParagraphSpacing(
                        Math.max(0, Number(e.target.value || 0)),
                        selectionState.spaceAfterPt,
                      )
                    }
                    className="w-full text-center rounded border border-light-outline-variant py-1 font-label text-label-md tabular-nums"
                  />
                  <button
                    type="button"
                    aria-label="Increase space before"
                    onClick={() =>
                      onSetParagraphSpacing(
                        Math.min(72, selectionState.spaceBeforePt + 2),
                        selectionState.spaceAfterPt,
                      )
                    }
                    className="p-1 rounded border border-light-outline-variant"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Space After (pt)
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Decrease space after"
                    onClick={() =>
                      onSetParagraphSpacing(
                        selectionState.spaceBeforePt,
                        Math.max(0, selectionState.spaceAfterPt - 2),
                      )
                    }
                    className="p-1 rounded border border-light-outline-variant"
                  >
                    <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <input
                    type="number"
                    aria-label="Space after points"
                    min={0}
                    max={72}
                    value={selectionState.spaceAfterPt}
                    onChange={(e) =>
                      onSetParagraphSpacing(
                        selectionState.spaceBeforePt,
                        Math.max(0, Number(e.target.value || 0)),
                      )
                    }
                    className="w-full text-center rounded border border-light-outline-variant py-1 font-label text-label-md tabular-nums"
                  />
                  <button
                    type="button"
                    aria-label="Increase space after"
                    onClick={() =>
                      onSetParagraphSpacing(
                        selectionState.spaceBeforePt,
                        Math.min(72, selectionState.spaceAfterPt + 2),
                      )
                    }
                    className="p-1 rounded border border-light-outline-variant"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </CollapsibleSection>

          <CollapsibleSection title="Indentation & Lists" defaultOpen={true}>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onAdjustIndent({ indentLeftPt: Math.max(0, selectionState.indentLeftPt - 18) })
                }
                className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-md hover:border-light-primary"
              >
                <IndentDecrease className="w-4 h-4" aria-hidden="true" />
                <span>Decrease Indent</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onAdjustIndent({ indentLeftPt: Math.min(144, selectionState.indentLeftPt + 18) })
                }
                className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-md hover:border-light-primary"
              >
                <IndentIncrease className="w-4 h-4" aria-hidden="true" />
                <span>Increase Indent</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-gutter-xs">
              <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                Left (pt)
                <input
                  type="number"
                  aria-label="Left indent points"
                  min={0}
                  max={144}
                  value={selectionState.indentLeftPt}
                  onChange={(e) => onAdjustIndent({ indentLeftPt: Number(e.target.value || 0) })}
                  className="rounded border border-light-outline-variant px-2 py-1 font-label text-label-md tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                Right (pt)
                <input
                  type="number"
                  aria-label="Right indent points"
                  min={0}
                  max={144}
                  value={selectionState.indentRightPt}
                  onChange={(e) => onAdjustIndent({ indentRightPt: Number(e.target.value || 0) })}
                  className="rounded border border-light-outline-variant px-2 py-1 font-label text-label-md tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                1st Line
                <input
                  type="number"
                  aria-label="First line or hanging indent points"
                  min={-54}
                  max={72}
                  value={selectionState.firstLineIndentPt}
                  onChange={(e) =>
                    onAdjustIndent({ firstLineIndentPt: Number(e.target.value || 0) })
                  }
                  className="rounded border border-light-outline-variant px-2 py-1 font-label text-label-md tabular-nums"
                />
              </label>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onAdjustIndent({ firstLineIndentPt: 18 })}
                className="px-2 py-1 rounded border border-light-outline-variant text-label-sm font-label hover:border-light-primary"
              >
                First-line (+18pt)
              </button>
              <button
                type="button"
                onClick={() =>
                  onAdjustIndent({
                    indentLeftPt: Math.max(18, selectionState.indentLeftPt),
                    firstLineIndentPt: -18,
                  })
                }
                className="px-2 py-1 rounded border border-light-outline-variant text-label-sm font-label hover:border-light-primary"
              >
                Hanging (-18pt)
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1 pt-1">
              <button
                type="button"
                title="Bullet list"
                aria-label="Bullet list"
                aria-pressed={selectionState.isBulletList}
                onClick={onToggleBulletList}
                className={`p-1.5 rounded border flex items-center justify-center ${
                  selectionState.isBulletList
                    ? 'border-light-primary bg-light-primary text-light-on-primary'
                    : 'border-light-outline-variant bg-light-surface-container-lowest'
                }`}
              >
                <List className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                title="Numbered list"
                aria-label="Numbered list"
                aria-pressed={selectionState.isOrderedList}
                onClick={onToggleNumberedList}
                className={`p-1.5 rounded border flex items-center justify-center ${
                  selectionState.isOrderedList
                    ? 'border-light-primary bg-light-primary text-light-on-primary'
                    : 'border-light-outline-variant bg-light-surface-container-lowest'
                }`}
              >
                <ListOrdered className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                title="Decrease list level"
                aria-label="Decrease list level"
                onClick={onLiftListItem}
                className="p-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest text-label-sm font-label"
              >
                Outdent
              </button>
              <button
                type="button"
                title="Increase list level"
                aria-label="Increase list level"
                onClick={onSinkListItem}
                className="p-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest text-label-sm font-label"
              >
                Nest
              </button>
            </div>
          </CollapsibleSection>
        </div>
      )}

      {/* TAB 3: HEADING HIERARCHY & THEME */}
      {activeTab === 'style' && (
        <div role="tabpanel" aria-label="Styles and theme" className="flex flex-col gap-gutter-sm">
          <CollapsibleSection title="Paragraph & Heading Hierarchy" defaultOpen={true}>
            <div className="grid grid-cols-2 gap-1.5">
              {SEMANTIC_STYLE_PRESETS.map((preset) => (
                <button
                  key={preset.role}
                  type="button"
                  aria-pressed={selectionState.semanticRole === preset.role}
                  onClick={() => onApplySemanticRole(preset.role)}
                  className={`text-left px-2.5 py-1.5 rounded border transition-colors ${
                    selectionState.semanticRole === preset.role
                      ? 'border-light-primary bg-light-surface-container-low text-light-primary font-label'
                      : 'border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:border-light-primary'
                  }`}
                >
                  <div className="text-label-md font-label truncate">{preset.label}</div>
                  <div className="text-label-sm text-light-on-surface-variant tabular-nums">
                    {preset.fontSizePt}pt · {preset.fontWeight}
                  </div>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onResetBlockStyle}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset block to semantic style</span>
            </button>
          </CollapsibleSection>

          <CollapsibleSection title="Document Theme & Colors" defaultOpen={true}>
            <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
              Theme Preset
              <select
                aria-label="Export document style"
                value={docSettings.style}
                onChange={(e) => {
                  const next = e.target.value as DocumentStyleKey;
                  onUpdateDocSettings({ style: next }, next);
                }}
                className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-1.5 font-label text-label-md text-light-on-surface"
              >
                <option value="professional">Professional</option>
                <option value="academic">Academic</option>
                <option value="minimal">Minimal</option>
                <option value="creative">Creative</option>
              </select>
            </label>

            <div className="grid grid-cols-2 gap-gutter-xs">
              {(
                [
                  ['Primary Color', 'primary_color'],
                  ['Heading Color', 'heading_color'],
                  ['Accent Color', 'accent_color'],
                  ['Table Header', 'table_header_color'],
                  ['Callout Bg', 'callout_color'],
                  ['Page Paper', 'page_background_color'],
                ] as const
              ).map(([label, field]) => (
                <label
                  key={field}
                  className="flex items-center justify-between gap-2 rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 font-body text-body-sm"
                >
                  <span className="truncate">{label}</span>
                  <input
                    type="color"
                    aria-label={label}
                    value={docSettings[field]}
                    onChange={(e) => onUpdateDocSettings({ [field]: e.target.value })}
                    className="w-6 h-6 rounded border border-light-outline-variant cursor-pointer shrink-0"
                  />
                </label>
              ))}
            </div>

            <label className="flex items-center justify-between gap-2 font-body text-body-sm text-light-on-surface-variant">
              Chart Palette
              <select
                aria-label="Chart theme"
                value={docSettings.chart_theme}
                onChange={(e) =>
                  onUpdateDocSettings({
                    chart_theme: e.target.value as DocumentFormattingSettings['chart_theme'],
                  })
                }
                className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 font-label text-label-md text-light-on-surface"
              >
                <option value="indigo">Indigo-Violet</option>
                <option value="slate">Editorial Slate</option>
                <option value="forest">Forest Sage</option>
                <option value="terracotta">Terracotta Amber</option>
              </select>
            </label>

            {!confirmResetAll ? (
              <button
                type="button"
                onClick={() => setConfirmResetAll(true)}
                className="w-full py-1.5 px-3 rounded bg-light-surface-container-low border border-light-outline-variant font-label text-label-md text-light-primary hover:bg-light-surface-container"
              >
                Apply style &amp; defaults to entire document
              </button>
            ) : (
              <div className="rounded border border-warning bg-warning-container p-gutter-sm flex flex-col gap-1.5">
                <p className="font-body text-body-sm text-on-warning-container">
                  Replace manual paragraph font/spacing overrides with document defaults?
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      onApplyToEntireDocument();
                      setConfirmResetAll(false);
                    }}
                  >
                    Confirm Apply All
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setConfirmResetAll(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </CollapsibleSection>
        </div>
      )}

      {/* TAB 4: DOCUMENT-WIDE TYPOGRAPHY & SPACING */}
      {activeTab === 'layout' && (
        <div
          role="tabpanel"
          aria-label="Document layout and spacing"
          className="flex flex-col gap-gutter-sm"
        >
          <CollapsibleSection title="Global Typography Defaults" defaultOpen={true}>
            <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
              Default Body Font
              <select
                aria-label="Default body font"
                value={docSettings.default_font_family}
                onChange={(e) => onUpdateDocSettings({ default_font_family: e.target.value })}
                className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-1.5 font-label text-label-md text-light-on-surface"
              >
                {DOCUMENT_FONTS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
              Default Heading Font
              <select
                aria-label="Default heading font"
                value={docSettings.heading_font_family}
                onChange={(e) => onUpdateDocSettings({ heading_font_family: e.target.value })}
                className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-1.5 font-label text-label-md text-light-on-surface"
              >
                {DOCUMENT_FONTS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-gutter-xs">
              <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                Body Text (pt)
                <input
                  type="number"
                  aria-label="Default body font size pt"
                  min={8}
                  max={24}
                  value={docSettings.body_font_size_pt}
                  onChange={(e) =>
                    onUpdateDocSettings({ body_font_size_pt: Number(e.target.value || 11) })
                  }
                  className="rounded border border-light-outline-variant px-2 py-1 font-label text-label-md tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                Default Line Spacing
                <input
                  type="number"
                  aria-label="Default line spacing"
                  min={1.0}
                  max={2.5}
                  step={0.05}
                  value={docSettings.default_line_height}
                  onChange={(e) =>
                    onUpdateDocSettings({ default_line_height: Number(e.target.value || 1.35) })
                  }
                  className="rounded border border-light-outline-variant px-2 py-1 font-label text-label-md tabular-nums"
                />
              </label>
            </div>
          </CollapsibleSection>

          <CollapsibleSection title="Element & Section Spacing" defaultOpen={true}>
            <div className="grid grid-cols-2 gap-gutter-xs">
              <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                Paragraph Gap (pt)
                <input
                  type="number"
                  aria-label="Default paragraph spacing pt"
                  min={0}
                  max={36}
                  value={docSettings.paragraph_spacing_pt}
                  onChange={(e) =>
                    onUpdateDocSettings({ paragraph_spacing_pt: Number(e.target.value || 8) })
                  }
                  className="rounded border border-light-outline-variant px-2 py-1 font-label text-label-md tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                Section Rhythm
                <select
                  aria-label="Section spacing preset"
                  value={docSettings.section_spacing}
                  onChange={(e) =>
                    onUpdateDocSettings({
                      section_spacing: e.target.value as 'tight' | 'balanced' | 'relaxed',
                    })
                  }
                  className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 font-label text-label-md"
                >
                  <option value="tight">Tight</option>
                  <option value="balanced">Balanced</option>
                  <option value="relaxed">Relaxed</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                Image Gap (pt)
                <input
                  type="number"
                  aria-label="Image spacing pt"
                  min={0}
                  max={48}
                  value={docSettings.image_spacing_pt}
                  onChange={(e) =>
                    onUpdateDocSettings({ image_spacing_pt: Number(e.target.value || 12) })
                  }
                  className="rounded border border-light-outline-variant px-2 py-1 font-label text-label-md tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                Table Gap (pt)
                <input
                  type="number"
                  aria-label="Table spacing pt"
                  min={0}
                  max={48}
                  value={docSettings.table_spacing_pt}
                  onChange={(e) =>
                    onUpdateDocSettings({ table_spacing_pt: Number(e.target.value || 12) })
                  }
                  className="rounded border border-light-outline-variant px-2 py-1 font-label text-label-md tabular-nums"
                />
              </label>
            </div>
          </CollapsibleSection>
        </div>
      )}

      {/* TAB 5: PAGE SIZE, MARGINS, HEADER & FOOTER */}
      {activeTab === 'page' && (
        <div
          role="tabpanel"
          aria-label="Page geometry and headers"
          className="flex flex-col gap-gutter-sm"
        >
          <CollapsibleSection title="Page Size & Margins" defaultOpen={true}>
            <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
              Page Size
              <select
                aria-label="Export page size"
                value={docSettings.page_size}
                onChange={(e) =>
                  onUpdateDocSettings({ page_size: e.target.value as 'A4' | 'Letter' | 'Custom' })
                }
                className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-1.5 font-label text-label-md text-light-on-surface"
              >
                <option value="A4">A4 (210 × 297 mm)</option>
                <option value="Letter">US Letter (8.5 × 11 in)</option>
                <option value="Custom">Custom Size (mm)</option>
              </select>
            </label>

            {docSettings.page_size === 'Custom' && (
              <div className="grid grid-cols-2 gap-gutter-xs">
                <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                  Width (mm)
                  <input
                    type="number"
                    aria-label="Custom page width mm"
                    min={100}
                    max={450}
                    value={docSettings.custom_page_width_mm}
                    onChange={(e) =>
                      onUpdateDocSettings({
                        custom_page_width_mm: Number(e.target.value || 210),
                      })
                    }
                    className="rounded border border-light-outline-variant px-2 py-1 font-label text-label-md"
                  />
                </label>
                <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
                  Height (mm)
                  <input
                    type="number"
                    aria-label="Custom page height mm"
                    min={120}
                    max={600}
                    value={docSettings.custom_page_height_mm}
                    onChange={(e) =>
                      onUpdateDocSettings({
                        custom_page_height_mm: Number(e.target.value || 297),
                      })
                    }
                    className="rounded border border-light-outline-variant px-2 py-1 font-label text-label-md"
                  />
                </label>
              </div>
            )}

            <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
              Margins
              <select
                aria-label="Export page margins"
                value={docSettings.page_margins}
                onChange={(e) =>
                  onUpdateDocSettings({
                    page_margins: e.target.value as DocumentFormattingSettings['page_margins'],
                  })
                }
                className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-1.5 font-label text-label-md text-light-on-surface"
              >
                <option value="normal">{MARGIN_PRESETS_MM.normal.label}</option>
                <option value="standard">{MARGIN_PRESETS_MM.standard.label}</option>
                <option value="narrow">{MARGIN_PRESETS_MM.narrow.label}</option>
                <option value="moderate">{MARGIN_PRESETS_MM.moderate.label}</option>
                <option value="wide">{MARGIN_PRESETS_MM.wide.label}</option>
                <option value="custom">Custom Margins (mm)</option>
              </select>
            </label>

            {docSettings.page_margins === 'custom' && (
              <div className="grid grid-cols-2 gap-gutter-xs">
                {(['top', 'bottom', 'left', 'right'] as const).map((side) => (
                  <label
                    key={side}
                    className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant capitalize"
                  >
                    {side} (mm)
                    <input
                      type="number"
                      aria-label={`Custom ${side} margin mm`}
                      min={5}
                      max={60}
                      value={docSettings.custom_margins_mm[side]}
                      onChange={(e) =>
                        onUpdateDocSettings({
                          custom_margins_mm: {
                            ...docSettings.custom_margins_mm,
                            [side]: Number(e.target.value || 20),
                          },
                        })
                      }
                      className="rounded border border-light-outline-variant px-2 py-1 font-label text-label-md tabular-nums"
                    />
                  </label>
                ))}
              </div>
            )}
          </CollapsibleSection>

          <CollapsibleSection title="Header, Footer & Page Numbers" defaultOpen={true}>
            <label className="inline-flex items-center gap-2 font-body text-body-sm">
              <input
                type="checkbox"
                checked={docSettings.show_header}
                onChange={(e) => onUpdateDocSettings({ show_header: e.target.checked })}
              />
              <span>Show Running Header</span>
            </label>
            {docSettings.show_header && (
              <input
                type="text"
                aria-label="Header text"
                placeholder="Document title (default)"
                value={docSettings.header_text}
                onChange={(e) => onUpdateDocSettings({ header_text: e.target.value })}
                className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-1.5 font-body text-body-sm"
              />
            )}

            <label className="inline-flex items-center gap-2 font-body text-body-sm pt-1">
              <input
                type="checkbox"
                checked={docSettings.show_footer}
                onChange={(e) => onUpdateDocSettings({ show_footer: e.target.checked })}
              />
              <span>Show Running Footer</span>
            </label>
            {docSettings.show_footer && (
              <>
                <input
                  type="text"
                  aria-label="Footer text"
                  placeholder="Section label or note"
                  value={docSettings.footer_text}
                  onChange={(e) => onUpdateDocSettings({ footer_text: e.target.value })}
                  className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-1.5 font-body text-body-sm"
                />
                <label className="flex items-center justify-between gap-2 font-body text-body-sm text-light-on-surface-variant">
                  Page Number Placement
                  <select
                    aria-label="Page number placement"
                    value={docSettings.page_number_placement}
                    onChange={(e) =>
                      onUpdateDocSettings({
                        page_number_placement: e.target.value as
                          | 'left'
                          | 'center'
                          | 'right'
                          | 'none',
                      })
                    }
                    className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 font-label text-label-md text-light-on-surface"
                  >
                    <option value="right">Right</option>
                    <option value="center">Center</option>
                    <option value="left">Left</option>
                    <option value="none">Hidden</option>
                  </select>
                </label>
              </>
            )}
          </CollapsibleSection>
        </div>
      )}

      {/* Visual Review & Individual Confirmation Before Final Export */}
      {visualBlocks.length > 0 && (
        <CollapsibleSection title="Visual Review Before Export" defaultOpen={true}>
          <div className="flex items-center justify-between gap-gutter-xs">
            <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
              {visualStats.confirmed}/{visualStats.total} confirmed
            </span>
            {onConfirmAllVisuals && (
              <Button
                size="sm"
                variant="secondary"
                disabled={visualStats.unconfirmedValid === 0}
                onClick={onConfirmAllVisuals}
              >
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Confirm All Visuals</span>
              </Button>
            )}
          </div>

          <ul className="flex flex-col gap-gutter-xs" aria-label="Document visuals review list">
            {visualBlocks.map((vb) => {
              const st = getVisualStatusInfo(vb);
              const typeLabel = getVisualTypeLabel(vb.type);
              const title = vb.caption || vb.text || vb.alt_text || typeLabel;
              return (
                <li
                  key={vb.id}
                  className="rounded border border-light-outline-variant bg-light-surface-container-lowest p-gutter-xs flex flex-col gap-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-label text-label-sm text-light-on-surface truncate">
                        {title}
                      </div>
                      <div className="font-body text-[11px] text-light-on-surface-variant">
                        {typeLabel}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full border font-label text-[10px] font-medium ${st.badgeClass}`}
                    >
                      {st.label}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {onInspectVisual && (
                      <button
                        type="button"
                        onClick={() => onInspectVisual(vb.id)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-light-outline-variant text-[11px] font-label text-light-on-surface hover:bg-light-surface-container-low"
                      >
                        <Maximize2 className="w-3 h-3" aria-hidden="true" />
                        <span>Zoom</span>
                      </button>
                    )}
                    {onConfirmVisual && st.key !== 'failed' && st.key !== 'confirmed' && (
                      <button
                        type="button"
                        onClick={() => onConfirmVisual(vb.id)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-light-primary text-light-on-primary text-[11px] font-label hover:bg-light-primary-container"
                      >
                        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                        <span>Confirm {typeLabel}</span>
                      </button>
                    )}
                    {st.key === 'failed' && onRetryFailedVisual && (
                      <button
                        type="button"
                        onClick={() => onRetryFailedVisual(vb.id)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-300 bg-amber-50 text-[11px] font-label text-amber-900 hover:bg-amber-100"
                      >
                        <RefreshCw className="w-3 h-3" aria-hidden="true" />
                        <span>Retry</span>
                      </button>
                    )}
                    {st.key === 'failed' && onDeleteVisualBlock && (
                      <button
                        type="button"
                        onClick={() => onDeleteVisualBlock(vb.id)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-300 bg-rose-50 text-[11px] font-label text-rose-800 hover:bg-rose-100"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </CollapsibleSection>
      )}

      {/* Pre-Export Checklist, Included Summary, Export History */}
      <CollapsibleSection title="Pre-export Checklist" defaultOpen={false}>
        {warnings.length === 0 ? (
          <p className="font-body text-body-sm text-success">
            All blocks have captions, alt text, and valid content.
          </p>
        ) : (
          <ul className="flex flex-col gap-gutter-xs font-body text-body-sm text-warning">
            {warnings.slice(0, 6).map((w, idx) => (
              <li key={idx}>• {w.message}</li>
            ))}
          </ul>
        )}
      </CollapsibleSection>

      <CollapsibleSection title="Included in Export" defaultOpen={false}>
        <ul className="flex flex-col gap-gutter-xs text-light-on-surface-variant font-body text-body-sm tabular-nums">
          <li className="flex justify-between">
            <span>Charts &amp; diagrams</span>
            <span className="text-light-on-surface">{chartFlowCount}</span>
          </li>
          <li className="flex justify-between">
            <span>Embedded images</span>
            <span className="text-light-on-surface">{imageCount}</span>
          </li>
          <li className="flex justify-between">
            <span>Structured tables</span>
            <span className="text-light-on-surface">{tableCount}</span>
          </li>
        </ul>
      </CollapsibleSection>

      {exportHistory.length > 0 && (
        <CollapsibleSection title="Export History" defaultOpen={false}>
          <ul className="flex flex-col gap-gutter-xs">
            {exportHistory.slice(0, 5).map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-gutter-xs font-body text-body-sm"
              >
                <span className="truncate">
                  {item.export_format.toUpperCase()} · v{item.version_number}
                </span>
                {item.download_url ? (
                  <button
                    type="button"
                    disabled={effectiveDownloadingId === item.id}
                    onClick={() => {
                      void triggerDownload(item);
                    }}
                    className="font-label text-label-md text-light-primary hover:underline disabled:opacity-50"
                  >
                    {effectiveDownloadingId === item.id ? 'Downloading...' : 'Download'}
                  </button>
                ) : (
                  <span className="text-light-on-surface-variant">{item.status}</span>
                )}
              </li>
            ))}
          </ul>
        </CollapsibleSection>
      )}
    </div>
  );
}
