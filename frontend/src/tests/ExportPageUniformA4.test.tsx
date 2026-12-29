import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';
import { BASE_DOCUMENT_SETTINGS } from '../features/formatting/formattingCatalog';
import {
  paginateDocumentBlocks,
  resolvePageGeometryPx,
} from '../features/formatting/pageLayout';
import type { DocumentBlock, DocumentFormattingSettings } from '../types/docupolish';

function renderExportRoute(route = '/documents/doc-a4/export') {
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

describe('Uniform A4 Page Dimensions & Height-Budget Pagination', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('enforces exact 210x297mm A4 Portrait and 25mm default margins across short and long documents', () => {
    const geom = resolvePageGeometryPx(BASE_DOCUMENT_SETTINGS);
    expect(geom.widthMm).toBe(210);
    expect(geom.heightMm).toBe(297);
    expect(geom.marginsMm).toEqual({ top: 25, bottom: 25, left: 25, right: 25 });
    expect(geom.widthPx).toBe(794);
    expect(geom.heightPx).toBe(1123);

    const shortBlocks: DocumentBlock[] = [
      { id: 's1', type: 'paragraph', text: 'One short line.', origin: 'original' },
    ];
    const shortPages = paginateDocumentBlocks(shortBlocks, BASE_DOCUMENT_SETTINGS, 'Short');
    expect(shortPages).toHaveLength(1);
    expect(shortPages[0].geometry.widthPx).toBe(794);
    expect(shortPages[0].geometry.heightPx).toBe(1123);

    const longBlocks: DocumentBlock[] = Array.from({ length: 65 }, (_, i) => ({
      id: `l-${i}`,
      type: 'paragraph',
      text: 'Astronomical observations record radiation, orbits, and planetary composition across deep-space probes. '.repeat(3),
      origin: 'original',
    }));
    const longPages = paginateDocumentBlocks(longBlocks, BASE_DOCUMENT_SETTINGS, 'Long Space Report');
    expect(longPages.length).toBeGreaterThanOrEqual(4);
    for (const pg of longPages) {
      expect(pg.geometry.widthMm).toBe(210);
      expect(pg.geometry.heightMm).toBe(297);
      expect(pg.geometry.widthPx).toBe(794);
      expect(pg.geometry.heightPx).toBe(1123);
    }
  });

  it('splits large multi-page tables cleanly while repeating the header row', () => {
    const largeTable: DocumentBlock = {
      id: 'tbl-big',
      type: 'table',
      text: '',
      has_header: true,
      origin: 'original',
      rows: [
        ['Planet', 'Radius (km)', 'Moons'],
        ...Array.from({ length: 55 }, (_, i) => [`Object ${i + 1}`, `${1000 + i * 25}`, `${i % 8}`]),
      ],
    };

    const pages = paginateDocumentBlocks([largeTable], BASE_DOCUMENT_SETTINGS, 'Table Doc');
    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect(pages[0].entries[0].sourceBlockId).toBe('tbl-big');
    expect(pages[0].entries[0].isTableContinuation).toBe(false);
    expect(pages[1].entries[0].sourceBlockId).toBe('tbl-big');
    expect(pages[1].entries[0].isTableContinuation).toBe(true);
    expect(pages[1].entries[0].block.rows?.[0]).toEqual(['Planet', 'Radius (km)', 'Moons']);
    expect(pages[1].geometry.heightPx).toBe(pages[0].geometry.heightPx);
  });

  it('supports A4 Landscape (297x210mm) and Custom margins uniformly', () => {
    const landscapeCustom: DocumentFormattingSettings = {
      ...BASE_DOCUMENT_SETTINGS,
      orientation: 'landscape',
      page_margins: 'custom',
      custom_margins_mm: { top: 30, bottom: 25, left: 18, right: 22 },
    };
    const pages = paginateDocumentBlocks(
      [{ id: 'p1', type: 'paragraph', text: 'Wide landscape text.', origin: 'original' }],
      landscapeCustom,
      'Landscape Doc',
    );
    expect(pages[0].geometry.widthMm).toBe(297);
    expect(pages[0].geometry.heightMm).toBe(210);
    expect(pages[0].geometry.orientation).toBe('landscape');
    expect(pages[0].geometry.marginsMm).toEqual({ top: 30, bottom: 25, left: 18, right: 22 });
  });

  it('renders identical fixed-size A4 sheets across short and full pages inside ExportPage preview', async () => {
    const longContent = {
      schema_version: '1.0',
      title: 'Space Uniform A4 Test',
      blocks: Array.from({ length: 30 }, (_, i) => ({
        id: `blk-${i}`,
        type: i === 0 ? 'heading' : 'paragraph',
        level: i === 0 ? 1 : undefined,
        text:
          i === 0
            ? '1. Space Systems Overview'
            : 'Deep space spacecraft rely on thermal control, propulsion, and autonomous optical navigation. '.repeat(3),
        origin: 'original',
      })),
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/auth/me/')) {
          return new Response(
            JSON.stringify({
              user: {
                id: 'u-1',
                email: 'a4@example.com',
                full_name: 'A4 Tester',
                is_guest: false,
                date_joined: '2026-12-17T00:00:00Z',
                cloud_consent_granted: false,
                preferences: {
                  default_style: 'professional',
                  default_audience: 'School · Class 8',
                  default_density: 'balanced',
                  default_page_size: 'A4',
                  allowed_visual_types: ['chart'],
                  ai_mode: 'none',
                  ui_theme: 'light',
                  onboarding_completed: true,
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('/content/')) {
          return new Response(
            JSON.stringify({
              document_id: 'doc-a4',
              title: 'Space Uniform A4 Test',
              version_number: 2,
              content_json: longContent,
              import_report: { warnings: [] },
              theme: { id: 't1', slug: 'professional', name: 'Professional', style_key: 'professional', tokens_json: {}, is_system_preset: true },
              preferences: {},
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('/export/checklist/')) {
          return new Response(JSON.stringify({ pdf_available: true, warnings: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/exports/')) {
          return new Response(JSON.stringify({ count: 0, results: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            document: {
              id: 'doc-a4',
              title: 'Space Uniform A4 Test',
              original_filename: 'space.docx',
              source_type: 'docx',
              file_size_bytes: 1024,
              word_count: 500,
              status: 'ready',
              theme: { id: 't1', slug: 'professional', name: 'Professional', style_key: 'professional', tokens_json: {}, is_system_preset: true },
              preferences_json: {
                style: 'professional',
                page_size: 'A4',
                page_margins: 'normal',
              },
              current_version: 2,
              is_sample: false,
              deleted_at: null,
              created_at: '2026-12-17T00:00:00Z',
              updated_at: '2026-12-17T00:00:00Z',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    const { container } = renderExportRoute();
    await screen.findByRole('heading', { name: 'Space Uniform A4 Test' });

    const renderedPages = Array.from(container.querySelectorAll<HTMLElement>('[data-export-page]'));
    expect(renderedPages.length).toBeGreaterThanOrEqual(2);
    for (const pg of renderedPages) {
      expect(pg.style.width).toBe('794px');
      expect(pg.style.height).toBe('1123px');
      expect(pg.getAttribute('data-page-width-mm')).toBe('210');
      expect(pg.getAttribute('data-page-height-mm')).toBe('297');
    }

    // Zoom out scales wrappers proportionally without mutating page height consistency
    fireEvent.click(screen.getByRole('button', { name: /Fit to Page/i }));
    const wrappers = Array.from(container.querySelectorAll<HTMLElement>('[data-export-page-wrapper]'));
    const heights = new Set(wrappers.map((w) => w.style.height));
    expect(heights.size).toBe(1);
  });
});
