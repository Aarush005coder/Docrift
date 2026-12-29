import { useEffect, useState } from 'react';
import { BarChart3, ChevronLeft, Plus, Search, Sparkles, Trash2, Upload } from 'lucide-react';
import { Badge, Button, StatusBanner } from '../common/StitchPrimitives';
import { CHART_PALETTE, ChartPreviewSvg, ChartTypeThumbnail } from './ChartPreviewSvg';
import {
  CHART_CATALOG,
  CHART_CATEGORIES,
  evaluateChartDataReadiness,
  parseCsvRawTable,
  type ChartCategoryKey,
} from '../../features/editor/chartCatalog';
import { type ExtractedDataset } from '../../features/editor/visualDataExtractor';
import type { ChartSeries, ChartSpec, ChartTypeKey, DocumentBlock } from '../../types/docupolish';

interface ChartSidebarPanelProps {
  blocks: DocumentBlock[];
  extractedDatasets: ExtractedDataset[];
  selectedChartBlock: DocumentBlock | null;
  insertionAnchorId: string | null;
  onJumpToBlock: (blockId: string) => void;
  onInsertChart: (block: DocumentBlock, afterBlockId: string | null) => void;
  onUpdateChartBlock: (blockId: string, patch: Partial<DocumentBlock>) => void;
  onDuplicateBlock: (block: DocumentBlock) => void;
  onDeleteBlock: (blockId: string) => void;
  onCancel: () => void;
}

const COLOR_PRESETS: Array<{ label: string; colors: string[] }> = [
  { label: 'Indigo Primary', colors: CHART_PALETTE },
  { label: 'Ocean Slate', colors: ['#0072B2', '#3525CD', '#009E73', '#58579B', '#E69F00'] },
  { label: 'Forest Sage', colors: ['#009E73', '#166534', '#3525CD', '#0072B2', '#D55E00'] },
  { label: 'Warm Editorial', colors: ['#D55E00', '#E69F00', '#3525CD', '#CC79A7', '#009E73'] },
];

