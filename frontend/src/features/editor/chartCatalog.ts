import type { ChartSeries, ChartTypeKey } from '../../types/docupolish';

export type ChartCategoryKey = 'all' | 'comparison' | 'trend' | 'distribution' | 'relationship';

export interface ChartCatalogEntry {
  key: ChartTypeKey;
  name: string;
  category: Exclude<ChartCategoryKey, 'all'>;
  description: string;
  supportsMultiSeries: boolean;
}

export const CHART_CATEGORIES: Array<{ key: ChartCategoryKey; label: string }> = [
  { key: 'all', label: 'All (16)' },
  { key: 'comparison', label: 'Comparison' },
  { key: 'trend', label: 'Trend' },
  { key: 'distribution', label: 'Distribution' },
  { key: 'relationship', label: 'Relationship' },
];

export const CHART_CATALOG: ChartCatalogEntry[] = [
  // A. COMPARISON CHARTS (1-4)
  {
    key: 'bar',
    name: 'Vertical Bar Chart',
    category: 'comparison',
    description: 'Compare values across categories; supports multiple series.',
    supportsMultiSeries: true,
  },
  {
    key: 'horizontal_bar',
    name: 'Horizontal Bar Chart',
    category: 'comparison',
    description: 'Compare categories with longer labels cleanly side by side.',
    supportsMultiSeries: true,
  },
  {
    key: 'grouped_bar',
    name: 'Grouped Bar Chart',
    category: 'comparison',
    description: 'Compare multiple series inside each category cluster.',
    supportsMultiSeries: true,
  },
  {
    key: 'stacked_bar',
    name: 'Stacked Bar Chart',
    category: 'comparison',
    description: 'Show category totals alongside their component breakdown.',
    supportsMultiSeries: true,
  },
  // B. TREND CHARTS (5-7)
  {
    key: 'line',
    name: 'Line Chart',
    category: 'trend',
    description: 'Track numeric changes over ordered time or steps.',
    supportsMultiSeries: true,
  },
  {
    key: 'area',
    name: 'Area Chart',
    category: 'trend',
    description: 'Highlight trend trajectory and volume magnitude over time.',
    supportsMultiSeries: true,
  },
  {
    key: 'stacked_area',
    name: 'Stacked Area Chart',
    category: 'trend',
    description: 'Show cumulative contributions of series across an axis.',
    supportsMultiSeries: true,
  },
  // C. DISTRIBUTION CHARTS (8-11)
  {
    key: 'pie',
    name: 'Pie Chart',
    category: 'distribution',
    description: 'Show proportional slices of a complete 100% whole.',
    supportsMultiSeries: false,
  },
  {
    key: 'donut',
    name: 'Donut Chart',
    category: 'distribution',
    description: 'Proportional breakdown with a central total metric.',
    supportsMultiSeries: false,
  },
  {
    key: 'histogram',
    name: 'Histogram',
    category: 'distribution',
    description: 'Show frequency distribution across continuous value bins.',
    supportsMultiSeries: false,
  },
  {
    key: 'box_plot',
    name: 'Box Plot',
    category: 'distribution',
    description: 'Display statistical spread, median, and quartile bounds.',
    supportsMultiSeries: true,
  },
  // D. RELATIONSHIP AND ADVANCED CHARTS (12-16)
  {
    key: 'scatter',
    name: 'Scatter Plot',
    category: 'relationship',
    description: 'Inspect correlation between two numerical variables.',
    supportsMultiSeries: false,
  },
  {
    key: 'bubble',
    name: 'Bubble Chart',
    category: 'relationship',
    description: 'Plot X and Y variables plus a third bubble size variable.',
    supportsMultiSeries: true,
  },
  {
    key: 'heatmap',
    name: 'Heatmap',
    category: 'relationship',
    description: 'Show matrix intensity across rows and columns by colour.',
    supportsMultiSeries: true,
  },
  {
    key: 'waterfall',
    name: 'Waterfall Chart',
    category: 'relationship',
    description: 'Trace cumulative positive and negative changes to a total.',
    supportsMultiSeries: false,
  },
  {
    key: 'radar',
    name: 'Radar Chart',
    category: 'relationship',
    description: 'Compare multiple numerical dimensions across axes.',
    supportsMultiSeries: true,
  },
];

export interface ChartReadinessResult {
  ready: boolean;
  warnings: string[];
  missing: string[];
}

export function evaluateChartDataReadiness(
  chartType: ChartTypeKey,
  labels: string[],
  series: ChartSeries[],
  xValues?: number[],
  sizes?: number[],
): ChartReadinessResult {
  const missing: string[] = [];
  const warnings: string[] = [];

  if (labels.length === 0 || series.length === 0) {
    missing.push('Provide at least 1 label and 1 numeric series column.');
  }
  const allNumbers = series.flatMap((s) => s.values);

  if (chartType === 'grouped_bar' || chartType === 'stacked_bar' || chartType === 'stacked_area') {
    if (series.length < 2) {
      warnings.push('Single series loaded; add a second numeric column (+ Add Column) to compare/stack multiple series.');
    }
  }
  if (chartType === 'pie' || chartType === 'donut') {
    if (allNumbers.some((v) => v < 0)) {
      missing.push('Pie and Donut charts require non-negative values.');
    }
  }
  if (chartType === 'histogram') {
    if (allNumbers.length < 4) {
      missing.push('Histogram needs at least 4 numeric observations to compute frequency bins.');
    }
  }
  if (chartType === 'box_plot') {
    if (allNumbers.length < 4) {
      missing.push('Box Plot needs at least 4 numeric values per distribution to calculate quartiles.');
    }
  }
  if (chartType === 'scatter') {
    const hasX = (xValues && xValues.length >= labels.length) || series.length >= 2 || labels.length >= 2;
    if (!hasX) {
      missing.push('Scatter Plot needs X coordinates (numeric X column or 2nd series) and Y values.');
    }
  }
  if (chartType === 'bubble') {
    const hasSize = (sizes && sizes.length >= labels.length) || series.length >= 2;
    if (!hasSize) {
      missing.push('Bubble Chart requires a 2nd/Size numeric column in addition to X and Y values.');
    }
  }
  if (chartType === 'heatmap') {
    if (series.length < 2 || labels.length < 2) {
      warnings.push('Heatmap works best with a matrix of at least 2 rows and 2 numeric columns.');
    }
  }
  if (chartType === 'radar' && labels.length < 3) {
    missing.push('Radar Chart requires at least 3 axes/categories.');
  }

  return { ready: missing.length === 0, warnings, missing };
}

export function parseCsvRawTable(csvText: string): {
  headers: string[];
  rows: string[][];
  error?: string;
} {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    return { headers: [], rows: [], error: 'CSV must contain a header row and at least 1 data row.' };
  }

  const splitRow = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') quoted = !quoted;
      else if (ch === ',' && !quoted) {
        out.push(cur.trim());
        cur = '';
      } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitRow(lines[0]);
  if (headers.length < 2) {
    return { headers: [], rows: [], error: 'CSV must have at least 2 columns.' };
  }
  const rows = lines.slice(1).map(splitRow);
  return { headers, rows };
}
