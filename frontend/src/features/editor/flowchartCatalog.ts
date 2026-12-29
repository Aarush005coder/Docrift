import type {
  FlowchartEdge,
  FlowchartLayout,
  FlowchartNode,
  FlowchartOrientation,
} from '../../types/docupolish';

export type FlowchartCategoryKey =
  | 'all'
  | 'basic_process'
  | 'branching_workflow'
  | 'info_system'
  | 'relationship_state';

export type DiagramPatternKey =
  | 'linear_process'
  | 'vertical_process'
  | 'horizontal_process'
  | 'decision_flowchart'
  | 'branching_flowchart'
  | 'multi_level_branching'
  | 'swimlane_flowchart'
  | 'cross_functional'
  | 'workflow_diagram'
  | 'bpmn_process'
  | 'data_flow'
  | 'system_architecture'
  | 'network_topology'
  | 'sequence_diagram'
  | 'hierarchy_tree'
  | 'state_transition';

export interface DiagramPatternMeta {
  key: DiagramPatternKey;
  name: string;
  category: Exclude<FlowchartCategoryKey, 'all'>;
  diagramKind: 'flowchart' | 'hierarchy' | 'concept_map' | 'relationship';
  structureBadge: string;
  defaultOrientation: FlowchartOrientation;
  defaultLayout: FlowchartLayout;
  description: string;
}

export const FLOWCHART_CATEGORIES: Array<{ key: FlowchartCategoryKey; label: string }> = [
  { key: 'all', label: 'All (16)' },
  { key: 'basic_process', label: 'Process' },
  { key: 'branching_workflow', label: 'Branching & Roles' },
  { key: 'info_system', label: 'System & Info' },
  { key: 'relationship_state', label: 'Tree & State' },
];

