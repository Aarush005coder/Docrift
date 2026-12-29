import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { blockToRichHtml, BASE_DOCUMENT_SETTINGS } from '../features/formatting/formattingCatalog';
import { TiptapTextBlock } from '../components/editor/TiptapTextBlock';
import { DocumentEditorPage } from '../pages/DocumentEditorPage';
import type { DocumentBlock } from '../types/docupolish';

describe('Document Structure, Progressive Typography & Nested Lists', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('serializes multi-level nested lists in blockToRichHtml from item_levels', () => {
    const nestedBullet: DocumentBlock = {
      id: 'blk-list-1',
      type: 'bullet_list',
      text: '',
      items: ['Collect training set', 'Check class balance', 'Normalize features', 'Train model'],
      origin: 'original',
      meta: {
        paragraph_format: {
          item_levels: [0, 1, 1, 0],
        },
      },
    };

    const html = blockToRichHtml(nestedBullet);
    expect(html).toContain('<ul>');
    expect(html).toMatch(/<li><p>Collect training set<\/p><ul><li><p>Check class balance<\/p><\/li><li><p>Normalize features<\/p><\/li><\/ul><\/li>/);
    expect(html).toContain('<li><p>Train model</p></li>');
  });

  it('renders progressive Title > H1 > H2 > H3 > H4 > Body > Caption sizes in TiptapTextBlock', () => {
    const blocks: DocumentBlock[] = [
      {
        id: 't1',
        type: 'heading',
        level: 1,
        text: 'Document Title',
        origin: 'original',
        meta: { paragraph_format: { semantic_role: 'title' } },
      },
      {
        id: 'h1',
        type: 'heading',
        level: 1,
        text: '1. Main Section',
        origin: 'original',
        meta: { paragraph_format: { semantic_role: 'h1' } },
      },
      {
        id: 'h2',
        type: 'heading',
        level: 2,
        text: '1.1 Subheading',
        origin: 'original',
        meta: { paragraph_format: { semantic_role: 'h2' } },
      },
      {
        id: 'h3',
        type: 'heading',
        level: 3,
        text: '1.1.1 Sub-subheading',
        origin: 'original',
        meta: { paragraph_format: { semantic_role: 'h3' } },
      },
      {
        id: 'h4',
        type: 'heading',
        level: 4,
        text: '1.1.1.1 Detail Heading',
        origin: 'original',
        meta: { paragraph_format: { semantic_role: 'h4' } },
      },
      {
        id: 'p1',
        type: 'paragraph',
        text: 'Standard body paragraph text.',
        origin: 'original',
        meta: { paragraph_format: { semantic_role: 'normal' } },
      },
      {
        id: 'cap1',
        type: 'paragraph',
        text: 'Figure 1: Observed trend.',
        origin: 'original',
        meta: { paragraph_format: { semantic_role: 'caption' } },
      },
    ];

    const noop = () => undefined;
    const { container } = render(
      <div>
        {blocks.map((blk) => (
          <TiptapTextBlock
            key={blk.id}
            block={blk}
            docDefaults={BASE_DOCUMENT_SETTINGS}
            onSelect={noop}
            onChangeText={noop}
          />
        ))}
      </div>,
    );

    const sizeForRole = (role: string): number => {
      const el = container.querySelector(`[data-semantic-role="${role}"]`) as HTMLElement | null;
      expect(el).not.toBeNull();
      return parseFloat(el?.style.fontSize || '0');
    };

    const titlePt = sizeForRole('title');
    const h1Pt = sizeForRole('h1');
    const h2Pt = sizeForRole('h2');
    const h3Pt = sizeForRole('h3');
    const h4Pt = sizeForRole('h4');
    const bodyPt = sizeForRole('normal');
    const capPt = sizeForRole('caption');

    expect(titlePt).toBeGreaterThan(h1Pt);
    expect(h1Pt).toBeGreaterThan(h2Pt);
    expect(h2Pt).toBeGreaterThan(h3Pt);
    expect(h3Pt).toBeGreaterThan(h4Pt);
    expect(h4Pt).toBeGreaterThan(bodyPt);
    expect(bodyPt).toBeGreaterThan(capPt);
  });

  it('displays hierarchical indented outline and progressive typography inside DocumentEditorPage', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/content/')) {
          return new Response(
            JSON.stringify({
              document_id: 'doc-hier-1',
              title: 'Research Report',
              version_number: 2,
              content_json: {
                schema_version: '1.0',
                title: 'Research Report',
                blocks: [
                  {
                    id: 'b-title',
                    type: 'heading',
                    level: 1,
                    text: 'Research Report',
                    origin: 'original',
                    meta: { paragraph_format: { semantic_role: 'title' } },
                  },
                  {
                    id: 'b-h1',
                    type: 'heading',
                    level: 1,
                    text: '1. Introduction',
                    origin: 'original',
                    meta: { paragraph_format: { semantic_role: 'h1' } },
                  },
                  {
                    id: 'b-h2',
                    type: 'heading',
                    level: 2,
                    text: '1.1 Scope',
                    origin: 'original',
                    meta: { paragraph_format: { semantic_role: 'h2' } },
                  },
                  {
                    id: 'b-h3',
                    type: 'heading',
                    level: 3,
                    text: '1.1.1 Assumptions',
                    origin: 'original',
                    meta: { paragraph_format: { semantic_role: 'h3' } },
                  },
                ],
              },
              import_report: {
                source_type: 'txt',
                paragraph_count: 1,
                heading_count: 4,
                list_count: 0,
                table_count: 0,
                image_count: 0,
                word_count: 12,
                has_unicode_non_ascii: false,
                has_devanagari: false,
                warnings: [],
              },
              theme: { id: 'th-1', slug: 'professional', name: 'Professional', style_key: 'professional', tokens_json: {}, is_system_preset: true },
              preferences: {
                style: 'professional',
                formatting_settings: {
                  ...BASE_DOCUMENT_SETTINGS,
                  heading_styles: { title_pt: 28, h1_pt: 22, h2_pt: 18, h3_pt: 15, h4_pt: 13 },
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('/suggestions/') || url.includes('/assets/')) {
          return new Response(JSON.stringify({ count: 0, results: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }),
    );

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/documents/doc-hier-1/editor']}>
          <Routes>
            <Route path="/documents/:id/editor" element={<DocumentEditorPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Title · Research Report/)).toBeInTheDocument();
    });

    const scopeOutlineBtn = screen.getByRole('button', { name: /└ 1\.1 Scope/i });
    const assumptionsOutlineBtn = screen.getByRole('button', { name: /└ 1\.1\.1 Assumptions/i });
    expect(parseFloat(assumptionsOutlineBtn.style.paddingLeft)).toBeGreaterThan(
      parseFloat(scopeOutlineBtn.style.paddingLeft),
    );

    const titleWrap = container.querySelector('[data-semantic-role="title"]') as HTMLElement;
    const h3Wrap = container.querySelector('[data-semantic-role="h3"]') as HTMLElement;
    expect(parseFloat(titleWrap.style.fontSize)).toBe(28);
    expect(parseFloat(h3Wrap.style.fontSize)).toBe(15);
  });
});
