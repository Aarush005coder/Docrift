import { useCallback, useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Maximize2,
  Minimize2,
  Monitor,
  Smartphone,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Badge, Button } from '../../components/common/StitchPrimitives';
import { apiRequest } from '../../services/apiClient';
import type { DocumentSummary } from '../../types/docupolish';
import { getTemplateLayoutModule } from '../../templates/registry';
import { TemplateSheetRenderer } from './TemplateSheetRenderer';
import type { TemplateItem, TemplatePreviewPayload } from './templateTypes';

export function TemplatePreviewModal({
  template,
  allTemplates = [],
  open,
  onOpenChange,
  onApplyTemplate,
  onCustomizeCopy,
}: {
  template: TemplateItem | null;
  allTemplates?: TemplateItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApplyTemplate: (tpl: TemplateItem) => void;
  onCustomizeCopy: (tpl: TemplateItem) => void;
}) {
  const [pageIdx, setPageIdx] = useState(0);
  const [zoom, setZoom] = useState<number>(100);
  const [zoomMode, setZoomMode] = useState<'manual' | 'fit-width' | 'fit-page'>('manual');
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [fullscreen, setFullscreen] = useState(false);
  const [contentMode, setContentMode] = useState<'sample' | 'my_doc'>('sample');
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareTemplateId, setCompareTemplateId] = useState<string>('');
  const [canvasBox, setCanvasBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const canvasScrollRef = useRef<HTMLDivElement>(null);

  const docsQuery = useQuery<{ count: number; results: DocumentSummary[] }>({
    queryKey: ['documents', 'preview-picker'],
    queryFn: () => apiRequest('/api/documents/?page_size=20'),
    enabled: open && contentMode === 'my_doc',
  });

  const previewQuery = useQuery<TemplatePreviewPayload>({
    queryKey: ['template-preview', template?.id, contentMode === 'my_doc' ? selectedDocId : ''],
    queryFn: () =>
      apiRequest(
        `/api/templates/${template?.id}/preview/${
          contentMode === 'my_doc' && selectedDocId ? `?document_id=${selectedDocId}` : ''
        }`,
      ),
    enabled: Boolean(open && template?.id),
  });

  const comparePreviewQuery = useQuery<TemplatePreviewPayload>({
    queryKey: ['template-preview-compare', compareTemplateId, contentMode === 'my_doc' ? selectedDocId : ''],
    queryFn: () =>
      apiRequest(
        `/api/templates/${compareTemplateId}/preview/${
          contentMode === 'my_doc' && selectedDocId ? `?document_id=${selectedDocId}` : ''
        }`,
      ),
    enabled: Boolean(open && compareOpen && compareTemplateId),
  });

  const cfg = template?.config_json;
  const pages = previewQuery.data?.pages || [];
  const safeIdx = Math.min(pageIdx, Math.max(0, pages.length - 1));
  const isLandscape = (cfg?.page?.orientation || cfg?.orientation) === 'landscape';

  const baseW = viewport === 'mobile' ? (isLandscape ? 315 : 297) : isLandscape ? 842 : 595;
  const baseH = viewport === 'mobile' ? (isLandscape ? 223 : 420) : isLandscape ? 595 : 842;

  useEffect(() => {
    const el = canvasScrollRef.current;
    if (!el || !open) return;
    const measure = () => setCanvasBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, viewport, fullscreen, compareOpen]);

  const computeFitWidth = useCallback(() => {
    if (canvasBox.w <= 120) return 100;
    const targetW = compareOpen ? baseW * 2 + 24 : baseW;
    return Math.max(40, Math.min(150, Math.floor(((canvasBox.w - 48) / targetW) * 100)));
  }, [baseW, canvasBox.w, compareOpen]);

  const computeFitPage = useCallback(() => {
    if (canvasBox.w <= 120 || canvasBox.h <= 120) return 75;
    const scale = Math.min((canvasBox.w - 48) / baseW, (canvasBox.h - 48) / baseH);
    return Math.max(40, Math.min(150, Math.floor(scale * 100)));
  }, [baseH, baseW, canvasBox.h, canvasBox.w]);

  useEffect(() => {
    if (!open || !template) return;
    setPageIdx(0);
    setZoom(100);
    setZoomMode('manual');
    setFullscreen(false);
    setCompareOpen(false);
    if (allTemplates.length > 1) {
      const alt = allTemplates.find((t) => t.id !== template.id);
      if (alt) setCompareTemplateId(alt.id);
    }
  }, [open, template, allTemplates]);

  useEffect(() => {
    if (zoomMode === 'fit-width') setZoom(computeFitWidth());
    else if (zoomMode === 'fit-page') setZoom(computeFitPage());
  }, [zoomMode, computeFitWidth, computeFitPage]);

  const jumpToPage = useCallback(
    (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(pages.length - 1, targetIdx));
      setPageIdx(clamped);
      const el = canvasScrollRef.current?.querySelector<HTMLElement>(
        `[data-preview-page="${clamped + 1}"]`,
      );
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    [pages.length],
  );

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT')) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        jumpToPage(safeIdx + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        jumpToPage(safeIdx - 1);
      } else if (e.key === '+' || e.key === '=') {
        setZoomMode('manual');
        setZoom((z) => Math.min(150, z + 25));
      } else if (e.key === '-') {
        setZoomMode('manual');
        setZoom((z) => Math.max(50, z - 25));
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, safeIdx, jumpToPage]);

  if (!template) return null;

  const pageWmm = isLandscape ? 297 : 210;
  const pageHmm = isLandscape ? 210 : 297;
  const zoomScale = zoom / 100;
  const fallbacks = previewQuery.data?.export_fallbacks || cfg?.exportFallbacks || [];
  const a11yWarnings = previewQuery.data?.accessibility_warnings || [];
  const compareTarget = allTemplates.find((t) => t.id === compareTemplateId);
  const myDocBlocks =
    contentMode === 'my_doc' && selectedDocId ? previewQuery.data?.document_blocks : undefined;
  const bespokeModule = getTemplateLayoutModule(template.slug || cfg?.slug || cfg?.id);
  const effectivePages =
    bespokeModule && contentMode === 'sample'
      ? [
          {
            page_number: 1,
            kind: 'cover' as const,
            title: bespokeModule.sample.coverTitle,
            elements: ['cover'],
          },
          {
            page_number: 2,
            kind: 'content' as const,
            title: bespokeModule.sample.sectionOneTitle,
            elements: ['text'],
          },
          {
            page_number: 3,
            kind: 'visuals' as const,
            title: bespokeModule.sample.tableTitle,
            elements: ['table', 'figure'],
          },
        ]
      : pages;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setPageIdx(0);
          setZoom(100);
          setZoomMode('manual');
          setFullscreen(false);
          setCompareOpen(false);
          if (!compareTemplateId && allTemplates.length > 1) {
            const alt = allTemplates.find((t) => t.id !== template.id);
            if (alt) setCompareTemplateId(alt.id);
          }
        }
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-light-inverse-surface/50 z-40" />
        <Dialog.Content
          aria-label={`Preview ${template.name}`}
          className={`fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 ${
            fullscreen ? 'w-[99vw] h-[97vh] max-w-none max-h-none' : 'w-[96vw] max-w-[1160px] max-h-[92vh]'
          } rounded-lg border border-light-outline-variant bg-light-surface-container-lowest shadow-2xl flex flex-col overflow-hidden`}
        >
          {/* Header Bar */}
          <div className="px-gutter-lg py-gutter-md border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm bg-light-surface-container-lowest">
            <div>
              <Dialog.Title className="font-headline text-headline-sm text-light-on-surface flex items-center gap-2 flex-wrap">
                <span>{template.name}</span>
                <Badge variant="status">v{template.version}</Badge>
                <span className="px-2 py-0.5 rounded-full bg-light-surface-container-low border border-light-outline-variant font-label text-[11px] text-light-on-surface-variant">
                  {isLandscape ? 'A4 Landscape · 297 × 210 mm' : 'A4 Portrait · 210 × 297 mm'}
                </span>
                {template.ats_friendly && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-label text-[11px]">
                    ATS-Friendly
                  </span>
                )}
              </Dialog.Title>
              <Dialog.Description className="font-body text-body-sm text-light-on-surface-variant">
                {template.description}
              </Dialog.Description>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label={fullscreen ? 'Exit full screen preview' : 'Enter full screen preview'}
                onClick={() => setFullscreen((v) => !v)}
                className="p-1.5 rounded border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container-low"
              >
                {fullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close preview"
                  className="p-1.5 rounded border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container-low"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>
          </div>

          {/* Preview Controls Bar */}
          <div className="px-gutter-lg py-gutter-xs border-b border-light-outline-variant bg-light-surface-container-low flex flex-wrap items-center justify-between gap-gutter-sm">
            <div className="flex flex-wrap items-center gap-gutter-xs">
              <button
                type="button"
                aria-label="Previous preview page"
                disabled={safeIdx <= 0}
                onClick={() => jumpToPage(safeIdx - 1)}
                className="p-1 rounded border border-light-outline-variant bg-light-surface-container-lowest disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="font-label text-label-md tabular-nums px-1">
                Page {safeIdx + 1} / {Math.max(1, pages.length)}
              </span>
              <button
                type="button"
                aria-label="Next preview page"
                disabled={safeIdx >= pages.length - 1}
                onClick={() => jumpToPage(safeIdx + 1)}
                className="p-1 rounded border border-light-outline-variant bg-light-surface-container-lowest disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>

              {/* Sample vs My Content Toggle */}
              <div className="inline-flex rounded border border-light-outline-variant bg-light-surface-container-lowest p-0.5 ml-2">
                <button
                  type="button"
                  aria-pressed={contentMode === 'sample'}
                  onClick={() => setContentMode('sample')}
                  className={`px-2 py-0.5 rounded text-[11px] font-label ${
                    contentMode === 'sample' ? 'bg-light-primary text-light-on-primary' : ''
                  }`}
                >
                  Sample Content
                </button>
                <button
                  type="button"
                  aria-pressed={contentMode === 'my_doc'}
                  onClick={() => setContentMode('my_doc')}
                  className={`px-2 py-0.5 rounded text-[11px] font-label ${
                    contentMode === 'my_doc' ? 'bg-light-primary text-light-on-primary' : ''
                  }`}
                >
                  My Content
                </button>
              </div>

              {contentMode === 'my_doc' && (
                <select
                  aria-label="Select document to preview with template"
                  value={selectedDocId}
                  onChange={(e) => setSelectedDocId(e.target.value)}
                  className="h-7 rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 text-[11.5px]"
                >
                  <option value="">Choose one of your documents...</option>
                  {(docsQuery.data?.results || []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))}
                </select>
              )}

              {allTemplates.length > 1 && (
                <button
                  type="button"
                  aria-pressed={compareOpen}
                  onClick={() => setCompareOpen((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-label text-[11px] ${
                    compareOpen
                      ? 'border-light-primary bg-light-primary/10 text-light-primary'
                      : 'border-light-outline-variant bg-light-surface-container-lowest'
                  }`}
                >
                  <Columns2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Compare</span>
                </button>
              )}
              {compareOpen && allTemplates.length > 1 && (
                <select
                  aria-label="Compare against second template"
                  value={compareTemplateId}
                  onChange={(e) => setCompareTemplateId(e.target.value)}
                  className="h-7 rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 text-[11.5px] max-w-[190px]"
                >
                  {allTemplates
                    .filter((t) => t.id !== template.id)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        vs {t.name}
                      </option>
                    ))}
                </select>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-gutter-sm">
              <div className="inline-flex rounded border border-light-outline-variant bg-light-surface-container-lowest p-0.5">
                <button
                  type="button"
                  aria-label="Desktop preview mode"
                  aria-pressed={viewport === 'desktop'}
                  onClick={() => setViewport('desktop')}
                  className={`p-1 rounded ${
                    viewport === 'desktop' ? 'bg-light-primary text-light-on-primary' : ''
                  }`}
                >
                  <Monitor className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Mobile preview mode"
                  aria-pressed={viewport === 'mobile'}
                  onClick={() => setViewport('mobile')}
                  className={`p-1 rounded ${
                    viewport === 'mobile' ? 'bg-light-primary text-light-on-primary' : ''
                  }`}
                >
                  <Smartphone className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Zoom out preview"
                  disabled={zoom <= 50}
                  onClick={() => {
                    setZoomMode('manual');
                    setZoom((z) => Math.max(50, z - 25));
                  }}
                  className="p-1 rounded border border-light-outline-variant bg-light-surface-container-lowest disabled:opacity-40"
                >
                  <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <span className="font-label text-label-sm tabular-nums w-11 text-center">
                  {zoom}%
                </span>
                <button
                  type="button"
                  aria-label="Zoom in preview"
                  disabled={zoom >= 150}
                  onClick={() => {
                    setZoomMode('manual');
                    setZoom((z) => Math.min(150, z + 25));
                  }}
                  className="p-1 rounded border border-light-outline-variant bg-light-surface-container-lowest disabled:opacity-40"
                >
                  <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-pressed={zoomMode === 'fit-width'}
                  onClick={() => {
                    setZoomMode('fit-width');
                    setZoom(computeFitWidth());
                  }}
                  className={`px-2 py-1 rounded border font-label text-[11px] ${
                    zoomMode === 'fit-width'
                      ? 'border-light-primary bg-light-primary/10 text-light-primary'
                      : 'border-light-outline-variant bg-light-surface-container-lowest'
                  }`}
                >
                  Fit to Width
                </button>
                <button
                  type="button"
                  aria-pressed={zoomMode === 'fit-page'}
                  onClick={() => {
                    setZoomMode('fit-page');
                    setZoom(computeFitPage());
                  }}
                  className={`px-2 py-1 rounded border font-label text-[11px] ${
                    zoomMode === 'fit-page'
                      ? 'border-light-primary bg-light-primary/10 text-light-primary'
                      : 'border-light-outline-variant bg-light-surface-container-lowest'
                  }`}
                >
                  Fit to Page
                </button>
              </div>
            </div>
          </div>

          {/* Body: Vertically Scrollable Multi-Page A4 Preview (+ Optional Side-by-Side Comparison) & Inspector */}
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_290px] overflow-hidden">
            <div
              ref={canvasScrollRef}
              className="overflow-auto bg-light-surface-container p-gutter-lg flex flex-col items-center gap-gutter-lg"
            >
              {previewQuery.isLoading || effectivePages.length === 0 || !cfg ? (
                <div
                  style={{ width: `${baseW}px`, height: `${baseH}px` }}
                  className="animate-pulse bg-light-surface-container-lowest rounded shrink-0"
                />
              ) : (
                effectivePages.map((pg) => {
                  const scaledW = Math.ceil(baseW * zoomScale);
                  const scaledH = Math.ceil(baseH * zoomScale);
                  const cmpCfg = compareTarget?.config_json;
                  const cmpModule = compareTarget
                    ? getTemplateLayoutModule(compareTarget.slug || cmpCfg?.slug || cmpCfg?.id)
                    : undefined;
                  const cmpLandscape = (cmpCfg?.page?.orientation || cmpCfg?.orientation) === 'landscape';
                  const cmpBaseW = viewport === 'mobile' ? (cmpLandscape ? 315 : 297) : cmpLandscape ? 842 : 595;
                  const cmpBaseH = viewport === 'mobile' ? (cmpLandscape ? 223 : 420) : cmpLandscape ? 595 : 842;
                  const sheetScale = (baseW / (isLandscape ? 842 : 595)) * zoomScale;

                  return (
                    <div
                      key={pg.page_number}
                      className={compareOpen && cmpCfg ? 'flex flex-wrap justify-center gap-6 items-start' : 'shrink-0'}
                    >
                      <div
                        data-preview-page-wrapper={pg.page_number}
                        data-preview-page={pg.page_number}
                        data-page-aspect={isLandscape ? '297/210' : '210/297'}
                        style={{ width: `${scaledW}px`, height: `${scaledH}px` }}
                        className="shrink-0 relative overflow-hidden rounded-sm doc-paper-shadow"
                      >
                        {bespokeModule && contentMode === 'sample' ? (
                          <div
                            style={{
                              width: `${isLandscape ? 842 : 595}px`,
                              height: `${isLandscape ? 595 : 842}px`,
                              transform: `scale(${sheetScale})`,
                              transformOrigin: 'top left',
                            }}
                          >
                            {pg.page_number === 1 ? (
                              <bespokeModule.Cover
                                tokens={bespokeModule.tokens}
                                content={bespokeModule.sample}
                                pageKind="cover"
                                pageNumber={1}
                                totalPages={3}
                              />
                            ) : (
                              <bespokeModule.InnerPage
                                tokens={bespokeModule.tokens}
                                content={bespokeModule.sample}
                                pageKind={pg.page_number === 2 ? 'text' : 'visual'}
                                pageNumber={pg.page_number}
                                totalPages={3}
                              />
                            )}
                          </div>
                        ) : (
                          <TemplateSheetRenderer
                            config={{ ...cfg, name: template.name }}
                            page={pg}
                            pageNumber={pg.page_number}
                            totalPages={effectivePages.length}
                            baseWidthPx={baseW}
                            baseHeightPx={baseH}
                            scale={zoomScale}
                            documentBlocks={myDocBlocks}
                          />
                        )}
                      </div>

                      {compareOpen && cmpCfg && (
                        <div
                          aria-label={`Comparison sheet ${compareTarget.name}`}
                          style={{
                            width: `${Math.ceil(cmpBaseW * zoomScale)}px`,
                            height: `${Math.ceil(cmpBaseH * zoomScale)}px`,
                          }}
                          className="shrink-0 relative overflow-hidden rounded-sm doc-paper-shadow ring-2 ring-light-primary/40"
                        >
                          {cmpModule && contentMode === 'sample' ? (
                            <div
                              style={{
                                width: `${cmpLandscape ? 842 : 595}px`,
                                height: `${cmpLandscape ? 595 : 842}px`,
                                transform: `scale(${(cmpBaseW / (cmpLandscape ? 842 : 595)) * zoomScale})`,
                                transformOrigin: 'top left',
                              }}
                            >
                              {pg.page_number === 1 ? (
                                <cmpModule.Cover
                                  tokens={cmpModule.tokens}
                                  content={cmpModule.sample}
                                  pageKind="cover"
                                  pageNumber={1}
                                  totalPages={3}
                                />
                              ) : (
                                <cmpModule.InnerPage
                                  tokens={cmpModule.tokens}
                                  content={cmpModule.sample}
                                  pageKind={pg.page_number === 2 ? 'text' : 'visual'}
                                  pageNumber={pg.page_number}
                                  totalPages={3}
                                />
                              )}
                            </div>
                          ) : (
                            <TemplateSheetRenderer
                              config={{ ...cmpCfg, name: compareTarget.name }}
                              page={comparePreviewQuery.data?.pages?.[pg.page_number - 1] || pg}
                              pageNumber={pg.page_number}
                              totalPages={effectivePages.length}
                              baseWidthPx={cmpBaseW}
                              baseHeightPx={cmpBaseH}
                              scale={zoomScale}
                              documentBlocks={myDocBlocks}
                            />
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Right Rules, Accessibility & Capability Inspector */}
            <aside className="border-t lg:border-t-0 lg:border-l border-light-outline-variant p-gutter-md bg-light-surface-container-lowest overflow-y-auto flex flex-col justify-between gap-gutter-md">
              <div className="flex flex-col gap-gutter-sm font-body text-body-sm">
                <h3 className="font-title text-title-sm text-light-on-surface">
                  Template Specifications
                </h3>
                <div className="flex justify-between">
                  <span className="text-light-on-surface-variant">Archetype</span>
                  <strong className="capitalize">{cfg?.layout?.archetype || 'single-column'}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-light-on-surface-variant">Body Font</span>
                  <strong>
                    {cfg?.tokens?.fonts?.body || cfg?.typography?.default_font} ({cfg?.tokens?.typeScalePt?.body || cfg?.typography?.body_font_pt}pt)
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-light-on-surface-variant">Heading Font</span>
                  <strong>{cfg?.tokens?.fonts?.heading || cfg?.typography?.heading_font}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-light-on-surface-variant">Page &amp; Columns</span>
                  <strong className="capitalize">
                    A4 ({pageWmm}×{pageHmm}mm) · {cfg?.layout?.columns || 1} col
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-light-on-surface-variant">Line Spacing</span>
                  <strong>{cfg?.tokens?.lineHeight || cfg?.typography?.line_spacing}</strong>
                </div>

                {fallbacks.length > 0 && (
                  <div className="mt-2 rounded border border-light-outline-variant bg-light-surface-container-low p-2 text-[11.5px]">
                    <div className="font-label font-semibold text-light-on-surface mb-1">
                      DOCX Capability Matrix Notes
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-light-on-surface-variant">
                      {fallbacks.map((fb, idx) => (
                        <li key={idx}>
                          <strong>{fb.feature}:</strong> {fb.note}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {a11yWarnings.length > 0 && (
                  <div className="mt-1 rounded border border-amber-300 bg-amber-50 p-2 text-[11.5px] text-amber-900">
                    <div className="flex items-center gap-1 font-label font-semibold mb-1">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>Accessibility Warnings</span>
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {a11yWarnings.map((w, idx) => (
                        <li key={idx}>{w.message}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-gutter-xs pt-gutter-sm border-t border-light-outline-variant">
                <Button variant="primary" onClick={() => onApplyTemplate(template)}>
                  Apply Template
                </Button>
                <Button variant="secondary" onClick={() => onCustomizeCopy(template)}>
                  Customize Copy
                </Button>
              </div>
            </aside>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
