import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../features/auth/AuthProvider';
import { DocumentEditorPage } from '../pages/DocumentEditorPage';

function renderEditor() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <MemoryRouter initialEntries={['/documents/doc-hdr-1/editor']}>
          <Routes>
            <Route path="/documents/:id/editor" element={<DocumentEditorPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('Visual Studio — 5 Equal Tabs, 16 Chart Types, 16 Diagram Patterns', () => {
  const saveCalls: Array<{
    blocks: Array<{ id: string; type: string; visual_spec?: Record<string, unknown> }>;
  }> = [];

  beforeEach(() => {
    localStorage.setItem('dp_tour_done', '1');
    saveCalls.length = 0;

    let currentVersion = 1;
    let currentBlocks = [
      { id: 'h-1', type: 'heading', level: 1, text: 'Regional Solar Operations' },
      {
        id: 'p-1',
        type: 'paragraph',
        text: 'Step 1: Collect telemetry readings. Next verify quality gate. Finally publish report.',
      },
      {
        id: 'tbl-1',
        type: 'table',
        text: 'Regional Output',
        has_header: true,
        rows: [
          ['Region', 'MWh', 'Target'],
          ['North', '120', '110'],
          ['South', '185', '170'],
          ['West', '145', '150'],
        ],
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || 'GET';

        if (url.includes('/api/auth/me/')) {
          return new Response(
            JSON.stringify({
              user: {
                id: 'u-1',
                email: 'editor@example.com',
                full_name: 'Editor User',
                is_guest: false,
                preferences: {
                  default_style: 'professional',
                  default_density: 'balanced',
                  default_page_size: 'A4',
                  allowed_visual_types: ['chart', 'flowchart'],
                  ai_mode: 'none',
                  ui_theme: 'light',
                  appearance_json: { theme_mode: 'light' },
                  onboarding_completed: true,
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        if (url.includes('/content/') && method === 'GET') {
          return new Response(
            JSON.stringify({
              document_id: 'doc-hdr-1',
              title: 'Operations Brief',
              version_number: currentVersion,
              content_json: {
                schema_version: '1.0',
                title: 'Operations Brief',
                blocks: currentBlocks,
              },
              import_report: { warnings: [] },
              theme: { style_key: 'professional', name: 'Professional', tokens_json: {} },
              preferences: {},
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        if (url.includes('/content/') && method === 'PUT') {
          const body = JSON.parse(String(init?.body || '{}'));
          currentVersion += 1;
          currentBlocks = body.content_json.blocks;
          saveCalls.push({ blocks: currentBlocks });
          return new Response(
            JSON.stringify({
              version_number: currentVersion,
              content_json: {
                schema_version: '1.0',
                title: 'Operations Brief',
                blocks: currentBlocks,
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        return new Response(JSON.stringify({ count: 0, results: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('displays 5 equal tabs, progressive disclosure for all 16 charts, CSV mapping, Properties editing, and Undo/Redo', async () => {
    renderEditor();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Operations Brief' })).toBeInTheDocument(),
    );

    const tablist = screen.getByRole('tablist', { name: 'Inspector sections' });
    expect(tablist).toHaveClass('grid-cols-5');
    for (const tabLabel of ['Suggestions', 'Images', 'Charts', 'Flowcharts', 'Properties']) {
      expect(within(tablist).getByRole('tab', { name: new RegExp(`^${tabLabel}$`) })).toBeInTheDocument();
    }

    const addChartBtn = screen.getByRole('button', { name: 'Add Chart' });
    fireEvent.click(addChartBtn);

    expect(addChartBtn).toHaveAttribute('aria-pressed', 'true');
    expect(within(tablist).getByRole('tab', { name: /^Charts$/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    const catalogGrid = screen.getByLabelText('16 chart type options');
    expect(within(catalogGrid).getAllByRole('button')).toHaveLength(16);

    // Search filter narrows 16-chart catalog cleanly
    fireEvent.change(screen.getByLabelText('Search chart types'), { target: { value: 'Waterfall' } });
    expect(within(catalogGrid).getAllByRole('button')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Search chart types'), { target: { value: '' } });

    // Select Grouped Bar Chart (switches cleanly to Step 2 Configuration view)
    fireEvent.click(screen.getByRole('button', { name: /Grouped Bar Chart/i }));
    expect(screen.getByLabelText('Chart subtitle input')).toBeInTheDocument();

    // Load grounded document data from tbl-1 & check CSV upload column mapping
    fireEvent.click(screen.getByRole('button', { name: 'Doc Data' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select Dataset' }));
    expect(screen.getByLabelText('Chart title input')).toHaveValue('Regional Output');

    fireEvent.click(screen.getByRole('button', { name: 'Upload CSV' }));
    fireEvent.change(screen.getByLabelText('Paste CSV data'), {
      target: { value: 'Quarter,Revenue,Target,Size\nQ1,120,100,15\nQ2,165,140,22\nQ3,190,175,28' },
    });
    expect(screen.getByLabelText('CSV label column')).toBeInTheDocument();
    expect(screen.getByLabelText('CSV bubble size column')).toBeInTheDocument();

    // Generate & Insert into Document -> automatically opens Properties tab on inserted visual!
    fireEvent.click(screen.getByRole('button', { name: 'Generate Chart' }));
    fireEvent.click(screen.getByRole('button', { name: 'Insert into Document' }));

    await waitFor(() => expect(saveCalls.length).toBeGreaterThanOrEqual(1));
    expect(within(tablist).getByRole('tab', { name: /^Properties$/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    const inserted = saveCalls[saveCalls.length - 1].blocks.find((b) => b.type === 'chart');
    expect(inserted?.visual_spec?.chart_type).toBe('grouped_bar');

    // Duplicate & Undo via Properties + Header
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    await waitFor(() =>
      expect(saveCalls[saveCalls.length - 1].blocks.filter((b) => b.type === 'chart').length).toBe(2),
    );
    fireEvent.click(screen.getByLabelText('Undo last change'));
    await waitFor(() =>
      expect(saveCalls[saveCalls.length - 1].blocks.filter((b) => b.type === 'chart').length).toBe(1),
    );
  });

  it('opens 16-pattern Flowcharts catalog, creates Swimlane & Multi-Level Branching diagrams, switches patterns losslessly, and inserts editable diagram', async () => {
    renderEditor();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Operations Brief' })).toBeInTheDocument(),
    );

    const addFlowBtn = screen.getByRole('button', { name: 'Add Flowchart' });
    fireEvent.click(addFlowBtn);
    expect(addFlowBtn).toHaveAttribute('aria-pressed', 'true');

    const patternGrid = screen.getByLabelText('16 flowchart type options');
    expect(within(patternGrid).getAllByRole('button')).toHaveLength(16);

    // Pick Swimlane Flowchart
    fireEvent.click(screen.getByRole('button', { name: /Swimlane Flowchart/i }));
    expect(screen.getByLabelText('Sidebar node shape')).toBeInTheDocument();

    // Switch orientation Horizontal -> Vertical -> Auto
    fireEvent.click(screen.getByLabelText('Sidebar Vertical orientation'));
    expect(screen.getByLabelText('Sidebar Vertical orientation')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByLabelText('Sidebar Auto orientation'));
    expect(screen.getByLabelText('Sidebar Auto orientation')).toHaveAttribute('aria-pressed', 'true');

    // Add child branches, sibling, and lossless pattern switch preserving node count
    fireEvent.click(screen.getByRole('button', { name: '+ Child Node' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Sibling Node' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Database' }));

    fireEvent.change(screen.getByLabelText('Switch diagram pattern'), {
      target: { value: 'multi_level_branching' },
    });
    expect(screen.getByText(/Switched to Multi-Level Branching/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Generate Flowchart' }));
    fireEvent.click(screen.getByRole('button', { name: 'Insert into Document' }));

    await waitFor(() =>
      expect(saveCalls.some((c) => c.blocks.some((b) => b.type === 'flowchart'))).toBe(true),
    );
    const fcBlock = saveCalls[saveCalls.length - 1].blocks.find((b) => b.type === 'flowchart');
    expect(fcBlock?.visual_spec?.diagram_pattern).toBe('multi_level_branching');
    expect((fcBlock?.visual_spec?.nodes as unknown[])?.length).toBeGreaterThanOrEqual(7);
  });
});
