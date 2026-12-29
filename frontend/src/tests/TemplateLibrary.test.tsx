import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';

function renderTemplates(route = '/templates') {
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

const sampleConfig = (overrides: Record<string, unknown> = {}) => ({
  slug: 'academic-notes',
  version: '1.0',
  name: 'Academic Notes',
  description: 'Structured note layout with summary callouts and margins.',
  category: 'academic',
  document_type: 'academic',
  purpose: 'Lecture & study notes',
  audience_type: 'college',
  recommended_audience_label: 'Class 9–12 & College',
  document_style: 'academic',
  page_size: 'A4',
  orientation: 'portrait',
  margins: { preset: 'standard', top_mm: 20, bottom_mm: 20, left_mm: 20, right_mm: 20 },
  typography: { default_font: 'Georgia', heading_font: 'Mulish', body_font_pt: 11, line_spacing: 1.4 },
  heading_styles: { h1_pt: 20, h2_pt: 15, h3_pt: 13, h4_pt: 11.5, heading_color: '#1B1B24' },
  paragraph_styles: { text_color: '#1B1B24', first_line_indent_pt: 0, align: 'left' },
  spacing: { paragraph_after_pt: 8, section_rhythm: 'balanced', image_gap_pt: 12, table_gap_pt: 12 },
  image_styles: { layout: 'centered', width_pct: 85, rounded: true },
  table_styles: { header_bg: '#F5F2FF', border_style: 'grid', cell_align: 'left' },
  chart_styles: { theme: 'indigo', accent_color: '#3525CD' },
  caption_styles: { align: 'center', italic: true, size_pt: 9.5 },
  header_footer_settings: {
    show_header: true,
    header_text: 'Academic Notes',
    show_footer: true,
    footer_text: '',
    page_number_placement: 'right',
    include_cover_page: false,
  },
  visual_density: 'balanced',
  colors: {
    primary: '#3525CD',
    accent: '#3525CD',
    heading: '#1B1B24',
    table_header: '#F5F2FF',
    callout_bg: '#F5F2FF',
    paper_bg: '#FFFFFF',
  },
  ...overrides,
});

const builtinTemplates = [
  {
    id: 'tpl-1',
    slug: 'academic-notes',
    version: '1.0',
    name: 'Academic Notes',
    description: 'Structured academic note layout.',
    category: 'academic',
    document_type: 'academic',
    audience_type: 'college',
    is_builtin: true,
    is_owner: false,
    is_favorite: false,
    recommendation: { is_recommended: true, score: 85, reason: 'Matches college audience' },
    theme_slug: 'academic',
    brand_kit_json: { accent: '#3525CD' },
    config_json: sampleConfig(),
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
  },
  {
    id: 'tpl-2',
    slug: 'creative-magazine',
    version: '1.0',
    name: 'Creative Magazine',
    description: 'Landscape editorial magazine spread.',
    category: 'creative',
    document_type: 'general',
    audience_type: 'professional',
    is_builtin: true,
    is_owner: false,
    is_favorite: false,
    recommendation: { is_recommended: false, score: 40, reason: 'General purpose' },
    theme_slug: 'creative',
    brand_kit_json: { accent: '#9333EA' },
    config_json: sampleConfig({
      slug: 'creative-magazine',
      name: 'Creative Magazine',
      category: 'creative',
      document_style: 'creative',
      orientation: 'landscape',
      visual_density: 'rich',
      recommended_audience_label: 'Editorial & Media',
      colors: {
        primary: '#9333EA',
        accent: '#9333EA',
        heading: '#1B1B24',
        table_header: '#FAF5FF',
        callout_bg: '#FAF5FF',
        paper_bg: '#FFFFFF',
      },
    }),
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
  },
];

describe('DocuPolish Template Library System', () => {
  const calls: Array<{ url: string; method: string; body?: unknown }> = [];
  let customTemplates: typeof builtinTemplates = [];

  beforeEach(() => {
    calls.length = 0;
    customTemplates = [
      {
        id: 'tpl-custom-1',
        slug: '',
        version: '1.0',
        name: 'My Thesis Starter',
        description: 'Private user custom layout.',
        category: 'research_papers',
        document_type: 'research',
        audience_type: 'college',
        is_builtin: false,
        is_owner: true,
        is_favorite: true,
        recommendation: { is_recommended: false, score: 50, reason: 'Custom' },
        theme_slug: 'academic',
        brand_kit_json: { accent: '#1E3A8A' },
        config_json: sampleConfig({ name: 'My Thesis Starter', category: 'research_papers' }),
        created_at: '2026-12-10T00:00:00Z',
        updated_at: '2026-12-10T00:00:00Z',
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (method !== 'GET' && init?.body && typeof init.body === 'string') {
          calls.push({ url, method, body: JSON.parse(init.body) });
        } else if (method !== 'GET') {
          calls.push({ url, method });
        }

        if (url.includes('/api/auth/me/')) {
          return new Response(
            JSON.stringify({
              user: {
                id: 'u-1',
                email: 'tpl-user@example.com',
                full_name: 'Riya Sharma',
                is_guest: false,
                preferences: {
                  default_style: 'academic',
                  default_density: 'balanced',
                  default_page_size: 'A4',
                  allowed_visual_types: ['chart'],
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

        if (url.includes('/api/templates/brand-kit/') && method === 'GET') {
          return new Response(
            JSON.stringify({
              brand_kit: {
                organisation: 'Docrift Labs',
                author: 'Dr. Kavita',
                accent: '#3525CD',
                heading: '#1B1B24',
                muted: '#59636E',
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        if (url.includes('/api/templates/categories/')) {
          return new Response(
            JSON.stringify({
              categories: [
                { key: 'all', label: 'All Templates', count: 2 + customTemplates.length },
                { key: 'academic', label: 'Academic', count: 1 },
                { key: 'creative', label: 'Creative', count: 1 },
                { key: 'research_papers', label: 'Research Papers', count: customTemplates.length },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        if (url.includes('/api/templates/my-templates/')) {
          return new Response(
            JSON.stringify({
              created: customTemplates,
              favorites: [...builtinTemplates, ...customTemplates].filter((t) => t.is_favorite),
              recently_used: [builtinTemplates[0]],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        if (url.includes('/preview/')) {
          return new Response(
            JSON.stringify({
              template_id: 'tpl-1',
              name: 'Academic Notes',
              version: '1.0',
              formatting_settings: {},
              pages: [
                {
                  page_number: 1,
                  kind: 'cover',
                  title: 'Academic Notes Cover',
                  subtitle: 'Structured study brief',
                  meta_line: 'Class 9–12 & College',
                  elements: ['Title Banner', 'Executive Summary'],
                },
                {
                  page_number: 2,
                  kind: 'content',
                  title: 'Heading & Paragraph Hierarchy',
                  elements: ['Heading 1 (20pt)', 'Body Text (11pt Georgia)', 'Callout Box'],
                },
                {
                  page_number: 3,
                  kind: 'visuals',
                  title: 'Charts, Flowcharts & Tables',
                  elements: ['Data Comparison', 'Process Flow'],
                  sample_table: { headers: ['Metric', 'Value'], rows: [['Score', '94%']] },
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        if (url.includes('/apply-template/')) {
          const body = init?.body ? JSON.parse(String(init.body)) : {};
          if (body.mode === 'check') {
            return new Response(
              JSON.stringify({
                has_conflicts: true,
                conflicts: [
                  { section: 'typography', message: 'Document has custom inline font overrides.' },
                ],
                inline_override_count: 2,
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          return new Response(
            JSON.stringify({
              document_id: 'doc-99',
              version_number: 4,
              applied_template: { id: 'tpl-1', name: 'Academic Notes', version: '1.0' },
              formatting_settings: { applied_template_id: 'tpl-1' },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        if (url.includes('/api/documents/?')) {
          return new Response(
            JSON.stringify({
              count: 1,
              results: [{ id: 'doc-99', title: 'Biology Lab Study', word_count: 420 }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        if (url.endsWith('/api/templates/') && method === 'POST') {
          const body = JSON.parse(String(init?.body || '{}'));
          const created = {
            ...builtinTemplates[0],
            id: 'tpl-created-2',
            name: body.name || 'Custom Lab Layout',
            is_builtin: false,
            is_owner: true,
          };
          customTemplates = [created, ...customTemplates];
          return new Response(JSON.stringify({ template: created }), {
            status: 201,
            headers: { 'content-type': 'application/json' },
          });
        }

        if (url.includes('/api/templates/tpl-custom-1/') && method === 'DELETE') {
          customTemplates = customTemplates.filter((t) => t.id !== 'tpl-custom-1');
          return new Response(null, { status: 204 });
        }

        if ((url.includes('/favorite/') || url.includes('/favourite/')) && method === 'POST') {
          return new Response(
            JSON.stringify({ template_id: 'tpl-1', is_favorite: true }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        if (url.includes('/api/templates/')) {
          const u = new URL(url, 'http://localhost');
          const q = (u.searchParams.get('q') || '').toLowerCase();
          const orientation = u.searchParams.get('orientation') || '';
          const cat = u.searchParams.get('category') || '';
          const all = [...builtinTemplates, ...customTemplates].filter((t) => {
            if (q && !`${t.name} ${t.description}`.toLowerCase().includes(q)) return false;
            if (orientation && t.config_json.orientation !== orientation) return false;
            if (cat && cat !== 'all' && t.category !== cat) return false;
            return true;
          });
          return new Response(JSON.stringify({ count: all.length, results: all }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }

        return new Response(JSON.stringify({}), { status: 200 });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('filters templates by search and orientation, shows empty state and Clear Filters', async () => {
    renderTemplates();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Academic Notes' })).toBeInTheDocument(),
    );
    expect(screen.getByRole('heading', { name: 'Creative Magazine' })).toBeInTheDocument();
    expect(screen.getAllByText(/Recommended/i).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /Flat View/i }));
    expect(screen.getByRole('button', { name: /Flat View/i })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.change(screen.getByLabelText('Filter by document layout'), {
      target: { value: 'landscape' },
    });
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Academic Notes' })).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Creative Magazine' })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Search templates'), {
      target: { value: 'nonexistent-layout-999' },
    });
    await waitFor(() =>
      expect(screen.getByText('No templates match your filters')).toBeInTheDocument(),
    );

    fireEvent.click(screen.getAllByRole('button', { name: /Clear Filters/i })[0]);
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Academic Notes' })).toBeInTheDocument(),
    );
  });

  it('supports multi-page template preview with zoom and mobile toggle', async () => {
    const { container } = renderTemplates();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Academic Notes' })).toBeInTheDocument(),
    );

    const cardPreviews = Array.from(
      container.querySelectorAll<HTMLElement>('[data-testid="template-a4-preview"]'),
    );
    expect(cardPreviews.length).toBeGreaterThanOrEqual(2);
    const portraitCards = cardPreviews.filter((el) => el.dataset.orientation === 'portrait');
    const landscapeCards = cardPreviews.filter((el) => el.dataset.orientation === 'landscape');
    expect(portraitCards.length).toBeGreaterThanOrEqual(1);
    expect(landscapeCards.length).toBeGreaterThanOrEqual(1);
    expect(portraitCards.every((el) => el.dataset.pageAspect === '210/297')).toBe(true);
    expect(landscapeCards.every((el) => el.dataset.pageAspect === '297/210')).toBe(true);

    fireEvent.click(screen.getAllByRole('button', { name: 'Preview' })[0]);
    await waitFor(() => expect(screen.getByText('Academic Notes Cover')).toBeInTheDocument());
    expect(screen.getByText('Page 1 / 3')).toBeInTheDocument();
    expect(screen.getByText('A4 Portrait · 210 × 297 mm')).toBeInTheDocument();

    const previewSheets = Array.from(
      document.querySelectorAll<HTMLElement>('[data-preview-page]'),
    );
    expect(previewSheets).toHaveLength(3);
    for (const sheet of previewSheets) {
      expect(sheet.style.width).toBe('595px');
      expect(sheet.style.height).toBe('842px');
      expect(sheet.dataset.pageAspect).toBe('210/297');
    }

    fireEvent.click(screen.getByLabelText('Next preview page'));
    await waitFor(() => expect(screen.getByText('Heading & Paragraph Hierarchy')).toBeInTheDocument());
    expect(screen.getByText('Page 2 / 3')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Mobile preview mode'));
    const mobileSheet = document.querySelector<HTMLElement>('[data-preview-page="1"]');
    expect(mobileSheet?.style.width).toBe('297px');
    expect(mobileSheet?.style.height).toBe('420px');

    fireEvent.click(screen.getByLabelText('Zoom in preview'));
    expect(screen.getByText('125%')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fit to Page' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fit to Width' })).toBeInTheDocument();
  });

  it('checks formatting conflicts and applies template to an existing document', async () => {
    renderTemplates();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Academic Notes' })).toBeInTheDocument(),
    );

    fireEvent.click(screen.getAllByRole('button', { name: 'Use Template' })[0]);
    await waitFor(() => expect(screen.getByText('Apply to Current Document')).toBeInTheDocument());

    fireEvent.click(screen.getByText('Apply to Current Document'));
    await waitFor(() =>
      expect(screen.getByLabelText('Choose document to apply template')).toBeInTheDocument(),
    );
    fireEvent.change(screen.getByLabelText('Choose document to apply template'), {
      target: { value: 'doc-99' },
    });

    await waitFor(() =>
      expect(screen.getByText('Custom formatting detected on this document')).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByText('Selected sections only'));
    expect(screen.getByText('Typography & Headings')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Confirm & Apply Template/i }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.url.includes('/apply-template/') && (c.body as { mode?: string })?.mode === 'selected'),
      ).toBe(true),
    );
  });

  it('supports side-by-side comparison, sample/my-doc toggle, and Brand Kit', async () => {
    renderTemplates();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Academic Notes' })).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('button', { name: /Brand Kit/i }));
    await waitFor(() => expect(screen.getByLabelText('Brand Kit settings')).toBeInTheDocument());
    fireEvent.click(screen.getByLabelText('Close brand kit modal'));

    fireEvent.click(screen.getAllByRole('button', { name: 'Preview' })[0]);
    await waitFor(() => expect(screen.getByText('Page 1 / 3')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    expect(document.querySelectorAll('[aria-label^="Comparison sheet "]').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'My Content' })).toBeInTheDocument();
  });

  it('creates custom template and manages My Templates deletion with confirmation', async () => {
    renderTemplates();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Academic Notes' })).toBeInTheDocument(),
    );

    // Create custom template
    fireEvent.click(screen.getByRole('button', { name: /Create Template/i }));
    await waitFor(() => expect(screen.getByLabelText('Custom template name')).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('Custom template name'), {
      target: { value: 'Custom Physics Notes' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save to My Templates/i }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/api/templates/') && c.method === 'POST')).toBe(true));

    // Switch to My Templates view
    fireEvent.click(screen.getByRole('button', { name: /My Templates/i }));
    await waitFor(() => expect(screen.getByText('Your Custom Templates')).toBeInTheDocument());
    expect(screen.getByText('Favorite Templates')).toBeInTheDocument();
    expect(screen.getByText('Recently Used')).toBeInTheDocument();
  });
});
