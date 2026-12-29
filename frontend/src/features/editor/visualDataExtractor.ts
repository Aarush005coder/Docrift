import type {
  ChartSeries,
  ChartTypeKey,
  DocumentBlock,
  FlowchartEdge,
  FlowchartNode,
  FlowchartOrientation,
} from '../../types/docupolish';

export interface ExtractedDataset {
  id: string;
  title: string;
  sourceBlockId: string;
  sourceSection: string;
  labels: string[];
  series: ChartSeries[];
  xValues?: number[];
  unit: string;
  recommendedChartType: ChartTypeKey;
  recommendationReason: string;
}

export interface ExtractedFlowOpportunity {
  id: string;
  title: string;
  sourceBlockId: string;
  sourceSection: string;
  diagramKind: 'flowchart' | 'hierarchy' | 'concept_map';
  orientation: FlowchartOrientation;
  nodes: FlowchartNode[];
  edges: FlowchartEdge[];
  reason: string;
}

const TIME_HINT_RE = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|q[1-4]|20\d{2}|19\d{2}|week|month|day|year|fy)\b/i;
const PCT_HINT_RE = /%|percent|share|distribution|proportion/i;
const PROCESS_HINT_RE = /\b(step|first|next|then|finally|after|approve|review|submit|validate|workflow|process|stage|if\b)/i;
const DECISION_HINT_RE = /\b(if|whether|approve|reject|valid|pass|fail|check|decision|verify)\b/i;
const RELATION_HINT_RE = /\b(connects to|depends on|feeds into|interacts with|links to|->|→)\b/i;

