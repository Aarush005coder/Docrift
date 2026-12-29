import type {
  FlowchartEdge,
  FlowchartNode,
  FlowchartNodeShape,
  FlowchartOrientation,
} from '../../types/docupolish';

export const NODE_W = 164;
export const NODE_H = 64;
const GAP_X = 72;
const GAP_Y = 58;
const PAD = 36;

export function wrapNodeLabel(label: string, maxChars = 18): string[] {
  const cleaned = String(label || 'Step').trim() || 'Step';
  const words = cleaned.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (w.length > maxChars) {
      if (cur) {
        lines.push(cur);
        cur = '';
      }
      for (let i = 0; i < w.length; i += maxChars) {
        lines.push(w.slice(i, i + maxChars));
      }
      continue;
    }
    const cand = cur ? `${cur} ${w}` : w;
    if (cand.length <= maxChars) {
      cur = cand;
    } else {
      if (cur) lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.length > 0 ? lines : ['Step'];
}

export function getNodeDimensions(node: FlowchartNode): { w: number; h: number; lines: string[] } {
  const lines = wrapNodeLabel(node.label || 'Step', 18);
  const descLines = node.description?.trim() ? wrapNodeLabel(node.description.trim(), 22) : [];
  const lineCount = lines.length + Math.min(2, descLines.length);
  const minH = Math.max(NODE_H, 24 + lineCount * 15);
  const w = Math.max(NODE_W, node.width_px || NODE_W);
  const h = Math.max(minH, node.height_px || minH);
  return { w, h, lines };
}

export interface FlowchartValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface LaneBand {
  name: string;
  y: number;
  height: number;
}

export interface LifelineCol {
  id: string;
  label: string;
  cx: number;
}

export interface PositionedFlowchart {
  nodes: Array<FlowchartNode & { position: { x: number; y: number }; computedWidth: number; computedHeight: number }>;
  width: number;
  height: number;
  bounds: { minX: number; minY: number; width: number; height: number };
  resolvedOrientation: 'horizontal' | 'vertical';
  lanes?: LaneBand[];
  lifelines?: LifelineCol[];
}

export function resolveEffectiveOrientation(
  orientation: FlowchartOrientation,
  diagramPattern = 'linear_process',
  nodeCount = 2,
): 'horizontal' | 'vertical' {
  if (orientation === 'vertical') return 'vertical';
  if (orientation === 'horizontal') return 'horizontal';
  if (
    diagramPattern === 'vertical_process' ||
    diagramPattern === 'multi_level_branching' ||
    diagramPattern === 'hierarchy_tree' ||
    diagramPattern === 'decision_flowchart'
  ) {
    return 'vertical';
  }
  return nodeCount >= 5 ? 'vertical' : 'horizontal';
}

export function validateFlowchartGraph(
  nodes: FlowchartNode[],
  edges: FlowchartEdge[],
): FlowchartValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const idSet = new Set<string>();

  for (const node of nodes) {
    if (!node.id || idSet.has(node.id)) {
      errors.push(`Duplicate or empty node ID: ${node.id || '(empty)'}`);
    }
    idSet.add(node.id);
  }

  const seenPairs = new Set<string>();
  const adj = new Map<string, string[]>();
  for (const id of idSet) adj.set(id, []);

  for (const edge of edges) {
    if (!idSet.has(edge.source) || !idSet.has(edge.target)) {
      errors.push(`Connection references missing node (${edge.source} -> ${edge.target}).`);
      continue;
    }
    const key = `${edge.source}->${edge.target}`;
    if (seenPairs.has(key)) {
      warnings.push(`Duplicate connection from ${edge.source} to ${edge.target}.`);
    }
    seenPairs.add(key);
    adj.get(edge.source)?.push(edge.target);
  }

  // Cycle detection via 3-color DFS
  const color = new Map<string, 0 | 1 | 2>();
  for (const id of idSet) color.set(id, 0);

  let cycleFound = false;
  const dfs = (u: string) => {
    color.set(u, 1);
    for (const v of adj.get(u) || []) {
      const c = color.get(v);
      if (c === 1) {
        cycleFound = true;
      } else if (c === 0) {
        dfs(v);
      }
    }
    color.set(u, 2);
  };
  for (const id of idSet) {
    if (color.get(id) === 0) dfs(id);
  }
  if (cycleFound) {
    warnings.push('Cycle detected in graph. Decision/state loops are allowed, verify transition labels.');
  }

  if (nodes.length > 1) {
    const connected = new Set<string>();
    for (const e of edges) {
      connected.add(e.source);
      connected.add(e.target);
    }
    const isolated = nodes.filter((n) => !connected.has(n.id));
    if (isolated.length > 0 && isolated.length < nodes.length) {
      warnings.push(`${isolated.length} node(s) have no incoming or outgoing connection.`);
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function computeFlowchartPositions(
  nodes: FlowchartNode[],
  edges: FlowchartEdge[],
  orientation: FlowchartOrientation,
  preserveManualPositions = true,
  diagramPattern = 'linear_process',
): PositionedFlowchart {
  const resolved = resolveEffectiveOrientation(orientation, diagramPattern, nodes.length);
  if (nodes.length === 0) {
    return {
      nodes: [],
      width: 480,
      height: 220,
      bounds: { minX: 0, minY: 0, width: 480, height: 220 },
      resolvedOrientation: resolved,
    };
  }

  const dimsById = new Map(nodes.map((n) => [n.id, getNodeDimensions(n)]));
  const getW = (n: FlowchartNode) => dimsById.get(n.id)?.w || NODE_W;
  const getH = (n: FlowchartNode) => dimsById.get(n.id)?.h || NODE_H;

  const finalize = (
    positionedRaw: Array<FlowchartNode & { position: { x: number; y: number } }>,
    baseW: number,
    baseH: number,
    orient: 'horizontal' | 'vertical',
    lanes?: LaneBand[],
    lifelines?: LifelineCol[],
  ): PositionedFlowchart => {
    const positioned = positionedRaw.map((n) => ({
      ...n,
      computedWidth: getW(n),
      computedHeight: getH(n),
    }));
    const nodeMap = new Map(positioned.map((n) => [n.id, n]));
    let maxRight = baseW;
    let maxBottom = baseH;
    let minLeft = 0;
    let minTop = 0;
    for (const n of positioned) {
      minLeft = Math.min(minLeft, n.position.x - PAD);
      minTop = Math.min(minTop, n.position.y - PAD);
      maxRight = Math.max(maxRight, n.position.x + n.computedWidth + PAD);
      maxBottom = Math.max(maxBottom, n.position.y + n.computedHeight + PAD);
    }
    for (const e of edges) {
      const s = nodeMap.get(e.source);
      const t = nodeMap.get(e.target);
      if (!s || !t) continue;
      if (e.label?.trim()) {
        const mx = (s.position.x + t.position.x + s.computedWidth / 2 + t.computedWidth / 2) / 2;
        const my = (s.position.y + t.position.y + s.computedHeight / 2 + t.computedHeight / 2) / 2;
        const lblHalf = Math.min(90, Math.max(32, e.label.trim().length * 3.8));
        minLeft = Math.min(minLeft, mx - lblHalf - 16);
        maxRight = Math.max(maxRight, mx + lblHalf + 16);
        minTop = Math.min(minTop, my - 24);
        maxBottom = Math.max(maxBottom, my + 24);
      }
      if (s.id === t.id || (orient === 'horizontal' && t.position.x < s.position.x) || (orient === 'vertical' && t.position.y < s.position.y)) {
        maxRight = Math.max(maxRight, s.position.x + s.computedWidth + 48);
        maxBottom = Math.max(maxBottom, Math.max(s.position.y + s.computedHeight, t.position.y + t.computedHeight) + 52);
      }
    }
    const finalW = Math.ceil(maxRight - minLeft);
    const finalH = Math.ceil(maxBottom - minTop);
    return {
      nodes: positioned,
      width: Math.ceil(maxRight),
      height: Math.ceil(maxBottom),
      bounds: { minX: Math.floor(minLeft), minY: Math.floor(minTop), width: finalW, height: finalH },
      resolvedOrientation: orient,
      lanes,
      lifelines,
    };
  };

  // Distinct Sequence Diagram participant column + lifeline layout
  if (diagramPattern === 'sequence_diagram') {
    const maxNodeW = Math.max(NODE_W, ...nodes.map(getW));
    const maxNodeH = Math.max(NODE_H, ...nodes.map(getH));
    const colGap = maxNodeW + 46;
    const width = Math.max(460, PAD * 2 + nodes.length * colGap - 46);
    const height = Math.max(240, maxNodeH + 96 + Math.max(2, edges.length) * 56);
    const lifelines: LifelineCol[] = [];
    const positioned = nodes.map((n, idx) => {
      const nw = getW(n);
      const x = PAD + idx * colGap;
      const y = 24;
      lifelines.push({ id: n.id, label: n.label, cx: x + nw / 2 });
      return { ...n, position: { x, y } };
    });
    return finalize(positioned, width, height, 'horizontal', undefined, lifelines);
  }

  // Distinct Swimlane / Cross-Functional horizontal row bands
  const isSwimlane =
    diagramPattern === 'swimlane_flowchart' ||
    diagramPattern === 'cross_functional' ||
    nodes.some((n) => Boolean(n.lane?.trim()));
  if (isSwimlane) {
    const laneOrder: string[] = [];
    const byLane = new Map<string, FlowchartNode[]>();
    for (const n of nodes) {
      const ln = n.lane?.trim() || 'General';
      if (!byLane.has(ln)) {
        laneOrder.push(ln);
        byLane.set(ln, []);
      }
      byLane.get(ln)!.push(n);
    }
    const longestLaneLen = Math.max(...laneOrder.map((ln) => ln.length), 8);
    const laneHeaderW = Math.min(200, Math.max(118, longestLaneLen * 7.5 + 24));
    const maxNodeW = Math.max(NODE_W, ...nodes.map(getW));
    const maxNodeH = Math.max(NODE_H, ...nodes.map(getH));
    const bandH = maxNodeH + 44;
    const maxCols = Math.max(...Array.from(byLane.values()).map((a) => a.length), 1);
    const width = Math.max(520, laneHeaderW + PAD + maxCols * (maxNodeW + GAP_X));
    const height = Math.max(220, PAD + laneOrder.length * bandH);
    const lanes: LaneBand[] = [];
    const autoPos = new Map<string, { x: number; y: number }>();

    laneOrder.forEach((ln, lIdx) => {
      const bandTop = 16 + lIdx * bandH;
      lanes.push({ name: ln, y: bandTop, height: bandH - 8 });
      const items = byLane.get(ln) || [];
      items.forEach((n, cIdx) => {
        autoPos.set(n.id, {
          x: laneHeaderW + 24 + cIdx * (maxNodeW + 52),
          y: bandTop + 18,
        });
      });
    });

    const positioned = nodes.map((n) => ({
      ...n,
      position: preserveManualPositions && n.position ? n.position : autoPos.get(n.id) || { x: PAD, y: PAD },
    }));
    return finalize(positioned, width, height, 'horizontal', lanes);
  }

  // Standard & Multi-Level Layered DAG layout
  const idSet = new Set(nodes.map((n) => n.id));
  const inDeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const n of nodes) {
    inDeg.set(n.id, 0);
    adj.set(n.id, []);
  }
  for (const e of edges) {
    if (idSet.has(e.source) && idSet.has(e.target) && e.source !== e.target) {
      adj.get(e.source)?.push(e.target);
      inDeg.set(e.target, (inDeg.get(e.target) || 0) + 1);
    }
  }

  const roots = nodes.filter((n) => (inDeg.get(n.id) || 0) === 0).map((n) => n.id);
  if (roots.length === 0) roots.push(nodes[0].id);

  const layer = new Map<string, number>();
  const queue: string[] = [];
  for (const r of roots) {
    layer.set(r, 0);
    queue.push(r);
  }

  const visitedEdges = new Set<string>();
  while (queue.length > 0) {
    const u = queue.shift()!;
    const curLvl = layer.get(u) ?? 0;
    for (const v of adj.get(u) || []) {
      const ek = `${u}->${v}`;
      if (visitedEdges.has(ek)) continue;
      visitedEdges.add(ek);
      const nextLvl = curLvl + 1;
      const prevLvl = layer.get(v);
      if (prevLvl === undefined || (nextLvl > prevLvl && nextLvl <= nodes.length)) {
        layer.set(v, nextLvl);
        queue.push(v);
      }
    }
  }

  for (const n of nodes) {
    if (!layer.has(n.id)) layer.set(n.id, 0);
  }

  const buckets = new Map<number, FlowchartNode[]>();
  for (const n of nodes) {
    const lvl = layer.get(n.id) ?? 0;
    const arr = buckets.get(lvl) || [];
    arr.push(n);
    buckets.set(lvl, arr);
  }

  const maxDepth = Math.max(...Array.from(buckets.keys()), 0) + 1;
  const maxBreadth = Math.max(...Array.from(buckets.values()).map((b) => b.length), 1);

  const autoPos = new Map<string, { x: number; y: number }>();
  const maxNodeW = Math.max(NODE_W, ...nodes.map(getW));
  const maxNodeH = Math.max(NODE_H, ...nodes.map(getH));

  if (resolved === 'vertical') {
    const totalW = Math.max(380, PAD * 2 + maxBreadth * maxNodeW + (maxBreadth - 1) * GAP_X);
    const totalH = Math.max(200, PAD * 2 + maxDepth * maxNodeH + (maxDepth - 1) * GAP_Y);
    for (const [lvl, bucket] of buckets.entries()) {
      const rowW = bucket.length * maxNodeW + (bucket.length - 1) * GAP_X;
      const startX = (totalW - rowW) / 2;
      const y = PAD + lvl * (maxNodeH + GAP_Y);
      bucket.forEach((n, idx) => {
        autoPos.set(n.id, { x: startX + idx * (maxNodeW + GAP_X), y });
      });
    }
    const positioned = nodes.map((n) => ({
      ...n,
      position: preserveManualPositions && n.position ? n.position : autoPos.get(n.id) || { x: PAD, y: PAD },
    }));
    return finalize(positioned, totalW, totalH, resolved);
  }

  const totalW = Math.max(420, PAD * 2 + maxDepth * maxNodeW + (maxDepth - 1) * GAP_X);
  const totalH = Math.max(190, PAD * 2 + maxBreadth * maxNodeH + (maxBreadth - 1) * GAP_Y);
  for (const [lvl, bucket] of buckets.entries()) {
    const colH = bucket.length * maxNodeH + (bucket.length - 1) * GAP_Y;
    const startY = (totalH - colH) / 2;
    const x = PAD + lvl * (maxNodeW + GAP_X);
    bucket.forEach((n, idx) => {
      autoPos.set(n.id, { x, y: startY + idx * (maxNodeH + GAP_Y) });
    });
  }
  const positioned = nodes.map((n) => ({
    ...n,
    position: preserveManualPositions && n.position ? n.position : autoPos.get(n.id) || { x: PAD, y: PAD },
  }));
  return finalize(positioned, totalW, totalH, resolved);
}

function mermaidNodeLine(id: string, label: string, shape?: FlowchartNodeShape): string {
  const safeId = id.replace(/[^A-Za-z0-9_]/g, '_');
  const safeLbl = label.replace(/["'`<>{}]/g, '').trim() || 'Step';
  if (shape === 'rectangle') return `  ${safeId}["${safeLbl}"]`;
  if (shape === 'diamond') return `  ${safeId}{"${safeLbl}"}`;
  if (shape === 'circle') return `  ${safeId}(("${safeLbl}"))`;
  if (shape === 'terminator') return `  ${safeId}(["${safeLbl}"])`;
  if (shape === 'input_output') return `  ${safeId}[/"${safeLbl}"/]`;
  if (shape === 'database') return `  ${safeId}[("${safeLbl}")]`;
  return `  ${safeId}("${safeLbl}")`;
}

export function compileMermaidFromGraph(
  nodes: FlowchartNode[],
  edges: FlowchartEdge[],
  orientation: FlowchartOrientation,
  diagramPattern = 'linear_process',
): string {
  const dir = resolveEffectiveOrientation(orientation, diagramPattern, nodes.length) === 'vertical' ? 'TD' : 'LR';
  const lines = [`flowchart ${dir}`];
  for (const node of nodes) {
    lines.push(mermaidNodeLine(node.id, node.label, node.shape));
  }
  for (const edge of edges) {
    const src = edge.source.replace(/[^A-Za-z0-9_]/g, '_');
    const tgt = edge.target.replace(/[^A-Za-z0-9_]/g, '_');
    const lbl = (edge.label || '').replace(/["'`<>{}|]/g, '').trim();
    lines.push(lbl ? `  ${src} -->|${lbl}| ${tgt}` : `  ${src} --> ${tgt}`);
  }
  return lines.join('\n');
}