export function ChartSidebarPanel({
  blocks,
  extractedDatasets,
  selectedChartBlock,
  insertionAnchorId,
  onJumpToBlock,
  onInsertChart,
  onUpdateChartBlock,
  onDuplicateBlock,
  onDeleteBlock,
  onCancel,
}: ChartSidebarPanelProps) {
  const isEditing = Boolean(selectedChartBlock && selectedChartBlock.type === 'chart');

  // Progressive disclosure: catalog grid first during creation; goes straight to configurator when editing existing chart
  const [step, setStep] = useState<'catalog' | 'configure'>(isEditing ? 'configure' : 'catalog');
  const [categoryFilter, setCategoryFilter] = useState<ChartCategoryKey>('all');
  const [chartSearch, setChartSearch] = useState('');

  const [dataSourceMode, setDataSourceMode] = useState<'document' | 'manual' | 'csv'>(
    isEditing ? 'manual' : extractedDatasets.length > 0 ? 'document' : 'manual',
  );
  const [chartType, setChartType] = useState<ChartTypeKey>('bar');
  const [title, setTitle] = useState('Category Performance');
  const [subtitle, setSubtitle] = useState('');
  const [labels, setLabels] = useState<string[]>(['Category A', 'Category B', 'Category C', 'Category D']);
  const [series, setSeries] = useState<ChartSeries[]>([
    { name: 'Primary', values: [42, 68, 54, 79] },
  ]);
  const [xValues, setXValues] = useState<number[]>([]);
  const [sizes, setSizes] = useState<number[]>([]);
  const [xLabel, setXLabel] = useState('');
  const [yLabel, setYLabel] = useState('');
  const [unit, setUnit] = useState('');
  const [showLegend, setShowLegend] = useState(true);
  const [showDataLabels, setShowDataLabels] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [colors, setColors] = useState<string[]>(CHART_PALETTE);
  const [widthPct, setWidthPct] = useState<number>(100);
  const [heightPx, setHeightPx] = useState<number>(240);
  const [align, setAlign] = useState<'left' | 'center' | 'right'>('center');
  const [caption, setCaption] = useState('Figure — Quantitative Chart');
  const [sourceInfo, setSourceInfo] = useState('');

  // CSV column mapper state
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<string[][]>([]);
  const [csvLabelCol, setCsvLabelCol] = useState<number>(0);
  const [csvValueCol, setCsvValueCol] = useState<number>(1);
  const [csvSizeCol, setCsvSizeCol] = useState<number>(-1);
  const [csvText, setCsvText] = useState('');
  const [csvError, setCsvError] = useState<string | null>(null);

  const [targetAnchor, setTargetAnchor] = useState<string>(insertionAnchorId || '__end__');
  const [generatedPreviewSpec, setGeneratedPreviewSpec] = useState<ChartSpec | null>(null);

  useEffect(() => {
    setTargetAnchor(insertionAnchorId || '__end__');
  }, [insertionAnchorId]);

  useEffect(() => {
    if (selectedChartBlock && selectedChartBlock.type === 'chart') {
      const s = (selectedChartBlock.visual_spec || {}) as Record<string, unknown>;
      setStep('configure');
      setChartType((s.chart_type as ChartTypeKey) || 'bar');
      setTitle(String(s.title || selectedChartBlock.text || 'Chart'));
      setSubtitle(String(s.subtitle || ''));
      setLabels(Array.isArray(s.labels) ? (s.labels as string[]) : ['A', 'B']);
      setSeries(
        Array.isArray(s.series) && s.series.length > 0
          ? (s.series as ChartSeries[])
          : [{ name: 'Value', values: [10, 20] }],
      );
      setXValues(Array.isArray(s.x_values) ? (s.x_values as number[]) : []);
      setSizes(Array.isArray(s.sizes) ? (s.sizes as number[]) : []);
      setXLabel(String(s.x_label || ''));
      setYLabel(String(s.y_label || ''));
      setUnit(String(s.unit || ''));
      setShowLegend(s.show_legend !== false);
      setShowDataLabels(s.show_data_labels !== false);
      setShowGrid(s.show_grid !== false);
      setColors(Array.isArray(s.colors) && s.colors.length > 0 ? (s.colors as string[]) : CHART_PALETTE);
      setWidthPct(Number(s.width_pct || selectedChartBlock.width_pct || 100));
      setHeightPx(Number(s.height_px || 240));
      setAlign((s.align as 'left' | 'center' | 'right') || 'center');
      setCaption(selectedChartBlock.caption || '');
      setSourceInfo(String(s.source_info || ''));
      setDataSourceMode('manual');
      setGeneratedPreviewSpec(null);
    } else if (!selectedChartBlock) {
      setStep('catalog');
    }
  }, [selectedChartBlock]);

  const buildCurrentSpec = (): ChartSpec => ({
    chart_type: chartType,
    title: title.trim() || 'Untitled Chart',
    subtitle: subtitle.trim(),
    labels: labels.length > 0 ? labels : ['Item 1'],
    series: series.map((s) => ({
      name: s.name || 'Series',
      values: labels.map((_, idx) => Number(s.values[idx] ?? 0)),
    })),
    x_values: xValues.length >= labels.length ? xValues.slice(0, labels.length) : undefined,
    sizes: sizes.length >= labels.length ? sizes.slice(0, labels.length) : undefined,
    x_label: xLabel.trim(),
    y_label: yLabel.trim(),
    unit: unit.trim(),
    colors,
    show_legend: showLegend,
    show_data_labels: showDataLabels,
    show_grid: showGrid,
    width_pct: widthPct,
    height_px: heightPx,
    align,
    source_info: sourceInfo.trim(),
  });

  const liveSpec = generatedPreviewSpec || buildCurrentSpec();
  const readiness = evaluateChartDataReadiness(chartType, labels, series, xValues, sizes);
  const selectedEntry = CHART_CATALOG.find((c) => c.key === chartType) || CHART_CATALOG[0];

  const applyDataset = (ds: ExtractedDataset) => {
    setTitle(ds.title);
    setLabels([...ds.labels]);
    setSeries(ds.series.map((s) => ({ name: s.name, values: [...s.values] })));
    setXValues(ds.xValues || []);
    setUnit(ds.unit);
    setCaption(`Figure — ${ds.title}`);
    setSourceInfo(`Document section: ${ds.sourceSection}`);
    setGeneratedPreviewSpec(null);
  };

  const applyCsvMapping = (headers: string[], rows: string[][], lblIdx: number, valIdx: number, szIdx: number) => {
    if (rows.length === 0 || valIdx < 0 || valIdx >= headers.length) return;
    const numFrom = (cell: string) => {
      const n = Number(String(cell || '').replace(/[$,%\s,]/g, ''));
      return Number.isFinite(n) ? n : 0;
    };
    const nextLabels = rows.map((r, i) => (r[lblIdx] || `Row ${i + 1}`).trim());
    const nextSeries: ChartSeries[] = [
      {
        name: headers[valIdx] || 'Value',
        values: rows.map((r) => numFrom(r[valIdx])),
      },
    ];
    // Include extra numeric columns if available for multi-series
    headers.forEach((h, cIdx) => {
      if (cIdx !== lblIdx && cIdx !== valIdx && cIdx !== szIdx) {
        const parsed = rows.map((r) => Number(String(r[cIdx] || '').replace(/[$,%\s,]/g, '')));
        if (parsed.every((v) => Number.isFinite(v))) {
          nextSeries.push({ name: h || `Col ${cIdx + 1}`, values: parsed });
        }
      }
    });
    setLabels(nextLabels);
    setSeries(nextSeries);
    if (szIdx >= 0 && szIdx < headers.length) {
      setSizes(rows.map((r) => numFrom(r[szIdx])));
    }
    setSourceInfo('Imported CSV dataset');
  };

  const handleCsvInput = (raw: string) => {
    setCsvText(raw);
    if (!raw.trim()) {
      setCsvError(null);
      setCsvHeaders([]);
      setCsvRows([]);
      return;
    }
    const parsed = parseCsvRawTable(raw);
    if (parsed.error) {
      setCsvError(parsed.error);
      return;
    }
    setCsvError(null);
    setCsvHeaders(parsed.headers);
    setCsvRows(parsed.rows);
    setCsvLabelCol(0);
    setCsvValueCol(1);
    setCsvSizeCol(parsed.headers.length >= 3 ? 2 : -1);
    applyCsvMapping(parsed.headers, parsed.rows, 0, 1, parsed.headers.length >= 3 ? 2 : -1);
  };

  const handleSaveOrInsert = () => {
    if (!readiness.ready) return;
    const spec = buildCurrentSpec();
    if (isEditing && selectedChartBlock) {
      onUpdateChartBlock(selectedChartBlock.id, {
        text: spec.title,
        caption: caption.trim() || `Figure — ${spec.title}`,
        alt_text: spec.title,
        width_pct: spec.width_pct,
        visual_id: null,
        visual_spec: spec as unknown as Record<string, unknown>,
      });
      return;
    }

    const newBlock: DocumentBlock = {
      id: crypto.randomUUID(),
      type: 'chart',
      text: spec.title,
      caption: caption.trim() || `Figure — ${spec.title}`,
      alt_text: spec.title,
      width_pct: spec.width_pct,
      origin: 'user',
      visual_spec: spec as unknown as Record<string, unknown>,
    };
    onInsertChart(newBlock, targetAnchor === '__end__' ? null : targetAnchor);
  };

  const filteredCatalog = CHART_CATALOG.filter((entry) => {
    if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false;
    const q = chartSearch.trim().toLowerCase();
    if (q && !`${entry.name} ${entry.description} ${entry.category}`.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });

  return (
    <div className="flex flex-col gap-gutter-md" aria-label="Chart builder panel">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <BarChart3 className="w-4 h-4 text-light-primary" aria-hidden="true" />
          <span className="font-title text-title-sm text-light-on-surface">
            {isEditing ? 'Edit Chart' : step === 'catalog' ? 'Choose Chart Type (16)' : selectedEntry.name}
          </span>
        </div>
        <Badge variant="status">{selectedEntry.name}</Badge>
      </div>

      {/* STEP 1: PROGRESSIVE DISCLOSURE CATALOG GRID */}
      {step === 'catalog' && !isEditing ? (
        <div className="flex flex-col gap-2.5">
          {extractedDatasets.length > 0 && (
            <div className="rounded-md border border-light-primary/25 bg-[#F5F2FF] p-2 flex flex-col gap-1">
              <div className="flex items-center gap-1.5 font-label text-[11px] text-light-primary">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Recommended from document data:</span>
              </div>
              <p className="font-body text-[11px] text-light-on-surface-variant">
                {extractedDatasets[0].recommendationReason}
              </p>
              <div className="flex flex-wrap gap-1">
                {extractedDatasets.slice(0, 2).map((ds) => (
                  <button
                    key={ds.id}
                    type="button"
                    onClick={() => {
                      setChartType(ds.recommendedChartType);
                      applyDataset(ds);
                      setDataSourceMode('document');
                      setStep('configure');
                    }}
                    className="px-2 py-1 rounded bg-light-surface-container-lowest border border-light-outline-variant text-[11px] font-label text-light-primary hover:bg-light-surface-container-low"
                  >
                    {CHART_CATALOG.find((c) => c.key === ds.recommendedChartType)?.name} · {ds.title}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-light-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="search"
              aria-label="Search chart types"
              placeholder="Search 16 chart types..."
              value={chartSearch}
              onChange={(e) => setChartSearch(e.target.value)}
              className="w-full pl-8 pr-2.5 py-1.5 rounded border border-light-outline-variant bg-light-surface text-[12px]"
            />
          </div>

          <div className="flex flex-wrap gap-1" role="group" aria-label="Chart categories">
            {CHART_CATEGORIES.map((cat) => (
              <button
                key={cat.key}
                type="button"
                aria-pressed={categoryFilter === cat.key}
                onClick={() => setCategoryFilter(cat.key)}
                className={`px-2 py-1 rounded-full text-[11px] font-label border transition-colors ${
                  categoryFilter === cat.key
                    ? 'bg-light-primary text-light-on-primary border-light-primary'
                    : 'bg-light-surface text-light-on-surface-variant border-light-outline-variant hover:text-light-on-surface'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2" aria-label="16 chart type options">
            {filteredCatalog.map((entry) => {
              const selected = chartType === entry.key;
              return (
                <button
                  key={entry.key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setChartType(entry.key);
                    setStep('configure');
                  }}
                  className={`p-2 rounded-md border text-left flex flex-col justify-between gap-1.5 min-h-[104px] transition-colors ${
                    selected
                      ? 'border-light-primary bg-[#F5F2FF] text-light-primary'
                      : 'border-light-outline-variant bg-light-surface hover:bg-light-surface-container-low text-light-on-surface'
                  }`}
                >
                  <ChartTypeThumbnail type={entry.key} />
                  <div>
                    <div className="font-label text-[12px] leading-snug">{entry.name}</div>
                    <p className="font-body text-[10.5px] text-light-on-surface-variant line-clamp-2 mt-0.5">
                      {entry.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
          {filteredCatalog.length === 0 && (
            <p className="text-[12px] text-light-on-surface-variant text-center py-4">
              No chart types match "{chartSearch}".
            </p>
          )}
        </div>
      ) : (
        /* STEP 2: CHART DATA SOURCE, CONFIGURATION & LIVE PREVIEW */
        <>
          <div className="flex items-center justify-between gap-2 bg-light-surface-container-low p-2 rounded border border-light-outline-variant">
            <button
              type="button"
              onClick={() => setStep('catalog')}
              className="inline-flex items-center gap-1 text-[12px] font-label text-light-primary hover:underline"
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Change Chart Type (16)</span>
            </button>
            <select
              aria-label="Quick switch chart type"
              value={chartType}
              onChange={(e) => setChartType(e.target.value as ChartTypeKey)}
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-1.5 py-1 text-[11px] font-label"
            >
              {CHART_CATALOG.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {!readiness.ready && (
            <StatusBanner tone="error" message={`Missing required data: ${readiness.missing.join(' ')}`} />
          )}
          {readiness.ready && readiness.warnings.length > 0 && (
            <StatusBanner tone="info" message={readiness.warnings.join(' ')} />
          )}

          {/* Data Source */}
          <div className="flex flex-col gap-2 border-t border-light-outline-variant pt-gutter-sm">
            <span className="font-label text-label-md text-light-on-surface">Data Source</span>
            <div className="grid grid-cols-3 gap-1 bg-light-surface-container p-1 rounded border border-light-outline-variant">
              {(
                [
                  { key: 'document', label: 'Doc Data' },
                  { key: 'manual', label: 'Manual' },
                  { key: 'csv', label: 'Upload CSV' },
                ] as const
              ).map((src) => (
                <button
                  key={src.key}
                  type="button"
                  aria-pressed={dataSourceMode === src.key}
                  onClick={() => setDataSourceMode(src.key)}
                  className={`py-1 px-1.5 rounded text-[11px] font-label transition-colors ${
                    dataSourceMode === src.key
                      ? 'bg-light-surface-container-lowest text-light-primary shadow-xs'
                      : 'text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  {src.label}
                </button>
              ))}
            </div>

            {dataSourceMode === 'document' && (
              <div className="flex flex-col gap-1.5">
                {extractedDatasets.length === 0 ? (
                  <p className="font-body text-body-sm text-light-on-surface-variant bg-light-surface p-2 rounded border border-light-outline-variant">
                    No grounded numerical datasets detected in the document. Switch to Manual or Upload CSV.
                  </p>
                ) : (
                  extractedDatasets.map((ds) => (
                    <div key={ds.id} className="rounded border border-light-outline-variant bg-light-surface p-2 flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-label text-label-md truncate">{ds.title}</span>
                        <button
                          type="button"
                          onClick={() => onJumpToBlock(ds.sourceBlockId)}
                          className="text-[11px] text-light-primary hover:underline shrink-0"
                        >
                          View source
                        </button>
                      </div>
                      <span className="text-[11px] text-light-on-surface-variant">
                        Section: {ds.sourceSection} · {ds.labels.length} rows
                      </span>
                      <div className="text-[11px] font-mono text-light-on-surface truncate">
                        {ds.labels.slice(0, 4).map((l, i) => `${l}: ${ds.series[0]?.values[i] ?? ''}`).join(', ')}
                      </div>
                      <Button size="sm" variant="secondary" onClick={() => applyDataset(ds)}>
                        Select Dataset
                      </Button>
                    </div>
                  ))
                )}
              </div>
            )}

            {dataSourceMode === 'manual' && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const nextIdx = labels.length + 1;
                      setLabels((prev) => [...prev, `Item ${nextIdx}`]);
                      setSeries((prev) => prev.map((s) => ({ ...s, values: [...s.values, 0] })));
                    }}
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Add Row
                  </Button>
                  <Button
                    size="sm"
                    variant="tertiary"
                    disabled={series.length >= 5}
                    onClick={() =>
                      setSeries((prev) => [
                        ...prev,
                        { name: `Series ${prev.length + 1}`, values: labels.map(() => 0) },
                      ])
                    }
                  >
                    + Add Column
                  </Button>
                </div>

                <div className="overflow-x-auto border border-light-outline-variant rounded bg-light-surface">
                  <table className="w-full text-[11px]">
                    <thead>
                      <tr className="border-b border-light-outline-variant bg-light-surface-container-low">
                        <th className="p-1 text-left font-label">Label</th>
                        {series.map((s, sIdx) => (
                          <th key={sIdx} className="p-1 text-left">
                            <input
                              aria-label={`Series ${sIdx + 1} name`}
                              value={s.name}
                              onChange={(e) =>
                                setSeries((prev) =>
                                  prev.map((item, idx) => (idx === sIdx ? { ...item, name: e.target.value } : item)),
                                )
                              }
                              className="w-full bg-transparent font-label border-b border-transparent focus:border-light-primary focus:outline-none"
                            />
                          </th>
                        ))}
                        <th className="w-6" />
                      </tr>
                    </thead>
                    <tbody>
                      {labels.map((lbl, rIdx) => (
                        <tr key={rIdx} className="border-b border-light-outline-variant last:border-b-0">
                          <td className="p-1">
                            <input
                              aria-label={`Chart row ${rIdx + 1} label`}
                              value={lbl}
                              onChange={(e) =>
                                setLabels((prev) => prev.map((l, idx) => (idx === rIdx ? e.target.value : l)))
                              }
                              className="w-full rounded border border-light-outline-variant px-1 py-0.5 bg-light-surface-container-lowest"
                            />
                          </td>
                          {series.map((s, sIdx) => (
                            <td key={sIdx} className="p-1">
                              <input
                                type="number"
                                aria-label={`Chart row ${rIdx + 1} column ${sIdx + 1} value`}
                                value={s.values[rIdx] ?? 0}
                                onChange={(e) => {
                                  const num = Number(e.target.value || 0);
                                  setSeries((prev) =>
                                    prev.map((col, ci) =>
                                      ci === sIdx
                                        ? {
                                            ...col,
                                            values: col.values.map((v, vi) => (vi === rIdx ? num : v)),
                                          }
                                        : col,
                                    ),
                                  );
                                }}
                                className="w-full rounded border border-light-outline-variant px-1 py-0.5 bg-light-surface-container-lowest tabular-nums"
                              />
                            </td>
                          ))}
                          <td className="p-1 text-center">
                            <button
                              type="button"
                              aria-label={`Remove row ${rIdx + 1}`}
                              disabled={labels.length <= 1}
                              onClick={() => {
                                if (labels.length <= 1) return;
                                setLabels((prev) => prev.filter((_, idx) => idx !== rIdx));
                                setSeries((prev) =>
                                  prev.map((col) => ({
                                    ...col,
                                    values: col.values.filter((_, idx) => idx !== rIdx),
                                  })),
                                );
                              }}
                              className="p-0.5 text-light-error disabled:opacity-30"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {dataSourceMode === 'csv' && (
              <div className="flex flex-col gap-2">
                <label className="inline-flex items-center justify-center gap-1.5 rounded border border-dashed border-light-outline-variant p-2 text-body-sm font-label text-light-primary cursor-pointer hover:bg-light-surface-container-low">
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  <span>Choose CSV file</span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      void f.text().then(handleCsvInput);
                    }}
                  />
                </label>
                <textarea
                  rows={3}
                  aria-label="Paste CSV data"
                  placeholder={'Category,Revenue,Target,Size\nQ1,120,100,15\nQ2,155,140,22'}
                  value={csvText}
                  onChange={(e) => handleCsvInput(e.target.value)}
                  className="rounded border border-light-outline-variant p-1.5 font-mono text-[11px] bg-light-surface"
                />
                {csvHeaders.length >= 2 && (
                  <div className="grid grid-cols-3 gap-1.5 rounded border border-light-outline-variant p-2 bg-light-surface-container-low/60">
                    <label className="flex flex-col gap-0.5 text-[11px]">
                      Label Col
                      <select
                        aria-label="CSV label column"
                        value={csvLabelCol}
                        onChange={(e) => {
                          const idx = Number(e.target.value);
                          setCsvLabelCol(idx);
                          applyCsvMapping(csvHeaders, csvRows, idx, csvValueCol, csvSizeCol);
                        }}
                        className="rounded border border-light-outline-variant px-1 py-0.5 bg-light-surface"
                      >
                        {csvHeaders.map((h, i) => (
                          <option key={i} value={i}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-0.5 text-[11px]">
                      Value Col
                      <select
                        aria-label="CSV value column"
                        value={csvValueCol}
                        onChange={(e) => {
                          const idx = Number(e.target.value);
                          setCsvValueCol(idx);
                          applyCsvMapping(csvHeaders, csvRows, csvLabelCol, idx, csvSizeCol);
                        }}
                        className="rounded border border-light-outline-variant px-1 py-0.5 bg-light-surface"
                      >
                        {csvHeaders.map((h, i) => (
                          <option key={i} value={i}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-0.5 text-[11px]">
                      Size Col
                      <select
                        aria-label="CSV bubble size column"
                        value={csvSizeCol}
                        onChange={(e) => {
                          const idx = Number(e.target.value);
                          setCsvSizeCol(idx);
                          applyCsvMapping(csvHeaders, csvRows, csvLabelCol, csvValueCol, idx);
                        }}
                        className="rounded border border-light-outline-variant px-1 py-0.5 bg-light-surface"
                      >
                        <option value={-1}>None</option>
                        {csvHeaders.map((h, i) => (
                          <option key={i} value={i}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
                {csvError && <StatusBanner tone="error" message={csvError} />}
              </div>
            )}
          </div>

          {/* Configuration Controls */}
          <div className="flex flex-col gap-2 border-t border-light-outline-variant pt-gutter-sm">
            <span className="font-label text-label-md text-light-on-surface">Chart Configuration</span>
            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex flex-col gap-0.5 font-body text-[12px]">
                Chart Title
                <input
                  aria-label="Chart title input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="rounded border border-light-outline-variant px-2 py-1 bg-light-surface text-[12px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 font-body text-[12px]">
                Subtitle
                <input
                  aria-label="Chart subtitle input"
                  value={subtitle}
                  placeholder="Optional subtitle"
                  onChange={(e) => setSubtitle(e.target.value)}
                  className="rounded border border-light-outline-variant px-2 py-1 bg-light-surface text-[12px]"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <label className="flex flex-col gap-0.5 font-body text-[12px]">
                X-Axis Title
                <input
                  aria-label="X-axis label"
                  value={xLabel}
                  onChange={(e) => setXLabel(e.target.value)}
                  className="rounded border border-light-outline-variant px-2 py-1 bg-light-surface text-[12px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 font-body text-[12px]">
                Y-Axis Title
                <input
                  aria-label="Y-axis label"
                  value={yLabel}
                  onChange={(e) => setYLabel(e.target.value)}
                  className="rounded border border-light-outline-variant px-2 py-1 bg-light-surface text-[12px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 font-body text-[12px]">
                Unit
                <input
                  aria-label="Chart unit"
                  value={unit}
                  placeholder="%, MWh..."
                  onChange={(e) => setUnit(e.target.value)}
                  className="rounded border border-light-outline-variant px-2 py-1 bg-light-surface text-[12px]"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[12px]">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={showLegend} onChange={(e) => setShowLegend(e.target.checked)} />
                <span>Legend</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showDataLabels}
                  onChange={(e) => setShowDataLabels(e.target.checked)}
                />
                <span>Data Labels</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
                <span>Grid Lines</span>
              </label>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <label className="flex flex-col gap-0.5 font-body text-[12px]">
                Width %
                <select
                  aria-label="Chart width percent"
                  value={String(widthPct)}
                  onChange={(e) => setWidthPct(Number(e.target.value))}
                  className="rounded border border-light-outline-variant px-1.5 py-1 bg-light-surface text-[12px]"
                >
                  <option value="100">100%</option>
                  <option value="75">75%</option>
                  <option value="50">50%</option>
                </select>
              </label>
              <label className="flex flex-col gap-0.5 font-body text-[12px]">
                Height
                <select
                  aria-label="Chart height"
                  value={String(heightPx)}
                  onChange={(e) => setHeightPx(Number(e.target.value))}
                  className="rounded border border-light-outline-variant px-1.5 py-1 bg-light-surface text-[12px]"
                >
                  <option value="200">Compact</option>
                  <option value="240">Standard</option>
                  <option value="320">Tall</option>
                </select>
              </label>
              <label className="flex flex-col gap-0.5 font-body text-[12px]">
                Align
                <select
                  aria-label="Chart alignment"
                  value={align}
                  onChange={(e) => setAlign(e.target.value as 'left' | 'center' | 'right')}
                  className="rounded border border-light-outline-variant px-1.5 py-1 bg-light-surface text-[12px]"
                >
                  <option value="left">Left</option>
                  <option value="center">Center</option>
                  <option value="right">Right</option>
                </select>
              </label>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="font-body text-[12px] text-light-on-surface-variant">Colour Palette</span>
              <div className="flex items-center gap-1.5">
                {COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    aria-label={`Chart palette ${preset.label}`}
                    onClick={() => setColors(preset.colors)}
                    style={{ backgroundColor: preset.colors[0] }}
                    className={`w-5 h-5 rounded-full border border-light-outline-variant ${
                      colors[0] === preset.colors[0] ? 'ring-2 ring-light-primary ring-offset-1' : ''
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex flex-col gap-0.5 font-body text-[12px]">
                Caption
                <input
                  aria-label="Chart caption input"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  className="rounded border border-light-outline-variant px-2 py-1 bg-light-surface text-[12px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 font-body text-[12px]">
                Source Info
                <input
                  aria-label="Chart source info"
                  value={sourceInfo}
                  placeholder="e.g. Q3 Table"
                  onChange={(e) => setSourceInfo(e.target.value)}
                  className="rounded border border-light-outline-variant px-2 py-1 bg-light-surface text-[12px]"
                />
              </label>
            </div>

            {!isEditing && (
              <label className="flex flex-col gap-0.5 font-body text-[12px]">
                Insert Location
                <select
                  aria-label="Chart insertion position"
                  value={targetAnchor}
                  onChange={(e) => setTargetAnchor(e.target.value)}
                  className="rounded border border-light-outline-variant px-2 py-1 bg-light-surface text-[12px]"
                >
                  <option value="__end__">End of document</option>
                  {blocks
                    .filter((b) => b.type === 'heading' || b.type === 'paragraph')
                    .map((b, i) => (
                      <option key={b.id} value={b.id}>
                        After: {(b.text || `${b.type} ${i + 1}`).slice(0, 34)}
                      </option>
                    ))}
                </select>
              </label>
            )}
          </div>

          <div className="border-t border-light-outline-variant pt-gutter-sm flex flex-col gap-2">
            <span className="font-label text-label-md text-light-on-surface">Live Chart Preview</span>
            <ChartPreviewSvg spec={liveSpec as unknown as Record<string, unknown>} />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 border-t border-light-outline-variant pt-gutter-sm">
            <Button size="sm" variant="secondary" onClick={() => setGeneratedPreviewSpec(buildCurrentSpec())}>
              Generate Chart
            </Button>
            <Button size="sm" variant="primary" disabled={!readiness.ready} onClick={handleSaveOrInsert}>
              {isEditing ? 'Apply Chart Changes' : 'Insert into Document'}
            </Button>
            {isEditing && selectedChartBlock && (
              <>
                <Button size="sm" variant="secondary" onClick={() => onDuplicateBlock(selectedChartBlock)}>
                  Duplicate
                </Button>
                <Button size="sm" variant="danger" onClick={() => onDeleteBlock(selectedChartBlock.id)}>
                  Delete
                </Button>
              </>
            )}
            <Button size="sm" variant="tertiary" onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
