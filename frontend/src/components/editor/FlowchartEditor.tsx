import { useMemo, useRef, useState } from 'react';
import type {
  FlowchartEdge,
  FlowchartLayout,
  FlowchartNode,
  FlowchartNodeShape,
  FlowchartNodeType,
  FlowchartOrientation,
} from '../../types/docupolish';
import { Button } from '../common/StitchPrimitives';
import {
  compileMermaidFromGraph,
  computeFlowchartPositions,
  NODE_H,
  NODE_W,
  validateFlowchartGraph,
} from './flowchartLayout';

interface FlowchartEditorProps {
  spec: Record<string, unknown>;
  editing: boolean;
  onChangeSpec: (nextSpec: Record<string, unknown>) => void;
}

const NODE_COLORS = [
  { hex: '#FFFFFF', label: 'White' },
  { hex: '#F5F2FF', label: 'Indigo Tint' },
  { hex: '#E0F2FE', label: 'Sky Blue' },
  { hex: '#DCFCE7', label: 'Mint Green' },
  { hex: '#FEF3C7', label: 'Amber Tint' },
  { hex: '#FEE2E2', label: 'Rose Tint' },
];

function nextNodeId(nodes: FlowchartNode[]): string {
  const existing = new Set(nodes.map((n) => n.id));
  let idx = nodes.length + 1;
  while (existing.has(`N${idx}`)) idx += 1;
  return `N${idx}`;
}

function nextEdgeId(edges: FlowchartEdge[]): string {
  return `E-${crypto.randomUUID().slice(0, 8)}-${edges.length + 1}`;
}

