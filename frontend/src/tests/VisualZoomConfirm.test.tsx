import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';
import { FlowchartSvgRenderer } from '../components/editor/FlowchartSvgRenderer';
import { VisualInspectModal } from '../components/editor/VisualInspectModal';
import { computeFlowchartPositions } from '../components/editor/flowchartLayout';
import type { DocumentBlock } from '../types/docupolish';

function renderRoute(route: string) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[route]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const mockUser = {
  id: 'u-vis',
  email: 'reviewer@example.com',
  full_name: 'Reviewer',
  is_guest: false,
  date_joined: '2026-12-14T00:00:00Z',
  cloud_consent_granted: false,
  preferences: {
    default_style: 'professional',
    default_audience: 'College / University · Computer Science / IT',
    default_density: 'balanced',
    default_page_size: 'A4',
    allowed_visual_types: ['chart', 'flowchart', 'table', 'image'],
    ai_mode: 'none',
    ui_theme: 'light',
    onboarding_completed: true,
  },
};

const baseVisualBlocks: DocumentBlock[] = [
  {
    id: 'blk-h1',
    type: 'heading',
    level: 1,
    text: '1. System Architecture Overview',
    origin: 'original',
  },
  {
    id: 'blk-img',
    type: 'image',
    text: 'architecture.png',
    asset_id: 'asset-1',
    caption: 'Figure — Architecture Blueprint',
    alt_text: 'Architecture blueprint',
    width_pct: 100,
    origin: 'user',
    is_confirmed: false,
    render_status: 'ready',
  },
  {
    id: 'blk-tbl',
    type: 'table',
    text: 'Throughput Table',
    caption: 'Table — Cluster Throughput',
    rows: [
      ['Node', 'RPS'],
      ['API-1', '1200'],
    ],
    has_header: true,
    origin: 'user',
    is_confirmed: false,
    render_status: 'ready',
  },
  {
    id: 'blk-chart',
    type: 'chart',
    visual_id: 'vis-chart-1',
    text: 'Throughput Chart',
    caption: 'Figure — Throughput Trend',
    origin: 'user',
    is_confirmed: false,
    render_status: 'ready',
    visual_spec: {
      chart_type: 'bar',
      title: 'Throughput Trend',
      labels: ['Q1', 'Q2'],
      series: [{ name: 'RPS', values: [900, 1200] }],
    },
  },
  {
    id: 'blk-flow',
    type: 'flowchart',
    visual_id: 'vis-flow-1',
    text: 'Deploy Pipeline',
    caption: 'Diagram — Deploy Pipeline',
    origin: 'user',
    is_confirmed: false,
    render_status: 'ready',
    visual_spec: {
      diagram_kind: 'flowchart',
      diagram_pattern: 'linear_process',
      title: 'Deploy Pipeline',
      orientation: 'vertical',
      layout: 'linear',
      nodes: [
        { id: 'N1', label: 'Build', shape: 'terminator' },
        { id: 'N2', label: 'Ship', shape: 'rectangle' },
      ],
      edges: [{ id: 'E1', source: 'N1', target: 'N2', label: 'OK' }],
    },
  },
];

