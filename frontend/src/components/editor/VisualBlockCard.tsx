import { lazy, Suspense, useState } from 'react';
import type { DocumentBlock } from '../../types/docupolish';
import { Button } from '../common/StitchPrimitives';

const MermaidDiagram = lazy(() =>
  import('./MermaidDiagram').then((m) => ({ default: m.MermaidDiagram })),
);

interface VisualBlockCardProps {
  block: DocumentBlock;
  selected: boolean;
  onSelect: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
  onUpdate: (patch: Partial<DocumentBlock>) => void;
  onReplaceImage?: () => void;
}

export function VisualBlockCard({
  block,
  selected,
  onSelect,
  onMoveUp,
  onMoveDown,
  onDelete,
  onUpdate,
  onReplaceImage,
}: VisualBlockCardProps) {
  const [editingChart, setEditingChart] = useState(false);
  const [editingDiagram, setEditingDiagram] = useState(false);

  const spec = (block.visual_spec || {}) as Record<string, unknown>;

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
          : 'border border-transparent hover:border-light-outline-variant'
      }`}
    >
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
                    onUpdate({ width_pct: next });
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
            {(block.type === 'flowchart' || block.type === 'diagram' || block.type === 'timeline') && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingDiagram((v) => !v);
                }}
                className="px-gutter-xs py-gutter-xs rounded text-light-on-surface hover:bg-light-surface-container font-label text-label-md"
              >
                {editingDiagram ? 'Done Editing' : 'Edit Nodes'}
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
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                delete
              </span>
            </button>
          </div>
        </div>
      )}

      {/* IMAGE */}
      {block.type === 'image' && block.asset_id && (
        <div className="flex flex-col items-center gap-gutter-xs">
          <img
            src={`/api/assets/${block.asset_id}/file/`}
            alt={block.alt_text || 'Document image'}
            style={{ width: `${block.width_pct || 100}%` }}
            className="max-h-[280px] object-cover rounded-sm"
          />
        </div>
      )}

      {/* CHART (Synchronized Server SVG Preview) */}
      {block.type === 'chart' && (
        <div className="border border-light-outline-variant rounded-md p-gutter-md bg-light-surface flex flex-col gap-gutter-sm">
          {block.visual_id ? (
            <img
              src={`/api/visuals/${block.visual_id}/preview/?t=${encodeURIComponent(JSON.stringify(spec).length)}`}
              alt={block.alt_text || block.text}
              className="w-full max-h-[260px] object-contain"
            />
          ) : (
            <p className="font-title text-title-sm">{block.text}</p>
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
                    onUpdate({ visual_spec: { ...spec, chart_type: e.target.value } })
                  }
                  className="rounded border border-light-outline-variant px-gutter-xs py-gutter-xs font-label text-label-md"
                >
                  <option value="bar">Bar</option>
                  <option value="horizontal_bar">Horizontal Bar</option>
                  <option value="line">Line</option>
                  <option value="area">Area</option>
                  <option value="pie">Pie</option>
                  <option value="donut">Donut</option>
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
                        onUpdate({ visual_spec: { ...spec, labels: nextLabels } });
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
                        onUpdate({ visual_spec: { ...spec, series: nextSeries } });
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

      {/* FLOWCHART / DIAGRAM / TIMELINE */}
      {(block.type === 'flowchart' || block.type === 'diagram' || block.type === 'timeline') && (
        <div className="border border-light-outline-variant rounded-md p-gutter-md bg-light-surface flex flex-col gap-gutter-sm">
          <span className="font-title text-title-sm text-light-on-surface">
            {String(spec.title || block.text)}
          </span>
          <Suspense fallback={<div className="h-[100px] animate-pulse bg-light-surface-container rounded" />}>
            <MermaidDiagram
              code={String(spec.mermaid_code || '')}
              fallbackNodes={(spec.nodes as Array<{ id: string; label: string }>) || []}
            />
          </Suspense>

          {editingDiagram && Array.isArray(spec.nodes) && (
            <div
              className="border-t border-light-outline-variant pt-gutter-sm flex flex-col gap-gutter-xs"
              onClick={(e) => e.stopPropagation()}
            >
              {(spec.nodes as Array<{ id: string; label: string }>).map((node, idx) => (
                <input
                  key={node.id}
                  aria-label={`Node ${idx + 1} label`}
                  value={node.label}
                  onChange={(e) => {
                    const nextNodes = (spec.nodes as Array<{ id: string; label: string }>).map(
                      (n, i) => (i === idx ? { ...n, label: e.target.value } : n),
                    );
                    const lines = [
                      `flowchart ${String(spec.direction || 'LR')}`,
                      ...nextNodes.map((n) => `  ${n.id}["${n.label.replace(/"/g, '')}"]`),
                      ...nextNodes.slice(0, -1).map((n, i) => `  ${n.id} --> ${nextNodes[i + 1].id}`),
                    ];
                    onUpdate({
                      visual_spec: {
                        ...spec,
                        nodes: nextNodes,
                        mermaid_code: lines.join('\n'),
                      },
                    });
                  }}
                  className="rounded border border-light-outline-variant px-gutter-xs py-gutter-xs font-body text-body-sm"
                />
              ))}
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  const nodes = (spec.nodes as Array<{ id: string; label: string }>) || [];
                  const nextId = `N${nodes.length + 1}`;
                  const nextNodes = [...nodes, { id: nextId, label: 'New Step' }];
                  const nextEdges = nextNodes
                    .slice(0, -1)
                    .map((n, i) => ({ source: n.id, target: nextNodes[i + 1].id, label: '' }));
                  onUpdate({
                    visual_spec: {
                      ...spec,
                      nodes: nextNodes,
                      edges: nextEdges,
                      mermaid_code: '',
                    },
                  });
                }}
              >
                + Add Step
              </Button>
            </div>
          )}
        </div>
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
                          onUpdate({ rows: nextRows });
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
            onChange={(e) => onUpdate({ text: e.target.value })}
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
          onChange={(e) => onUpdate({ caption: e.target.value })}
          onClick={(e) => e.stopPropagation()}
          className="font-body text-body-sm text-light-on-surface-variant bg-transparent px-gutter-xs focus:outline-none"
        />
      )}
    </figure>
  );
}