function parseNumberToken(raw: string): number | null {
  const cleaned = raw.replace(/[$,%\s]/g, '').replace(/,/g, '');
  if (!cleaned || !/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const val = Number(cleaned);
  return Number.isFinite(val) ? val : null;
}

/** Extract grounded numerical datasets and flowchart/diagram opportunities from document blocks without inventing values. */
export function extractVisualOpportunities(blocks: DocumentBlock[]): {
  datasets: ExtractedDataset[];
  flowcharts: ExtractedFlowOpportunity[];
} {
  const datasets: ExtractedDataset[] = [];
  const flowcharts: ExtractedFlowOpportunity[] = [];
  let currentSection = 'Document Introduction';

  for (const blk of blocks) {
    if (blk.type === 'heading' && blk.text.trim()) {
      currentSection = blk.text.trim().slice(0, 72);
      continue;
    }

    // 1. Table blocks -> grounded multi-series numerical datasets
    if (blk.type === 'table' && Array.isArray(blk.rows) && blk.rows.length >= 2) {
      const header = blk.rows[0];
      const dataRows = blk.rows.slice(1);
      if (header.length >= 2) {
        const numericColIndexes: number[] = [];
        for (let col = 1; col < header.length; col += 1) {
          const parsedCol = dataRows.map((r) => parseNumberToken(r[col] || ''));
          if (parsedCol.filter((v) => v !== null).length >= 2) {
            numericColIndexes.push(col);
          }
        }
        if (numericColIndexes.length > 0) {
          const labels = dataRows.map((r, i) => (r[0] || `Item ${i + 1}`).trim());
          const series: ChartSeries[] = numericColIndexes.map((colIdx) => ({
            name: (header[colIdx] || `Series ${colIdx}`).trim(),
            values: dataRows.map((r) => parseNumberToken(r[colIdx] || '') ?? 0),
          }));

          const isTime = labels.some((l) => TIME_HINT_RE.test(l));
          const isShare =
            series.length === 1 &&
            (PCT_HINT_RE.test(header[numericColIndexes[0]] || '') ||
              Math.abs(series[0].values.reduce((a, b) => a + b, 0) - 100) <= 2);

          let recommendedChartType: ChartTypeKey = 'bar';
          let recommendationReason = 'Category comparison table suits a Bar Chart.';
          let xValues: number[] | undefined;

          if (series.length >= 2 && !isTime) {
            recommendedChartType = 'bar';
            recommendationReason = 'Multi-column numeric metrics suit grouped Bar comparison.';
          }
          if (isTime) {
            recommendedChartType = 'line';
            recommendationReason = 'Time periods detected in labels; Line Chart highlights trend clearly.';
          } else if (isShare) {
            recommendedChartType = 'pie';
            recommendationReason = 'Percentage/proportional totals detected; Pie or Donut Chart fits well.';
          } else if (series.length >= 2 && series[0].values.every((v) => v >= 0)) {
            xValues = series[0].values;
          }

          datasets.push({
            id: `ds-${blk.id}`,
            title: blk.text?.trim() || `${currentSection} Metrics`,
            sourceBlockId: blk.id,
            sourceSection: currentSection,
            labels,
            series,
            xValues,
            unit: PCT_HINT_RE.test(header.join(' ')) ? '%' : '',
            recommendedChartType,
            recommendationReason,
          });
        }
      }
      continue;
    }

    // 2. Paragraph or list key-value metrics ("Q1: 120", "Solar reached 280 MWh", "A (40), B (65)")
    const candidateLines: string[] = [];
    const cleanBlkText = (blk.text || '').replace(/\(cid:\d+\)/gi, '');
    if (blk.type === 'paragraph' && cleanBlkText.trim()) {
      const colonPairs = cleanBlkText.match(/[A-Za-z0-9 &/-]{2,28}:\s*-?\d+(?:[.,]\d+)?%?/g);
      if (colonPairs && colonPairs.length >= 2) {
        candidateLines.push(...colonPairs);
      } else {
        const sentenceParts = cleanBlkText.split(/(?<=[.;])\s+/);
        if (sentenceParts.length >= 2) candidateLines.push(...sentenceParts);
      }
    } else if ((blk.type === 'bullet_list' || blk.type === 'numbered_list') && blk.items?.length) {
      candidateLines.push(...blk.items.map((it) => it.replace(/\(cid:\d+\)/gi, '')));
    }

    if (candidateLines.length >= 2) {
      const labels: string[] = [];
      const values: number[] = [];
      let detectedUnit = '';
      for (const line of candidateLines) {
        const kv = line.match(/^([A-Za-z0-9 &/'-]{2,32}?)\s*(?::|-|–|reached|was|at)\s*(-?\d+(?:,\d{3})*(?:\.\d+)?)\s*(%|ms|s|MWh|kW|kg|km)?/i);
        if (kv) {
          const v = parseNumberToken(kv[2]);
          if (v !== null) {
            labels.push(kv[1].trim());
            values.push(v);
            if (!detectedUnit && kv[3]) detectedUnit = kv[3];
          }
        }
      }
      if (labels.length >= 2) {
        const isTime = labels.some((l) => TIME_HINT_RE.test(l));
        const isPct = detectedUnit === '%' || Math.abs(values.reduce((a, b) => a + b, 0) - 100) <= 2;
        datasets.push({
          id: `ds-${blk.id}`,
          title: `${currentSection} Data`,
          sourceBlockId: blk.id,
          sourceSection: currentSection,
          labels: labels.slice(0, 12),
          series: [{ name: detectedUnit || 'Value', values: values.slice(0, 12) }],
          unit: detectedUnit,
          recommendedChartType: isTime ? 'line' : isPct ? 'donut' : 'bar',
          recommendationReason: isTime
            ? 'Chronological figures found in text suggest a Line Chart.'
            : isPct
              ? 'Proportional values found in text suit a Pie or Donut Chart.'
              : 'Quantitative points extracted directly from section text.',
        });
      }
    }

    // 3. Process / Hierarchy / Relationship candidates for Flowcharts
    if ((blk.type === 'numbered_list' || blk.type === 'bullet_list') && (blk.items?.length || 0) >= 2) {
      const items = (blk.items || []).filter((s) => s.trim()).slice(0, 8);
      const joined = items.join(' ');
      const isRel = RELATION_HINT_RE.test(joined);
      const isProc = blk.type === 'numbered_list' || PROCESS_HINT_RE.test(joined);
      if (items.length >= 2 && (isProc || isRel || currentSection)) {
        const nodes: FlowchartNode[] = items.map((txt, idx) => {
          const isDecision = DECISION_HINT_RE.test(txt) && idx > 0 && idx < items.length - 1;
          return {
            id: `N${idx + 1}`,
            label: txt.trim().slice(0, 64),
            node_type: idx === 0 || idx === items.length - 1 ? 'start_end' : isDecision ? 'decision' : 'process',
            shape: idx === 0 || idx === items.length - 1 ? 'terminator' : isDecision ? 'diamond' : 'rounded',
            color: idx === 0 ? '#F5F2FF' : isDecision ? '#FEF3C7' : '#FFFFFF',
            text_align: 'center',
          };
        });
        const edges: FlowchartEdge[] = nodes.slice(0, -1).map((n, idx) => ({
          id: `E${idx + 1}`,
          source: n.id,
          target: nodes[idx + 1].id,
          label: n.node_type === 'decision' ? 'Yes' : '',
        }));
        flowcharts.push({
          id: `fc-${blk.id}`,
          title: `${currentSection} Workflow`,
          sourceBlockId: blk.id,
          sourceSection: currentSection,
          diagramKind: isRel ? 'concept_map' : isProc ? 'flowchart' : 'hierarchy',
          orientation: nodes.length <= 4 ? 'horizontal' : 'vertical',
          nodes,
          edges,
          reason: isRel
            ? 'Entity relationship descriptions map clearly to a Concept Map.'
            : isProc
              ? 'Sequential process steps extracted cleanly into a Flowchart.'
              : 'Structured list points translate well into a Hierarchy diagram.',
        });
      }
    } else if (blk.type === 'paragraph' && PROCESS_HINT_RE.test(blk.text) && blk.text.length >= 45) {
      const steps = blk.text
        .split(/\s*(?:->|→|;|\.\s+(?:Then|Next|Finally|After|If))\s*/i)
        .map((s) => s.replace(/[.]+$/, '').trim())
        .filter((s) => s.length >= 4)
        .slice(0, 6);
      if (steps.length >= 2) {
        const nodes: FlowchartNode[] = steps.map((txt, idx) => ({
          id: `N${idx + 1}`,
          label: txt.slice(0, 64),
          node_type: DECISION_HINT_RE.test(txt) ? 'decision' : idx === 0 ? 'start_end' : 'process',
          shape: DECISION_HINT_RE.test(txt) ? 'diamond' : idx === 0 ? 'terminator' : 'rounded',
          color: idx === 0 ? '#F5F2FF' : '#FFFFFF',
          text_align: 'center',
        }));
        const edges: FlowchartEdge[] = nodes.slice(0, -1).map((n, idx) => ({
          id: `E${idx + 1}`,
          source: n.id,
          target: nodes[idx + 1].id,
          label: '',
        }));
        flowcharts.push({
          id: `fc-${blk.id}`,
          title: `${currentSection} Process`,
          sourceBlockId: blk.id,
          sourceSection: currentSection,
          diagramKind: 'flowchart',
          orientation: 'horizontal',
          nodes,
          edges,
          reason: 'Process workflow sequence detected in narrative paragraph.',
        });
      }
    }
  }

  return { datasets, flowcharts };
}

/** Parse CSV text (header row + labels column + one or more numeric value columns) without fabricating values. */
export function parseCsvChartData(csvText: string): {
  labels: string[];
  series: ChartSeries[];
  xValues?: number[];
  error?: string;
} {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    return { labels: [], series: [], error: 'CSV must include a header row and at least one data row.' };
  }

  const splitRow = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitRow(lines[0]);
  if (headers.length < 2) {
    return { labels: [], series: [], error: 'CSV needs at least 2 columns (Category/Label and a numeric Value).' };
  }

  const rows = lines.slice(1).map(splitRow);
  const labels = rows.map((r, i) => r[0] || `Row ${i + 1}`);
  const series: ChartSeries[] = [];

  for (let col = 1; col < headers.length; col += 1) {
    const vals = rows.map((r) => parseNumberToken(r[col] || '') ?? 0);
    series.push({ name: headers[col] || `Series ${col}`, values: vals });
  }

  if (series.length === 0) {
    return { labels: [], series: [], error: 'No numeric series columns found in CSV.' };
  }

  return {
    labels,
    series,
    xValues: series.length >= 2 ? series[0].values : undefined,
  };
}