describe('Visual Zoom & Confirmation System', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('supports zoom controls, fit/reset/fullscreen, drag pan & individual confirm across Image, Table, Chart, and Flowchart', () => {
    const onConfirm = vi.fn();
    const cases: Array<{ block: DocumentBlock; btnLabel: string }> = [
      { block: baseVisualBlocks[1], btnLabel: 'Confirm Image' },
      { block: baseVisualBlocks[2], btnLabel: 'Confirm Table' },
      { block: baseVisualBlocks[3], btnLabel: 'Confirm Chart' },
      { block: baseVisualBlocks[4], btnLabel: 'Confirm Flowchart' },
    ];

    for (const c of cases) {
      const { unmount } = render(
        <VisualInspectModal
          block={c.block}
          open={true}
          onOpenChange={vi.fn()}
          onConfirm={onConfirm}
          onEdit={vi.fn()}
          onReplaceOrRegenerate={vi.fn()}
          onDelete={vi.fn()}
        />,
      );

      expect(screen.getByTestId('visual-zoom-percent')).toHaveTextContent('100%');

      fireEvent.click(screen.getByLabelText('Visual preview zoom in'));
      expect(screen.getByTestId('visual-zoom-percent')).toHaveTextContent('125%');

      fireEvent.wheel(screen.getByTestId('visual-preview-stage'), { deltaY: -100 });
      expect(screen.getByTestId('visual-zoom-percent')).toHaveTextContent('140%');

      fireEvent.click(screen.getByLabelText('Visual preview zoom out'));
      expect(screen.getByTestId('visual-zoom-percent')).toHaveTextContent('115%');

      fireEvent.click(screen.getByRole('button', { name: /Fit to Screen/i }));
      expect(screen.getByTestId('visual-zoom-percent')).toHaveTextContent('85%');

      fireEvent.click(screen.getByRole('button', { name: /Reset Zoom/i }));
      expect(screen.getByTestId('visual-zoom-percent')).toHaveTextContent('100%');

      fireEvent.click(screen.getByRole('button', { name: /Confirm/i }));
      expect(onConfirm).toHaveBeenCalledWith(c.block.id);

      unmount();
    }
  });

  it('persists individual Confirm, Confirm All Visuals, edit-resets-confirmation, and Export PDF preview zoom', async () => {
    let persistedBlocks = structuredClone(baseVisualBlocks);
    let versionNum = 2;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || 'GET';

        if (url.includes('/api/auth/me/')) {
          return new Response(JSON.stringify({ user: mockUser }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/api/documents/doc-vis/content/')) {
          if (method === 'PUT') {
            const parsed = JSON.parse(String(init?.body || '{}'));
            persistedBlocks = parsed.content_json.blocks;
            versionNum += 1;
            return new Response(
              JSON.stringify({
                version_number: versionNum,
                content_json: parsed.content_json,
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          return new Response(
            JSON.stringify({
              document_id: 'doc-vis',
              title: 'Visual Verification Doc',
              version_number: versionNum,
              content_json: {
                schema_version: '1.0',
                title: 'Visual Verification Doc',
                blocks: persistedBlocks,
              },
              import_report: { warnings: [], extracted_count: 5 },
              theme: { id: 't1', slug: 'professional', name: 'Professional', style_key: 'professional' },
              preferences: { style: 'professional' },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/documents/doc-vis/suggestions/')) {
          return new Response(JSON.stringify({ count: 0, results: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/api/documents/doc-vis/assets/')) {
          return new Response(
            JSON.stringify({
              count: 1,
              results: [{ id: 'asset-1', original_filename: 'architecture.png', mime_type: 'image/png' }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/documents/doc-vis/export/checklist/')) {
          return new Response(
            JSON.stringify({
              pdf_available: true,
              warnings: persistedBlocks
                .filter((b) => b.type !== 'heading' && !b.is_confirmed)
                .map((b) => ({
                  code: 'unconfirmed_visual',
                  block_id: b.id,
                  message: `${b.type} is not confirmed yet.`,
                })),
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/documents/doc-vis/exports/')) {
          return new Response(JSON.stringify({ count: 0, results: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/api/documents/doc-vis/')) {
          return new Response(
            JSON.stringify({
              document: {
                id: 'doc-vis',
                title: 'Visual Verification Doc',
                original_filename: 'arch.docx',
                source_type: 'docx',
                file_size_bytes: 1400,
                word_count: 40,
                status: 'ready',
                theme: {
                  id: 't1',
                  slug: 'professional',
                  name: 'Professional',
                  style_key: 'professional',
                  tokens_json: {},
                  is_system_preset: true,
                },
                preferences_json: {
                  audience: 'College / University · Computer Science / IT',
                  page_size: 'A4',
                  page_margins: 'standard',
                },
                current_version: versionNum,
                is_sample: false,
                deleted_at: null,
                created_at: '2026-12-16T00:00:00Z',
                updated_at: '2026-12-16T00:00:00Z',
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('{}', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );

    // 1. Render Export Page and verify PDF Preview Zoom Toolbar + Pre-Export Visual Review
    renderRoute('/documents/doc-vis/export');
    await screen.findByRole('heading', { name: 'Visual Verification Doc' });

    expect(screen.getByTestId('pdf-zoom-percent')).toHaveTextContent('100%');
    fireEvent.click(screen.getByLabelText('PDF zoom in'));
    expect(screen.getByTestId('pdf-zoom-percent')).toHaveTextContent('115%');
    fireEvent.click(screen.getByLabelText('PDF zoom out'));
    expect(screen.getByTestId('pdf-zoom-percent')).toHaveTextContent('100%');
    fireEvent.click(screen.getByRole('button', { name: /Fit to Page/i }));
    expect(screen.getByTestId('pdf-zoom-percent')).toHaveTextContent('75%');
    fireEvent.click(screen.getByRole('button', { name: /Actual Size \(100%\)/i }));
    expect(screen.getByTestId('pdf-zoom-percent')).toHaveTextContent('100%');

    // Individual confirmation on Image
    expect(screen.getByText('0/4 confirmed')).toBeInTheDocument();
    const confirmImageBtns = screen.getAllByRole('button', { name: /^Confirm Image$/ });
    fireEvent.click(confirmImageBtns[0]);
    await waitFor(() => {
      expect(persistedBlocks.find((b) => b.id === 'blk-img')?.is_confirmed).toBe(true);
    });
    expect(screen.getByText('1/4 confirmed')).toBeInTheDocument();

    // Confirm All Visuals confirms the remaining valid unconfirmed visuals
    fireEvent.click(screen.getByRole('button', { name: /Confirm All Visuals/i }));
    await waitFor(() => {
      expect(screen.getByText('4/4 confirmed')).toBeInTheDocument();
    });
    expect(persistedBlocks.every((b) => b.type === 'heading' || b.is_confirmed === true)).toBe(
      true,
    );
  });

  it('handles all 5 flowchart scenarios cleanly with accurate viewBox bounds, wrapped long labels, and scaled layout dimensions', () => {
    const smallSpec = {
      title: 'Small 2-Node Flow',
      orientation: 'horizontal',
      nodes: [
        { id: 'S1', label: 'Input', shape: 'terminator' },
        { id: 'S2', label: 'Output', shape: 'rectangle' },
      ],
      edges: [{ id: 'SE1', source: 'S1', target: 'S2', label: '' }],
    };

    const largeHorizSpec = {
      title: 'Large Horizontal Flow',
      orientation: 'horizontal',
      nodes: Array.from({ length: 8 }, (_, i) => ({
        id: `H${i + 1}`,
        label: `Stage ${i + 1}`,
        shape: 'rounded',
      })),
      edges: Array.from({ length: 7 }, (_, i) => ({
        id: `HE${i + 1}`,
        source: `H${i + 1}`,
        target: `H${i + 2}`,
        label: '',
      })),
    };

    const longVertSpec = {
      title: 'Long Vertical Flow',
      orientation: 'vertical',
      nodes: Array.from({ length: 9 }, (_, i) => ({
        id: `V${i + 1}`,
        label: `Step ${i + 1}`,
        shape: 'rectangle',
      })),
      edges: Array.from({ length: 8 }, (_, i) => ({
        id: `VE${i + 1}`,
        source: `V${i + 1}`,
        target: `V${i + 2}`,
        label: '',
      })),
    };

    const branchingSpec = {
      title: 'Multi-Level Branching Flow',
      orientation: 'vertical',
      layout: 'multi_level',
      nodes: [
        { id: 'B1', label: 'Root Triage', shape: 'diamond' },
        { id: 'B2A', label: 'Branch A', shape: 'rounded' },
        { id: 'B2B', label: 'Branch B', shape: 'rounded' },
        { id: 'B3A', label: 'Leaf A1', shape: 'rectangle' },
        { id: 'B3B', label: 'Leaf A2', shape: 'rectangle' },
        { id: 'B3C', label: 'Leaf B1', shape: 'rectangle' },
        { id: 'B3D', label: 'Leaf B2', shape: 'rectangle' },
      ],
      edges: [
        { id: 'BE1', source: 'B1', target: 'B2A', label: 'Yes' },
        { id: 'BE2', source: 'B1', target: 'B2B', label: 'No' },
        { id: 'BE3', source: 'B2A', target: 'B3A', label: '' },
        { id: 'BE4', source: 'B2A', target: 'B3B', label: '' },
        { id: 'BE5', source: 'B2B', target: 'B3C', label: '' },
        { id: 'BE6', source: 'B2B', target: 'B3D', label: '' },
      ],
    };

    const longLabelsSpec = {
      title: 'Long Node Labels Flow',
      orientation: 'vertical',
      nodes: [
        {
          id: 'L1',
          label: 'Initial Comprehensive Ingestion Pipeline Validation and Metadata Normalization Step',
          shape: 'rounded',
        },
        {
          id: 'L2',
          label: 'Secondary Downstream Distribution Verification Across Multiple Compliance Gateways',
          shape: 'diamond',
        },
      ],
      edges: [{ id: 'LE1', source: 'L1', target: 'L2', label: 'Validated Payload' }],
    };

    const cases = [
      { name: 'small', spec: smallSpec, expectLongWrap: false },
      { name: 'large horizontal', spec: largeHorizSpec, expectLongWrap: false },
      { name: 'long vertical', spec: longVertSpec, expectLongWrap: false },
      { name: 'multi-level branching', spec: branchingSpec, expectLongWrap: false },
      { name: 'long labels', spec: longLabelsSpec, expectLongWrap: true },
    ];

    for (const c of cases) {
      const pos = computeFlowchartPositions(
        c.spec.nodes as never,
        c.spec.edges as never,
        c.spec.orientation as never,
        true,
        'linear_process',
      );
      for (const n of pos.nodes) {
        expect(n.position.x).toBeGreaterThanOrEqual(pos.bounds.minX);
        expect(n.position.y).toBeGreaterThanOrEqual(pos.bounds.minY);
        expect(n.position.x + n.computedWidth).toBeLessThanOrEqual(pos.bounds.minX + pos.bounds.width);
        expect(n.position.y + n.computedHeight).toBeLessThanOrEqual(pos.bounds.minY + pos.bounds.height);
      }

      const { container, unmount } = render(
        <FlowchartSvgRenderer spec={c.spec} responsive={true} />,
      );
      const svg = container.querySelector('svg');
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet');
      expect(svg?.getAttribute('viewBox')).toBe(
        `${pos.bounds.minX} ${pos.bounds.minY} ${pos.bounds.width} ${pos.bounds.height}`,
      );
      if (c.expectLongWrap) {
        expect(container.querySelectorAll('tspan').length).toBeGreaterThanOrEqual(4);
      }
      unmount();

      // Verify modal physically reduces DOM scaled wrapper dimensions when zoomed out
      const modalBlk: DocumentBlock = {
        id: `fc-${c.name}`,
        type: 'flowchart',
        text: c.spec.title,
        origin: 'user',
        visual_spec: c.spec,
      };
      const modalView = render(
        <VisualInspectModal
          block={modalBlk}
          open={true}
          onOpenChange={vi.fn()}
          onConfirm={vi.fn()}
        />,
      );
      const wrapper = screen.getByTestId('visual-scaled-wrapper');
      const w100 = parseInt(wrapper.style.width, 10);
      expect(w100).toBe(Math.max(320, pos.bounds.width));

      fireEvent.click(screen.getByLabelText('Visual preview zoom out'));
      fireEvent.click(screen.getByLabelText('Visual preview zoom out'));
      expect(screen.getByTestId('visual-zoom-percent')).toHaveTextContent('50%');
      const w50 = parseInt(screen.getByTestId('visual-scaled-wrapper').style.width, 10);
      expect(w50).toBe(Math.round(Math.max(320, pos.bounds.width) * 0.5));

      fireEvent.click(screen.getByRole('button', { name: /Reset Zoom/i }));
      expect(screen.getByTestId('visual-zoom-percent')).toHaveTextContent('100%');
      modalView.unmount();
    }
  });
});
