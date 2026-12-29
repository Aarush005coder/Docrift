import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  CheckCircle2,
  Maximize2,
  Minimize2,
  Pencil,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Badge, Button } from '../common/StitchPrimitives';
import { ChartPreviewSvg } from './ChartPreviewSvg';
import { FlowchartSvgRenderer } from './FlowchartSvgRenderer';
import { computeFlowchartPositions } from './flowchartLayout';
import { resolveApiUrl } from '../../services/apiClient';
import type {
  DocumentBlock,
  FlowchartEdge,
  FlowchartNode,
  FlowchartOrientation,
  TimelineEventItem,
} from '../../types/docupolish';

interface VisualInspectModalProps {
  block: DocumentBlock | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (blockId: string) => void;
  onEdit?: (block: DocumentBlock) => void;
  onReplaceOrRegenerate?: (block: DocumentBlock) => void;
  onDelete?: (blockId: string) => void;
}

export function getVisualStatusInfo(block: DocumentBlock): {
  key: 'confirmed' | 'unconfirmed' | 'needs_attention' | 'failed';
  label: 'Confirmed' | 'Not Confirmed' | 'Needs Attention' | 'Failed to Render';
  variant: 'success' | 'warning' | 'error' | 'status';
  badgeClass: string;
} {
  if (block.render_status === 'failed') {
    return {
      key: 'failed',
      label: 'Failed to Render',
      variant: 'error',
      badgeClass: 'border-rose-300 bg-rose-50 text-rose-800',
    };
  }
  if (block.render_status === 'needs_attention') {
    return {
      key: 'needs_attention',
      label: 'Needs Attention',
      variant: 'warning',
      badgeClass: 'border-amber-300 bg-amber-50 text-amber-900',
    };
  }
  if (block.is_confirmed) {
    return {
      key: 'confirmed',
      label: 'Confirmed',
      variant: 'success',
      badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-800',
    };
  }
  return {
    key: 'unconfirmed',
    label: 'Not Confirmed',
    variant: 'status',
    badgeClass: 'border-light-outline-variant bg-light-surface-container-low text-light-primary',
  };
}

export function getVisualTypeLabel(type: DocumentBlock['type']): string {
  switch (type) {
    case 'image':
      return 'Image';
    case 'table':
      return 'Table';
    case 'chart':
      return 'Chart';
    case 'flowchart':
      return 'Flowchart';
    case 'diagram':
      return 'Diagram';
    case 'timeline':
      return 'Timeline';
    case 'callout':
      return 'Callout';
    default:
      return type.replace('_', ' ');
  }
}