export function FlowchartEditor({ spec, editing, onChangeSpec }: FlowchartEditorProps) {
  const title = String(spec.title || 'Process Flowchart');
  const diagramPattern = String(spec.diagram_pattern || 'linear_process');
  const connectorColor = String(spec.connector_color || '#3525CD');
  const orientation: FlowchartOrientation =
    spec.orientation === 'auto'
      ? 'auto'
      : spec.orientation === 'vertical' || spec.direction === 'TD'
        ? 'vertical'
        : 'horizontal';
  const layout: FlowchartLayout =
    spec.layout === 'branching' || spec.layout === 'multi_level' || spec.layout === 'custom'
      ? spec.layout
      : 'linear';

  const nodes: FlowchartNode[] = useMemo(() => {
    const raw = Array.isArray(spec.nodes) ? (spec.nodes as FlowchartNode[]) : [];
    return raw.map((n, i) => ({
      id: n.id || `N${i + 1}`,
      label: n.label || `Step ${i + 1}`,
      description: n.description || '',
      shape: n.shape || 'rounded',
      node_type: n.node_type || 'process',
      color: n.color || '',
      border_color: n.border_color || '',
      text_color: n.text_color || '',
      lane: n.lane || '',
      text_align: n.text_align || 'center',
      width_px: n.width_px,
      height_px: n.height_px,
      position: n.position,
    }));
  }, [spec.nodes]);

  const edges: FlowchartEdge[] = useMemo(() => {
    const raw = Array.isArray(spec.edges) ? (spec.edges as FlowchartEdge[]) : [];
    return raw.map((e, i) => ({
      id: e.id || `edge-${i + 1}`,
      source: e.source,
      target: e.target,
      label: e.label || '',
    }));
  }, [spec.edges]);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(nodes[0]?.id || null);
  const [connectTargetId, setConnectTargetId] = useState<string>('');
  const [confirmDeleteNodeId, setConfirmDeleteNodeId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [localUndo, setLocalUndo] = useState<Array<{ nodes: FlowchartNode[]; edges: FlowchartEdge[]; orientation: FlowchartOrientation; layout: FlowchartLayout }>>([]);
  const [localRedo, setLocalRedo] = useState<Array<{ nodes: FlowchartNode[]; edges: FlowchartEdge[]; orientation: FlowchartOrientation; layout: FlowchartLayout }>>([]);
  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const positioned = useMemo(
    () => computeFlowchartPositions(nodes, edges, orientation, true, diagramPattern),
    [nodes, edges, orientation, diagramPattern],
  );
  const resolvedOrient = positioned.resolvedOrientation;
  const validation = useMemo(() => validateFlowchartGraph(nodes, edges), [nodes, edges]);

  const selectedNode = useMemo(
    () => positioned.nodes.find((n) => n.id === selectedNodeId) || null,
    [positioned.nodes, selectedNodeId],
  );

  const commitGraph = (
    nextNodes: FlowchartNode[],
    nextEdges: FlowchartEdge[],
    nextOrientation: FlowchartOrientation = orientation,
    nextLayout: FlowchartLayout = layout,
    recordUndo = true,
  ) => {
    if (recordUndo) {
      setLocalUndo((prev) => [...prev.slice(-14), { nodes, edges, orientation, layout }]);
      setLocalRedo([]);
    }
    const direction = nextOrientation === 'vertical' ? 'TD' : 'LR';
    const mermaid_code = compileMermaidFromGraph(nextNodes, nextEdges, nextOrientation, diagramPattern);
    onChangeSpec({
      ...spec,
      id: spec.id || crypto.randomUUID(),
      diagram_kind: spec.diagram_kind || 'flowchart',
      title,
      direction,
      orientation: nextOrientation,
      layout: nextLayout,
      nodes: nextNodes,
      edges: nextEdges,
      mermaid_code,
    });
  };

  const handleLocalUndo = () => {
    const snap = localUndo[localUndo.length - 1];
    if (!snap) return;
    setLocalUndo((prev) => prev.slice(0, -1));
    setLocalRedo((prev) => [...prev, { nodes, edges, orientation, layout }]);
    commitGraph(snap.nodes, snap.edges, snap.orientation, snap.layout, false);
  };

  const handleLocalRedo = () => {
    const snap = localRedo[localRedo.length - 1];
    if (!snap) return;
    setLocalRedo((prev) => prev.slice(0, -1));
    setLocalUndo((prev) => [...prev, { nodes, edges, orientation, layout }]);
    commitGraph(snap.nodes, snap.edges, snap.orientation, snap.layout, false);
  };

  const switchOrientation = (nextOrient: FlowchartOrientation) => {
    if (nextOrient === orientation) return;
    const stripped = nodes.map((n) => ({ ...n, position: undefined }));
    const laid = computeFlowchartPositions(stripped, edges, nextOrient, false, diagramPattern);
    commitGraph(laid.nodes, edges, nextOrient, layout);
  };

  const resetAutoLayout = () => {
    const stripped = nodes.map((n) => ({ ...n, position: undefined }));
    const laid = computeFlowchartPositions(stripped, edges, orientation, false, diagramPattern);
    commitGraph(laid.nodes, edges, orientation, layout);
    setActionMsg('Layout rearranged.');
  };

  const addStandaloneNode = () => {
    const nid = nextNodeId(nodes);
    const newNode: FlowchartNode = {
      id: nid,
      label: `Step ${nodes.length + 1}`,
      shape: 'rounded',
      node_type: 'process',
      color: '#FFFFFF',
      text_align: 'center',
    };
    const nextNodes = [...nodes, newNode].map((n) => ({ ...n, position: undefined }));
    const nextEdges =
      layout === 'linear' && nodes.length > 0
        ? [
            ...edges,
            {
              id: nextEdgeId(edges),
              source: nodes[nodes.length - 1].id,
              target: nid,
              label: '',
            },
          ]
        : edges;
    const laid = computeFlowchartPositions(nextNodes, nextEdges, orientation, false);
    commitGraph(laid.nodes, nextEdges, orientation, layout);
    setSelectedNodeId(nid);
  };

  const addChildNode = (parentId: string) => {
    const nid = nextNodeId(nodes);
    const child: FlowchartNode = {
      id: nid,
      label: `Branch ${nodes.length + 1}`,
      shape: 'rounded',
      node_type: 'process',
      color: '#FFFFFF',
      text_align: 'center',
    };
    const nextNodes = [...nodes, child].map((n) => ({ ...n, position: undefined }));
    const nextEdges: FlowchartEdge[] = [
      ...edges,
      { id: nextEdgeId(edges), source: parentId, target: nid, label: '' },
    ];
    const nextLayout: FlowchartLayout = layout === 'linear' ? 'branching' : layout;
    const laid = computeFlowchartPositions(nextNodes, nextEdges, orientation, false);
    commitGraph(laid.nodes, nextEdges, orientation, nextLayout);
    setSelectedNodeId(nid);
  };

  const addSiblingNode = (refId: string) => {
    const nid = nextNodeId(nodes);
    const sib: FlowchartNode = {
      id: nid,
      label: `Sibling ${nodes.length + 1}`,
      shape: 'rounded',
      node_type: 'process',
      color: '#FFFFFF',
      text_align: 'center',
    };
    const parentEdges = edges.filter((e) => e.target === refId);
    const extraEdges: FlowchartEdge[] = parentEdges.map((pe, idx) => ({
      id: `${nextEdgeId(edges)}-${idx}`,
      source: pe.source,
      target: nid,
      label: '',
    }));
    const nextNodes = [...nodes, sib].map((n) => ({ ...n, position: undefined }));
    const nextEdges = [...edges, ...extraEdges];
    const nextLayout: FlowchartLayout = extraEdges.length > 0 && layout === 'linear' ? 'branching' : layout;
    const laid = computeFlowchartPositions(nextNodes, nextEdges, orientation, false);
    commitGraph(laid.nodes, nextEdges, orientation, nextLayout);
    setSelectedNodeId(nid);
  };

  const duplicateNode = (nodeId: string) => {
    const orig = positioned.nodes.find((n) => n.id === nodeId);
    if (!orig) return;
    const nid = nextNodeId(nodes);
    const copy: FlowchartNode = {
      ...orig,
      id: nid,
      label: `${orig.label} (Copy)`,
      position: { x: orig.position.x + 28, y: orig.position.y + 28 },
    };
    const idx = nodes.findIndex((n) => n.id === nodeId);
    const nextNodes = [...nodes.slice(0, idx + 1), copy, ...nodes.slice(idx + 1)];
    commitGraph(nextNodes, edges, orientation, layout);
    setSelectedNodeId(nid);
  };

  const moveNodeOrder = (nodeId: string, delta: -1 | 1) => {
    const idx = nodes.findIndex((n) => n.id === nodeId);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= nodes.length) return;
    const nextNodes = [...nodes].map((n) => ({ ...n, position: undefined }));
    const [picked] = nextNodes.splice(idx, 1);
    nextNodes.splice(target, 0, picked);
    const laid = computeFlowchartPositions(nextNodes, edges, orientation, false);
    commitGraph(laid.nodes, edges, orientation, layout);
  };

  const deleteNode = (nodeId: string) => {
    if (nodes.length <= 1) {
      setActionMsg('Keep at least one node in the flowchart.');
      return;
    }
    const nextNodes = nodes.filter((n) => n.id !== nodeId).map((n) => ({ ...n, position: undefined }));
    const nextEdges = edges.filter((e) => e.source !== nodeId && e.target !== nodeId);
    setConfirmDeleteNodeId(null);
    const laid = computeFlowchartPositions(nextNodes, nextEdges, orientation, false);
    commitGraph(laid.nodes, nextEdges, orientation, layout);
    setSelectedNodeId(nextNodes[0]?.id || null);
  };

  const updateSelectedNode = (patch: Partial<FlowchartNode>) => {
    if (!selectedNodeId) return;
    const nextNodes = nodes.map((n) => (n.id === selectedNodeId ? { ...n, ...patch } : n));
    commitGraph(nextNodes, edges, orientation, layout);
  };

  const connectSelectedTo = (targetId: string) => {
    if (!selectedNodeId || !targetId) return;
    if (selectedNodeId === targetId) {
      setActionMsg('Choose a different node to connect to.');
      return;
    }
    const exists = edges.some((e) => e.source === selectedNodeId && e.target === targetId);
    if (exists) {
      setActionMsg('Connection already exists between these two nodes.');
      return;
    }
    setActionMsg(null);
    const nextEdges: FlowchartEdge[] = [
      ...edges,
      { id: nextEdgeId(edges), source: selectedNodeId, target: targetId, label: '' },
    ];
    commitGraph(nodes, nextEdges, orientation, layout === 'linear' ? 'branching' : layout);
    setConnectTargetId('');
  };

  const removeEdge = (edgeId: string) => {
    commitGraph(
      nodes,
      edges.filter((e) => e.id !== edgeId),
      orientation,
      layout,
    );
  };

  const reverseEdge = (edgeId: string) => {
    const targetEdge = edges.find((e) => e.id === edgeId);
    if (!targetEdge) return;
    const dup = edges.some(
      (e) => e.id !== edgeId && e.source === targetEdge.target && e.target === targetEdge.source,
    );
    if (dup) {
      setActionMsg('Cannot reverse: the opposite connection already exists.');
      return;
    }
    commitGraph(
      nodes,
      edges.map((e) =>
        e.id === edgeId ? { ...e, source: e.target, target: e.source } : e,
      ),
      orientation,
      layout === 'linear' ? 'custom' : layout,
    );
  };

  const updateEdgeLabel = (edgeId: string, label: string) => {
    commitGraph(
      nodes,
      edges.map((e) => (e.id === edgeId ? { ...e, label } : e)),
      orientation,
      layout,
    );
  };

  const reconnectEdgeTarget = (edgeId: string, newTarget: string) => {
    const cur = edges.find((e) => e.id === edgeId);
    if (!cur || !newTarget || cur.source === newTarget) return;
    const dup = edges.some(
      (e) => e.id !== edgeId && e.source === cur.source && e.target === newTarget,
    );
    if (dup) {
      setActionMsg('Duplicate edge prevented.');
      return;
    }
    commitGraph(
      nodes,
      edges.map((e) => (e.id === edgeId ? { ...e, target: newTarget } : e)),
      orientation,
      layout === 'linear' ? 'custom' : layout,
    );
  };

  const nodeMap = useMemo(
    () => new Map(positioned.nodes.map((n) => [n.id, n])),
    [positioned.nodes],
  );

  return (
    <div
      className="border border-light-outline-variant rounded-md p-gutter-md bg-light-surface flex flex-col gap-gutter-sm"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-xs border-b border-light-outline-variant pb-gutter-xs">
        <div className="flex items-center gap-gutter-xs flex-wrap">
          <span className="font-title text-title-sm text-light-on-surface mr-1">{title}</span>
          <div className="inline-flex rounded border border-light-outline-variant overflow-hidden bg-light-surface-container-lowest">
            <button
              type="button"
              aria-label="Horizontal flowchart orientation"
              aria-pressed={orientation === 'horizontal'}
              onClick={() => switchOrientation('horizontal')}
              className={`px-2 py-1 font-label text-[11px] ${
                orientation === 'horizontal'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'text-light-on-surface-variant hover:bg-light-surface-container-low'
              }`}
            >
              Horizontal
            </button>
            <button
              type="button"
              aria-label="Vertical flowchart orientation"
              aria-pressed={orientation === 'vertical'}
              onClick={() => switchOrientation('vertical')}
              className={`px-2 py-1 font-label text-[11px] ${
                orientation === 'vertical'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'text-light-on-surface-variant hover:bg-light-surface-container-low'
              }`}
            >
              Vertical
            </button>
            <button
              type="button"
              aria-label="Auto flowchart orientation"
              aria-pressed={orientation === 'auto'}
              onClick={() => switchOrientation('auto')}
              className={`px-2 py-1 font-label text-[11px] ${
                orientation === 'auto'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'text-light-on-surface-variant hover:bg-light-surface-container-low'
              }`}
            >
              Auto
            </button>
          </div>

          <select
            aria-label="Flowchart structure"
            value={layout}
            onChange={(e) =>
              commitGraph(nodes, edges, orientation, e.target.value as FlowchartLayout)
            }
            className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 font-label text-[11px] text-light-on-surface"
          >
            <option value="linear">Linear</option>
            <option value="branching">Branching</option>
            <option value="multi_level">Multi-Level</option>
            <option value="custom">Custom</option>
          </select>
        </div>

        <div className="flex items-center gap-gutter-xs flex-wrap">
          <Button size="sm" variant="tertiary" disabled={localUndo.length === 0} onClick={handleLocalUndo}>
            Undo
          </Button>
          <Button size="sm" variant="tertiary" disabled={localRedo.length === 0} onClick={handleLocalRedo}>
            Redo
          </Button>
          <Button size="sm" variant="secondary" onClick={addStandaloneNode}>
            + Add Node
          </Button>
          {selectedNode && (
            <Button size="sm" variant="primary" onClick={() => addChildNode(selectedNode.id)}>
              + Add Child
            </Button>
          )}
          <Button size="sm" variant="tertiary" onClick={resetAutoLayout}>
            Reset Layout
          </Button>
        </div>
      </div>

      {actionMsg && (
        <div className="text-body-sm text-warning bg-warning-container px-gutter-sm py-gutter-xs rounded">
          {actionMsg}
        </div>
      )}
      {(validation.errors.length > 0 || validation.warnings.length > 0) && (
        <div className="text-body-sm text-light-on-surface-variant bg-light-surface-container-low border border-light-outline-variant px-gutter-sm py-gutter-xs rounded">
          {[...validation.errors, ...validation.warnings].join(' · ')}
        </div>
      )}

      {/* Interactive Flowchart Canvas */}
      <div className="relative overflow-auto rounded border border-light-outline-variant bg-light-surface-container-lowest p-2">
        <div
          style={{ width: positioned.width, height: positioned.height }}
          className="relative select-none mx-auto"
          onPointerMove={(e) => {
            const dr = dragRef.current;
            if (!dr) return;
            const dx = e.clientX - dr.startX;
            const dy = e.clientY - dr.startY;
            if (!dr.moved && Math.hypot(dx, dy) < 5) return;
            dr.moved = true;
            const nx = Math.max(12, Math.round(dr.origX + dx));
            const ny = Math.max(12, Math.round(dr.origY + dy));
            const updated = positioned.nodes.map((n) =>
              n.id === dr.id ? { ...n, position: { x: nx, y: ny } } : n,
            );
            onChangeSpec({
              ...spec,
              orientation,
              direction: orientation === 'vertical' ? 'TD' : 'LR',
              layout: 'custom',
              nodes: updated,
              edges,
              mermaid_code: compileMermaidFromGraph(updated, edges, orientation),
            });
          }}
          onPointerUp={() => {
            dragRef.current = null;
          }}
        >
          <svg
            width={positioned.width}
            height={positioned.height}
            className="absolute inset-0 pointer-events-none"
            aria-hidden="true"
          >
            <defs>
              <marker
                id="fc-arrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill={connectorColor} />
              </marker>
            </defs>
            {/* Swimlane background bands */}
            {positioned.lanes?.map((ln, lIdx) => (
              <g key={ln.name}>
                <rect
                  x="8"
                  y={ln.y}
                  width={positioned.width - 16}
                  height={ln.height}
                  rx="6"
                  fill={lIdx % 2 === 0 ? '#F8F7FC' : '#FFFFFF'}
                  stroke="#E3E0F4"
                />
                <text x="20" y={ln.y + ln.height / 2 + 4} fontSize="11" fontWeight="700" fill="#3525CD">
                  {ln.name}
                </text>
              </g>
            ))}
            {/* Sequence diagram vertical lifelines */}
            {positioned.lifelines?.map((lf) => (
              <line
                key={lf.id}
                x1={lf.cx}
                y1={24 + NODE_H}
                x2={lf.cx}
                y2={positioned.height - 16}
                stroke="#C7C4D8"
                strokeDasharray="5 4"
                strokeWidth="1.5"
              />
            ))}
            {edges.map((edge, eIdx) => {
              const sNode = nodeMap.get(edge.source);
              const tNode = nodeMap.get(edge.target);
              if (!sNode || !tNode) return null;
              const s = sNode.position;
              const t = tNode.position;
              const sw = sNode.computedWidth || NODE_W;
              const sh = sNode.computedHeight || NODE_H;
              const tw = tNode.computedWidth || NODE_W;
              const th = tNode.computedHeight || NODE_H;
              let x1 = resolvedOrient === 'vertical' ? s.x + sw / 2 : s.x + sw;
              let y1 = resolvedOrient === 'vertical' ? s.y + sh : s.y + sh / 2;
              let x2 = resolvedOrient === 'vertical' ? t.x + tw / 2 : t.x;
              let y2 = resolvedOrient === 'vertical' ? t.y : t.y + th / 2;
              if (positioned.lifelines) {
                x1 = s.x + sw / 2;
                x2 = t.x + tw / 2;
                y1 = 112 + eIdx * 52;
                y2 = y1;
              }
              const mx = (x1 + x2) / 2;
              const my = (y1 + y2) / 2;
              return (
                <g key={edge.id}>
                  <path
                    d={`M ${x1} ${y1} L ${x2} ${y2}`}
                    stroke={connectorColor}
                    strokeWidth="1.75"
                    fill="none"
                    markerEnd="url(#fc-arrow)"
                  />
                  {edge.label && (
                    <g>
                      <rect
                        x={mx - 26}
                        y={my - 11}
                        width="52"
                        height="18"
                        rx="4"
                        fill="#FFFFFF"
                        stroke="#C7C4D8"
                      />
                      <text
                        x={mx}
                        y={my + 2}
                        textAnchor="middle"
                        fontSize="10"
                        fill={connectorColor}
                        fontWeight="600"
                      >
                        {edge.label.slice(0, 12)}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </svg>

          {positioned.nodes.map((node) => {
            const isSel = selectedNodeId === node.id;
            const bg = node.color || '#FFFFFF';
            const useSvgPoly =
              node.shape === 'diamond' ||
              node.shape === 'input_output' ||
              node.shape === 'database' ||
              node.shape === 'document' ||
              node.node_type === 'input_output' ||
              node.node_type === 'database' ||
              node.node_type === 'document';
            const shapeClass =
              node.shape === 'rectangle'
                ? 'rounded-none'
                : node.shape === 'terminator'
                  ? 'rounded-full'
                  : node.shape === 'circle'
                    ? 'rounded-full'
                    : 'rounded-md';
            const alignClass =
              node.text_align === 'left'
                ? 'text-left justify-start'
                : node.text_align === 'right'
                  ? 'text-right justify-end'
                  : 'text-center justify-center';

            return (
              <div
                key={node.id}
                role="button"
                tabIndex={0}
                aria-label={`Flowchart node ${node.label}`}
                aria-pressed={isSel}
                onPointerDown={(e) => {
                  setSelectedNodeId(node.id);
                  dragRef.current = {
                    id: node.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: node.position.x,
                    origY: node.position.y,
                    moved: false,
                  };
                }}
                onClick={() => setSelectedNodeId(node.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedNodeId(node.id);
                  }
                }}
                style={{
                  left: node.position.x,
                  top: node.position.y,
                  width: node.computedWidth || node.width_px || NODE_W,
                  height: node.computedHeight || node.height_px || NODE_H,
                  backgroundColor: useSvgPoly ? 'transparent' : bg,
                }}
                className={`absolute flex items-center px-3 cursor-pointer transition-shadow ${
                  useSvgPoly ? '' : `${shapeClass} border`
                } ${
                  isSel
                    ? useSvgPoly
                      ? 'ring-2 ring-light-primary rounded'
                      : 'border-2 border-light-primary shadow-sm'
                    : useSvgPoly
                      ? ''
                      : 'border-light-outline-variant hover:border-light-primary'
                } ${alignClass}`}
              >
                {node.shape === 'diamond' && (
                  <svg
                    viewBox="0 0 164 64"
                    className="absolute inset-0 w-full h-full pointer-events-none"
                    aria-hidden="true"
                  >
                    <polygon
                      points="82,2 162,32 82,62 2,32"
                      fill={bg}
                      stroke={isSel ? '#3525CD' : '#C7C4D8'}
                      strokeWidth={isSel ? '2.2' : '1.2'}
                    />
                  </svg>
                )}
                {node.shape !== 'diamond' && (node.shape === 'input_output' || node.node_type === 'input_output') && (
                  <svg
                    viewBox="0 0 164 64"
                    className="absolute inset-0 w-full h-full pointer-events-none"
                    aria-hidden="true"
                  >
                    <polygon
                      points="18,2 162,2 146,62 2,62"
                      fill={bg}
                      stroke={node.border_color || (isSel ? '#3525CD' : '#C7C4D8')}
                      strokeWidth={isSel ? '2.2' : '1.2'}
                    />
                  </svg>
                )}
                {node.shape !== 'diamond' && (node.shape === 'database' || node.node_type === 'database') && (
                  <svg
                    viewBox="0 0 164 64"
                    className="absolute inset-0 w-full h-full pointer-events-none"
                    aria-hidden="true"
                  >
                    <path
                      d="M4,12 C4,4 160,4 160,12 L160,52 C160,60 4,60 4,52 Z"
                      fill={bg}
                      stroke={node.border_color || (isSel ? '#3525CD' : '#C7C4D8')}
                      strokeWidth={isSel ? '2.2' : '1.2'}
                    />
                    <ellipse
                      cx="82"
                      cy="12"
                      rx="78"
                      ry="7"
                      fill={bg}
                      stroke={node.border_color || (isSel ? '#3525CD' : '#C7C4D8')}
                      strokeWidth="1.2"
                    />
                  </svg>
                )}
                {node.shape !== 'diamond' && (node.shape === 'document' || node.node_type === 'document') && (
                  <svg
                    viewBox="0 0 164 64"
                    className="absolute inset-0 w-full h-full pointer-events-none"
                    aria-hidden="true"
                  >
                    <path
                      d="M2,2 L162,2 L162,52 Q122,64 82,54 Q42,44 2,56 Z"
                      fill={bg}
                      stroke={node.border_color || (isSel ? '#3525CD' : '#C7C4D8')}
                      strokeWidth={isSel ? '2.2' : '1.2'}
                    />
                  </svg>
                )}
                <div className="relative z-10 flex flex-col w-full">
                  <span
                    style={{ color: node.text_color || undefined }}
                    className="font-label text-[12px] leading-tight text-light-on-surface line-clamp-2 w-full"
                  >
                    {node.label}
                  </span>
                  {node.description && (
                    <span className="font-body text-[9.5px] leading-tight text-light-on-surface-variant truncate w-full">
                      {node.description}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Contextual Quick Node Bar + Detailed Editor */}
      {selectedNode && (
        <div className="border-t border-light-outline-variant pt-gutter-sm flex flex-col gap-gutter-sm">
          <div className="flex flex-wrap items-center justify-between gap-gutter-xs bg-light-surface-container-low rounded px-gutter-sm py-gutter-xs">
            <span className="font-label text-label-md text-light-primary">
              Node: {selectedNode.label} ({selectedNode.shape})
            </span>
            <div className="flex flex-wrap items-center gap-gutter-xs">
              <Button size="sm" variant="secondary" onClick={() => addChildNode(selectedNode.id)}>
                + Child Node
              </Button>
              <Button size="sm" variant="secondary" onClick={() => addSiblingNode(selectedNode.id)}>
                + Sibling
              </Button>
              <Button size="sm" variant="tertiary" onClick={() => duplicateNode(selectedNode.id)}>
                Duplicate Node
              </Button>
              <Button
                size="sm"
                variant="tertiary"
                onClick={() => moveNodeOrder(selectedNode.id, -1)}
              >
                Move Up
              </Button>
              <Button
                size="sm"
                variant="tertiary"
                onClick={() => moveNodeOrder(selectedNode.id, 1)}
              >
                Move Down
              </Button>
              {confirmDeleteNodeId === selectedNode.id ? (
                <Button size="sm" variant="danger" onClick={() => deleteNode(selectedNode.id)}>
                  Confirm Delete
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="danger"
                  disabled={nodes.length <= 1}
                  onClick={() => {
                    const hasEdges = edges.some(
                      (e) => e.source === selectedNode.id || e.target === selectedNode.id,
                    );
                    if (hasEdges) setConfirmDeleteNodeId(selectedNode.id);
                    else deleteNode(selectedNode.id);
                  }}
                >
                  Delete Node
                </Button>
              )}
            </div>
          </div>

          {editing && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md bg-light-surface-container-lowest border border-light-outline-variant rounded p-gutter-sm">
              {/* Node Properties */}
              <div className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-light-on-surface">
                  Selected Node Properties
                </span>
                <label className="flex flex-col gap-1 font-body text-body-sm">
                  Node Label
                  <input
                    aria-label="Selected node label"
                    value={selectedNode.label}
                    onChange={(e) => updateSelectedNode({ label: e.target.value })}
                    className="rounded border border-light-outline-variant px-2 py-1 text-body-sm bg-light-surface"
                  />
                </label>

                <div className="grid grid-cols-2 gap-gutter-xs">
                  <label className="flex flex-col gap-1 font-body text-body-sm">
                    Node Type
                    <select
                      aria-label="Selected node type"
                      value={selectedNode.node_type || 'process'}
                      onChange={(e) => {
                        const nt = e.target.value as FlowchartNodeType;
                        const shapeMap: Record<FlowchartNodeType, FlowchartNodeShape> = {
                          start_end: 'terminator',
                          process: 'rounded',
                          decision: 'diamond',
                          input_output: 'rectangle',
                          document: 'rectangle',
                          database: 'rectangle',
                          note: 'rounded',
                        };
                        updateSelectedNode({ node_type: nt, shape: shapeMap[nt] });
                      }}
                      className="rounded border border-light-outline-variant px-2 py-1 text-body-sm bg-light-surface"
                    >
                      <option value="start_end">Start / End</option>
                      <option value="process">Process</option>
                      <option value="decision">Decision</option>
                      <option value="input_output">Input / Output</option>
                      <option value="document">Document</option>
                      <option value="database">Database</option>
                    </select>
                  </label>

                  <label className="flex flex-col gap-1 font-body text-body-sm">
                    Shape
                    <select
                      aria-label="Selected node shape"
                      value={selectedNode.shape || 'rounded'}
                      onChange={(e) =>
                        updateSelectedNode({ shape: e.target.value as FlowchartNodeShape })
                      }
                      className="rounded border border-light-outline-variant px-2 py-1 text-body-sm bg-light-surface"
                    >
                      <option value="rounded">Rounded Rectangle</option>
                      <option value="rectangle">Rectangle</option>
                      <option value="diamond">Diamond (Decision)</option>
                      <option value="circle">Circle</option>
                      <option value="terminator">Terminator (Start/End)</option>
                      <option value="input_output">Input/Output Parallelogram</option>
                      <option value="document">Document</option>
                      <option value="database">Database Cylinder</option>
                    </select>
                  </label>

                  <label className="flex flex-col gap-1 font-body text-body-sm col-span-2">
                    Text Alignment
                    <select
                      aria-label="Node text alignment"
                      value={selectedNode.text_align || 'center'}
                      onChange={(e) =>
                        updateSelectedNode({
                          text_align: e.target.value as 'left' | 'center' | 'right',
                        })
                      }
                      className="rounded border border-light-outline-variant px-2 py-1 text-body-sm bg-light-surface"
                    >
                      <option value="left">Left</option>
                      <option value="center">Center</option>
                      <option value="right">Right</option>
                    </select>
                  </label>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    Node Colour
                  </span>
                  <div className="flex items-center gap-1.5">
                    {NODE_COLORS.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        aria-label={`Set node color ${c.label}`}
                        onClick={() => updateSelectedNode({ color: c.hex })}
                        style={{ backgroundColor: c.hex }}
                        className={`w-[18px] h-[18px] rounded-full border border-light-outline-variant ${
                          (selectedNode.color || '#FFFFFF') === c.hex
                            ? 'ring-2 ring-light-primary'
                            : ''
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-gutter-xs pt-1">
                  <select
                    aria-label="Connect to existing node"
                    value={connectTargetId}
                    onChange={(e) => setConnectTargetId(e.target.value)}
                    className="flex-1 rounded border border-light-outline-variant px-2 py-1 text-body-sm bg-light-surface"
                  >
                    <option value="">Connect to node...</option>
                    {nodes
                      .filter((n) => n.id !== selectedNode.id)
                      .map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.label} ({n.id})
                        </option>
                      ))}
                  </select>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!connectTargetId}
                    onClick={() => connectSelectedTo(connectTargetId)}
                  >
                    Connect
                  </Button>
                </div>
              </div>

              {/* Connections Manager */}
              <div className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-light-on-surface">
                  Connections ({edges.length})
                </span>
                <div className="flex flex-col gap-1.5 max-h-[210px] overflow-y-auto">
                  {edges.length === 0 ? (
                    <span className="font-body text-body-sm text-light-on-surface-variant">
                      No connections yet. Select a node and click + Child Node or Connect.
                    </span>
                  ) : (
                    edges.map((edge) => {
                      const srcLbl = nodes.find((n) => n.id === edge.source)?.label || edge.source;
                      return (
                        <div
                          key={edge.id}
                          className="rounded border border-light-outline-variant bg-light-surface p-1.5 flex flex-col gap-1"
                        >
                          <div className="flex items-center justify-between gap-1 text-[11px] font-label">
                            <span className="truncate">
                              {srcLbl} →{' '}
                              {nodes.find((n) => n.id === edge.target)?.label || edge.target}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                aria-label="Reverse connection direction"
                                onClick={() => reverseEdge(edge.id)}
                                className="px-1.5 py-0.5 rounded border border-light-outline-variant hover:bg-light-surface-container-low"
                              >
                                Flip
                              </button>
                              <button
                                type="button"
                                aria-label="Remove connection"
                                onClick={() => removeEdge(edge.id)}
                                className="px-1.5 py-0.5 rounded text-error hover:bg-error-container"
                              >
                                ×
                              </button>
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-1">
                            <input
                              aria-label={`Edge label ${edge.id}`}
                              placeholder="Label (e.g. Yes / No)"
                              value={edge.label || ''}
                              onChange={(e) => updateEdgeLabel(edge.id, e.target.value)}
                              className="rounded border border-light-outline-variant px-1.5 py-0.5 text-[11px] bg-light-surface-container-lowest"
                            />
                            <select
                              aria-label={`Reconnect target for ${edge.id}`}
                              value={edge.target}
                              onChange={(e) => reconnectEdgeTarget(edge.id, e.target.value)}
                              className="rounded border border-light-outline-variant px-1 py-0.5 text-[11px] bg-light-surface-container-lowest"
                            >
                              {nodes
                                .filter((n) => n.id !== edge.source)
                                .map((n) => (
                                  <option key={n.id} value={n.id}>
                                    → {n.label}
                                  </option>
                                ))}
                            </select>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
