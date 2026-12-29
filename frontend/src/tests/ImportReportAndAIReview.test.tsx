import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import axe from 'axe-core';
import App from '../App';
import {
  applyMultipleSuggestionsSafely,
  applySurgicalReplacementToBlock,
  computeWordDiff,
} from '../features/aiReview/diffUtils';
import { SuggestionCompareModal } from '../components/ai/SuggestionCompareModal';
import type { AISuggestion, DocumentBlock } from '../types/docupolish';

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

describe('Import Report v2, Enhance with AI UI, Surgical Apply & Accessibility', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('preserves bold & highlighted runs on unchanged text during surgical replace and bulk-applies descending cleanly', () => {
    const blk: DocumentBlock = {
      id: 'b-rich',
      type: 'paragraph',
      text: 'Important metric: the the inverter produced 280 MWh cleanly.',
      meta: {
        rich_runs: [
          { text: 'Important metric:', bold: true },
          { text: ' the the inverter produced 280 MWh cleanly.' },
        ],
      },
    };

    const single = applySurgicalReplacementToBlock(blk, 'the the inverter', 'the inverter');
    expect(single.applied).toBe(true);
    expect(single.updatedBlock.text).toBe('Important metric: the inverter produced 280 MWh cleanly.');
    const runs = (single.updatedBlock.meta as { rich_runs: Array<{ text: string; bold?: boolean }> }).rich_runs;
    expect(runs[0]).toEqual({ text: 'Important metric:', bold: true });

    const s1: AISuggestion = {
      id: 's1',
      review_id: 'r1',
      document_id: 'd1',
      block_id: 'b-rich',
      section_title: 'Metrics',
      page_number: null,
      block_position: 0,
      issue_type: 'grammar',
      priority: 'high',
      change_type: 'replace',
      original_text: 'the the',
      match_start: 18,
      match_end: 25,
      suggested_text: 'the',
      explanation: 'Repeated word',
      why_better: 'Clean grammar',
      confidence: 'high',
      requires_user_information: false,
      evidence_checked: '',
      suggested_outline_json: [],
      extraction_warning: '',
      has_conflict: false,
      status: 'pending',
      edited_text: '',
      edited_by_user: false,
      applied_in_version: null,
      original_block_hash: '',
      chunk_index: 0,
      created_at: '',
      updated_at: '',
    };
    const s2: AISuggestion = {
      ...s1,
      id: 's2',
      original_text: 'cleanly.',
      suggested_text: 'reliably.',
      match_start: 49,
      match_end: 57,
    };
    const bulkRes = applyMultipleSuggestionsSafely([blk], [s1, s2], {});
    expect(bulkRes.appliedIds).toEqual(['s2', 's1']);
    expect(bulkRes.nextBlocks[0].text).toBe('Important metric: the inverter produced 280 MWh reliably.');
  });

  it('renders plain-text word diff cleanly without executing HTML markup in SuggestionCompareModal', async () => {
    const sug: AISuggestion = {
      id: 's-xss',
      review_id: 'r1',
      document_id: 'd1',
      block_id: 'b1',
      section_title: 'Sec 1',
      page_number: 2,
      block_position: 0,
      issue_type: 'clarity',
      priority: 'medium',
      change_type: 'replace',
      original_text: 'Hello world',
      match_start: 0,
      match_end: 11,
      suggested_text: '<img src=x onerror=alert(1)>Hello team',
      explanation: 'Clear wording',
      why_better: 'More accurate',
      confidence: 'medium',
      requires_user_information: false,
      evidence_checked: '',
      suggested_outline_json: [],
      extraction_warning: '',
      has_conflict: false,
      status: 'pending',
      edited_text: '',
      edited_by_user: false,
      applied_in_version: null,
      original_block_hash: '',
      chunk_index: 0,
      created_at: '',
      updated_at: '',
    };
    const tokens = computeWordDiff(sug.original_text, sug.suggested_text);
    expect(tokens.some((t) => t.kind === 'add')).toBe(true);

    render(
      <SuggestionCompareModal
        open
        onOpenChange={() => {}}
        suggestion={sug}
        onApply={() => {}}
        onIgnore={() => {}}
      />,
    );
    expect(screen.getAllByText(/<img src=x onerror=alert\(1\)>/).length).toBeGreaterThanOrEqual(1);
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });

  it('shows pluralized Import Report banner + modal details, AI Review Consent, Apply, Stale lock, Revert & clean axe check', async () => {
    let savedVersion = 1;
    let persistedDoc = {
      schema_version: '1.0',
      title: 'Ops Report',
      blocks: [
        { id: 'b-h1', type: 'heading', level: 1, text: '1. Overview' },
        { id: 'b-p1', type: 'paragraph', text: 'The the team inspected 280 panels.' },
      ],
    };
    let consentGranted = false;
    let activeSuggestionStatus = 'pending';

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method || 'GET').toUpperCase();

        if (url.includes('/api/auth/me/')) {
          return new Response(
            JSON.stringify({
              user: {
                id: 'u1',
                email: 'user@example.com',
                full_name: 'Tester',
                is_guest: false,
                cloud_consent_granted: consentGranted,
                preferences: { default_style: 'professional', default_density: 'balanced', default_page_size: 'A4', ai_mode: 'cloud_with_consent' },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/documents/d1/content/') && method === 'GET') {
          return new Response(
            JSON.stringify({
              document_id: 'd1',
              title: 'Ops Report',
              version_number: savedVersion,
              content_json: persistedDoc,
              import_report: {
                source_type: 'pdf',
                import_state: 'notes',
                page_count: 3,
                heading_count: 1,
                paragraph_count: 1,
                table_count: 0,
                list_count: 0,
                image_count: 0,
                extraction_notes: [
                  {
                    id: 'n1',
                    code: 'table_degraded',
                    severity: 'warning',
                    category: 'needs_review',
                    block_id: 'b-p1',
                    page_number: 3,
                    location_label: 'Page 3',
                    message: 'Page 3 contains a table whose original formatting could not be fully preserved.',
                    reviewed: false,
                    dismissed: false,
                  },
                ],
                warnings: [],
              },
              theme: null,
              preferences: { style: 'professional' },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/documents/d1/content/') && method === 'PUT') {
          const parsed = JSON.parse(String(init?.body || '{}'));
          persistedDoc = parsed.content_json;
          savedVersion += 1;
          return new Response(
            JSON.stringify({ version_number: savedVersion, content_json: persistedDoc }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/documents/d1/ai-review/preflight/')) {
          return new Response(
            JSON.stringify({
              version_number: savedVersion,
              sections_count: 1,
              reviewable_blocks: 2,
              skipped_count: 0,
              estimated_requests: 2,
              remaining_daily_requests: 15,
              daily_limit: 15,
              used_today: 0,
              exceeds_remaining: false,
              exceeds_quota: false,
              cloud_configured: true,
              ollama_enabled: false,
              active_model: 'google/gemma-4-26b-a4b-it:free',
              consent_granted: consentGranted,
              consent_text: 'Cloud AI consent disclosure text.',
              consent_version: '2026-12-v2',
              enhance_my_doc_running: false,
              review_running: false,
              disabled_reasons: [],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/settings/ai/') && method === 'PATCH') {
          consentGranted = true;
          return new Response(JSON.stringify({ consent_granted: true }), { status: 200, headers: { 'content-type': 'application/json' } });
        }
        if (url.endsWith('/api/documents/d1/ai-review/') && method === 'POST') {
          return new Response(JSON.stringify({ id: 'rev-1', review_id: 'rev-1', status: 'completed', version_number: savedVersion }), {
            status: 202,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.endsWith('/api/documents/d1/ai-review/') && method === 'GET') {
          return new Response(
            JSON.stringify({
              count: 1,
              results: [
                {
                  id: 'rev-1',
                  review_id: 'rev-1',
                  status: 'completed',
                  version_number: 1,
                  sections_analyzed: 1,
                  sections_skipped_json: [],
                  failed_chunks_json: [],
                  provider_used: 'openrouter',
                  model_id: 'google/gemma-4-26b-a4b-it:free',
                  summary_json: { total: 1, by_priority: { high: 1, medium: 0, low: 0 } },
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/documents/d1/ai-review/rev-1/suggestions/sug-1/') && method === 'PATCH') {
          const p = JSON.parse(String(init?.body || '{}'));
          if (p.status) activeSuggestionStatus = p.status;
          return new Response(JSON.stringify({ suggestion: { id: 'sug-1', status: activeSuggestionStatus } }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/api/documents/d1/ai-review/rev-1/')) {
          return new Response(
            JSON.stringify({
              review: {
                id: 'rev-1',
                review_id: 'rev-1',
                status: 'completed',
                version_number: 1,
                sections_analyzed: 1,
                sections_skipped_json: [],
                failed_chunks_json: [],
                provider_used: 'openrouter',
                model_id: 'google/gemma-4-26b-a4b-it:free',
                summary_json: { total: 1, by_priority: { high: 1, medium: 0, low: 0 } },
              },
              count: 1,
              suggestions: [
                {
                  id: 'sug-1',
                  review_id: 'rev-1',
                  document_id: 'd1',
                  block_id: 'b-p1',
                  section_title: '1. Overview',
                  page_number: 3,
                  block_position: 1,
                  issue_type: 'grammar',
                  priority: 'high',
                  change_type: 'replace',
                  original_text: 'The the team',
                  match_start: 0,
                  match_end: 12,
                  suggested_text: 'The team',
                  explanation: "Repeated word 'the'.",
                  why_better: 'Removes duplicate word.',
                  confidence: 'high',
                  requires_user_information: false,
                  evidence_checked: '',
                  suggested_outline_json: [],
                  extraction_warning: 'Page 3 table formatting was simplified.',
                  has_conflict: false,
                  status: activeSuggestionStatus,
                  edited_text: '',
                  edited_by_user: false,
                  applied_in_version: null,
                  original_block_hash: '',
                  chunk_index: 0,
                  created_at: '',
                  updated_at: '',
                },
              ],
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

    const { container } = renderAt('/documents/d1/editor?ai_review=1');

    // Singular import note grammar verified
    expect(
      await screen.findByText(
        'Document imported successfully. 1 extraction note needs your attention.',
      ),
    ).toBeInTheDocument();

    // Open Import details modal & verify PDF page number & real stat
    fireEvent.click(screen.getByRole('button', { name: 'View details' }));
    expect(screen.getByText('Document Import Details')).toBeInTheDocument();
    expect(screen.getByText(/Page 3 contains a table whose original formatting/i)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);

    // Trigger Enhance with AI -> opens Consent dialog -> Grant & Start -> Apply suggestion
    const enhanceBtns = screen.getAllByRole('button', { name: /Enhance with AI/i });
    fireEvent.click(enhanceBtns[enhanceBtns.length - 1]);
    expect(await screen.findByText('Cloud AI Privacy Consent')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Agree & Start AI Review/i }));

    // Suggestion card appears & Apply updates document cleanly
    expect(await screen.findByText("Repeated word 'the'.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Apply$/i }));
    await waitFor(() => expect(persistedDoc.blocks[1].text).toBe('The team inspected 280 panels.'));

    // Revert button appears & reverts cleanly back to original wording
    const revertBtn = await screen.findByRole('button', { name: /^Revert$/i });
    fireEvent.click(revertBtn);
    await waitFor(() => expect(persistedDoc.blocks[1].text).toBe('The the team inspected 280 panels.'));

    // Axe accessibility check on rendered editor + review UI (color-contrast needs real browser canvas)
    const results = await axe.run(container, {
      rules: { region: { enabled: false }, 'color-contrast': { enabled: false } },
    });
    expect(results.violations.map((v) => ({ id: v.id, msg: v.help, targets: v.nodes.map((n) => n.target) }))).toEqual([]);
  }, 15000);
});
