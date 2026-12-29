import { useEffect, useState } from 'react';
import { ChevronLeft, GitBranch, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import { Badge, Button, StatusBanner } from '../common/StitchPrimitives';
import {
  compileMermaidFromGraph,
  computeFlowchartPositions,
  NODE_H,
  NODE_W,
} from './flowchartLayout';
import {
  convertPatternPreservingData,
  createStarterPatternGraph,
  FLOWCHART_CATALOG,
  FLOWCHART_CATEGORIES,
  type DiagramPatternKey,
  type FlowchartCategoryKey,
} from '../../features/editor/flowchartCatalog';
import type { ExtractedFlowOpportunity } from '../../features/editor/visualDataExtractor';
import type {
  DocumentBlock,
  FlowchartEdge,
  FlowchartLayout,
  FlowchartNode,
  FlowchartNodeShape,
  FlowchartNodeType,
  FlowchartOrientation,
} from '../../types/docupolish';

interface FlowchartSidebarPanelProps {
  blocks: DocumentBlock[];
  extractedFlows: ExtractedFlowOpportunity[];
  selectedFlowchartBlock: DocumentBlock | null;
  insertionAnchorId: string | null;
  onInsertFlowchart: (block: DocumentBlock, afterBlockId: string | null) => void;
  onUpdateFlowchartBlock: (blockId: string, patch: Partial<DocumentBlock>) => void;
  onDuplicateBlock: (block: DocumentBlock) => void;
  onDeleteBlock: (blockId: string) => void;
  onCancel: () => void;
}

const NODE_TYPE_PALETTE: Array<{
  type: FlowchartNodeType;
  label: string;
  shape: FlowchartNodeShape;
  defaultColor: string;
}> = [
  { type: 'start_end', label: 'Start / End', shape: 'terminator', defaultColor: '#F5F2FF' },
  { type: 'process', label: 'Process', shape: 'rounded', defaultColor: '#FFFFFF' },
  { type: 'decision', label: 'Decision', shape: 'diamond', defaultColor: '#FEF3C7' },
  { type: 'input_output', label: 'Input / Output', shape: 'input_output', defaultColor: '#E0F2FE' },
  { type: 'document', label: 'Document', shape: 'document', defaultColor: '#DCFCE7' },
  { type: 'database', label: 'Database', shape: 'database', defaultColor: '#EAE6F4' },
];

const CONNECTOR_COLORS = ['#3525CD', '#58579B', '#166534', '#D55E00', '#302F39'];
const BG_SWATCHES = ['#FFFFFF', '#F5F2FF', '#E0F2FE', '#DCFCE7', '#FEF3C7', '#FEE2E2'];
const BORDER_SWATCHES = ['#C7C4D8', '#3525CD', '#0072B2', '#166534', '#D55E00'];
const TEXT_SWATCHES = ['#1B1B24', '#3525CD', '#166534', '#991B1B'];

function DiagramPatternThumbnail({ pattern }: { pattern: DiagramPatternKey }) {
  return (
    <svg viewBox="0 0 72 36" className="w-full h-[30px]" aria-hidden="true">
      {pattern === 'swimlane_flowchart' || pattern === 'cross_functional' ? (
        <>
          <rect x="4" y="4" width="64" height="12" rx="2" fill="#F5F2FF" stroke="#C7C4D8" />
          <rect x="4" y="20" width="64" height="12" rx="2" fill="#FFFFFF" stroke="#C7C4D8" />
          <rect x="18" y="7" width="14" height="6" rx="1" fill="#3525CD" />
          <rect x="42" y="23" width="16" height="6" rx="1" fill="#0072B2" />
          <line x1="32" y1="10" x2="42" y2="26" stroke="#3525CD" strokeWidth="1.2" />
        </>
      ) : pattern === 'sequence_diagram' ? (
        <>
          <rect x="6" y="4" width="14" height="7" rx="1" fill="#3525CD" />
          <rect x="29" y="4" width="14" height="7" rx="1" fill="#0072B2" />
          <rect x="52" y="4" width="14" height="7" rx="1" fill="#009E73" />
          <line x1="13" y1="11" x2="13" y2="33" stroke="#C7C4D8" strokeDasharray="2 2" />
          <line x1="36" y1="11" x2="36" y2="33" stroke="#C7C4D8" strokeDasharray="2 2" />
          <line x1="59" y1="11" x2="59" y2="33" stroke="#C7C4D8" strokeDasharray="2 2" />
          <line x1="13" y1="18" x2="36" y2="18" stroke="#3525CD" strokeWidth="1.4" />
          <line x1="36" y1="26" x2="59" y2="26" stroke="#0072B2" strokeWidth="1.4" />
        </>
      ) : pattern === 'decision_flowchart' ? (
        <>
          <rect x="26" y="3" width="20" height="8" rx="3" fill="#F5F2FF" stroke="#3525CD" />
          <polygon points="36,14 48,21 36,28 24,21" fill="#FEF3C7" stroke="#D55E00" />
          <rect x="6" y="25" width="14" height="8" rx="2" fill="#DCFCE7" stroke="#166534" />
          <rect x="52" y="25" width="14" height="8" rx="2" fill="#FEE2E2" stroke="#D55E00" />
        </>
      ) : pattern === 'multi_level_branching' || pattern === 'branching_flowchart' || pattern === 'hierarchy_tree' ? (
        <>
          <rect x="27" y="3" width="18" height="7" rx="2" fill="#3525CD" />
          <line x1="36" y1="10" x2="18" y2="17" stroke="#58579B" />
          <line x1="36" y1="10" x2="54" y2="17" stroke="#58579B" />
          <rect x="10" y="17" width="16" height="6" rx="2" fill="#B6B4FF" />
          <rect x="46" y="17" width="16" height="6" rx="2" fill="#B6B4FF" />
          <rect x="4" y="27" width="12" height="6" rx="1" fill="#EAE6F4" />
          <rect x="20" y="27" width="12" height="6" rx="1" fill="#EAE6F4" />
          <rect x="48" y="27" width="12" height="6" rx="1" fill="#EAE6F4" />
        </>
      ) : pattern === 'vertical_process' ? (
        <>
          <rect x="24" y="3" width="24" height="7" rx="3" fill="#F5F2FF" stroke="#3525CD" />
          <rect x="24" y="14" width="24" height="7" rx="2" fill="#FFFFFF" stroke="#58579B" />
          <rect x="24" y="25" width="24" height="7" rx="3" fill="#DCFCE7" stroke="#166534" />
        </>
      ) : (
        <>
          <rect x="5" y="12" width="16" height="12" rx="3" fill="#F5F2FF" stroke="#3525CD" />
          <line x1="21" y1="18" x2="27" y2="18" stroke="#3525CD" strokeWidth="1.4" />
          <rect x="27" y="12" width="18" height="12" rx="2" fill="#FFFFFF" stroke="#58579B" />
          <line x1="45" y1="18" x2="51" y2="18" stroke="#3525CD" strokeWidth="1.4" />
          <rect x="51" y="12" width="16" height="12" rx="3" fill="#DCFCE7" stroke="#166534" />
        </>
      )}
    </svg>
  );
}

export function FlowchartSidebarPanel({
  blocks,
  extractedFlows,
  selectedFlowchartBlock,
  insertionAnchorId,
  onInsertFlowchart,
  onUpdateFlowchartBlock,
  onDuplicateBlock,
  onDeleteBlock,
  onCancel,
}: FlowchartSidebarPanelProps) {
  const isEditing = Boolean(
    selectedFlowchartBlock &&
      (selectedFlowchartBlock.type === 'flowchart' || selectedFlowchartBlock.type === 'diagram'),
  );

  const [step, setStep] = useState<'catalog' | 'configure'>(isEditing ? 'configure' : 'catalog');
  const [categoryFilter, setCategoryFilter] = useState<FlowchartCategoryKey>('all');
  const [patternSearch, setPatternSearch] = useState('');

  const [patternKey, setPatternKey] = useState<DiagramPatternKey>('linear_process');
  const [title, setTitle] = useState('Process Workflow');
  const [diagramKind, setDiagramKind] = useState<'flowchart' | 'hierarchy' | 'concept_map' | 'relationship'>('flowchart');
  const [orientation, setOrientation] = useState<FlowchartOrientation>('horizontal');
  const [layout, setLayout] = useState<FlowchartLayout>('linear');
  const [connectorColor, setConnectorColor] = useState('#3525CD');
  const [align, setAlign] = useState<'left' | 'center' | 'right'>('center');
  const [caption, setCaption] = useState('Diagram — Process Workflow');
  const [nodes, setNodes] = useState<FlowchartNode[]>(() => createStarterPatternGraph('linear_process').nodes);
  const [edges, setEdges] = useState<FlowchartEdge[]>(() => createStarterPatternGraph('linear_process').edges);
  const [activeNodeId, setActiveNodeId] = useState<string>('N1');
  const [connectToId, setConnectToId] = useState<string>('N2');
  const [edgeLabelInput, setEdgeLabelInput] = useState<string>('');
  const [targetAnchor, setTargetAnchor] = useState<string>(insertionAnchorId || '__end__');
  const [conversionNotice, setConversionNotice] = useState<string | null>(null);
  const [localHistory, setLocalHistory] = useState<Array<{ nodes: FlowchartNode[]; edges: FlowchartEdge[] }>>([]);
  const [localRedo, setLocalRedo] = useState<Array<{ nodes: FlowchartNode[]; edges: FlowchartEdge[] }>>([]);

  useEffect(() => {
    setTargetAnchor(insertionAnchorId || '__end__');
  }, [insertionAnchorId]);

  useEffect(() => {
    if (
      selectedFlowchartBlock &&
      (selectedFlowchartBlock.type === 'flowchart' || selectedFlowchartBlock.type === 'diagram')
    ) {
      const s = (selectedFlowchartBlock.visual_spec || {}) as Record<string, unknown>;
      setStep('configure');
      setPatternKey((s.diagram_pattern as DiagramPatternKey) || 'linear_process');
      setTitle(String(s.title || selectedFlowchartBlock.text || 'Process Flowchart'));
      setOrientation(
        s.orientation === 'auto'
          ? 'auto'
          : s.orientation === 'vertical' || s.direction === 'TD'
            ? 'vertical'
            : 'horizontal',
      );
      setLayout(
        s.layout === 'branching' || s.layout === 'multi_level' || s.layout === 'custom'
          ? s.layout
          : 'linear',
      );
      setConnectorColor(String(s.connector_color || '#3525CD'));
      setAlign((s.align as 'left' | 'center' | 'right') || 'center');
      setCaption(selectedFlowchartBlock.caption || '');
      const rawNodes = Array.isArray(s.nodes) ? (s.nodes as FlowchartNode[]) : [];
      const rawEdges = Array.isArray(s.edges) ? (s.edges as FlowchartEdge[]) : [];
      if (rawNodes.length > 0) {
        setNodes(rawNodes);
        setEdges(rawEdges);
        setActiveNodeId(rawNodes[0].id);
      }
    } else if (!selectedFlowchartBlock) {
      setStep('catalog');
    }
  }, [selectedFlowchartBlock]);

  const activeNode = nodes.find((n) => n.id === activeNodeId) || nodes[0] || null;
  const currentMeta = FLOWCHART_CATALOG.find((p) => p.key === patternKey) || FLOWCHART_CATALOG[0];

  const pushGraph = (
    nextNodes: FlowchartNode[],
    nextEdges: FlowchartEdge[],
    nextOrientation: FlowchartOrientation = orientation,
    nextLayout: FlowchartLayout = layout,
    nextConnColor: string = connectorColor,
    nextPattern: DiagramPatternKey = patternKey,
  ) => {
    setLocalHistory((h) => [...h.slice(-14), { nodes, edges }]);
    setLocalRedo([]);
    setNodes(nextNodes);
    setEdges(nextEdges);
    if (isEditing && selectedFlowchartBlock) {
      const meta = FLOWCHART_CATALOG.find((p) => p.key === nextPattern) || currentMeta;
      const mermaid = compileMermaidFromGraph(nextNodes, nextEdges, nextOrientation, nextPattern);
      onUpdateFlowchartBlock(selectedFlowchartBlock.id, {
        text: title,
        caption,
        visual_id: null,
        visual_spec: {
          ...(selectedFlowchartBlock.visual_spec || {}),
          diagram_kind: meta.diagramKind,
          diagram_pattern: nextPattern,
          title,
          orientation: nextOrientation,
          direction: nextOrientation === 'vertical' ? 'TD' : 'LR',
          layout: nextLayout,
          connector_color: nextConnColor,
          align,
          nodes: nextNodes,
          edges: nextEdges,
          mermaid_code: mermaid,
        },
      });
    }
  };

  const selectPatternForCreate = (key: DiagramPatternKey) => {
    const meta = FLOWCHART_CATALOG.find((p) => p.key === key) || FLOWCHART_CATALOG[0];
    const starter = createStarterPatternGraph(key);
    setPatternKey(key);
    setDiagramKind(meta.diagramKind);
    setOrientation(meta.defaultOrientation);
    setLayout(meta.defaultLayout);
    setTitle(starter.title);
    setCaption(`Diagram — ${starter.title}`);
    setNodes(starter.nodes);
    setEdges(starter.edges);
    setActiveNodeId(starter.nodes[0]?.id || 'N1');
    setConnectToId(starter.nodes[1]?.id || '');
    setConversionNotice(null);
    setStep('configure');
  };

  const handleLosslessPatternSwitch = (targetKey: DiagramPatternKey) => {
    const meta = FLOWCHART_CATALOG.find((p) => p.key === targetKey) || FLOWCHART_CATALOG[0];
    const converted = convertPatternPreservingData(nodes, edges, targetKey);
    setPatternKey(targetKey);
    setDiagramKind(meta.diagramKind);
    setOrientation(meta.defaultOrientation);
    setLayout(meta.defaultLayout);
    setConversionNotice(converted.notice || `Switched to ${meta.name} while preserving all nodes & links.`);
    pushGraph(converted.nodes, converted.edges, meta.defaultOrientation, meta.defaultLayout, connectorColor, targetKey);
  };

  const makeNodeId = (list: FlowchartNode[]) => {
    const used = new Set(list.map((n) => n.id));
    let i = list.length + 1;
    while (used.has(`N${i}`)) i += 1;
    return `N${i}`;
  };

  const addStepNode = (nodeType: FlowchartNodeType = 'process') => {
    const meta = NODE_TYPE_PALETTE.find((m) => m.type === nodeType) || NODE_TYPE_PALETTE[1];
    const nid = makeNodeId(nodes);
    const newNode: FlowchartNode = {
      id: nid,
      label: `${meta.label} ${nodes.length + 1}`,
      node_type: meta.type,
      shape: meta.shape,
      color: meta.defaultColor,
      lane: activeNode?.lane || '',
      text_align: 'center',
    };
    const nextNodes = [...nodes, newNode];
    const nextEdges =
      activeNode && nodes.length > 0
        ? [...edges, { id: `E-${crypto.randomUUID().slice(0, 6)}`, source: activeNode.id, target: nid, label: '' }]
        : edges;
    setActiveNodeId(nid);
    pushGraph(nextNodes, nextEdges);
  };

  const addChildBranch = () => {
    if (!activeNode) return;
    const nid = makeNodeId(nodes);
    const child: FlowchartNode = {
      id: nid,
      label: `Branch ${nodes.length + 1}`,
      node_type: 'process',
      shape: 'rounded',
      color: '#FFFFFF',
      lane: activeNode.lane || '',
      text_align: 'center',
    };
    const nextNodes = [...nodes, child];
    const outgoing = edges.filter((e) => e.source === activeNode.id).length;
    const edgeLabel = activeNode.node_type === 'decision' ? (outgoing === 0 ? 'Yes' : 'No') : '';
    const nextEdges = [
      ...edges,
      { id: `E-${crypto.randomUUID().slice(0, 6)}`, source: activeNode.id, target: nid, label: edgeLabel },
    ];
    const nextLayout: FlowchartLayout =
      outgoing >= 1 ? (layout === 'multi_level' ? 'multi_level' : 'branching') : layout;
    setLayout(nextLayout);
    pushGraph(nextNodes, nextEdges, orientation, nextLayout);
  };

  const addSibling = () => {
    if (!activeNode) return;
    const incoming = edges.find((e) => e.target === activeNode.id);
    const nid = makeNodeId(nodes);
    const sib: FlowchartNode = {
      id: nid,
      label: `Sibling ${nodes.length + 1}`,
      node_type: activeNode.node_type || 'process',
      shape: activeNode.shape || 'rounded',
      color: activeNode.color || '#FFFFFF',
      lane: activeNode.lane || '',
      text_align: 'center',
    };
    const nextNodes = [...nodes, sib];
    const nextEdges = incoming
      ? [...edges, { id: `E-${crypto.randomUUID().slice(0, 6)}`, source: incoming.source, target: nid, label: '' }]
      : edges;
    const nextLayout: FlowchartLayout = incoming ? 'branching' : layout;
    setLayout(nextLayout);
    setActiveNodeId(nid);
    pushGraph(nextNodes, nextEdges, orientation, nextLayout);
  };

  const moveNodeOrder = (delta: -1 | 1) => {
    if (!activeNode) return;
    const idx = nodes.findIndex((n) => n.id === activeNode.id);
    const swapIdx = idx + delta;
    if (idx < 0 || swapIdx < 0 || swapIdx >= nodes.length) return;
    const nextNodes = [...nodes];
    const [moved] = nextNodes.splice(idx, 1);
    nextNodes.splice(swapIdx, 0, moved);
    pushGraph(nextNodes.map((n) => ({ ...n, position: undefined })), edges);
  };

  const duplicateSelectedNode = () => {
    if (!activeNode) return;
    const nid = makeNodeId(nodes);
    const copy: FlowchartNode = { ...activeNode, id: nid, label: `${activeNode.label} (Copy)`, position: undefined };
    setActiveNodeId(nid);
    pushGraph([...nodes, copy], edges);
  };

  const deleteSelectedNode = () => {
    if (!activeNode || nodes.length <= 1) return;
    const nextNodes = nodes.filter((n) => n.id !== activeNode.id);
    const nextEdges = edges.filter((e) => e.source !== activeNode.id && e.target !== activeNode.id);
    setActiveNodeId(nextNodes[0]?.id || '');
    pushGraph(nextNodes, nextEdges);
  };

  const connectNodes = () => {
    if (!activeNode || !connectToId || activeNode.id === connectToId) return;
    if (edges.some((e) => e.source === activeNode.id && e.target === connectToId)) return;
    const nextEdges = [
      ...edges,
      {
        id: `E-${crypto.randomUUID().slice(0, 6)}`,
        source: activeNode.id,
        target: connectToId,
        label: edgeLabelInput.trim(),
      },
    ];
    setEdgeLabelInput('');
    pushGraph(nodes, nextEdges, orientation, layout === 'linear' ? 'custom' : layout);
  };

  const handleSaveOrInsert = () => {
    const mermaid = compileMermaidFromGraph(nodes, edges, orientation, patternKey);
    const specPayload: Record<string, unknown> = {
      id: selectedFlowchartBlock?.visual_spec?.id || crypto.randomUUID(),
      diagram_kind: diagramKind,
      diagram_pattern: patternKey,
      title: title.trim() || 'Process Flowchart',
      direction: orientation === 'vertical' ? 'TD' : 'LR',
      orientation,
      layout,
      connector_color: connectorColor,
      align,
      nodes,
      edges,
      mermaid_code: mermaid,
    };

    if (isEditing && selectedFlowchartBlock) {
      onUpdateFlowchartBlock(selectedFlowchartBlock.id, {
        text: String(specPayload.title),
        caption: caption.trim() || `Diagram — ${String(specPayload.title)}`,
        alt_text: String(specPayload.title),
        visual_id: null,
        visual_spec: specPayload,
      });
      return;
    }

    const newBlock: DocumentBlock = {
      id: crypto.randomUUID(),
      type: 'flowchart',
      text: String(specPayload.title),
      caption: caption.trim() || `Diagram — ${String(specPayload.title)}`,
      alt_text: String(specPayload.title),
      origin: 'user',
      visual_spec: specPayload,
    };
    onInsertFlowchart(newBlock, targetAnchor === '__end__' ? null : targetAnchor);
  };

  const filteredCatalog = FLOWCHART_CATALOG.filter((p) => {
    if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
    const q = patternSearch.trim().toLowerCase();
    if (q && !`${p.name} ${p.description} ${p.structureBadge}`.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });

  return (
    <div className="flex flex-col gap-gutter-md" aria-label="Flowchart builder panel">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <GitBranch className="w-4 h-4 text-light-primary" aria-hidden="true" />
          <span className="font-title text-title-sm text-light-on-surface">
            {isEditing
              ? 'Edit Flowchart'
              : step === 'catalog'
                ? 'Choose Diagram Pattern (16)'
                : currentMeta.name}
          </span>
        </div>
        <Badge variant="numeric">{nodes.length} nodes</Badge>
      </div>

      {/* STEP 1: 16 FLOWCHART & DIAGRAM PATTERNS SELECTOR */}
      {step === 'catalog' && !isEditing ? (
        <div className="flex flex-col gap-2.5">
          {extractedFlows.length > 0 && (
            <div className="rounded-md border border-light-primary/25 bg-[#F5F2FF] p-2 flex flex-col gap-1">
              <div className="flex items-center gap-1.5 font-label text-[11px] text-light-primary">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Suggested from document structure:</span>
              </div>
              {extractedFlows.slice(0, 2).map((fl) => (
                <button
                  key={fl.id}
                  type="button"
                  onClick={() => {
                    const pat: DiagramPatternKey =
                      fl.diagramKind === 'hierarchy' ? 'hierarchy_tree' : 'branching_flowchart';
                    setPatternKey(pat);
                    setTitle(fl.title);
                    setDiagramKind(fl.diagramKind);
                    setOrientation(fl.orientation);
                    setNodes(fl.nodes);
                    setEdges(fl.edges);
                    setCaption(`Diagram — ${fl.title}`);
                    if (fl.nodes[0]) setActiveNodeId(fl.nodes[0].id);
                    setStep('configure');
                  }}
                  className="text-left px-2 py-1.5 rounded bg-light-surface-container-lowest border border-light-outline-variant hover:bg-light-surface-container-low"
                >
                  <div className="font-label text-[11px] text-light-primary">{fl.title}</div>
                  <div className="font-body text-[11px] text-light-on-surface-variant">{fl.reason}</div>
                </button>
              ))}
            </div>
          )}

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-light-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="search"
              aria-label="Search flowchart patterns"
              placeholder="Search 16 diagram types..."
              value={patternSearch}
              onChange={(e) => setPatternSearch(e.target.value)}
              className="w-full pl-8 pr-2.5 py-1.5 rounded border border-light-outline-variant bg-light-surface text-[12px]"
            />
          </div>

          <div className="flex flex-wrap gap-1" role="group" aria-label="Diagram categories">
            {FLOWCHART_CATEGORIES.map((cat) => (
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

          <div className="grid grid-cols-2 gap-2" aria-label="16 flowchart type options">
            {filteredCatalog.map((pat) => {
              const selected = patternKey === pat.key;
              return (
                <button
                  key={pat.key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => selectPatternForCreate(pat.key)}
                  className={`p-2 rounded-md border text-left flex flex-col justify-between gap-1.5 min-h-[112px] transition-colors ${
                    selected
                      ? 'border-light-primary bg-[#F5F2FF] text-light-primary'
                      : 'border-light-outline-variant bg-light-surface hover:bg-light-surface-container-low text-light-on-surface'
                  }`}
                >
                  <DiagramPatternThumbnail pattern={pat.key} />
                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-label text-[11.5px] leading-snug">{pat.name}</span>
                    </div>
                    <span className="inline-block text-[10px] font-label text-light-primary mt-0.5">
                      {pat.structureBadge}
                    </span>
                    <p className="font-body text-[10.5px] text-light-on-surface-variant line-clamp-2 mt-0.5">
                      {pat.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        /* STEP 2: FULL FLOWCHART & NODE STUDIO */
        <>
          <div className="flex items-center justify-between gap-2 bg-light-surface-container-low p-2 rounded border border-light-outline-variant">
            {!isEditing ? (
              <button
                type="button"
                onClick={() => setStep('catalog')}
                className="inline-flex items-center gap-1 text-[12px] font-label text-light-primary hover:underline"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Patterns (16)</span>
              </button>
            ) : (
              <span className="text-[11px] font-label text-light-on-surface-variant">Diagram Type</span>
            )}
            <select
              aria-label="Switch diagram pattern"
              value={patternKey}
              onChange={(e) => handleLosslessPatternSwitch(e.target.value as DiagramPatternKey)}
              className="flex-1 min-w-0 rounded border border-light-outline-variant bg-light-surface-container-lowest px-1.5 py-1 text-[11px] font-label"
            >
              {FLOWCHART_CATALOG.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.name}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                aria-label="Sidebar flowchart undo"
                disabled={localHistory.length === 0}
                onClick={() => {
                  const snap = localHistory[localHistory.length - 1];
                  if (!snap) return;
                  setLocalHistory((h) => h.slice(0, -1));
                  setLocalRedo((r) => [...r, { nodes, edges }]);
                  setNodes(snap.nodes);
                  setEdges(snap.edges);
                }}
                className="px-1.5 py-0.5 rounded border border-light-outline-variant text-[11px] disabled:opacity-40"
              >
                Undo
              </button>
              <button
                type="button"
                aria-label="Sidebar flowchart redo"
                disabled={localRedo.length === 0}
                onClick={() => {
                  const snap = localRedo[localRedo.length - 1];
                  if (!snap) return;
                  setLocalRedo((r) => r.slice(0, -1));
                  setLocalHistory((h) => [...h, { nodes, edges }]);
                  setNodes(snap.nodes);
                  setEdges(snap.edges);
                }}
                className="px-1.5 py-0.5 rounded border border-light-outline-variant text-[11px] disabled:opacity-40"
              >
                Redo
              </button>
            </div>
          </div>

          {conversionNotice && (
            <StatusBanner tone="info" message={conversionNotice} onDismiss={() => setConversionNotice(null)} />
          )}

          {/* Top Controls: Orientation (H/V/Auto) & Structure */}
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <span className="font-label text-[12px] text-light-on-surface">Orientation</span>
              <div className="grid grid-cols-3 rounded border border-light-outline-variant overflow-hidden bg-light-surface">
                {(
                  [
                    { key: 'horizontal', label: 'Horiz', aria: 'Sidebar Horizontal orientation' },
                    { key: 'vertical', label: 'Vert', aria: 'Sidebar Vertical orientation' },
                    { key: 'auto', label: 'Auto', aria: 'Sidebar Auto orientation' },
                  ] as const
                ).map((o) => (
                  <button
                    key={o.key}
                    type="button"
                    aria-label={o.aria}
                    aria-pressed={orientation === o.key}
                    onClick={() => {
                      setOrientation(o.key);
                      pushGraph(nodes.map((n) => ({ ...n, position: undefined })), edges, o.key, layout);
                    }}
                    className={`py-1 text-[11px] font-label ${
                      orientation === o.key
                        ? 'bg-light-primary text-light-on-primary'
                        : 'text-light-on-surface-variant'
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex flex-col gap-1 font-label text-[12px]">
              Structure
              <select
                aria-label="Sidebar flowchart structure"
                value={layout}
                onChange={(e) => {
                  const next = e.target.value as FlowchartLayout;
                  setLayout(next);
                  pushGraph(nodes, edges, orientation, next);
                }}
                className="rounded border border-light-outline-variant px-2 py-1 text-[12px] bg-light-surface"
              >
                <option value="linear">Linear</option>
                <option value="branching">Branching</option>
                <option value="multi_level">Multi-Level Branching</option>
                <option value="custom">Custom</option>
              </select>
            </label>
          </div>

          {/* Add Node Type Palette */}
          <div className="flex flex-col gap-1.5 border-t border-light-outline-variant pt-gutter-sm">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-md text-light-on-surface">Add Node Type</span>
              <Button size="sm" variant="secondary" onClick={() => addStepNode('process')}>
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add Step
              </Button>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {NODE_TYPE_PALETTE.map((nt) => (
                <button
                  key={nt.type}
                  type="button"
                  onClick={() => addStepNode(nt.type)}
                  className="px-1.5 py-1 rounded border border-light-outline-variant bg-light-surface hover:bg-light-surface-container-low text-[11px] font-label text-light-on-surface truncate"
                >
                  + {nt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Selected Node Management & Properties */}
          {activeNode && (
            <div className="rounded-md border border-light-outline-variant bg-light-surface p-2.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <select
                  aria-label="Select flowchart node to edit"
                  value={activeNode.id}
                  onChange={(e) => setActiveNodeId(e.target.value)}
                  className="flex-1 rounded border border-light-outline-variant px-2 py-1 text-[12px] font-label bg-light-surface-container-lowest"
                >
                  {nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.id}: {n.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label="Remove step"
                  disabled={nodes.length <= 1}
                  onClick={deleteSelectedNode}
                  className="p-1 rounded text-light-error hover:bg-light-error-container disabled:opacity-30"
                  title="Remove selected step"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="secondary" onClick={addChildBranch}>
                  + Child Node
                </Button>
                <Button size="sm" variant="secondary" onClick={addSibling}>
                  + Sibling Node
                </Button>
                <Button size="sm" variant="tertiary" onClick={duplicateSelectedNode}>
                  Duplicate Node
                </Button>
                <Button size="sm" variant="tertiary" onClick={() => moveNodeOrder(-1)}>
                  Move Up
                </Button>
                <Button size="sm" variant="tertiary" onClick={() => moveNodeOrder(1)}>
                  Move Down
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[12px] font-body">
                  Node Label
                  <input
                    aria-label="Sidebar node label"
                    value={activeNode.label}
                    onChange={(e) => {
                      const nextNodes = nodes.map((n) =>
                        n.id === activeNode.id ? { ...n, label: e.target.value } : n,
                      );
                      pushGraph(nextNodes, edges);
                    }}
                    className="rounded border border-light-outline-variant px-2 py-1 bg-light-surface-container-lowest text-[12px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[12px] font-body">
                  Description / Lane
                  <input
                    aria-label="Sidebar node description or lane"
                    placeholder="Lane or subtitle"
                    value={activeNode.lane || activeNode.description || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const nextNodes = nodes.map((n) =>
                        n.id === activeNode.id
                          ? {
                              ...n,
                              lane:
                                patternKey === 'swimlane_flowchart' ||
                                patternKey === 'cross_functional' ||
                                patternKey === 'sequence_diagram'
                                  ? val
                                  : n.lane,
                              description: val,
                            }
                          : n,
                      );
                      pushGraph(nextNodes, edges);
                    }}
                    className="rounded border border-light-outline-variant px-2 py-1 bg-light-surface-container-lowest text-[12px]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[12px]">
                  Shape (8)
                  <select
                    aria-label="Sidebar node shape"
                    value={activeNode.shape || 'rounded'}
                    onChange={(e) => {
                      const nextNodes = nodes.map((n) =>
                        n.id === activeNode.id
                          ? { ...n, shape: e.target.value as FlowchartNodeShape }
                          : n,
                      );
                      pushGraph(nextNodes, edges);
                    }}
                    className="rounded border border-light-outline-variant px-1.5 py-1 bg-light-surface-container-lowest text-[12px]"
                  >
                    <option value="rounded">Rounded Rectangle</option>
                    <option value="rectangle">Rectangle</option>
                    <option value="diamond">Diamond</option>
                    <option value="circle">Circle</option>
                    <option value="terminator">Terminator</option>
                    <option value="input_output">Input/Output Parallelogram</option>
                    <option value="document">Document</option>
                    <option value="database">Database Cylinder</option>
                  </select>
                </label>
                <label className="flex flex-col gap-0.5 text-[12px]">
                  Text Alignment
                  <select
                    aria-label="Sidebar node alignment"
                    value={activeNode.text_align || 'center'}
                    onChange={(e) => {
                      const nextNodes = nodes.map((n) =>
                        n.id === activeNode.id
                          ? { ...n, text_align: e.target.value as 'left' | 'center' | 'right' }
                          : n,
                      );
                      pushGraph(nextNodes, edges);
                    }}
                    className="rounded border border-light-outline-variant px-1.5 py-1 bg-light-surface-container-lowest text-[12px]"
                  >
                    <option value="left">Left</option>
                    <option value="center">Center</option>
                    <option value="right">Right</option>
                  </select>
                </label>
                <label className="flex flex-col gap-0.5 text-[12px]">
                  Width (px)
                  <input
                    type="number"
                    min={110}
                    max={260}
                    aria-label="Sidebar node width"
                    value={activeNode.width_px || NODE_W}
                    onChange={(e) => {
                      const w = Math.max(110, Math.min(260, Number(e.target.value || NODE_W)));
                      const nextNodes = nodes.map((n) =>
                        n.id === activeNode.id ? { ...n, width_px: w } : n,
                      );
                      pushGraph(nextNodes, edges);
                    }}
                    className="rounded border border-light-outline-variant px-1.5 py-1 bg-light-surface-container-lowest text-[12px] tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[12px]">
                  Height (px)
                  <input
                    type="number"
                    min={44}
                    max={120}
                    aria-label="Sidebar node height"
                    value={activeNode.height_px || NODE_H}
                    onChange={(e) => {
                      const h = Math.max(44, Math.min(120, Number(e.target.value || NODE_H)));
                      const nextNodes = nodes.map((n) =>
                        n.id === activeNode.id ? { ...n, height_px: h } : n,
                      );
                      pushGraph(nextNodes, edges);
                    }}
                    className="rounded border border-light-outline-variant px-1.5 py-1 bg-light-surface-container-lowest text-[12px] tabular-nums"
                  />
                </label>
              </div>

              {/* Colors: Background, Border, Text */}
              <div className="flex flex-col gap-1.5 pt-1 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-light-on-surface-variant">Background</span>
                  <div className="flex items-center gap-1">
                    {BG_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Node bg ${hex}`}
                        onClick={() =>
                          pushGraph(
                            nodes.map((n) => (n.id === activeNode.id ? { ...n, color: hex } : n)),
                            edges,
                          )
                        }
                        style={{ backgroundColor: hex }}
                        className={`w-4 h-4 rounded-full border border-light-outline-variant ${
                          (activeNode.color || '#FFFFFF') === hex ? 'ring-2 ring-light-primary' : ''
                        }`}
                      />
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-light-on-surface-variant">Border</span>
                  <div className="flex items-center gap-1">
                    {BORDER_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Node border ${hex}`}
                        onClick={() =>
                          pushGraph(
                            nodes.map((n) =>
                              n.id === activeNode.id ? { ...n, border_color: hex } : n,
                            ),
                            edges,
                          )
                        }
                        style={{ backgroundColor: hex }}
                        className={`w-4 h-4 rounded-full ${
                          activeNode.border_color === hex ? 'ring-2 ring-light-primary ring-offset-1' : ''
                        }`}
                      />
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-light-on-surface-variant">Text Color</span>
                  <div className="flex items-center gap-1">
                    {TEXT_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Node text ${hex}`}
                        onClick={() =>
                          pushGraph(
                            nodes.map((n) =>
                              n.id === activeNode.id ? { ...n, text_color: hex } : n,
                            ),
                            edges,
                          )
                        }
                        style={{ backgroundColor: hex }}
                        className={`w-4 h-4 rounded-full ${
                          (activeNode.text_color || '#1B1B24') === hex ? 'ring-2 ring-light-primary ring-offset-1' : ''
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Connections Manager */}
          <div className="flex flex-col gap-1.5 border-t border-light-outline-variant pt-gutter-sm">
            <span className="font-label text-label-md text-light-on-surface">
              Connections ({edges.length})
            </span>
            {activeNode && nodes.length > 1 && (
              <div className="grid grid-cols-[1fr_78px_auto] gap-1 items-center">
                <select
                  aria-label="Connect selected node to"
                  value={connectToId}
                  onChange={(e) => setConnectToId(e.target.value)}
                  className="rounded border border-light-outline-variant px-1.5 py-1 text-[11px] bg-light-surface"
                >
                  {nodes
                    .filter((n) => n.id !== activeNode.id)
                    .map((n) => (
                      <option key={n.id} value={n.id}>
                        → {n.label}
                      </option>
                    ))}
                </select>
                <input
                  aria-label="New edge label"
                  placeholder="Yes / No"
                  value={edgeLabelInput}
                  onChange={(e) => setEdgeLabelInput(e.target.value)}
                  className="rounded border border-light-outline-variant px-1.5 py-1 text-[11px] bg-light-surface"
                />
                <Button size="sm" variant="secondary" onClick={connectNodes}>
                  Connect
                </Button>
              </div>
            )}
            <div className="flex flex-col gap-1 max-h-[120px] overflow-y-auto">
              {edges.map((ed) => (
                <div
                  key={ed.id}
                  className="flex items-center justify-between gap-1 rounded border border-light-outline-variant bg-light-surface px-2 py-1 text-[11px]"
                >
                  <span className="truncate">
                    {ed.source} → {ed.target}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <input
                      aria-label={`Sidebar edge label ${ed.id}`}
                      value={ed.label || ''}
                      placeholder="Label"
                      onChange={(e) =>
                        pushGraph(
                          nodes,
                          edges.map((item) =>
                            item.id === ed.id ? { ...item, label: e.target.value } : item,
                          ),
                        )
                      }
                      className="w-16 rounded border border-light-outline-variant px-1 py-0.5 text-[10px]"
                    />
                    <button
                      type="button"
                      aria-label={`Disconnect ${ed.source} to ${ed.target}`}
                      onClick={() => pushGraph(nodes, edges.filter((e) => e.id !== ed.id))}
                      className="text-light-error hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Connector Color, Title & Insert Location */}
          <div className="flex flex-col gap-1.5 border-t border-light-outline-variant pt-gutter-sm">
            <div className="flex items-center justify-between">
              <span className="font-body text-[12px] text-light-on-surface-variant">Connector Colour</span>
              <div className="flex items-center gap-1.5">
                {CONNECTOR_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Connector color ${hex}`}
                    onClick={() => {
                      setConnectorColor(hex);
                      pushGraph(nodes, edges, orientation, layout, hex);
                    }}
                    style={{ backgroundColor: hex }}
                    className={`w-4 h-4 rounded-full ${
                      connectorColor === hex ? 'ring-2 ring-light-primary ring-offset-1' : ''
                    }`}
                  />
                ))}
              </div>
            </div>
            <label className="flex flex-col gap-0.5 text-[12px]">
              Diagram Title
              <input
                aria-label="Flowchart title input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="rounded border border-light-outline-variant px-2 py-1 bg-light-surface text-[12px]"
              />
            </label>
            {!isEditing && (
              <label className="flex flex-col gap-0.5 text-[12px]">
                Insert Location
                <select
                  aria-label="Flowchart insertion position"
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

          {/* Live Structural Flowchart Preview */}
          <div className="rounded border border-light-outline-variant bg-light-surface p-2 flex flex-col gap-1.5">
            <span className="font-label text-[11px] text-light-on-surface-variant">
              Live {patternKey.replace(/_/g, ' ')} Preview ({orientation}, {layout})
            </span>
            {(() => {
              const positioned = computeFlowchartPositions(nodes, edges, orientation, false, patternKey);
              const posMap = new Map(positioned.nodes.map((n) => [n.id, n.position]));
              const effOrient = positioned.resolvedOrientation;
              return (
                <svg
                  viewBox={`0 0 ${Math.max(260, positioned.width)} ${Math.max(140, positioned.height)}`}
                  className="w-full max-h-[200px] bg-light-surface-container-lowest rounded border border-light-outline-variant"
                  aria-label={`Flowchart preview ${title}`}
                >
                  <defs>
                    <marker
                      id="sb-fc-arrow"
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
                  {positioned.lanes?.map((ln, lIdx) => (
                    <g key={ln.name}>
                      <rect
                        x="6"
                        y={ln.y}
                        width={positioned.width - 12}
                        height={ln.height}
                        rx="6"
                        fill={lIdx % 2 === 0 ? '#F8F7FC' : '#FFFFFF'}
                        stroke="#E3E0F4"
                      />
                      <text x="14" y={ln.y + ln.height / 2 + 4} fontSize="12" fontWeight="700" fill="#3525CD">
                        {ln.name}
                      </text>
                    </g>
                  ))}
                  {positioned.lifelines?.map((lf) => (
                    <line
                      key={lf.id}
                      x1={lf.cx}
                      y1={24 + NODE_H}
                      x2={lf.cx}
                      y2={positioned.height - 16}
                      stroke="#C7C4D8"
                      strokeDasharray="4 4"
                    />
                  ))}
                  {edges.map((e, eIdx) => {
                    const s = posMap.get(e.source);
                    const t = posMap.get(e.target);
                    if (!s || !t) return null;
                    let x1 = effOrient === 'vertical' ? s.x + NODE_W / 2 : s.x + NODE_W;
                    let y1 = effOrient === 'vertical' ? s.y + NODE_H : s.y + NODE_H / 2;
                    let x2 = effOrient === 'vertical' ? t.x + NODE_W / 2 : t.x;
                    let y2 = effOrient === 'vertical' ? t.y : t.y + NODE_H / 2;
                    if (positioned.lifelines) {
                      x1 = s.x + NODE_W / 2;
                      x2 = t.x + NODE_W / 2;
                      y1 = 112 + eIdx * 52;
                      y2 = y1;
                    }
                    return (
                      <g key={e.id}>
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke={connectorColor}
                          strokeWidth="2"
                          markerEnd="url(#sb-fc-arrow)"
                        />
                        {e.label && (
                          <text
                            x={(x1 + x2) / 2}
                            y={(y1 + y2) / 2 - 4}
                            textAnchor="middle"
                            fontSize="11"
                            fontWeight="bold"
                            fill={connectorColor}
                          >
                            {e.label}
                          </text>
                        )}
                      </g>
                    );
                  })}
                  {positioned.nodes.map((n) => (
                    <g key={n.id} onClick={() => setActiveNodeId(n.id)} className="cursor-pointer">
                      <rect
                        x={n.position.x}
                        y={n.position.y}
                        width={n.width_px || NODE_W}
                        height={n.height_px || NODE_H}
                        rx={n.shape === 'terminator' || n.shape === 'circle' ? 28 : n.shape === 'rectangle' ? 0 : 10}
                        fill={n.color || '#FFFFFF'}
                        stroke={n.id === activeNodeId ? connectorColor : n.border_color || '#C7C4D8'}
                        strokeWidth={n.id === activeNodeId ? 2.5 : 1.5}
                      />
                      <text
                        x={n.position.x + (n.width_px || NODE_W) / 2}
                        y={n.position.y + (n.height_px || NODE_H) / 2 + 4}
                        textAnchor="middle"
                        fontSize="12"
                        fontWeight="600"
                        fill={n.text_color || '#1B1B24'}
                      >
                        {n.label.slice(0, 18)}
                      </text>
                    </g>
                  ))}
                </svg>
              );
            })()}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 border-t border-light-outline-variant pt-gutter-sm">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => pushGraph(nodes.map((n) => ({ ...n, position: undefined })), edges)}
            >
              Generate Flowchart
            </Button>
            <Button size="sm" variant="primary" onClick={handleSaveOrInsert}>
              {isEditing ? 'Apply Flowchart Changes' : 'Insert into Document'}
            </Button>
            {isEditing && selectedFlowchartBlock && (
              <>
                <Button size="sm" variant="secondary" onClick={() => onDuplicateBlock(selectedFlowchartBlock)}>
                  Duplicate
                </Button>
                <Button size="sm" variant="danger" onClick={() => onDeleteBlock(selectedFlowchartBlock.id)}>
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
