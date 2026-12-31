import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, renderHook, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { AIReviewPanel } from '../components/ai/AIReviewPanel';
import { EnhanceWithAIButton } from '../components/ai/EnhanceWithAIButton';
import { useEnhanceWithAI } from '../features/aiReview/useEnhanceWithAI';
import { AuthProvider } from '../features/auth/AuthProvider';
import { useAIReviewStore } from '../store/aiReviewStore';
import type { AIReview, AIReviewPreflight } from '../types/docupolish';

function createWrapper() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <AuthProvider>{children}</AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Enhance with AI Unified Hook & Button States', () => {
  beforeEach(() => {
    useAIReviewStore.setState({
      selectedReviewIdByDoc: {},
      pendingAutoStartDocId: null,
      savingDocId: null,
      startingDocId: null,
      errorByDoc: {},
      consentModalDocId: null,
      pendingOptsByDoc: {},
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders visible Sparkles icon on primary & secondary variants and handles all 7 visual states', () => {
    const onClick = vi.fn();
    const { container, rerender } = render(
      <EnhanceWithAIButton variant="primary" aiState="idle" onClick={onClick} />,
    );
    const svgPrimary = container.querySelector('svg');
    expect(svgPrimary).toBeInTheDocument();
    expect(svgPrimary?.getAttribute('class')).toContain('text-light-on-primary');

    rerender(<EnhanceWithAIButton variant="secondary" aiState="saving" onClick={onClick} />);
    expect(screen.getByRole('button', { name: /Saving/i })).toBeDisabled();

    rerender(<EnhanceWithAIButton variant="secondary" aiState="analyzing" onClick={onClick} />);
    expect(screen.getByRole('button', { name: /Analyzing/i })).toBeDisabled();

    rerender(
      <EnhanceWithAIButton
        variant="secondary"
        aiState="review_ready"
        reviewCount={5}
        onClick={onClick}
      />,
    );
    const readyBtn = screen.getByRole('button', { name: /Review ready \(5\)/i });
    expect(readyBtn).not.toBeDisabled();
    expect(screen.getByText('5')).toBeInTheDocument();

    rerender(<EnhanceWithAIButton variant="secondary" aiState="review_again" onClick={onClick} />);
    expect(screen.getByRole('button', { name: /Review again/i })).toBeInTheDocument();

    rerender(<EnhanceWithAIButton variant="secondary" aiState="try_again" onClick={onClick} />);
    expect(screen.getByRole('button', { name: /Try again/i })).toBeInTheDocument();

    rerender(
      <EnhanceWithAIButton
        variant="secondary"
        aiState="unavailable"
        disabled
        disabledReason="Add document text first."
        onClick={onClick}
      />,
    );
    expect(screen.getByRole('button', { name: /Enhance with AI/i })).toBeDisabled();
  });

  it('halts cleanly if save-before-review fails without firing AI review POST', async () => {
    const postCalls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/auth/me/')) {
          return new Response(JSON.stringify({ user: { id: 'u1', email: 'a@b.com', full_name: 'A' } }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (init?.method === 'POST' && url.includes('/ai-review/')) {
          postCalls.push(url);
        }
        if (url.includes('/ai-review/preflight/')) {
          return new Response(
            JSON.stringify({
              cloud_configured: true,
              consent_granted: true,
              reviewable_blocks: 2,
              disabled_reasons: [],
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

    const onNotice = vi.fn();
    const { result } = renderHook(
      () =>
        useEnhanceWithAI({
          documentId: 'doc-save-fail',
          currentVersion: 1,
          isDirtyOrSaving: true,
          onSaveBeforeReview: async () => null,
          onNotice,
        }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.preflightQuery.isSuccess).toBe(true));

    await act(async () => {
      await result.current.startReview();
    });

    expect(postCalls).toHaveLength(0);
    expect(onNotice).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: 'error',
        msg: expect.stringContaining('Could not save your pending changes'),
      }),
    );
  });

  it('checks availability preflight BEFORE opening consent dialog', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/auth/me/')) {
          return new Response(JSON.stringify({ user: { id: 'u1', email: 'a@b.com', full_name: 'A' } }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/ai-review/preflight/')) {
          return new Response(
            JSON.stringify({
              cloud_configured: true,
              consent_granted: false,
              reviewable_blocks: 2,
              disabled_reasons: ["Today's free AI limit has been reached."],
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

    const onNotice = vi.fn();
    const { result } = renderHook(
      () =>
        useEnhanceWithAI({
          documentId: 'doc-limit',
          currentVersion: 1,
          onNotice,
        }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.preflightQuery.isSuccess).toBe(true));

    await act(async () => {
      await result.current.startReview();
    });

    expect(result.current.consentModalOpen).toBe(false);
    expect(onNotice).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: 'warning',
        msg: "Today's free AI limit has been reached.",
      }),
    );
  });

  it('renders temporary busy banner with Retry and shows verified free fallback model info when completed', () => {
    const preflight: AIReviewPreflight = {
      version_number: 1,
      sections_count: 2,
      reviewable_blocks: 3,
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
      consent_granted: true,
      consent_text: 'Cloud notice',
      consent_version: 'v1',
      enhance_my_doc_running: false,
      review_running: false,
      disabled_reasons: [],
    };

    const baseReview: AIReview = {
      id: 'rev-1',
      review_id: 'rev-1',
      document_id: 'doc-1',
      version_number: 1,
      content_hash: 'hash-1',
      options_json: {},
      status: 'failed',
      provider_used: 'openrouter',
      model_id: 'google/gemma-4-26b-a4b-it:free',
      current_stage: 'analyzing_sections',
      stages_json: [],
      sections_total: 2,
      sections_analyzed: 0,
      sections_skipped_json: [],
      chunks_total: 1,
      chunks_completed: 0,
      failed_chunks_json: [],
      summary_json: {
        total: 0,
        sections_analyzed: 0,
        sections_skipped_count: 0,
        reading_order_uncertain: false,
        by_type: {
          grammar: 0,
          clarity: 0,
          content: 0,
          structure: 0,
          consistency: 0,
          missing_content: 0,
        },
        by_priority: {
          high: 0,
          medium: 0,
          low: 0,
        },
      },
      overall_assessment: '',
      progress_message: 'Failed',
      error_code: 'provider_rate_limited',
      error_message: 'Free AI providers are temporarily rate-limited upstream. Please retry in a moment.',
      request_count: 2,
      estimated_requests: 2,
      created_at: '2026-12-31T10:00:00Z',
      started_at: '2026-12-31T10:00:00Z',
      finished_at: '2026-12-31T10:00:05Z',
    };

    const onRetryReview = vi.fn();
    const commonProps = {
      docTypeDefault: 'technical' as const,
      preflight,
      reviewsList: [baseReview],
      suggestions: [],
      liveBlockHashes: {},
      liveBlockTexts: {},
      onSelectReviewId: vi.fn(),
      onStartReview: vi.fn(),
      onCancelReview: vi.fn(),
      onRetryFailedChunks: vi.fn(),
      onRetryReview,
      onJumpToSuggestion: vi.fn(),
      onCompareSuggestion: vi.fn(),
      onApplySuggestion: vi.fn(),
      onRevertSuggestion: vi.fn(),
      onIgnoreSuggestion: vi.fn(),
      onRegenerateSuggestion: vi.fn(),
      onApplyBulk: vi.fn(),
      onAddMissingSection: vi.fn(),
    };

    const { rerender } = render(<AIReviewPanel {...commonProps} activeReview={baseReview} />);
    expect(screen.getByText(/Free AI providers are temporarily busy/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry Analysis/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Run Basic checks/i })).toBeInTheDocument();

    const completedWithFallback: AIReview = {
      ...baseReview,
      status: 'completed',
      model_id: 'google/gemma-4-31b-it:free',
      error_code: '',
      error_message: '',
      overall_assessment: 'Completed cleanly.',
    };
    rerender(
      <AIReviewPanel
        {...commonProps}
        reviewsList={[completedWithFallback]}
        activeReview={completedWithFallback}
      />,
    );
    expect(
      screen.getByText(/Completed with verified free fallback model google\/gemma-4-31b-it:free/i),
    ).toBeInTheDocument();
    expect(screen.getByText('google/gemma-4-31b-it:free')).toBeInTheDocument();
  });
});
