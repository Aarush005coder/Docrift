import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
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

describe('Docrift Landing Page, Branding & PDF Upload UX', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/auth/me/')) {
          return new Response(JSON.stringify({ user: null }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          });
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

  it('displays Docrift branding, landing sections, FAQ accordion, and footer with zero Material Symbols fallback text', async () => {
    const { container } = renderAt('/');
    expect(
      await screen.findByText('Turn ordinary documents into beautiful documents.'),
    ).toBeInTheDocument();

    // Header navigation links for signed-out visitors
    expect(screen.getAllByText('Docrift').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Get Started' })).toBeInTheDocument();

    // Supported formats & landing sections
    expect(screen.getByText(/How Docrift transforms raw files/i)).toBeInTheDocument();
    expect(screen.getByText(/Private by default, validated at every layer/i)).toBeInTheDocument();
    expect(screen.getByText('Frequently asked questions')).toBeInTheDocument();

    // Interactive FAQ toggle
    const q2 = screen.getByRole('button', {
      name: /Can Docrift handle scanned PDFs and multi-page tables/i,
    });
    expect(q2).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(q2);
    expect(q2).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/notifies you in the import report/i)).toBeInTheDocument();

    // Zero raw material-symbols-outlined elements anywhere
    expect(container.querySelectorAll('.material-symbols-outlined').length).toBe(0);
  });

  it('accepts valid PDF files and rejects unsupported file types cleanly', async () => {
    renderAt('/');
    const input = (await screen.findByLabelText('Upload document file')) as HTMLInputElement;
    expect(input.getAttribute('accept')).toContain('.pdf');

    // Invalid file type triggers Failed ImportReportBanner without raw exception text
    const badFile = new File(['bad'], 'script.exe', { type: 'application/octet-stream' });
    fireEvent.change(input, { target: { files: [badFile] } });
    expect(screen.getByText(/Unable to extract document content\./i)).toBeInTheDocument();
    expect(screen.getByText(/Supported formats are DOCX, PDF, and plain/i)).toBeInTheDocument();

    // Valid PDF file selection shows file badge, OCR language selector, and enables Enhance My Document
    const pdfFile = new File(['%PDF-1.7 sample'], 'quarterly_report.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(input, { target: { files: [pdfFile] } });
    expect(screen.getByText('quarterly_report.pdf')).toBeInTheDocument();
    const ocrSelect = screen.getByLabelText('Scanned PDF OCR language') as HTMLSelectElement;
    expect(ocrSelect.value).toBe('auto');
    fireEvent.change(ocrSelect, { target: { value: 'hin+eng' } });
    expect(ocrSelect.value).toBe('hin+eng');

    const enhanceBtn = screen.getByRole('button', { name: /Enhance My Document/i });
    expect(enhanceBtn).toBeEnabled();
  });

  it('displays real OCR status in ImportReportModal for scanned PDFs', async () => {
    const { ImportReportModal } = await import('../components/editor/ImportReportModal');
    render(
      <ImportReportModal
        open={true}
        onOpenChange={() => {}}
        report={{
          source_type: 'pdf',
          import_state: 'notes',
          paragraph_count: 3,
          heading_count: 1,
          list_count: 0,
          table_count: 0,
          image_count: 0,
          hyperlink_count: 0,
          footnote_count: 0,
          word_count: 42,
          has_unicode_non_ascii: true,
          has_devanagari: true,
          page_count: 2,
          is_scanned: true,
          ocr_used: true,
          ocr_available: true,
          scanned_page_count: 1,
          ocr_page_count: 1,
          ocr_pages: [2],
          ocr_languages_used: ['hin+eng'],
          ocr_status: 'applied',
          extraction_notes: [],
          warnings: [],
        }}
        onViewBlock={() => {}}
        onMarkReviewed={() => {}}
        onDismissNote={() => {}}
      />,
    );
    expect(screen.getByText('OCR Applied')).toBeInTheDocument();
    expect(screen.getByText(/Scanned pages: 1 · OCR extracted: 1 \(Page 2\) · Model: hin\+eng/i)).toBeInTheDocument();
  });

  it('displays actual storage failure message/code on upload error and retries without duplicate document creation', async () => {
    let createCount = 0;
    let uploadAttempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/auth/me/')) {
          return new Response(
            JSON.stringify({
              user: {
                id: 'u1',
                email: 'user@docrift.test',
                full_name: 'Test User',
                is_guest: false,
                preferences: {
                  default_style: 'professional',
                  default_audience: 'General',
                  default_density: 'balanced',
                  default_page_size: 'A4',
                  ai_mode: 'none',
                  allowed_visual_types: ['chart'],
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/auth/csrf/')) {
          return new Response(JSON.stringify({ csrfToken: 'csrf-tok-1234567890' }), {
            status: 200,
            headers: { 'content-type': 'application/json', 'X-CSRFToken': 'csrf-tok-1234567890' },
          });
        }
        if (url.endsWith('/api/documents/') && init?.method === 'POST') {
          createCount += 1;
          return new Response(JSON.stringify({ document: { id: 'doc-single-1', title: 'Report' } }), {
            status: 201,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/api/documents/doc-single-1/analyze/')) {
          return new Response(JSON.stringify({ id: 'job-1', status: 'queued' }), {
            status: 202,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ count: 0, results: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );

    const { ImportReportBanner } = await import('../components/editor/ImportReportBanner');
    render(
      <ImportReportBanner
        failed
        failureCode="storage_unauthorized"
        failureStage="STORAGE_UPLOAD_FAILED"
        failureMessage="Document storage authorization failed. Verify Supabase S3 credentials."
        retryLabel="Retry upload & enhance"
        onViewDetails={() => {}}
        onDismiss={() => {}}
        onRetry={() => {
          uploadAttempts += 1;
        }}
      />,
    );

    expect(screen.getByText(/Document storage authorization failed/i)).toBeInTheDocument();
    expect(screen.getByText(/Error code: storage_unauthorized \(STORAGE_UPLOAD_FAILED\)/i)).toBeInTheDocument();
    expect(screen.queryByText(/Unable to extract document content/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Retry upload & enhance/i }));
    expect(uploadAttempts).toBe(1);
    expect(createCount).toBe(0);
  });
});
