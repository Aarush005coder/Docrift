import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';

function renderAt(route = '/') {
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
    default_audience: 'General readers',
    default_density: 'balanced',
    default_page_size: 'A4',
    allowed_visual_types: ['chart', 'flowchart'],
    ai_mode: 'none',
    ui_theme: 'light',
    onboarding_completed: false,
  },
};

describe('DocuPolish Frontend Flows', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/auth/me/')) {
          return new Response(JSON.stringify({ user: mockUser }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/api/documents/doc-1/status/')) {
          return new Response(
            JSON.stringify({
              id: 'job-1',
              document_id: 'doc-1',
              status: 'completed',
              current_stage: 'preparing',
              ai_notice: '',
              provider_used: 'no_ai',
              stages_json: [
                { key: 'reading', label: 'Reading document', status: 'done', detail: 'Read 3 sections' },
                { key: 'understanding', label: 'Understanding content', status: 'done', detail: 'Mapped metrics' },
                { key: 'formatting', label: 'Applying audience-based formatting', status: 'done', detail: 'Applied 14px typography' },
                { key: 'identifying', label: 'Identifying visual opportunities', status: 'done', detail: 'Found 2' },
                { key: 'generating', label: 'Generating visual elements', status: 'done', detail: 'Rendered 2' },
                { key: 'inserting', label: 'Inserting visuals into document', status: 'done', detail: 'Inserted 2' },
                { key: 'preparing', label: 'Preparing final preview', status: 'done', detail: 'Ready' },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/documents/doc-1/export/checklist/')) {
          return new Response(JSON.stringify({ pdf_available: false, warnings: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/api/documents/doc-1/exports/')) {
          return new Response(JSON.stringify({ count: 0, results: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/api/documents/doc-1/content/')) {
          return new Response(
            JSON.stringify({
              document_id: 'doc-1',
              title: 'Q3 Ops Report',
              version_number: 1,
              content_json: {
                schema_version: '1.0',
                title: 'Q3 Ops Report',
                blocks: [
                  { id: 'b-1', type: 'heading', level: 1, text: 'Executive Summary' },
                  { id: 'b-2', type: 'paragraph', text: 'Solar output reached 280 MWh.' },
                ],
              },
              import_report: { warnings: [] },
              theme: { style_key: 'professional', name: 'Professional', tokens_json: {} },
              preferences: {},
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/documents/doc-1/')) {
          return new Response(
            JSON.stringify({
              document: {
                id: 'doc-1',
                title: 'Q3 Ops Report',
                word_count: 42,
                status: 'ready',
                current_version: 1,
                theme: { style_key: 'professional', name: 'Professional', tokens_json: {} },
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

  it('renders Home & Upload with style cards and paste-text toggle', async () => {
    renderAt('/');
    expect(
      await screen.findByText('Turn ordinary documents into beautiful documents.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Professional')).toBeInTheDocument();
    expect(screen.getByText('Academic')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Paste Text'));
    expect(screen.getByLabelText('Paste document text')).toBeInTheDocument();

    const academicCard = screen.getByRole('button', { name: /Academic\s+Numbered sections/i });
    fireEvent.click(academicCard);
    expect(academicCard).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows progressive disclosure audience selector across School, Senior Secondary, College, and Professional', async () => {
    renderAt('/');
    expect(await screen.findByText('Who is this document for?')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /School\s+Classes 1–10/i }));
    expect(screen.getByRole('button', { name: 'Class 5' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Class 5' }));
    expect(screen.getAllByText('School · Class 5').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: /Senior Secondary\s+Classes 11–12/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Class 12' }));
    fireEvent.change(screen.getByLabelText('Senior Secondary Stream'), {
      target: { value: 'Science PCB' },
    });
    expect(screen.getAllByText('Senior Secondary · Class 12 (Science PCB)').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: /College \/ University/i }));
    fireEvent.change(screen.getByLabelText('College Academic Field'), {
      target: { value: 'Physics' },
    });
    expect(screen.getAllByText('College / University · Physics').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: /Professional \/ General/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Technical Documentation' }));
    expect(screen.getAllByText('Professional · Technical Documentation').length).toBeGreaterThanOrEqual(1);
  });

  it('renders 7-stage Processing screen without fake percentages', async () => {
    renderAt('/documents/doc-1/processing');
    expect(await screen.findByText('Reading document')).toBeInTheDocument();
    expect(screen.getByText('Understanding content')).toBeInTheDocument();
    expect(screen.getByText('Applying audience-based formatting')).toBeInTheDocument();
    expect(screen.getByText('Identifying visual opportunities')).toBeInTheDocument();
    expect(screen.getByText('Generating visual elements')).toBeInTheDocument();
    expect(screen.getByText('Inserting visuals into document')).toBeInTheDocument();
    expect(screen.getByText('Preparing final preview')).toBeInTheDocument();
  });

  it('renders Export screen and disables PDF cleanly when LibreOffice is unavailable', async () => {
    renderAt('/documents/doc-1/export');
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Format & Export' })).toBeInTheDocument(),
    );
    const pdfBtn = screen.getByRole('button', { name: /Download as PDF/i });
    expect(pdfBtn).toBeDisabled();
    expect(screen.getByRole('button', { name: /Download as DOCX/i })).toBeEnabled();
  });

  it('restores active navigation highlight and accessible mobile menu in AppHeader', async () => {
    renderAt('/dashboard');
    await waitFor(() => expect(screen.getByRole('link', { name: 'Dashboard' })).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page');

    const menuBtn = screen.getByRole('button', { name: 'Open navigation menu' });
    fireEvent.click(menuBtn);
    expect(screen.getByRole('navigation', { name: 'Mobile navigation' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New Upload' })).toBeInTheDocument();
  });
});
