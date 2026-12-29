import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, renderHook, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { EnhanceWithAIButton } from '../components/ai/EnhanceWithAIButton';
import { useEnhanceWithAI } from '../features/aiReview/useEnhanceWithAI';
import { AuthProvider } from '../features/auth/AuthProvider';
import { useAIReviewStore } from '../store/aiReviewStore';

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
});
