import { lazy, Suspense, useState } from 'react';
import { CheckCircle2, Trash2, ZoomIn } from 'lucide-react';
import { CHART_CATALOG } from '../../features/editor/chartCatalog';
import { resolveApiUrl } from '../../services/apiClient';
import { ChartPreviewSvg } from './ChartPreviewSvg';
import { getVisualStatusInfo, getVisualTypeLabel } from './VisualInspectModal';
import type { DocumentBlock, TimelineEventItem } from '../../types/docupolish';

const FlowchartEditor = lazy(() =>
  import('./FlowchartEditor').then((m) => ({ default: m.FlowchartEditor })),
);
const TimelineEditor = lazy(() =>
  import('./TimelineEditor').then((m) => ({ default: m.TimelineEditor })),
);

interface VisualBlockCardProps {
  block: DocumentBlock;
  selected: boolean;
  onSelect: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDuplicate?: () => void;
  onDelete: () => void;
  onUpdate: (patch: Partial<DocumentBlock>) => void;
  onReplaceImage?: () => void;
  onInspect?: () => void;
  onConfirm?: () => void;
}

export function VisualBlockCard({
  block,
  selected,
  onSelect,
  onMoveUp,
  onMoveDown,
  onDuplicate,
  onDelete,
  onUpdate,
  onReplaceImage,
  onInspect,
  onConfirm,
}: VisualBlockCardProps) {
  const [editingChart, setEditingChart] = useState(false);
  const [editingDiagram, setEditingDiagram] = useState(false);

  const spec = (block.visual_spec || {}) as Record<string, unknown>;
  const statusInfo = getVisualStatusInfo(block);
  const typeLabel = getVisualTypeLabel(block.type);

  const applyEditResetConfirm = (patch: Partial<DocumentBlock>) => {
    onUpdate({
      ...patch,
      is_confirmed: false,
      confirmed_at: null,
      updated_at: new Date().toISOString(),
    });
  };

  if (block.type === 'page_break') {
    return (
      <div
        onClick={onSelect}
        className={`my-gutter-sm py-gutter-xs px-gutter-sm rounded border border-dashed flex items-center justify-between cursor-pointer ${
          selected ? 'border-light-primary bg-light-surface-container-low' : 'border-light-outline-variant'
        }`}
      >
        <span className="font-mono text-label-sm text-light-on-surface-variant">
          --- Approximate Page Break (PDF export is authoritative) ---
        </span>
        <div className="flex items-center gap-gutter-xs">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onMoveUp();
            }}
            aria-label="Move page break up"
            className="text-label-md font-label px-gutter-xs hover:text-light-primary"
          >
            ↑
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onMoveDown();
            }}
            aria-label="Move page break down"
            className="text-label-md font-label px-gutter-xs hover:text-light-primary"
          >
            ↓
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            aria-label="Remove page break"
            className="text-light-error text-label-md px-gutter-xs"
          >
            ×
          </button>
        </div>
      </div>
    );
  }

  return (
    <figure
      onClick={onSelect}
      className={`rounded-md p-gutter-xs flex flex-col gap-gutter-xs cursor-pointer transition-colors ${
        selected
          ? 'border-2 border-light-primary bg-light-surface-container-lowest'
          : 'border border-light-outline-variant/60 hover:border-light-outline-variant'
      }`}
    >
      {/* Persistent Visual Review & Confirm Strip (Images, Tables, Flowcharts, Charts, Timelines, Callouts) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-gutter-xs py-1 rounded-sm bg-light-surface-container-low/70">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-label text-[11px] text-light-on-surface-variant capitalize">
            {typeLabel}
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-label ${
              statusInfo.variant === 'success'
                ? 'bg-success-container text-on-success-container'
                : statusInfo.variant === 'error'
                  ? 'bg-light-error-container text-light-on-error-container'
                  : statusInfo.variant === 'warning'
                    ? 'bg-warning-container text-on-warning-container'
                    : 'bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface-variant'
            }`}
          >
            {statusInfo.label}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onInspect && (
            <button
              type="button"
              aria-label={`Preview and zoom ${typeLabel.toLowerCase()}`}
              onClick={(e) => {
                e.stopPropagation();
                onInspect();
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-light-outline-variant bg-light-surface-container-lowest text-[11px] font-label text-light-on-surface hover:border-light-primary hover:text-light-primary"
            >
              <ZoomIn className="w-3 h-3" aria-hidden="true" />
              <span>Zoom</span>
            </button>
          )}
          {onConfirm && (
            <button
              type="button"
              aria-label={`Confirm ${typeLabel.toLowerCase()}`}
              onClick={(e) => {
                e.stopPropagation();
                onConfirm();
              }}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-label border transition-colors ${
                block.is_confirmed
                  ? 'border-success/40 bg-success-container text-on-success-container'
                  : 'border-light-primary bg-light-primary text-light-on-primary hover:bg-light-primary-container'
              }`}
            >
              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
              <span>{block.is_confirmed ? 'Confirmed' : `Confirm ${typeLabel}`}</span>
            </button>
          )}
        </div>
      </div>

      {selected && (
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm px-gutter-sm py-gutter-xs bg-light-surface-container-low rounded-sm">
          <span className="font-label text-label-md text-light-primary capitalize">
            Selected {block.type.replace('_', ' ')}
            {block.type === 'image' ? ` · ${block.width_pct || 100}% width` : ''}
          </span>
          <div className="flex flex-wrap items-center gap-gutter-xs">
            {block.type === 'image' && (
              <>
                {onReplaceImage && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onReplaceImage();
                    }}
                    className="px-gutter-xs py-gutter-xs rounded text-light-on-surface hover:bg-light-surface-container font-label text-label-md"
                  >
                    Replace
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const cur = block.width_pct || 100;
                    const next = cur === 100 ? 75 : cur === 75 ? 50 : 100;
                    applyEditResetConfirm({ width_pct: next });
                  }}
                  className="px-gutter-xs py-gutter-xs rounded text-light-on-surface hover:bg-light-surface-container font-label text-label-md"
                >
                  Resize
                </button>
              </>
            )}
            {block.type === 'chart' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingChart((v) => !v);
                }}
                className="px-gutter-xs py-gutter-xs rounded text-light-on-surface hover:bg-light-surface-container font-label text-label-md"
              >
                {editingChart ? 'Done Editing' : 'Edit Data'}
              </button>
            )}
            {block.type === 'timeline' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingDiagram((v) => !v);
                }}
                className="px-gutter-xs py-gutter-xs rounded text-light-on-surface hover:bg-light-surface-container font-label text-label-md"
              >
                {editingDiagram ? 'Done Editing' : 'Edit Events'}
              </button>
            )}
            {(block.type === 'flowchart' || block.type === 'diagram') && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingDiagram((v) => !v);
                }}
                className="px-gutter-xs py-gutter-xs rounded text-light-on-surface hover:bg-light-surface-container font-label text-label-md"
              >
                {editingDiagram ? 'Hide Properties' : 'Edit Properties'}
              </button>
            )}
            {onDuplicate && (
              <button
                type="button"
                aria-label={`Duplicate ${block.type}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onDuplicate();
                }}
                className="px-gutter-xs py-gutter-xs rounded text-light-on-surface hover:bg-light-surface-container font-label text-label-md"
              >
                Duplicate
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onMoveUp();
              }}
              className="px-gutter-xs py-gutter-xs rounded text-light-on-surface hover:bg-light-surface-container font-label text-label-md"
            >
              Move Above
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onMoveDown();
              }}
              className="px-gutter-xs py-gutter-xs rounded text-light-on-surface hover:bg-light-surface-container font-label text-label-md"
            >
              Move Below
            </button>
            <button
              type="button"
              aria-label={`Remove ${block.type}`}
              onClick={(e) => {
                e.stopPropagation();
                onDelete();
              }}
              className="p-gutter-xs rounded text-light-error hover:bg-light-error-container"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* IMAGE */}
      {block.type === 'image' && block.asset_id && (
        <div className="flex flex-col items-center gap-gutter-xs">
          <img
            src={resolveApiUrl(`/api/assets/${block.asset_id}/file/`)}
            alt={block.alt_text || 'Document image'}
            style={{ width: `${block.width_pct || 100}%` }}
            className="max-h-[280px] object-cover rounded-sm"
          />
        </div>
      )}

      {/* CHART (Synchronized Server SVG Preview + Live Local SVG Preview for All 7 Chart Types) */}
      {block.type === 'chart' && (
        <div className="border border-light-outline-variant rounded-md p-gutter-md bg-light-surface flex flex-col gap-gutter-sm">
          {block.visual_id ? (
            <img
              src={resolveApiUrl(`/api/visuals/${block.visual_id}/preview/?t=${encodeURIComponent(JSON.stringify(spec).length)}`)}
              alt={block.alt_text || block.text}
              className="w-full max-h-[280px] object-contain"
              style={{
                width: `${Number(spec.width_pct || block.width_pct || 100)}%`,
                marginLeft: spec.align === 'center' || spec.align === 'right' ? 'auto' : undefined,
                marginRight: spec.align === 'center' || spec.align === 'left' ? 'auto' : undefined,
              }}
            />
          ) : (
            <ChartPreviewSvg spec={spec} />
          )}

          {editingChart && Array.isArray(spec.labels) && Array.isArray(spec.series) && (
            <div
              className="border-t border-light-outline-variant pt-gutter-sm flex flex-col gap-gutter-xs"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <span className="font-label text-label-md">Edit Chart Values</span>
                <select
                  aria-label="Chart type"
                  value={String(spec.chart_type || 'bar')}
                  onChange={(e) =>
                    applyEditResetConfirm({ visual_spec: { ...spec, chart_type: e.target.value } })
                  }
                  className="rounded border border-light-outline-variant px-gutter-xs py-gutter-xs font-label text-label-md"
                >
                  {CHART_CATALOG.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              {(spec.labels as string[]).map((lbl, idx) => {
                const series0 = (spec.series as Array<{ name: string; values: number[] }>)[0];
                return (
                  <div key={idx} className="grid grid-cols-2 gap-gutter-xs">
                    <input
                      aria-label={`Label ${idx + 1}`}
                      value={lbl}
                      onChange={(e) => {
                        const nextLabels = [...(spec.labels as string[])];
                        nextLabels[idx] = e.target.value;
                        applyEditResetConfirm({ visual_spec: { ...spec, labels: nextLabels } });
                      }}
                      className="rounded border border-light-outline-variant px-gutter-xs py-gutter-xs font-body text-body-sm"
                    />
                    <input
                      type="number"
                      aria-label={`Value ${idx + 1}`}
                      value={series0?.values[idx] ?? 0}
                      onChange={(e) => {
                        const nextSeries = (
                          spec.series as Array<{ name: string; values: number[] }>
                        ).map((s, si) =>
                          si === 0
                            ? {
                                ...s,
                                values: s.values.map((v, vi) =>
                                  vi === idx ? Number(e.target.value || 0) : v,
                                ),
                              }
                            : s,
                        );
                        applyEditResetConfirm({ visual_spec: { ...spec, series: nextSeries } });
                      }}
                      className="rounded border border-light-outline-variant px-gutter-xs py-gutter-xs font-body text-body-sm tabular-nums"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TIMELINE (Chronological Event Editor — Separate from Flowchart) */}
      {block.type === 'timeline' && (
        <Suspense fallback={<div className="h-[100px] animate-pulse bg-light-surface-container rounded" />}>
          <TimelineEditor
            title={String(spec.title || block.text || 'Timeline')}
            editing={editingDiagram}
            events={
              Array.isArray(spec.events) && spec.events.length > 0
                ? (spec.events as TimelineEventItem[])
                : ((spec.nodes as Array<{ id: string; label: string }>) || []).map((n, i) => ({
                    id: n.id || `ev-${i + 1}`,
                    period: n.label.includes(':') ? n.label.split(':')[0].trim() : `Phase ${i + 1}`,
                    title: n.label.includes(':') ? n.label.split(':').slice(1).join(':').trim() : n.label,
                    description: '',
                  }))
            }
            onChangeEvents={(nextEvents) => {
              const nextNodes = nextEvents.map((ev, i) => ({
                id: `T${i + 1}`,
                label: `${ev.period}: ${ev.title}`,
              }));
              const nextEdges = nextNodes
                .slice(0, -1)
                .map((n, i) => ({ id: `E${i + 1}`, source: n.id, target: nextNodes[i + 1].id, label: '' }));
              applyEditResetConfirm({
                visual_spec: {
                  ...spec,
                  diagram_kind: 'timeline',
                  events: nextEvents,
                  nodes: nextNodes,
                  edges: nextEdges,
                  mermaid_code: '',
                },
              });
            }}
          />
        </Suspense>
      )}

      {/* FLOWCHART / DIAGRAM (Full Interactive Graph Editor) */}
      {(block.type === 'flowchart' || block.type === 'diagram') && (
        <Suspense fallback={<div className="h-[140px] animate-pulse bg-light-surface-container rounded" />}>
          <FlowchartEditor
            spec={spec}
            editing={editingDiagram}
            onChangeSpec={(nextSpec) => applyEditResetConfirm({ visual_spec: nextSpec })}
          />
        </Suspense>
      )}

      {/* TABLE */}
      {block.type === 'table' && block.rows && (
        <div
          className="border border-light-outline-variant rounded overflow-x-auto"
          onClick={(e) => {
            onSelect();
            e.stopPropagation();
          }}
        >
          <table className="w-full text-left border-collapse">
            <tbody>
              {block.rows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  className={
                    rIdx === 0 && block.has_header
                      ? 'bg-light-surface-container-low border-b border-light-outline-variant font-label text-label-md'
                      : 'border-b border-light-outline-variant font-body text-body-sm'
                  }
                >
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="px-gutter-sm py-gutter-xs">
                      <input
                        aria-label={`Row ${rIdx + 1} Column ${cIdx + 1}`}
                        value={cell}
                        onChange={(e) => {
                          const nextRows = block.rows!.map((r, ri) =>
                            ri === rIdx
                              ? r.map((c, ci) => (ci === cIdx ? e.target.value : c))
                              : r,
                          );
                          applyEditResetConfirm({ rows: nextRows });
                        }}
                        className="w-full bg-transparent focus:outline-none focus:bg-light-surface-container-low rounded px-1"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* CALLOUT */}
      {block.type === 'callout' && (
        <div className="border-l-4 border-light-primary bg-light-surface-container-low rounded-r-md p-gutter-md flex flex-col gap-gutter-xs">
          {block.caption && (
            <span className="font-title text-title-sm text-light-on-surface">{block.caption}</span>
          )}
          <textarea
            rows={2}
            aria-label="Callout text"
            value={block.text}
            onChange={(e) => applyEditResetConfirm({ text: e.target.value })}
            onClick={(e) => e.stopPropagation()}
            className="w-full bg-transparent font-body text-body-md text-light-on-surface focus:outline-none resize-none"
          />
        </div>
      )}

      {/* CAPTION */}
      {['image', 'chart', 'flowchart', 'diagram', 'timeline'].includes(block.type) && (
        <input
          type="text"
          aria-label="Figure caption"
          placeholder="Add figure caption..."
          value={block.caption || ''}
          onChange={(e) => applyEditResetConfirm({ caption: e.target.value })}
          onClick={(e) => e.stopPropagation()}
          className="font-body text-body-sm text-light-on-surface-variant bg-transparent px-gutter-xs focus:outline-none"
        />
      )}
    </figure>
  );
}
