import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';

function renderSettings(route = '/settings') {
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

const baseUser = {
  id: 'u-1',
  email: 'settings-user@example.com',
  full_name: 'Maya Verma',
  is_guest: false,
  date_joined: '2026-12-01T00:00:00Z',
  last_login: '2026-12-16T08:00:00Z',
  last_password_changed_at: null,
  has_avatar: false,
  avatar_url: null,
  email_verified: false,
  email_verification_note: 'Unverified (local console email delivery; email verification is not active)',
  cloud_consent_granted: false,
  preferences: {
    default_style: 'professional',
    default_audience: 'General readers',
    default_density: 'balanced',
    default_page_size: 'A4',
    allowed_visual_types: ['chart', 'flowchart'],
    ai_mode: 'none',
    default_selected_openrouter_model: 'google/gemma-4-26b-a4b-it:free',
    default_selected_ollama_model: '',
    ui_theme: 'light',
    general_settings_json: {
      default_language: 'en',
      default_landing_page: '/dashboard',
      default_processing_mode: 'auto',
      autosave_enabled: true,
      confirm_before_delete: true,
    },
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

describe('DocuPolish Settings Control Center', () => {
  const calls: Array<{ url: string; method: string; body?: unknown }> = [];

  beforeEach(() => {
    calls.length = 0;
    document.documentElement.classList.remove('dark');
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
          return new Response(JSON.stringify({ user: baseUser }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/api/settings/document-defaults/')) {
          return new Response(
            JSON.stringify({
              default_style: 'professional',
              document_defaults: {
                page_size: 'A4',
                custom_page_width_mm: 210,
                custom_page_height_mm: 297,
                page_margins: 'standard',
                custom_margins_mm: { top: 20, bottom: 20, left: 20, right: 20 },
                default_font_family: 'Radio Canada Big',
                body_font_size_pt: 11,
                heading_font_family: 'Mulish',
                heading_color: '#1B1B24',
                default_text_color: '#1B1B24',
                line_spacing: 1.35,
                paragraph_spacing_pt: 8,
                heading_spacing_pt: 14,
                auto_add_visuals: true,
                auto_insert_illustrations: true,
                generate_flowcharts: true,
                generate_charts_numeric_only: true,
                suggest_comparison_tables: true,
                allow_timelines: true,
                use_uploaded_images_first: true,
                visual_density: 'balanced',
                preserve_original_wording: true,
                allow_grammar_improvements: false,
                allow_text_simplification: false,
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/settings/ai/models/')) {
          return new Response(
            JSON.stringify({
              openrouter_models: [
                {
                  id: 'google/gemma-4-26b-a4b-it:free',
                  is_free_verified: true,
                  requires_nvidia_consent: false,
                  server_enabled: true,
                  notes: 'Primary free model',
                },
              ],
              ollama_status: 'not_configured',
              ollama_models: [],
              ollama_endpoint: 'http://localhost:11434',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/settings/ai/usage/')) {
          return new Response(
            JSON.stringify({
              date: '2026-12-16',
              total_documents: 3,
              total_enhanced: 2,
              total_exports: 1,
              user_requests_used: 2,
              user_daily_limit: 15,
              user_remaining_requests: 13,
              global_requests_used: 2,
              global_daily_limit: 50,
              cache_hits: 1,
              local_ai_requests_today: 0,
              openrouter_enabled: false,
              ollama_enabled: false,
              usage_tracking_note: 'Shared API-key quota.',
              recent_activity: [],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/settings/ai/test-connection/')) {
          return new Response(
            JSON.stringify({
              provider: 'openrouter',
              status: 'failed',
              connection_state: 'not_configured',
              reason: 'OPENROUTER_ENABLED is false.',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/settings/ai/')) {
          return new Response(
            JSON.stringify({
              ai_mode: 'none',
              selected_openrouter_model: 'google/gemma-4-26b-a4b-it:free',
              selected_ollama_model: '',
              consent_granted: false,
              consent_text: 'Cloud free AI disclosure',
              nvidia_consent_granted: false,
              nvidia_notice_text: 'NVIDIA notice',
              nvidia_alternatives_enabled: false,
              active_model_is_nvidia: false,
              ollama_enabled: false,
              ollama_endpoint: 'http://localhost:11434',
              ollama_installed_models: [],
              openrouter_enabled: false,
              openrouter_api_key_configured: false,
              openrouter_active_model: '',
              openrouter_connection_status: 'disabled',
              openrouter_pricing_verified_free: false,
              openrouter_last_verified_at: null,
              approved_free_models: ['google/gemma-4-26b-a4b-it:free'],
              free_only_notice: 'Free only',
              shared_quota_notice: 'Shared quota',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/settings/notifications/')) {
          return new Response(
            JSON.stringify({
              notifications: {
                processing_completed: true,
                processing_failed: true,
                export_completed: true,
                export_failed: true,
                autosave_failure: true,
                ai_limit_reached: true,
                security_alerts: true,
                email_notifications_enabled: false,
              },
              email_delivery_available: false,
              email_delivery_notice: 'Email delivery uses Django console backend in this environment.',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/settings/appearance/')) {
          return new Response(
            JSON.stringify({
              appearance: baseUser.preferences.appearance_json,
              ui_theme: 'light',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/settings/privacy/')) {
          return new Response(
            JSON.stringify({
              ai_mode: 'none',
              local_only: true,
              consent_granted: false,
              consent_text: 'Cloud consent notice',
              consent_granted_at: null,
              nvidia_consent_granted: false,
              retention_summary: 'Retained 30 days in Trash',
              temp_cleanup_summary: 'Temp cleaned safely',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/settings/data-usage/')) {
          return new Response(
            JSON.stringify({
              total_documents: 3,
              trashed_documents: 0,
              storage_bytes: 20480,
              temp_files_count: 2,
              temp_files_bytes: 512,
              retention_policy: '30 days trash',
              documents: [],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/health/')) {
          return new Response(
            JSON.stringify({
              status: 'ok',
              database: 'ok',
              libreoffice_available: true,
              mermaid_cli_available: true,
              ollama_enabled: false,
              openrouter_enabled: false,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ results: [], count: 0 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.documentElement.classList.remove('dark');
  });

  it('renders all 11 settings categories, switches sections, persists settings, and updates dark mode immediately', async () => {
    renderSettings();

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Settings & Control Center/i })).toBeInTheDocument();
    });

    const nav = screen.getByRole('navigation', { name: 'Settings categories' });
    expect(nav).toHaveTextContent('Profile');
    expect(nav).toHaveTextContent('Document Defaults');
    expect(nav).toHaveTextContent('AI & Models');
    expect(nav).toHaveTextContent('Privacy & Data');
    expect(nav).toHaveTextContent('Usage & Limits');
    expect(nav).toHaveTextContent('About Docrift');

    // Switch to Profile and save display name
    fireEvent.click(screen.getByRole('button', { name: /^Profile\s+/i }));
    await waitFor(() => expect(screen.getByLabelText('Display name')).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Maya K Verma' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(calls.some((c) => c.url.includes('/api/settings/profile/'))).toBe(true));

    // Switch to Document Defaults
    fireEvent.click(screen.getByRole('button', { name: /^Document Defaults\s+/i }));
    await waitFor(() => expect(screen.getByLabelText('Default page size')).toBeInTheDocument());
    expect(
      screen.getByLabelText(/Generate charts only when real numerical data exists/i),
    ).toBeDisabled();

    // Switch to AI & Models and trigger OpenRouter connection check without any API key input
    fireEvent.click(screen.getByRole('button', { name: /^AI & Models\s+/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Test OpenRouter Connection' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Test OpenRouter Connection' }));
    await waitFor(() =>
      expect(screen.getByText(/NOT_CONFIGURED: OPENROUTER_ENABLED is false\./)).toBeInTheDocument(),
    );

    // Switch to Notifications and verify honest console email notice
    fireEvent.click(screen.getByRole('button', { name: /^Notifications\s+/i }));
    await waitFor(() => expect(screen.getByText(/Console Email Only/i)).toBeInTheDocument());
    expect(screen.getByLabelText(/Email notifications/i)).toBeDisabled();

    // Switch to Appearance and toggle Dark Mode immediately on DOM
    fireEvent.click(screen.getByRole('button', { name: /^Appearance\s+/i }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Light Mode/i })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /Dark Mode/i }));
    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(true));

    // Switch to Usage & Limits and About
    fireEvent.click(screen.getByRole('button', { name: /^Usage & Limits\s+/i }));
    await waitFor(() => expect(screen.getByText("Today's Cloud Requests")).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /^About Docrift\s+/i }));
    await waitFor(() => expect(screen.getByText('Zero-Paid-API Enforcement')).toBeInTheDocument());
  });
});
