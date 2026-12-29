import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';

function renderExportRoute(route = '/documents/doc-fmt/export') {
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
  id: 'u-1',
  email: 'tester@example.com',
  full_name: 'Tester',
  is_guest: false,
  date_joined: '2026-12-14T00:00:00Z',
  cloud_consent_granted: false,
  preferences: {
    default_style: 'professional',
    default_audience: 'School · Class 8',
    default_density: 'balanced',
    default_page_size: 'A4',
    allowed_visual_types: ['chart', 'flowchart'],
    ai_mode: 'none',
    ui_theme: 'light',
    onboarding_completed: true,
  },
};

const mockContent = {
  schema_version: '1.0',
  title: 'Solar Operations Brief',
  blocks: [
    {
      id: 'blk-h1',
      type: 'heading',
      level: 1,
      text: '1. Solar Overview',
      origin: 'original',
    },
    {
      id: 'blk-p1',
      type: 'paragraph',
      text: 'Solar capacity increased 24% across regional hubs during Q3.',
      origin: 'original',
    },
    {
      id: 'blk-tbl',
      type: 'table',
      text: 'Facility Table',
      rows: [
        ['Hub', 'Output'],
        ['North', '140 MWh'],
      ],
      has_header: true,
      origin: 'original',
    },
  ],
};

describe('Export Page Formatting Workspace', () => {
  let savedPayloads: Array<Record<string, unknown>> = [];

  beforeEach(() => {
    sessionStorage.clear();
    savedPayloads = [];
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
        if (url.includes('/api/documents/doc-fmt/content/')) {
          if (method === 'PUT') {
            const parsed = JSON.parse(String(init?.body || '{}'));
            savedPayloads.push(parsed);
            return new Response(
              JSON.stringify({
                version_number: Number(parsed.version_number || 1) + 1,
                content_json: parsed.content_json,
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          return new Response(
            JSON.stringify({
              document_id: 'doc-fmt',
              title: 'Solar Operations Brief',
              version_number: 2,
              content_json: mockContent,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/documents/doc-fmt/export/checklist/')) {
          return new Response(JSON.stringify({ pdf_available: true, warnings: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/api/documents/doc-fmt/exports/')) {
          return new Response(JSON.stringify({ count: 0, results: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/api/documents/doc-fmt/')) {
          return new Response(
            JSON.stringify({
              document: {
                id: 'doc-fmt',
                title: 'Solar Operations Brief',
                original_filename: 'solar.docx',
                source_type: 'docx',
                file_size_bytes: 1200,
                word_count: 14,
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
                  audience: 'School · Class 8',
                  page_size: 'A4',
                  page_margins: 'standard',
                },
                current_version: 2,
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
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders 5 formatting tabs, collapses/expands the wider right sidebar, and keeps element inspectors working', async () => {
    renderExportRoute();

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Format & Export' })).toBeInTheDocument();
    });

    const rightAside = screen.getByLabelText('Export settings and download');
    expect(rightAside.className).toContain('lg:w-[384px]');

    // Verify all 5 formatting tabs exist & switch cleanly
    expect(screen.getByRole('tab', { name: 'Text' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Para' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Style' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Layout' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Page' })).toBeInTheDocument();

    // Font family, size, style, highlight controls present in Text tab
    expect(screen.getByLabelText('Font family')).toBeInTheDocument();
    expect(screen.getByLabelText('Font size in points')).toBeInTheDocument();
    expect(screen.getByLabelText('Bold')).toBeInTheDocument();
    expect(screen.getByLabelText('Superscript')).toBeInTheDocument();

    // Switch to Para tab
    fireEvent.click(screen.getByRole('tab', { name: 'Para' }));
    expect(screen.getByLabelText('Align Center')).toBeInTheDocument();
    expect(screen.getByLabelText('Justify')).toBeInTheDocument();
    expect(screen.getByLabelText('Left indent points')).toBeInTheDocument();

    // Switch to Style tab
    fireEvent.click(screen.getByRole('tab', { name: 'Style' }));
    expect(screen.getByText('Heading 1')).toBeInTheDocument();
    expect(screen.getByText('Callout')).toBeInTheDocument();

    // Switch to Page tab and pick Custom size
    fireEvent.click(screen.getByRole('tab', { name: 'Page' }));
    fireEvent.change(screen.getByLabelText('Export page size'), { target: { value: 'Custom' } });
    expect(screen.getByLabelText('Custom page width mm')).toBeInTheDocument();

    // Collapse right sidebar and verify reopen button appears
    fireEvent.click(screen.getByLabelText('Collapse right sidebar'));
    expect(screen.getByLabelText('Open formatting and export sidebar')).toBeInTheDocument();
    expect(sessionStorage.getItem('docupolish_export_right_sidebar_open')).toBe('false');

    // Reopen right sidebar cleanly
    fireEvent.click(screen.getByLabelText('Open formatting and export sidebar'));
    expect(sessionStorage.getItem('docupolish_export_right_sidebar_open')).toBe('true');

    // Select table element inside center document and verify table inspector controls appear
    fireEvent.click(screen.getByText('140 MWh'));
    expect(screen.getByText('+ Add Row')).toBeInTheDocument();
    fireEvent.click(screen.getByText('+ Add Row'));

    await waitFor(
      () => {
        expect(savedPayloads.length).toBeGreaterThanOrEqual(1);
      },
      { timeout: 2000 },
    );
  });
});
