import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';
import { applyAppearanceToDom, THEME_STORAGE_KEY } from '../features/settings/appearanceRuntime';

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
  id: 'u-hist-1',
  email: 'history@example.com',
  full_name: 'History Tester',
  is_guest: false,
  date_joined: '2026-12-16T00:00:00Z',
  cloud_consent_granted: false,
  preferences: {
    default_style: 'professional',
    default_audience: 'General readers',
    default_density: 'balanced',
    default_page_size: 'A4',
    allowed_visual_types: ['chart', 'flowchart'],
    ai_mode: 'none',
    ui_theme: 'light',
    appearance_json: {
      theme_mode: 'light',
      layout_density: 'comfortable',
      sidebar_collapsed_default: false,
      interface_scale: 100,
      reduced_motion: false,
    },
    onboarding_completed: true,
  },
};

const baseContent = {
  schema_version: '1.0',
  title: 'Annual Audit',
  blocks: [
    { id: 'blk-1', type: 'heading', level: 1, text: 'Overview', origin: 'original' },
    { id: 'blk-2', type: 'paragraph', text: 'Initial baseline text.', origin: 'original' },
  ],
};

describe('Persistent History, Autosave, Version Restore & Full Dark Mode', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.classList.remove('dark');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows offline local draft recovery, retry on save failure, and enhanced version restore', async () => {
    localStorage.setItem(
      'docrift_draft_doc-h1',
      JSON.stringify({
        versionNumber: 2,
        savedLocallyAt: '2026-12-17T09:30:00.000Z',
        content: {
          ...baseContent,
          blocks: [
            ...baseContent.blocks,
            { id: 'blk-3', type: 'paragraph', text: 'Recovered offline edit', origin: 'user' },
          ],
        },
      }),
    );

    let failFirstSave = true;
    const restoredCalls: string[] = [];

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
        if (url.includes('/api/documents/doc-h1/content/')) {
          if (method === 'PUT') {
            if (failFirstSave) {
              failFirstSave = false;
              return new Response(
                JSON.stringify({ code: 'save_error', message: 'Temporary network timeout' }),
                { status: 500, headers: { 'content-type': 'application/json' } },
              );
            }
            const parsed = JSON.parse(String(init?.body || '{}'));
            return new Response(
              JSON.stringify({
                version_number: 3,
                saved_at: '2026-12-17T09:35:00.000Z',
                content_json: parsed.content_json,
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          return new Response(
            JSON.stringify({
              document_id: 'doc-h1',
              title: 'Annual Audit',
              version_number: 2,
              updated_at: '2026-12-17T09:00:00.000Z',
              content_json: baseContent,
              original_content_json: baseContent,
              import_report: { warnings: [] },
              theme: null,
              preferences: {},
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/documents/doc-h1/versions/v-1/restore/') && method === 'POST') {
          restoredCalls.push('v-1');
          return new Response(
            JSON.stringify({
              version_number: 4,
              saved_at: '2026-12-17T09:40:00.000Z',
              content_json: baseContent,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/documents/doc-h1/versions/v-1/') || url.includes('/api/documents/doc-h1/versions/v-2/')) {
          const isV1 = url.includes('/v-1/');
          return new Response(
            JSON.stringify({
              version: {
                id: isV1 ? 'v-1' : 'v-2',
                version_number: isV1 ? 1 : 2,
                kind: isV1 ? 'original' : 'manual_edit',
                summary: isV1 ? 'Initial extraction' : 'Edited overview',
                content_hash: isV1 ? 'h1' : 'h2',
                created_at: '2026-12-17T08:00:00.000Z',
              },
              content_json: baseContent,
              diff_from_previous: null,
              diff_vs_current: {
                summary_text: '1 added',
                title_changed: false,
                counts: { added: 1, modified: 0, removed: 0, unchanged: 2 },
                changes: [
                  {
                    block_id: 'blk-3',
                    block_type: 'paragraph',
                    change_type: 'added',
                    label: 'paragraph: Recovered offline edit',
                  },
                ],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/documents/doc-h1/versions/')) {
          return new Response(
            JSON.stringify({
              count: 2,
              results: [
                {
                  id: 'v-2',
                  version_number: 2,
                  kind: 'manual_edit',
                  summary: 'Edited overview',
                  diff_summary: '1 modified',
                  block_count: 2,
                  content_hash: 'h2',
                  created_at: '2026-12-17T09:00:00.000Z',
                },
                {
                  id: 'v-1',
                  version_number: 1,
                  kind: 'original',
                  summary: 'Initial extraction',
                  diff_summary: 'Initial extracted version',
                  block_count: 2,
                  content_hash: 'h1',
                  created_at: '2026-12-17T08:00:00.000Z',
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/documents/doc-h1/suggestions/') || url.includes('/api/documents/doc-h1/assets/')) {
          return new Response(JSON.stringify({ count: 0, results: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
      }),
    );

    renderRoute('/documents/doc-h1/editor');
    await screen.findByText(/Recovered unsaved edits from this browser/i);

    // Apply recovered offline draft -> triggers failure then Retry Save succeeds
    fireEvent.click(screen.getByRole('button', { name: /Apply & Save/i }));
    await screen.findByText('Save Failed');
    fireEvent.click(screen.getByRole('button', { name: 'Retry Save' }));
    await screen.findByText(/Saved · v3/i);

    // Open Version History modal -> preview v1 & restore with confirmation
    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    await screen.findByRole('dialog', { name: /Version History/i });
    const previewBtn = await screen.findByRole('button', { name: 'Preview' });
    fireEvent.click(previewBtn);
    fireEvent.click(screen.getByRole('button', { name: /Compare vs Current/i }));
    await screen.findByText(/1 added/i);

    fireEvent.click(screen.getByRole('button', { name: /Restore v1/i }));
    await screen.findByText(/Restore v1 as new revision v4/i);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Restore' }));
    await waitFor(() => expect(restoredCalls).toEqual(['v-1']));
  });

  it('renders Activity History page with recently opened strip, type filters, and search', async () => {
    const requestedUrls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url.includes('/api/auth/me/')) {
          return new Response(JSON.stringify({ user: mockUser }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/api/history/')) {
          const isExportFilter = url.includes('type=document_exported');
          return new Response(
            JSON.stringify({
              count: isExportFilter ? 1 : 2,
              total_entries: 2,
              next: null,
              previous: null,
              recently_opened: [
                {
                  id: 'doc-99',
                  title: 'Solar Strategy Report',
                  original_filename: 'solar.docx',
                  source_type: 'docx',
                  file_size_bytes: 1200,
                  word_count: 840,
                  status: 'ready',
                  theme: null,
                  preferences_json: {},
                  current_version: 3,
                  is_sample: false,
                  last_opened_at: '2026-12-17T09:10:00Z',
                  deleted_at: null,
                  created_at: '2026-12-17T08:00:00Z',
                  updated_at: '2026-12-17T09:10:00Z',
                },
              ],
              results: isExportFilter
                ? [
                    {
                      id: 'act-2',
                      activity_type: 'document_exported',
                      activity_label: 'Document Exported',
                      title: "Exported 'Solar Strategy Report' as PDF",
                      document_id: 'doc-99',
                      document_name: 'Solar Strategy Report',
                      document_deleted: false,
                      metadata_json: { export_format: 'pdf', version_number: 3 },
                      created_at: '2026-12-17T09:12:00Z',
                    },
                  ]
                : [
                    {
                      id: 'act-2',
                      activity_type: 'document_exported',
                      activity_label: 'Document Exported',
                      title: "Exported 'Solar Strategy Report' as PDF",
                      document_id: 'doc-99',
                      document_name: 'Solar Strategy Report',
                      document_deleted: false,
                      metadata_json: { export_format: 'pdf', version_number: 3 },
                      created_at: '2026-12-17T09:12:00Z',
                    },
                    {
                      id: 'act-1',
                      activity_type: 'settings_updated',
                      activity_label: 'Settings Updated',
                      title: 'Changed appearance theme to dark',
                      document_id: null,
                      document_name: '',
                      document_deleted: false,
                      metadata_json: { theme_mode: 'dark' },
                      created_at: '2026-12-17T09:05:00Z',
                    },
                  ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
      }),
    );

    renderRoute('/history');
    await screen.findByRole('heading', { name: 'Activity History' });
    expect((await screen.findAllByText('Solar Strategy Report')).length).toBeGreaterThan(0);
    await screen.findByText('Changed appearance theme to dark');

    fireEvent.change(screen.getByLabelText('Filter by activity type'), {
      target: { value: 'document_exported' },
    });
    await waitFor(() =>
      expect(requestedUrls.some((u) => u.includes('type=document_exported'))).toBe(true),
    );
    await waitFor(() =>
      expect(screen.queryByText('Changed appearance theme to dark')).not.toBeInTheDocument(),
    );
  });

  it('switches Dark, Light, and System Default themes with live matchMedia sync and pre-paint storage', () => {
    let darkPref = false;
    const listenerBox: { cb: (() => void) | null } = { cb: null };
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('dark') ? darkPref : false,
      media: query,
      addEventListener: (_ev: string, cb: () => void) => {
        listenerBox.cb = cb;
      },
      removeEventListener: vi.fn(),
    }));

    applyAppearanceToDom({ theme_mode: 'dark' });
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    applyAppearanceToDom({ theme_mode: 'light' });
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');

    applyAppearanceToDom({ theme_mode: 'system' });
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    darkPref = true;
    listenerBox.cb?.();
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });
});
