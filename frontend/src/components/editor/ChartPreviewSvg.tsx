import type { ChartSpec, ChartTypeKey } from '../../types/docupolish';

export const CHART_PALETTE = [
  '#3525CD',
  '#0072B2',
  '#009E73',
  '#D55E00',
  '#CC79A7',
  '#E69F00',
];

export function ChartTypeThumbnail({ type }: { type: ChartTypeKey }) {
  return (
    <svg viewBox="0 0 64 36" className="w-full h-[28px]" aria-hidden="true">
      {(type === 'bar' || type === 'grouped_bar') && (
        <>
          <rect x="8" y="16" width="8" height="16" rx="1.5" fill="#3525CD" />
          <rect x="17" y="10" width="8" height="22" rx="1.5" fill="#0072B2" />
          <rect x="30" y="12" width="8" height="20" rx="1.5" fill="#3525CD" />
          <rect x="39" y="6" width="8" height="26" rx="1.5" fill="#0072B2" />
        </>
      )}
      {type === 'horizontal_bar' && (
        <>
          <rect x="8" y="6" width="38" height="6" rx="2" fill="#3525CD" />
          <rect x="8" y="15" width="48" height="6" rx="2" fill="#0072B2" />
          <rect x="8" y="24" width="28" height="6" rx="2" fill="#B6B4FF" />
        </>
      )}
      {type === 'stacked_bar' && (
        <>
          <rect x="10" y="18" width="10" height="14" fill="#3525CD" />
          <rect x="10" y="8" width="10" height="10" fill="#009E73" />
          <rect x="27" y="14" width="10" height="18" fill="#3525CD" />
          <rect x="27" y="5" width="10" height="9" fill="#009E73" />
          <rect x="44" y="20" width="10" height="12" fill="#3525CD" />
          <rect x="44" y="11" width="10" height="9" fill="#009E73" />
        </>
      )}
      {type === 'line' && (
        <>
          <polyline fill="none" stroke="#3525CD" strokeWidth="2.4" points="6,28 22,16 38,20 56,8" />
          <circle cx="6" cy="28" r="2.5" fill="#3525CD" />
          <circle cx="22" cy="16" r="2.5" fill="#3525CD" />
          <circle cx="38" cy="20" r="2.5" fill="#3525CD" />
          <circle cx="56" cy="8" r="2.5" fill="#3525CD" />
        </>
      )}
      {type === 'area' && (
        <>
          <polygon fill="#3525CD" fillOpacity="0.22" points="6,32 6,26 22,14 38,20 56,9 56,32" />
          <polyline fill="none" stroke="#3525CD" strokeWidth="2" points="6,26 22,14 38,20 56,9" />
        </>
      )}
      {type === 'stacked_area' && (
        <>
          <polygon fill="#0072B2" fillOpacity="0.32" points="6,32 6,18 24,10 42,14 58,6 58,32" />
          <polygon fill="#3525CD" fillOpacity="0.4" points="6,32 6,25 24,20 42,22 58,16 58,32" />
        </>
      )}
      {type === 'pie' && (
        <>
          <circle cx="32" cy="18" r="13" fill="#B6B4FF" />
          <path d="M32 18 L32 5 A13 13 0 0 1 44 23 Z" fill="#3525CD" />
          <path d="M32 18 L44 23 A13 13 0 0 1 25 29 Z" fill="#0072B2" />
        </>
      )}
      {type === 'donut' && (
        <>
          <circle cx="32" cy="18" r="13" fill="#B6B4FF" />
          <path d="M32 18 L32 5 A13 13 0 0 1 45 19 Z" fill="#3525CD" />
          <circle cx="32" cy="18" r="6" fill="#FFFFFF" />
        </>
      )}
      {type === 'histogram' && (
        <>
          <rect x="8" y="24" width="11" height="8" fill="#B6B4FF" stroke="#FFFFFF" />
          <rect x="19" y="14" width="11" height="18" fill="#3525CD" stroke="#FFFFFF" />
          <rect x="30" y="7" width="11" height="25" fill="#3525CD" stroke="#FFFFFF" />
          <rect x="41" y="19" width="11" height="13" fill="#0072B2" stroke="#FFFFFF" />
        </>
      )}
      {type === 'box_plot' && (
        <>
          <line x1="20" y1="6" x2="20" y2="30" stroke="#3525CD" strokeWidth="1.5" />
          <rect x="13" y="12" width="14" height="12" fill="#B6B4FF" stroke="#3525CD" strokeWidth="1.4" />
          <line x1="13" y1="18" x2="27" y2="18" stroke="#3525CD" strokeWidth="2" />
          <line x1="44" y1="9" x2="44" y2="29" stroke="#0072B2" strokeWidth="1.5" />
          <rect x="37" y="13" width="14" height="11" fill="#E0F2FE" stroke="#0072B2" strokeWidth="1.4" />
        </>
      )}
      {type === 'scatter' && (
        <>
          <line x1="8" y1="30" x2="56" y2="30" stroke="#C7C4D8" strokeWidth="1.2" />
          <line x1="8" y1="6" x2="8" y2="30" stroke="#C7C4D8" strokeWidth="1.2" />
          <circle cx="16" cy="24" r="3" fill="#3525CD" />
          <circle cx="28" cy="18" r="3" fill="#0072B2" />
          <circle cx="40" cy="13" r="3" fill="#3525CD" />
          <circle cx="50" cy="9" r="3" fill="#009E73" />
        </>
      )}
      {type === 'bubble' && (
        <>
          <circle cx="18" cy="22" r="4" fill="#3525CD" fillOpacity="0.65" />
          <circle cx="34" cy="16" r="7" fill="#0072B2" fillOpacity="0.65" />
          <circle cx="49" cy="12" r="5" fill="#009E73" fillOpacity="0.65" />
        </>
      )}
      {type === 'heatmap' && (
        <>
          <rect x="12" y="6" width="13" height="11" fill="#EAE6F4" />
          <rect x="26" y="6" width="13" height="11" fill="#8B80F9" />
          <rect x="40" y="6" width="13" height="11" fill="#3525CD" />
          <rect x="12" y="18" width="13" height="11" fill="#3525CD" />
          <rect x="26" y="18" width="13" height="11" fill="#B6B4FF" />
          <rect x="40" y="18" width="13" height="11" fill="#EAE6F4" />
        </>
      )}
      {type === 'waterfall' && (
        <>
          <rect x="8" y="18" width="10" height="14" fill="#009E73" />
          <rect x="21" y="10" width="10" height="8" fill="#009E73" />
          <rect x="34" y="10" width="10" height="6" fill="#D55E00" />
          <rect x="47" y="16" width="10" height="16" fill="#3525CD" />
        </>
      )}
      {type === 'radar' && (
        <>
          <polygon points="32,5 50,15 44,31 20,31 14,15" fill="none" stroke="#C7C4D8" strokeWidth="1" />
          <polygon points="32,8 46,16 40,28 24,26 18,16" fill="#3525CD" fillOpacity="0.24" stroke="#3525CD" strokeWidth="1.5" />
        </>
      )}
    </svg>
  );
}

