import { useId, useMemo, type ReactNode } from 'react';
import type { FlowchartEdge, FlowchartNode, FlowchartOrientation } from '../../types/docupolish';
import { computeFlowchartPositions, getNodeDimensions } from './flowchartLayout';

interface FlowchartSvgRendererProps {
  spec: Record<string, unknown>;
  fallbackTitle?: string;
  /** When true, sizes proportionally to container width up to natural width without clipping or scrollbars. */
  responsive?: boolean;
  /** Percentage of container width inside a PDF page (default 100). */
  widthPct?: number;
  className?: string;
}

export function FlowchartSvgRenderer({
  spec,
  fallbackTitle = 'Flowchart diagram',
  responsive = false,
  widthPct = 100,
  className = '',
}: FlowchartSvgRendererProps) {
  const arrowId = useId().replace(/:/g, '');
  const title = String(spec.title || fallbackTitle);
  const connectorColor = String(spec.connector_color || '#3525CD');
  const pattern = String(spec.diagram_pattern || 'linear_process');
  const orientation: FlowchartOrientation =
    spec.orientation === 'auto'
      ? 'auto'
      : spec.orientation === 'vertical' || spec.direction === 'TD'
        ? 'vertical'
        : 'horizontal';

  const nodes = useMemo(
    () => (Array.isArray(spec.nodes) ? (spec.nodes as FlowchartNode[]) : []),
    [spec.nodes],
  );
  const edges = useMemo(
    () => (Array.isArray(spec.edges) ? (spec.edges as FlowchartEdge[]) : []),
    [spec.edges],
  );

  const positioned = useMemo(
    () => computeFlowchartPositions(nodes, edges, orientation, true, pattern),
    [nodes, edges, orientation, pattern],
  );

  const nodeById = useMemo(
    () => new Map(positioned.nodes.map((n) => [n.id, n])),
    [positioned.nodes],
  );

  const { bounds, resolvedOrientation } = positioned;
  const aspectStyle = { aspectRatio: `${bounds.width} / ${bounds.height}` };

  return (
    <svg
      viewBox={`${bounds.minX} ${bounds.minY} ${bounds.width} ${bounds.height}`}
      preserveAspectRatio="xMidYMid meet"
      aria-label={title}
      data-flowchart-bounds={`${bounds.width}x${bounds.height}`}
      style={
        responsive
          ? {
              width: `${widthPct}%`,
              maxWidth: '100%',
              height: 'auto',
              ...aspectStyle,
            }
          : {
              width: '100%',
              height: '100%',
              display: 'block',
            }
      }
      className={`bg-light-surface-container-lowest rounded select-none ${className}`}
    >
      <defs>
        <marker
          id={arrowId}
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill={connectorColor} />
        </marker>
      </defs>

      {positioned.lanes?.map((ln, lIdx) => (
        <g key={ln.name}>
          <rect
            x={bounds.minX + 8}
            y={ln.y}
            width={Math.max(120, bounds.width - 16)}
            height={ln.height}
            rx="6"
            fill={lIdx % 2 === 0 ? '#F8F7FC' : '#FFFFFF'}
            stroke="#E3E0F4"
          />
          <text x={bounds.minX + 20} y={ln.y + ln.height / 2 + 4} fontSize="11" fontWeight="700" fill="#3525CD">
            {ln.name}
          </text>
        </g>
      ))}

      {positioned.lifelines?.map((lf) => (
        <line
          key={lf.id}
          x1={lf.cx}
          y1={92}
          x2={lf.cx}
          y2={bounds.minY + bounds.height - 16}
          stroke="#C7C4D8"
          strokeDasharray="4 4"
          strokeWidth="1.5"
        />
      ))}

      {edges.map((e, eIdx) => {
        const s = nodeById.get(e.source);
        const t = nodeById.get(e.target);
        if (!s || !t) return null;

        const sw = s.computedWidth;
        const sh = s.computedHeight;
        const tw = t.computedWidth;
        const th = t.computedHeight;

        let x1 = resolvedOrientation === 'vertical' ? s.position.x + sw / 2 : s.position.x + sw;
        let y1 = resolvedOrientation === 'vertical' ? s.position.y + sh : s.position.y + sh / 2;
        let x2 = resolvedOrientation === 'vertical' ? t.position.x + tw / 2 : t.position.x;
        let y2 = resolvedOrientation === 'vertical' ? t.position.y : t.position.y + th / 2;

        if (positioned.lifelines) {
          x1 = s.position.x + sw / 2;
          x2 = t.position.x + tw / 2;
          y1 = 112 + eIdx * 52;
          y2 = y1;
        }

        const isLoopBack =
          s.id === t.id ||
          (resolvedOrientation === 'horizontal' && t.position.x < s.position.x) ||
          (resolvedOrientation === 'vertical' && t.position.y < s.position.y);

        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        const pathD = isLoopBack
          ? `M ${x1} ${y1} Q ${mx + 38} ${my + 38} ${x2} ${y2}`
          : `M ${x1} ${y1} L ${x2} ${y2}`;

        const lbl = (e.label || '').trim();
        const pillW = Math.min(140, Math.max(40, lbl.length * 6.8 + 14));

        return (
          <g key={e.id}>
            <path
              d={pathD}
              stroke={connectorColor}
              strokeWidth="1.8"
              fill="none"
              markerEnd={`url(#${arrowId})`}
            />
            {lbl && (
              <g>
                <rect
                  x={mx - pillW / 2}
                  y={my - 11}
                  width={pillW}
                  height={18}
                  rx="4"
                  fill="#FFFFFF"
                  stroke="#C7C4D8"
                />
                <text
                  x={mx}
                  y={my + 2}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="700"
                  fill={connectorColor}
                >
                  {lbl.slice(0, 22)}
                </text>
              </g>
            )}
          </g>
        );
      })}

      {positioned.nodes.map((n) => {
        const { x, y } = n.position;
        const w = n.computedWidth;
        const h = n.computedHeight;
        const { lines } = getNodeDimensions(n);
        const fill = n.color || '#FFFFFF';
        const stroke = n.border_color || '#C7C4D8';
        const textColor = n.text_color || '#1B1B24';
        const align = n.text_align === 'left' || n.text_align === 'right' ? n.text_align : 'center';
        const textX = align === 'left' ? x + 12 : align === 'right' ? x + w - 12 : x + w / 2;
        const textAnchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
        const lineHeight = 14;
        const startTextY = y + h / 2 - ((lines.length - 1) * lineHeight) / 2 + 4;

        let shapeEl: ReactNode;
        if (n.shape === 'diamond') {
          const pts = `${x + w / 2},${y} ${x + w},${y + h / 2} ${x + w / 2},${y + h} ${x},${y + h / 2}`;
          shapeEl = <polygon points={pts} fill={fill} stroke={stroke} strokeWidth="1.5" />;
        } else if (n.shape === 'input_output') {
          const pts = `${x + 14},${y} ${x + w},${y} ${x + w - 14},${y + h} ${x},${y + h}`;
          shapeEl = <polygon points={pts} fill={fill} stroke={stroke} strokeWidth="1.5" />;
        } else {
          const rx =
            n.shape === 'terminator' || n.shape === 'circle'
              ? Math.round(h / 2)
              : n.shape === 'rectangle'
                ? 0
                : 10;
          shapeEl = (
            <rect
              x={x}
              y={y}
              width={w}
              height={h}
              rx={rx}
              fill={fill}
              stroke={stroke}
              strokeWidth="1.5"
            />
          );
        }

        return (
          <g key={n.id}>
            {shapeEl}
            <text
              x={textX}
              y={startTextY}
              textAnchor={textAnchor}
              fontSize="12"
              fontWeight="600"
              fill={textColor}
            >
              {lines.map((line, li) => (
                <tspan key={li} x={textX} dy={li === 0 ? 0 : lineHeight}>
                  {line}
                </tspan>
              ))}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