export const FLOWCHART_CATALOG: DiagramPatternMeta[] = [
  // A. BASIC PROCESS FLOWCHARTS (1-4)
  {
    key: 'linear_process',
    name: 'Linear Process Flowchart',
    category: 'basic_process',
    diagramKind: 'flowchart',
    structureBadge: 'Linear',
    defaultOrientation: 'horizontal',
    defaultLayout: 'linear',
    description: 'Sequential steps moving clearly from Start to Finish.',
  },
  {
    key: 'vertical_process',
    name: 'Vertical Process Flowchart',
    category: 'basic_process',
    diagramKind: 'flowchart',
    structureBadge: 'Top–Bottom',
    defaultOrientation: 'vertical',
    defaultLayout: 'linear',
    description: 'Top-to-bottom sequence ideal for long readable steps.',
  },
  {
    key: 'horizontal_process',
    name: 'Horizontal Process Flowchart',
    category: 'basic_process',
    diagramKind: 'flowchart',
    structureBadge: 'Left–Right',
    defaultOrientation: 'horizontal',
    defaultLayout: 'linear',
    description: 'Left-to-right timeline process for compact workflows.',
  },
  {
    key: 'decision_flowchart',
    name: 'Decision Flowchart',
    category: 'basic_process',
    diagramKind: 'flowchart',
    structureBadge: 'Yes / No Gate',
    defaultOrientation: 'vertical',
    defaultLayout: 'branching',
    description: 'Decision diamond branching cleanly into Yes and No paths.',
  },
  // B. BRANCHING AND WORKFLOW DIAGRAMS (5-10)
  {
    key: 'branching_flowchart',
    name: 'Branching Flowchart',
    category: 'branching_workflow',
    diagramKind: 'flowchart',
    structureBadge: '1-to-Many',
    defaultOrientation: 'vertical',
    defaultLayout: 'branching',
    description: 'One parent node splits into two or three parallel paths.',
  },
  {
    key: 'multi_level_branching',
    name: 'Multi-Level Branching',
    category: 'branching_workflow',
    diagramKind: 'flowchart',
    structureBadge: 'Nested Tree',
    defaultOrientation: 'vertical',
    defaultLayout: 'multi_level',
    description: 'Multiple nested levels of sub-branches across stages.',
  },
  {
    key: 'swimlane_flowchart',
    name: 'Swimlane Flowchart',
    category: 'branching_workflow',
    diagramKind: 'flowchart',
    structureBadge: 'Lanes',
    defaultOrientation: 'horizontal',
    defaultLayout: 'branching',
    description: 'Steps separated across team or user responsibility lanes.',
  },
  {
    key: 'cross_functional',
    name: 'Cross-Functional Flowchart',
    category: 'branching_workflow',
    diagramKind: 'flowchart',
    structureBadge: 'Role Handoff',
    defaultOrientation: 'horizontal',
    defaultLayout: 'branching',
    description: 'Visualize handoffs between Sales, Ops, and Engineering.',
  },
  {
    key: 'workflow_diagram',
    name: 'Workflow Diagram',
    category: 'branching_workflow',
    diagramKind: 'flowchart',
    structureBadge: 'Dependencies',
    defaultOrientation: 'horizontal',
    defaultLayout: 'branching',
    description: 'Task execution sequence highlighting inputs and deliverables.',
  },
  {
    key: 'bpmn_process',
    name: 'BPMN-Style Process',
    category: 'branching_workflow',
    diagramKind: 'flowchart',
    structureBadge: 'BPMN Subset',
    defaultOrientation: 'horizontal',
    defaultLayout: 'branching',
    description: 'Supported subset: Events, Tasks, Gateways & Sequence Flows.',
  },
  // C. INFORMATION AND SYSTEM DIAGRAMS (11-14)
  {
    key: 'data_flow',
    name: 'Data Flow Diagram',
    category: 'info_system',
    diagramKind: 'flowchart',
    structureBadge: 'DFD',
    defaultOrientation: 'horizontal',
    defaultLayout: 'branching',
    description: 'Data sources, processing transforms, and persistent stores.',
  },
  {
    key: 'system_architecture',
    name: 'System Architecture Diagram',
    category: 'info_system',
    diagramKind: 'flowchart',
    structureBadge: 'Architecture',
    defaultOrientation: 'horizontal',
    defaultLayout: 'branching',
    description: 'Technical components, services, workers, and data layer.',
  },
  {
    key: 'network_topology',
    name: 'Network Topology Diagram',
    category: 'info_system',
    diagramKind: 'relationship',
    structureBadge: 'Topology',
    defaultOrientation: 'auto',
    defaultLayout: 'branching',
    description: 'Gateway, router/switch nodes, and connected endpoints.',
  },
  {
    key: 'sequence_diagram',
    name: 'Sequence Diagram',
    category: 'info_system',
    diagramKind: 'relationship',
    structureBadge: 'Lifelines',
    defaultOrientation: 'horizontal',
    defaultLayout: 'custom',
    description: 'Chronological message calls across participant lifelines.',
  },
  // D. RELATIONSHIP AND STATE DIAGRAMS (15-16)
  {
    key: 'hierarchy_tree',
    name: 'Hierarchical Tree / Concept Map',
    category: 'relationship_state',
    diagramKind: 'hierarchy',
    structureBadge: 'Hierarchy',
    defaultOrientation: 'vertical',
    defaultLayout: 'multi_level',
    description: 'Parent-child concept structure and linked relationships.',
  },
  {
    key: 'state_transition',
    name: 'State Transition Diagram',
    category: 'relationship_state',
    diagramKind: 'relationship',
    structureBadge: 'States',
    defaultOrientation: 'horizontal',
    defaultLayout: 'custom',
    description: 'Lifecycle states with labelled event transitions and loops.',
  },
];