export function ChartPreviewSvg({ spec }: { spec: Partial<ChartSpec> & Record<string, unknown> }) {
  const chartType = (spec.chart_type as ChartTypeKey) || 'bar';
  const title = String(spec.title || 'Chart Preview');
  const subtitle = String(spec.subtitle || '');
  const labels = Array.isArray(spec.labels) && spec.labels.length > 0 ? (spec.labels as string[]) : ['A', 'B', 'C'];
  const series =
    Array.isArray(spec.series) && spec.series.length > 0
      ? (spec.series as Array<{ name: string; values: number[] }>)
      : [{ name: 'Value', values: [25, 50, 40] }];
  const colors = Array.isArray(spec.colors) && spec.colors.length > 0 ? (spec.colors as string[]) : CHART_PALETTE;
  const showLegend = spec.show_legend !== false;
  const showDataLabels = spec.show_data_labels !== false;
  const showGrid = spec.show_grid !== false;
  const unit = String(spec.unit || '');
  const xLabel = String(spec.x_label || '');
  const yLabel = String(spec.y_label || unit);
  const heightPx = Math.max(180, Math.min(360, Number(spec.height_px || 235)));

  const values0 = labels.map((_, idx) => Number(series[0]?.values?.[idx] ?? 0));
  const allVals = series.flatMap((s) => labels.map((_, i) => Number(s.values?.[i] ?? 0)));
  const maxVal = Math.max(1, ...allVals.map((v) => Math.abs(v)));

  const stackedTotals = labels.map((_, i) =>
    series.reduce((sum, s) => sum + Math.max(0, Number(s.values[i] ?? 0)), 0),
  );
  const maxStack = Math.max(1, ...stackedTotals);

  return (
    <div
      className="w-full flex flex-col gap-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest p-3"
      style={{
        width: `${Math.max(40, Math.min(100, Number(spec.width_pct || 100)))}%`,
        marginLeft: spec.align === 'center' || spec.align === 'right' ? 'auto' : undefined,
        marginRight: spec.align === 'center' || spec.align === 'left' ? 'auto' : undefined,
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-title text-title-sm text-light-on-surface truncate">{title}</p>
          {subtitle && (
            <p className="font-body text-[11px] text-light-on-surface-variant truncate">{subtitle}</p>
          )}
        </div>
        {showLegend && series.length > 1 && chartType !== 'pie' && chartType !== 'donut' && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-label text-light-on-surface-variant shrink-0">
            {series.map((s, idx) => (
              <span key={idx} className="inline-flex items-center gap-1">
                <span
                  className="w-2.5 h-2.5 rounded-sm inline-block"
                  style={{ backgroundColor: colors[idx % colors.length] }}
                />
                {s.name}
              </span>
            ))}
          </div>
        )}
      </div>

      {chartType === 'horizontal_bar' ? (
        <div className="flex flex-col gap-1.5 py-1">
          {labels.map((lbl, idx) => {
            const val = values0[idx] ?? 0;
            const pct = Math.max(4, Math.round((Math.abs(val) / maxVal) * 100));
            return (
              <div key={idx} className="grid grid-cols-[96px_1fr_52px] items-center gap-2 text-[12px]">
                <span className="truncate font-body text-light-on-surface-variant">{lbl}</span>
                <div className="h-[14px] rounded bg-light-surface-container-low overflow-hidden">
                  <div
                    className="h-full rounded transition-all"
                    style={{ width: `${pct}%`, backgroundColor: colors[idx % colors.length] }}
                  />
                </div>
                {showDataLabels && (
                  <span className="font-mono text-[11px] text-right tabular-nums">
                    {val}
                    {unit ? ` ${unit}` : ''}
                  </span>
                )}
              </div>
            );
          })}
          {xLabel && <span className="text-[11px] text-light-on-surface-variant text-center">{xLabel}</span>}
        </div>
      ) : chartType === 'pie' || chartType === 'donut' ? (
        <div className="flex flex-wrap items-center justify-center gap-4 py-2">
          <svg viewBox="0 0 140 140" style={{ height: Math.min(180, heightPx - 40) }} aria-label={title}>
            {(() => {
              const total = Math.max(
                1,
                values0.reduce((sum, v) => sum + Math.max(0, v), 0),
              );
              let angle = -Math.PI / 2;
              return values0.map((v, idx) => {
                const slice = (Math.max(0, v) / total) * Math.PI * 2;
                const x1 = 70 + 56 * Math.cos(angle);
                const y1 = 70 + 56 * Math.sin(angle);
                const nextAngle = angle + slice;
                const x2 = 70 + 56 * Math.cos(nextAngle);
                const y2 = 70 + 56 * Math.sin(nextAngle);
                const large = slice > Math.PI ? 1 : 0;
                const pathD =
                  slice >= Math.PI * 1.999
                    ? 'M70,14 A56,56 0 1,1 69.9,14 Z'
                    : `M70,70 L${x1.toFixed(1)},${y1.toFixed(1)} A56,56 0 ${large},1 ${x2.toFixed(1)},${y2.toFixed(1)} Z`;
                angle = nextAngle;
                return (
                  <path
                    key={idx}
                    d={pathD}
                    fill={colors[idx % colors.length]}
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                  />
                );
              });
            })()}
            {chartType === 'donut' && (
              <>
                <circle cx="70" cy="70" r="28" fill="#FFFFFF" />
                <text x="70" y="73" textAnchor="middle" fontSize="11" fontWeight="700" fill="#1B1B24">
                  {values0.reduce((a, b) => a + Math.max(0, b), 0)}
                </text>
              </>
            )}
          </svg>
          {showLegend && (
            <div className="flex flex-col gap-1 text-[12px]">
              {labels.map((lbl, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: colors[idx % colors.length] }}
                  />
                  <span className="text-light-on-surface truncate max-w-[120px]">{lbl}</span>
                  {showDataLabels && (
                    <span className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                      {values0[idx]}
                      {unit ? ` ${unit}` : ''}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : chartType === 'heatmap' ? (
        <div className="overflow-x-auto py-1">
          <table className="w-full border-collapse text-[11px]" aria-label={title}>
            <thead>
              <tr>
                <th className="p-1 text-left text-light-on-surface-variant">Series</th>
                {labels.map((l, i) => (
                  <th key={i} className="p-1 text-center font-label text-light-on-surface">
                    {l.slice(0, 10)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {series.map((s, sIdx) => (
                <tr key={sIdx}>
                  <td className="p-1 font-label text-light-on-surface">{s.name}</td>
                  {labels.map((_, cIdx) => {
                    const v = Number(s.values[cIdx] ?? 0);
                    const intensity = Math.max(0.12, Math.min(0.9, Math.abs(v) / maxVal));
                    return (
                      <td
                        key={cIdx}
                        style={{
                          backgroundColor: `rgba(53, 37, 205, ${intensity.toFixed(2)})`,
                          color: intensity > 0.5 ? '#FFFFFF' : '#1B1B24',
                        }}
                        className="p-1.5 text-center border border-white rounded-xs font-mono tabular-nums"
                      >
                        {showDataLabels ? v : ''}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : chartType === 'radar' ? (
        <svg viewBox="0 0 260 190" style={{ height: heightPx - 30 }} className="w-full" aria-label={title}>
          {(() => {
            const n = Math.max(3, labels.length);
            const cx = 130;
            const cy = 96;
            const radius = 66;
            const ptsFor = (r: number) =>
              Array.from({ length: n }, (_, i) => {
                const a = -Math.PI / 2 + (i * Math.PI * 2) / n;
                return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as [number, number];
              });
            return (
              <>
                {[0.33, 0.66, 1].map((scale) => (
                  <polygon
                    key={scale}
                    points={ptsFor(radius * scale)
                      .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
                      .join(' ')}
                    fill="none"
                    stroke="#EAE6F4"
                    strokeWidth="1"
                  />
                ))}
                {ptsFor(radius + 14).map(([lx, ly], idx) => (
                  <text key={idx} x={lx} y={ly} textAnchor="middle" fontSize="9.5" fill="#464555">
                    {(labels[idx] || `Dim ${idx + 1}`).slice(0, 10)}
                  </text>
                ))}
                {series.map((s, sIdx) => {
                  const col = colors[sIdx % colors.length];
                  const polyPts = Array.from({ length: n }, (_, i) => {
                    const a = -Math.PI / 2 + (i * Math.PI * 2) / n;
                    const r = (Math.max(0, Number(s.values[i] ?? 0)) / maxVal) * radius;
                    return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
                  }).join(' ');
                  return (
                    <polygon
                      key={sIdx}
                      points={polyPts}
                      fill={col}
                      fillOpacity="0.18"
                      stroke={col}
                      strokeWidth="2"
                    />
                  );
                })}
              </>
            );
          })()}
        </svg>
      ) : (
        <svg viewBox="0 0 380 180" style={{ height: heightPx - 42 }} className="w-full" aria-label={title}>
          {showGrid &&
            [0.25, 0.5, 0.75, 1].map((g) => (
              <line key={g} x1="36" y1={145 - g * 120} x2="365" y2={145 - g * 120} stroke="#EAE6F4" strokeWidth="1" />
            ))}
          <line x1="36" y1="20" x2="36" y2="145" stroke="#C7C4D8" strokeWidth="1.2" />
          <line x1="36" y1="145" x2="365" y2="145" stroke="#C7C4D8" strokeWidth="1.2" />

          {chartType === 'histogram' ? (
            (() => {
              const raw = series.flatMap((s) => s.values).filter((v) => Number.isFinite(v));
              const minV = Math.min(...raw);
              const maxV = Math.max(...raw);
              const binCount = 5;
              const span = Math.max(1, maxV - minV);
              const counts = Array.from({ length: binCount }, () => 0);
              for (const v of raw) {
                const idx = Math.min(binCount - 1, Math.floor(((v - minV) / span) * binCount));
                counts[idx] += 1;
              }
              const maxC = Math.max(1, ...counts);
              return counts.map((cnt, idx) => {
                const bw = 54;
                const x = 50 + idx * (bw + 6);
                const h = (cnt / maxC) * 116;
                const y = 145 - h;
                return (
                  <g key={idx}>
                    <rect x={x} y={y} width={bw} height={Math.max(2, h)} fill={colors[0]} rx="2" />
                    {showDataLabels && (
                      <text x={x + bw / 2} y={y - 4} textAnchor="middle" fontSize="9" fill="#1B1B24">
                        {cnt}
                      </text>
                    )}
                    <text x={x + bw / 2} y="160" textAnchor="middle" fontSize="8.5" fill="#464555">
                      {Math.round(minV + (idx * span) / binCount)}
                    </text>
                  </g>
                );
              });
            })()
          ) : chartType === 'box_plot' ? (
            (() => {
              const sorted = [...allVals].sort((a, b) => a - b);
              const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))] ?? 0;
              const lo = sorted[0] ?? 0;
              const q1 = q(0.25);
              const med = q(0.5);
              const q3 = q(0.75);
              const hi = sorted[sorted.length - 1] ?? 1;
              const yFor = (v: number) => 145 - (Math.max(0, v) / maxVal) * 116;
              return (
                <g>
                  <line x1="190" y1={yFor(hi)} x2="190" y2={yFor(lo)} stroke={colors[0]} strokeWidth="2" />
                  <rect
                    x="150"
                    y={yFor(q3)}
                    width="80"
                    height={Math.max(8, yFor(q1) - yFor(q3))}
                    fill={colors[0]}
                    fillOpacity="0.28"
                    stroke={colors[0]}
                    strokeWidth="2"
                  />
                  <line x1="150" y1={yFor(med)} x2="230" y2={yFor(med)} stroke={colors[0]} strokeWidth="2.5" />
                  {showDataLabels && (
                    <text x="242" y={yFor(med) + 3} fontSize="9" fill="#1B1B24">
                      Median {med}
                    </text>
                  )}
                </g>
              );
            })()
          ) : chartType === 'waterfall' ? (
            (() => {
              const barStep = 316 / Math.max(1, labels.length);
              const bw = Math.min(38, barStep * 0.68);
              let running = 0;
              const cumMax = Math.max(
                maxVal,
                values0.reduce((mx, v) => {
                  running += v;
                  return Math.max(mx, Math.abs(running));
                }, 1),
              );
              running = 0;
              return values0.map((v, idx) => {
                const startVal = running;
                running += v;
                const topVal = Math.max(startVal, running);
                const botVal = Math.min(startVal, running);
                const h = Math.max(4, ((topVal - botVal) / cumMax) * 100);
                const y = 140 - (topVal / cumMax) * 100;
                const x = 46 + idx * barStep + (barStep - bw) / 2;
                const fill = v >= 0 ? '#009E73' : '#D55E00';
                return (
                  <g key={idx}>
                    <rect x={x} y={y} width={bw} height={h} fill={fill} rx="2" />
                    {showDataLabels && (
                      <text x={x + bw / 2} y={y - 4} textAnchor="middle" fontSize="9" fill="#1B1B24">
                        {v >= 0 ? `+${v}` : v}
                      </text>
                    )}
                  </g>
                );
              });
            })()
          ) : chartType === 'scatter' || chartType === 'bubble' ? (
            (() => {
              const xVals =
                Array.isArray(spec.x_values) && spec.x_values.length >= values0.length
                  ? (spec.x_values as number[])
                  : values0.map((_, i) => i + 1);
              const sizeVals =
                chartType === 'bubble'
                  ? Array.isArray(spec.sizes) && spec.sizes.length >= values0.length
                    ? (spec.sizes as number[])
                    : series[1]?.values || values0
                  : values0;
              const maxX = Math.max(1, ...xVals.map((v) => Math.abs(v)));
              const maxSz = Math.max(1, ...sizeVals.map((v) => Math.abs(v)));
              return values0.map((yv, idx) => {
                const cx = 56 + (Math.max(0, xVals[idx]) / maxX) * 290;
                const cy = 145 - (Math.max(0, yv) / maxVal) * 116;
                const r = chartType === 'bubble' ? 5 + (Math.abs(sizeVals[idx] ?? 1) / maxSz) * 12 : 5.5;
                return (
                  <g key={idx}>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={r}
                      fill={colors[idx % colors.length]}
                      fillOpacity={chartType === 'bubble' ? 0.68 : 1}
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                    />
                    {showDataLabels && (
                      <text x={cx} y={cy - r - 3} textAnchor="middle" fontSize="9" fill="#464555">
                        {labels[idx]?.slice(0, 10) || yv}
                      </text>
                    )}
                  </g>
                );
              });
            })()
          ) : chartType === 'line' || chartType === 'area' || chartType === 'stacked_area' ? (
            series.map((s, sIdx) => {
              const step = labels.length > 1 ? 300 / (labels.length - 1) : 0;
              const denom = chartType === 'stacked_area' ? maxStack : maxVal;
              const pts = labels.map((_, idx) => {
                const x = labels.length === 1 ? 200 : 54 + idx * step;
                const base =
                  chartType === 'stacked_area'
                    ? series.slice(0, sIdx + 1).reduce((sum, prevS) => sum + Math.max(0, Number(prevS.values[idx] ?? 0)), 0)
                    : Number(s.values[idx] ?? 0);
                const y = 145 - (Math.max(0, base) / denom) * 116;
                return { x, y, val: Number(s.values[idx] ?? 0) };
              });
              const polyPts = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
              const areaPts = `${pts[0]?.x.toFixed(1) || 54},145 ${polyPts} ${pts[pts.length - 1]?.x.toFixed(1) || 354},145`;
              const col = colors[sIdx % colors.length];
              return (
                <g key={sIdx}>
                  {(chartType === 'area' || chartType === 'stacked_area') && (
                    <polygon points={areaPts} fill={col} fillOpacity={chartType === 'stacked_area' ? 0.25 : 0.16} />
                  )}
                  <polyline fill="none" stroke={col} strokeWidth="2.4" points={polyPts} />
                  {pts.map((p, idx) => (
                    <g key={idx}>
                      <circle cx={p.x} cy={p.y} r="4" fill={col} stroke="#FFFFFF" strokeWidth="1.2" />
                      {showDataLabels && (
                        <text x={p.x} y={p.y - 7} textAnchor="middle" fontSize="9" fill="#1B1B24">
                          {p.val}
                        </text>
                      )}
                    </g>
                  ))}
                </g>
              );
            })
          ) : chartType === 'stacked_bar' ? (
            labels.map((_, idx) => {
              const groupW = 316 / Math.max(1, labels.length);
              const barW = Math.min(36, groupW * 0.65);
              const gx = 46 + idx * groupW + (groupW - barW) / 2;
              let acc = 0;
              return series.map((s, sIdx) => {
                const v = Math.max(0, Number(s.values[idx] ?? 0));
                const h = (v / maxStack) * 116;
                const y = 145 - ((acc + v) / maxStack) * 116;
                acc += v;
                return (
                  <g key={`${idx}-${sIdx}`}>
                    <rect x={gx} y={y} width={barW} height={Math.max(2, h)} fill={colors[sIdx % colors.length]} />
                    {showDataLabels && sIdx === series.length - 1 && (
                      <text x={gx + barW / 2} y={y - 4} textAnchor="middle" fontSize="9" fill="#1B1B24">
                        {acc}
                      </text>
                    )}
                  </g>
                );
              });
            })
          ) : (
            /* bar or grouped_bar */
            (() => {
              const groupW = 316 / Math.max(1, labels.length);
              const barW = Math.min(34, (groupW * 0.7) / Math.max(1, series.length));
              return labels.map((_, idx) => {
                const gx = 46 + idx * groupW + groupW / 2;
                return series.map((s, sIdx) => {
                  const val = Math.max(0, Number(s.values[idx] ?? 0));
                  const h = (val / maxVal) * 116;
                  const x = gx - (series.length * barW) / 2 + sIdx * barW;
                  const y = 145 - h;
                  return (
                    <g key={`${idx}-${sIdx}`}>
                      <rect
                        x={x}
                        y={y}
                        width={Math.max(8, barW - 2)}
                        height={Math.max(2, h)}
                        rx="2"
                        fill={colors[sIdx % colors.length]}
                      />
                      {showDataLabels && (
                        <text x={x + Math.max(8, barW - 2) / 2} y={y - 4} textAnchor="middle" fontSize="9" fill="#1B1B24">
                          {val}
                        </text>
                      )}
                    </g>
                  );
                });
              });
            })()
          )}

          {chartType !== 'histogram' &&
            chartType !== 'box_plot' &&
            labels.map((lbl, idx) => {
              const x =
                chartType === 'line' || chartType === 'area' || chartType === 'stacked_area'
                  ? labels.length === 1
                    ? 200
                    : 54 + idx * (300 / Math.max(1, labels.length - 1))
                  : 46 + idx * (316 / Math.max(1, labels.length)) + 316 / Math.max(1, labels.length) / 2;
              return (
                <text key={idx} x={x} y="160" textAnchor="middle" fontSize="9.5" fill="#464555">
                  {lbl.slice(0, 12)}
                </text>
              );
            })}
          {yLabel && (
            <text x="12" y="85" transform="rotate(-90 12 85)" textAnchor="middle" fontSize="9" fill="#464555">
              {yLabel.slice(0, 18)}
            </text>
          )}
          {xLabel && (
            <text x="200" y="174" textAnchor="middle" fontSize="9" fill="#464555">
              {xLabel.slice(0, 28)}
            </text>
          )}
        </svg>
      )}

      {spec.source_info && (
        <span className="text-[11px] font-body text-light-on-surface-variant">
          Source: {String(spec.source_info)}
        </span>
      )}
    </div>
  );
}