export function VisualInspectModal({
  block,
  open,
  onOpenChange,
  onConfirm,
  onEdit,
  onReplaceOrRegenerate,
  onDelete,
}: VisualInspectModalProps) {
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [fitToScreenActive, setFitToScreenActive] = useState<boolean>(false);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [fullscreen, setFullscreen] = useState(false);
  const [viewportBox, setViewportBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [imgDims, setImgDims] = useState<{ w: number; h: number } | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  );

  useEffect(() => {
    if (open) {
      setZoomPct(100);
      setFitToScreenActive(false);
      setPan({ x: 0, y: 0 });
      setImgDims(null);
    }
  }, [open, block?.id]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!open || !el) return;
    const measure = () => {
      setViewportBox({ w: el.clientWidth, h: el.clientHeight });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, fullscreen, block?.id]);

  const clampZoom = (val: number) => Math.max(25, Math.min(300, Math.round(val)));

  const naturalBounds = useMemo(() => {
    if (!block) return { w: 560, h: 360 };
    const specObj = (block.visual_spec || {}) as Record<string, unknown>;
    if (block.type === 'flowchart' || block.type === 'diagram') {
      const nodes = Array.isArray(specObj.nodes) ? (specObj.nodes as FlowchartNode[]) : [];
      const edges = Array.isArray(specObj.edges) ? (specObj.edges as FlowchartEdge[]) : [];
      const orient = ((specObj.orientation as FlowchartOrientation) ||
        'horizontal') as FlowchartOrientation;
      const pattern = String(specObj.diagram_pattern || 'linear_process');
      const pos = computeFlowchartPositions(nodes, edges, orient, true, pattern);
      return { w: Math.max(320, pos.bounds.width), h: Math.max(200, pos.bounds.height) };
    }
    if ((block.type === 'image' || block.type === 'chart') && imgDims) {
      return imgDims;
    }
    return { w: 560, h: 360 };
  }, [block, imgDims]);

  const computeFitZoomPct = useCallback(() => {
    if (viewportBox.w <= 60 || viewportBox.h <= 60) {
      return 85;
    }
    const availW = Math.max(120, viewportBox.w - 36);
    const availH = Math.max(120, viewportBox.h - 48);
    const scale = Math.min(availW / naturalBounds.w, availH / naturalBounds.h);
    return clampZoom(Math.floor(scale * 100));
  }, [naturalBounds.h, naturalBounds.w, viewportBox.h, viewportBox.w]);

  useEffect(() => {
    if (!fitToScreenActive) return;
    setZoomPct(computeFitZoomPct());
    setPan({ x: 0, y: 0 });
  }, [fitToScreenActive, computeFitZoomPct]);

  if (!block) return null;

  const typeLabel = getVisualTypeLabel(block.type);
  const statusInfo = getVisualStatusInfo(block);
  const spec = (block.visual_spec || {}) as Record<string, unknown>;
  const isScaledVectorOrImage =
    block.type === 'flowchart' ||
    block.type === 'diagram' ||
    block.type === 'chart' ||
    block.type === 'image';
  const zoomScale = zoomPct / 100;

  const updateZoom = (next: number) => {
    setFitToScreenActive(false);
    const clamped = clampZoom(next);
    setZoomPct(clamped);
    if (clamped <= 100) setPan({ x: 0, y: 0 });
  };

  const handleFitToScreen = () => {
    setFitToScreenActive(true);
    setZoomPct(computeFitZoomPct());
    setPan({ x: 0, y: 0 });
  };

  const handleResetZoom = () => {
    setFitToScreenActive(false);
    setZoomPct(100);
    setPan({ x: 0, y: 0 });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (zoomPct <= 100) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    // Clamp pan range strictly so visual remains accessible inside preview area
    const maxOffset = Math.max(80, Math.round((zoomPct - 100) * 3.5));
    setPan({
      x: Math.max(-maxOffset, Math.min(maxOffset, dragRef.current.origX + dx)),
      y: Math.max(-maxOffset, Math.min(maxOffset, dragRef.current.origY + dy)),
    });
  };

  const renderVisualBody = () => {
    if (block.type === 'image' && block.asset_id) {
      return (
        <img
          src={resolveApiUrl(`/api/assets/${block.asset_id}/file/`)}
          alt={block.alt_text || block.caption || 'Document image preview'}
          onLoad={(e) => {
            const el = e.currentTarget;
            if (el.naturalWidth > 0 && el.naturalHeight > 0) {
              const cappedW = Math.min(680, el.naturalWidth);
              const cappedH = Math.round((cappedW / el.naturalWidth) * el.naturalHeight);
              setImgDims({ w: cappedW, h: cappedH });
            }
          }}
          className="w-full h-full object-contain rounded select-none pointer-events-none"
        />
      );
    }

    if (block.type === 'table' && Array.isArray(block.rows) && block.rows.length > 0) {
      return (
        <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded overflow-hidden min-w-[360px]">
          <table className="w-full border-collapse text-left">
            {block.has_header !== false && (
              <thead className="bg-light-surface-container-low border-b border-light-outline-variant">
                <tr>
                  {block.rows[0].map((cell, ci) => (
                    <th key={ci} className="px-gutter-md py-gutter-sm font-label text-label-md">
                      {cell}
                    </th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody className="divide-y divide-light-outline-variant">
              {block.rows.slice(block.has_header !== false ? 1 : 0).map((row, ri) => (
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
        </div>
      );
    }

    if (block.type === 'chart') {
      if (block.visual_id) {
        return (
          <img
            src={resolveApiUrl(`/api/visuals/${block.visual_id}/preview/?t=${encodeURIComponent(JSON.stringify(spec).length)}`)}
            alt={block.alt_text || block.text || 'Chart preview'}
            onLoad={(e) => {
              const el = e.currentTarget;
              if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                const cappedW = Math.min(680, el.naturalWidth);
                const cappedH = Math.round((cappedW / el.naturalWidth) * el.naturalHeight);
                setImgDims({ w: cappedW, h: cappedH });
              }
            }}
            className="w-full h-full object-contain select-none pointer-events-none"
          />
        );
      }
      return (
        <div className="w-full h-full flex items-center justify-center">
          <ChartPreviewSvg spec={spec} />
        </div>
      );
    }

    if (block.type === 'timeline') {
      const events: TimelineEventItem[] = Array.isArray(spec.events)
        ? (spec.events as TimelineEventItem[])
        : [];
      return (
        <div className="w-[560px] max-w-full bg-light-surface-container-lowest border border-light-outline-variant rounded p-4 flex flex-col gap-3">
          <div className="font-title text-title-sm text-light-on-surface">
            {String(spec.title || block.text || 'Timeline')}
          </div>
          <div className="flex flex-col gap-2 border-l-2 border-light-primary pl-3">
            {events.map((ev, idx) => (
              <div key={ev.id || idx} className="flex flex-col">
                <span className="font-label text-label-md text-light-primary">{ev.period}</span>
                <span className="font-title text-title-sm text-light-on-surface">{ev.title}</span>
                {ev.description && (
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    {ev.description}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (block.type === 'flowchart' || block.type === 'diagram') {
      return (
        <FlowchartSvgRenderer
          spec={spec}
          fallbackTitle={block.text || 'Flowchart preview'}
          className="border border-light-outline-variant"
        />
      );
    }

    return (
      <div className="w-[460px] max-w-full border-l-4 border-light-primary bg-light-surface-container-low rounded-r-md p-4">
        {block.caption && <div className="font-title text-title-sm">{block.caption}</div>}
        <p className="font-body text-body-md mt-1">{block.text}</p>
      </div>
    );
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/45 z-50" />
        <Dialog.Content
          aria-label={`Visual preview for ${block.text || typeLabel}`}
          className={`fixed z-50 bg-light-surface-container-lowest border border-light-outline-variant shadow-2xl flex flex-col overflow-hidden ${
            fullscreen
              ? 'inset-2 md:inset-4 rounded-lg'
              : 'left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[94vw] max-w-[900px] h-[86vh] rounded-xl'
          }`}
        >
          {/* Header */}
          <div className="px-gutter-lg py-gutter-sm border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-2 bg-light-surface-container-lowest">
            <div className="flex items-center gap-2 min-w-0">
              <Dialog.Title className="font-headline text-headline-sm text-light-on-surface truncate">
                {block.caption || block.text || `${typeLabel} Preview`}
              </Dialog.Title>
              <Badge variant="status">{typeLabel}</Badge>
              <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
            </div>

            <Dialog.Description className="sr-only">
              Inspect, zoom, pan, and individually confirm this visual before export.
            </Dialog.Description>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                aria-label={fullscreen ? 'Exit fullscreen preview' : 'Fullscreen preview'}
                onClick={() => setFullscreen((v) => !v)}
                className="p-1.5 rounded border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container-low"
              >
                {fullscreen ? (
                  <Minimize2 className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Maximize2 className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close visual preview"
                  className="p-1.5 rounded border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container-low"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>
          </div>

          {/* Zoom Toolbar */}
          <div className="px-gutter-lg py-gutter-xs border-b border-light-outline-variant bg-light-surface-container-low flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                aria-label="Visual preview zoom out"
                disabled={zoomPct <= 25}
                onClick={() => updateZoom(zoomPct - 25)}
              >
                <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Zoom Out</span>
              </Button>
              <span
                aria-label="Visual preview zoom percentage"
                data-testid="visual-zoom-percent"
                className="min-w-[54px] text-center font-label text-label-md tabular-nums px-2"
              >
                {zoomPct}%
              </span>
              <Button
                size="sm"
                variant="secondary"
                aria-label="Visual preview zoom in"
                disabled={zoomPct >= 300}
                onClick={() => updateZoom(zoomPct + 25)}
              >
                <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Zoom In</span>
              </Button>
              <Button size="sm" variant="tertiary" onClick={handleFitToScreen}>
                <ScanSearch className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Fit to Screen</span>
              </Button>
              <Button size="sm" variant="tertiary" onClick={handleResetZoom}>
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset Zoom</span>
              </Button>
            </div>

            <span className="font-body text-[12px] text-light-on-surface-variant">
              {zoomPct > 100
                ? 'Drag canvas to pan · Mouse wheel to zoom'
                : 'Mouse wheel supported · Temporary inspection zoom'}
            </span>
          </div>

          {/* Zoomable & Pannable Viewport (true layout-scaled dimensions so fit shrinks scrollbars away) */}
          <div
            ref={viewportRef}
            data-testid="visual-preview-stage"
            onWheel={(e) => {
              e.preventDefault();
              updateZoom(zoomPct + (e.deltaY < 0 ? 15 : -15));
            }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={() => {
              dragRef.current = null;
            }}
            onPointerLeave={() => {
              dragRef.current = null;
            }}
            className={`flex-1 min-h-0 overflow-auto bg-light-surface-container p-gutter-md ${
              zoomPct > 100 ? 'cursor-grab active:cursor-grabbing' : ''
            }`}
          >
            <div className="min-w-full min-h-full flex items-center justify-center">
              <div
                data-testid="visual-scaled-wrapper"
                style={
                  isScaledVectorOrImage
                    ? {
                        width: `${Math.round(naturalBounds.w * zoomScale)}px`,
                        transform: pan.x || pan.y ? `translate(${pan.x}px, ${pan.y}px)` : undefined,
                      }
                    : {
                        transform: `${pan.x || pan.y ? `translate(${pan.x}px, ${pan.y}px) ` : ''}scale(${zoomScale})`,
                        transformOrigin: 'center center',
                      }
                }
                className="shrink-0 flex flex-col items-center gap-2"
              >
                <div
                  style={
                    isScaledVectorOrImage
                      ? {
                          width: `${Math.round(naturalBounds.w * zoomScale)}px`,
                          height: `${Math.round(naturalBounds.h * zoomScale)}px`,
                        }
                      : undefined
                  }
                  className="shrink-0"
                >
                  {renderVisualBody()}
                </div>
                {block.caption && (
                  <p className="font-body text-body-sm text-light-on-surface-variant text-center">
                    {block.caption}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Review & Confirmation Footer */}
          <div className="px-gutter-lg py-gutter-sm border-t border-light-outline-variant bg-light-surface-container-lowest flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {onEdit && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    onEdit(block);
                    onOpenChange(false);
                  }}
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Edit</span>
                </Button>
              )}
              {onReplaceOrRegenerate && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    onReplaceOrRegenerate(block);
                    onOpenChange(false);
                  }}
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{block.type === 'image' ? 'Replace Image' : 'Regenerate'}</span>
                </Button>
              )}
              {onDelete && (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    onDelete(block.id);
                    onOpenChange(false);
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Delete</span>
                </Button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {block.is_confirmed && block.confirmed_at && (
                <span className="font-body text-[12px] text-success">
                  Approved {new Date(block.confirmed_at).toLocaleTimeString()}
                </span>
              )}
              <Button
                size="md"
                variant={block.is_confirmed ? 'secondary' : 'primary'}
                onClick={() => onConfirm(block.id)}
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>{block.is_confirmed ? `${typeLabel} Confirmed` : `Confirm ${typeLabel}`}</span>
              </Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