export function createStarterPatternGraph(pattern: DiagramPatternKey): {
  title: string;
  nodes: FlowchartNode[];
  edges: FlowchartEdge[];
} {
  switch (pattern) {
    case 'decision_flowchart':
      return {
        title: 'Approval Decision Flow',
        nodes: [
          { id: 'N1', label: 'Submit Request', shape: 'terminator', node_type: 'start_end', color: '#F5F2FF' },
          { id: 'N2', label: 'Meets Criteria?', shape: 'diamond', node_type: 'decision', color: '#FEF3C7' },
          { id: 'N3', label: 'Approve & Notify', shape: 'rounded', node_type: 'process', color: '#DCFCE7' },
          { id: 'N4', label: 'Request Revision', shape: 'rounded', node_type: 'process', color: '#FEE2E2' },
        ],
        edges: [
          { id: 'E1', source: 'N1', target: 'N2', label: '' },
          { id: 'E2', source: 'N2', target: 'N3', label: 'Yes' },
          { id: 'E3', source: 'N2', target: 'N4', label: 'No' },
        ],
      };
    case 'branching_flowchart':
      return {
        title: 'Parallel Execution Branches',
        nodes: [
          { id: 'N1', label: 'Intake Trigger', shape: 'terminator', node_type: 'start_end', color: '#F5F2FF' },
          { id: 'N2', label: 'Branch Alpha', shape: 'rounded', node_type: 'process', color: '#FFFFFF' },
          { id: 'N3', label: 'Branch Beta', shape: 'rounded', node_type: 'process', color: '#FFFFFF' },
          { id: 'N4', label: 'Branch Gamma', shape: 'rounded', node_type: 'process', color: '#FFFFFF' },
        ],
        edges: [
          { id: 'E1', source: 'N1', target: 'N2', label: 'Path A' },
          { id: 'E2', source: 'N1', target: 'N3', label: 'Path B' },
          { id: 'E3', source: 'N1', target: 'N4', label: 'Path C' },
        ],
      };
    case 'multi_level_branching':
      return {
        title: 'Multi-Level Branching Workflow',
        nodes: [
          { id: 'N1', label: 'Core Program', shape: 'terminator', node_type: 'start_end', color: '#F5F2FF' },
          { id: 'N2', label: 'Track A: Build', shape: 'rounded', node_type: 'process', color: '#E0F2FE' },
          { id: 'N3', label: 'Track B: Verify', shape: 'rounded', node_type: 'process', color: '#DCFCE7' },
          { id: 'N4', label: 'API Layer', shape: 'rectangle', node_type: 'process', color: '#FFFFFF' },
          { id: 'N5', label: 'UI Layer', shape: 'rectangle', node_type: 'process', color: '#FFFFFF' },
          { id: 'N6', label: 'QA Suite', shape: 'rectangle', node_type: 'process', color: '#FFFFFF' },
        ],
        edges: [
          { id: 'E1', source: 'N1', target: 'N2', label: '' },
          { id: 'E2', source: 'N1', target: 'N3', label: '' },
          { id: 'E3', source: 'N2', target: 'N4', label: '' },
          { id: 'E4', source: 'N2', target: 'N5', label: '' },
          { id: 'E5', source: 'N3', target: 'N6', label: '' },
        ],
      };
    case 'swimlane_flowchart':
      return {
        title: 'Department Swimlane Process',
        nodes: [
          { id: 'N1', label: 'Create Brief', shape: 'terminator', node_type: 'start_end', lane: 'Requester', color: '#F5F2FF' },
          { id: 'N2', label: 'Review Scope', shape: 'rounded', node_type: 'process', lane: 'Operations', color: '#FFFFFF' },
          { id: 'N3', label: 'Approve Budget', shape: 'diamond', node_type: 'decision', lane: 'Finance', color: '#FEF3C7' },
          { id: 'N4', label: 'Deliver Output', shape: 'document', node_type: 'document', lane: 'Operations', color: '#DCFCE7' },
        ],
        edges: [
          { id: 'E1', source: 'N1', target: 'N2', label: 'Submit' },
          { id: 'E2', source: 'N2', target: 'N3', label: 'Estimate' },
          { id: 'E3', source: 'N3', target: 'N4', label: 'Approved' },
        ],
      };
    case 'cross_functional':
      return {
        title: 'Cross-Functional Handoff',
        nodes: [
          { id: 'N1', label: 'Discovery Call', shape: 'rounded', node_type: 'process', lane: 'Client Team', color: '#E0F2FE' },
          { id: 'N2', label: 'Solution Spec', shape: 'document', node_type: 'document', lane: 'Architecture', color: '#F5F2FF' },
          { id: 'N3', label: 'Implementation', shape: 'rounded', node_type: 'process', lane: 'Engineering', color: '#FFFFFF' },
          { id: 'N4', label: 'Sign-off', shape: 'terminator', node_type: 'start_end', lane: 'Client Team', color: '#DCFCE7' },
        ],
        edges: [
          { id: 'E1', source: 'N1', target: 'N2', label: 'Brief' },
          { id: 'E2', source: 'N2', target: 'N3', label: 'Handoff' },
          { id: 'E3', source: 'N3', target: 'N4', label: 'Release' },
        ],
      };
    case 'workflow_diagram':
      return {
        title: 'Operational Task Workflow',
        nodes: [
          { id: 'N1', label: 'Ingest Input', shape: 'input_output', node_type: 'input_output', color: '#E0F2FE' },
          { id: 'N2', label: 'Transform Data', shape: 'rounded', node_type: 'process', color: '#FFFFFF' },
          { id: 'N3', label: 'Store Archive', shape: 'database', node_type: 'database', color: '#EAE6F4' },
          { id: 'N4', label: 'Publish Doc', shape: 'document', node_type: 'document', color: '#DCFCE7' },
        ],
        edges: [
          { id: 'E1', source: 'N1', target: 'N2', label: 'Raw' },
          { id: 'E2', source: 'N2', target: 'N3', label: 'Persist' },
          { id: 'E3', source: 'N2', target: 'N4', label: 'Render' },
        ],
      };
    case 'bpmn_process':
      return {
        title: 'BPMN Process Subset',
        nodes: [
          { id: 'N1', label: 'Start Event', shape: 'circle', node_type: 'start_end', color: '#DCFCE7' },
          { id: 'N2', label: 'Validate Task', shape: 'rounded', node_type: 'process', color: '#FFFFFF' },
          { id: 'N3', label: 'Gateway', shape: 'diamond', node_type: 'decision', color: '#FEF3C7' },
          { id: 'N4', label: 'End Event', shape: 'circle', node_type: 'start_end', color: '#F5F2FF' },
        ],
        edges: [
          { id: 'E1', source: 'N1', target: 'N2', label: '' },
          { id: 'E2', source: 'N2', target: 'N3', label: '' },
          { id: 'E3', source: 'N3', target: 'N4', label: 'Valid' },
        ],
      };
    case 'data_flow':
      return {
        title: 'System Data Flow (DFD)',
        nodes: [
          { id: 'N1', label: 'External User', shape: 'rectangle', node_type: 'input_output', color: '#E0F2FE' },
          { id: 'N2', label: '1.0 Process Input', shape: 'circle', node_type: 'process', color: '#F5F2FF' },
          { id: 'N3', label: 'D1 Ledger Store', shape: 'database', node_type: 'database', color: '#EAE6F4' },
        ],
        edges: [
          { id: 'E1', source: 'N1', target: 'N2', label: 'Payload' },
          { id: 'E2', source: 'N2', target: 'N3', label: 'Write Record' },
        ],
      };
    case 'system_architecture':
      return {
        title: 'Application Architecture',
        nodes: [
          { id: 'N1', label: 'React Client', shape: 'rounded', node_type: 'input_output', color: '#E0F2FE' },
          { id: 'N2', label: 'Django REST API', shape: 'rectangle', node_type: 'process', color: '#F5F2FF' },
          { id: 'N3', label: 'Background Worker', shape: 'rounded', node_type: 'process', color: '#FFFFFF' },
          { id: 'N4', label: 'Primary Database', shape: 'database', node_type: 'database', color: '#DCFCE7' },
        ],
        edges: [
          { id: 'E1', source: 'N1', target: 'N2', label: 'HTTPS' },
          { id: 'E2', source: 'N2', target: 'N3', label: 'Queue' },
          { id: 'E3', source: 'N2', target: 'N4', label: 'ORM' },
        ],
      };
    case 'network_topology':
      return {
        title: 'Network Topology Map',
        nodes: [
          { id: 'N1', label: 'Edge Gateway', shape: 'diamond', node_type: 'decision', color: '#F5F2FF' },
          { id: 'N2', label: 'Core Switch', shape: 'circle', node_type: 'process', color: '#E0F2FE' },
          { id: 'N3', label: 'Compute Node A', shape: 'rectangle', node_type: 'process', color: '#FFFFFF' },
          { id: 'N4', label: 'Storage Node B', shape: 'database', node_type: 'database', color: '#DCFCE7' },
        ],
        edges: [
          { id: 'E1', source: 'N1', target: 'N2', label: '10 Gbps' },
          { id: 'E2', source: 'N2', target: 'N3', label: 'VLAN 10' },
          { id: 'E3', source: 'N2', target: 'N4', label: 'SAN' },
        ],
      };
    case 'sequence_diagram':
      return {
        title: 'API Sequence Interaction',
        nodes: [
          { id: 'N1', label: 'User Browser', shape: 'rectangle', node_type: 'input_output', lane: 'Browser', color: '#E0F2FE' },
          { id: 'N2', label: 'API Gateway', shape: 'rectangle', node_type: 'process', lane: 'API', color: '#F5F2FF' },
          { id: 'N3', label: 'Database', shape: 'database', node_type: 'database', lane: 'DB', color: '#DCFCE7' },
        ],
        edges: [
          { id: 'E1', source: 'N1', target: 'N2', label: 'POST /save' },
          { id: 'E2', source: 'N2', target: 'N3', label: 'INSERT row' },
          { id: 'E3', source: 'N2', target: 'N1', label: '200 OK' },
        ],
      };
    case 'hierarchy_tree':
      return {
        title: 'Concept & Hierarchy Tree',
        nodes: [
          { id: 'N1', label: 'Root Concept', shape: 'rounded', node_type: 'start_end', color: '#F5F2FF' },
          { id: 'N2', label: 'Sub-Topic A', shape: 'rounded', node_type: 'process', color: '#FFFFFF' },
          { id: 'N3', label: 'Sub-Topic B', shape: 'rounded', node_type: 'process', color: '#FFFFFF' },
          { id: 'N4', label: 'Detail A1', shape: 'rectangle', node_type: 'note', color: '#E0F2FE' },
        ],
        edges: [
          { id: 'E1', source: 'N1', target: 'N2', label: 'includes' },
          { id: 'E2', source: 'N1', target: 'N3', label: 'includes' },
          { id: 'E3', source: 'N2', target: 'N4', label: 'defines' },
        ],
      };
    case 'state_transition':
      return {
        title: 'Document State Lifecycle',
        nodes: [
          { id: 'N1', label: 'Draft', shape: 'terminator', node_type: 'start_end', color: '#F5F2FF' },
          { id: 'N2', label: 'In Review', shape: 'rounded', node_type: 'process', color: '#FEF3C7' },
          { id: 'N3', label: 'Published', shape: 'terminator', node_type: 'start_end', color: '#DCFCE7' },
        ],
        edges: [
          { id: 'E1', source: 'N1', target: 'N2', label: 'submit' },
          { id: 'E2', source: 'N2', target: 'N3', label: 'approve' },
          { id: 'E3', source: 'N2', target: 'N1', label: 'revise' },
        ],
      };
    case 'vertical_process':
      return {
        title: 'Vertical Process Steps',
        nodes: [
          { id: 'N1', label: 'Phase 1: Input', shape: 'terminator', node_type: 'start_end', color: '#F5F2FF' },
          { id: 'N2', label: 'Phase 2: Process', shape: 'rounded', node_type: 'process', color: '#FFFFFF' },
          { id: 'N3', label: 'Phase 3: Complete', shape: 'terminator', node_type: 'start_end', color: '#DCFCE7' },
        ],
        edges: [
          { id: 'E1', source: 'N1', target: 'N2', label: '' },
          { id: 'E2', source: 'N2', target: 'N3', label: '' },
        ],
      };
    case 'horizontal_process':
    case 'linear_process':
    default:
      return {
        title: 'Process Workflow',
        nodes: [
          { id: 'N1', label: 'Start', shape: 'terminator', node_type: 'start_end', color: '#F5F2FF' },
          { id: 'N2', label: 'Execute Step', shape: 'rounded', node_type: 'process', color: '#FFFFFF' },
          { id: 'N3', label: 'Finish', shape: 'terminator', node_type: 'start_end', color: '#DCFCE7' },
        ],
        edges: [
          { id: 'E1', source: 'N1', target: 'N2', label: '' },
          { id: 'E2', source: 'N2', target: 'N3', label: '' },
        ],
      };
  }
}

/** Lossless diagram pattern switcher: preserves all nodes & edges and enriches lane metadata cleanly when needed. */
export function convertPatternPreservingData(
  nodes: FlowchartNode[],
  edges: FlowchartEdge[],
  targetPattern: DiagramPatternKey,
): { nodes: FlowchartNode[]; edges: FlowchartEdge[]; notice?: string } {
  const needsLanes = targetPattern === 'swimlane_flowchart' || targetPattern === 'cross_functional';
  if (needsLanes) {
    const nextNodes = nodes.map((n, idx) => ({
      ...n,
      lane: n.lane?.trim() || (idx % 2 === 0 ? 'Team A' : 'Team B'),
      position: undefined,
    }));
    return { nodes: nextNodes, edges, notice: 'Assigned default lanes while keeping all steps & connections.' };
  }
  return {
    nodes: nodes.map((n) => ({ ...n, position: undefined })),
    edges,
  };
}
