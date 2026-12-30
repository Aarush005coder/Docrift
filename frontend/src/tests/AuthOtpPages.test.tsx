import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';
import { ErrorBoundary } from '../components/common/ErrorBoundary';

function renderAuthRoute(route: string) {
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

const verifiedUser = {
  id: 'u-auth-1',
  email: 'alex@example.com',
  full_name: 'Alex Morgan',
  is_guest: false,
  email_verified: true,
  email_verification_note: 'Verified via email OTP',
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
    general_settings_json: { default_landing_page: '/dashboard' },
    onboarding_completed: true,
  },
};

describe('Premium Auth Pages, 6-Box OTP & Forgot Password Flows', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders centered card Sign In with Remember Me, Show/Hide toggle, and generic invalid error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/auth/me/')) {
          return new Response('{}', { status: 401 });
        }
        if (url.includes('/api/auth/login/')) {
          return new Response(JSON.stringify({ detail: 'Invalid email or password.' }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('{}', { status: 200 });
      }),
    );

    renderAuthRoute('/login');
    await screen.findByRole('heading', { name: /Welcome back/i });

    expect(
      screen.queryByRole('heading', { name: /Transform Your Documents Into Professional Work\./i }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Remember me for 14 days/i)).toBeInTheDocument();

    const pwdInput = screen.getByLabelText('Password') as HTMLInputElement;
    expect(pwdInput.type).toBe('password');
    fireEvent.click(screen.getByLabelText('Show password'));
    expect(pwdInput.type).toBe('text');

    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'u@example.com' } });
    fireEvent.change(pwdInput, { target: { value: 'wrongpassword' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));
    await screen.findByText('Incorrect email or password.');
  });

  it('validates Sign Up fields, strength meter, sends OTP, supports 6-digit paste, and activates account', async () => {
    let registered = false;
    let verified = false;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/auth/me/')) {
          return verified
            ? new Response(JSON.stringify({ user: verifiedUser }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
              })
            : new Response('{}', { status: 401 });
        }
        if (url.includes('/api/auth/register/')) {
          registered = true;
          return new Response(
            JSON.stringify({
              requires_verification: true,
              email: 'alex@example.com',
              masked_email: 'al***@example.com',
              expires_in_seconds: 300,
              resend_cooldown_seconds: 30,
              message: "We've sent a verification code to your email address.",
            }),
            { status: 201, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/auth/verify-otp/')) {
          const parsed = JSON.parse(String(init?.body || '{}'));
          if (parsed.otp !== '482913') {
            return new Response(
              JSON.stringify({ detail: 'Incorrect verification code. 4 attempt(s) remaining.' }),
              { status: 400, headers: { 'content-type': 'application/json' } },
            );
          }
          verified = true;
          return new Response(
            JSON.stringify({
              verified: true,
              purpose: 'register',
              user: verifiedUser,
              message: 'Email verified successfully.',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/documents/')) {
          return new Response(JSON.stringify({ count: 0, results: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('{}', { status: 200 });
      }),
    );

    renderAuthRoute('/register');
    await screen.findByRole('heading', { name: /Create your Docrift account/i });

    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Alex Morgan' } });
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password (min 10 characters)'), {
      target: { value: 'StrongPass123!' },
    });
    expect(screen.getByText('Strong')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'StrongPass123!' },
    });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }));

    await screen.findByRole('heading', { name: /Enter verification code/i });
    expect(registered).toBe(true);
    expect(screen.getByText(/al\*\*\*@example\.com/)).toBeInTheDocument();
    expect(screen.getByText(/Resend in 30s/)).toBeInTheDocument();

    // Paste complete 6-digit OTP into first box -> auto-submits once cleanly
    const box1 = screen.getByLabelText('Digit 1 of 6');
    fireEvent.paste(box1, {
      clipboardData: { getData: () => '482913' },
    });
    expect((screen.getByLabelText('Digit 6 of 6') as HTMLInputElement).value).toBe('3');
    await waitFor(() => expect(verified).toBe(true));
  });

  it('completes 3-step Forgot Password flow via OTP and new password', async () => {
    let resetDone = false;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/auth/me/')) {
          return new Response('{}', { status: 401 });
        }
        if (url.includes('/api/auth/forgot-password/')) {
          return new Response(
            JSON.stringify({
              masked_email: 'al***@example.com',
              expires_in_seconds: 300,
              resend_cooldown_seconds: 30,
              message: "If an account is registered for that email, we've sent a 6-digit reset code.",
            }),
            { status: 202, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/auth/verify-otp/')) {
          return new Response(
            JSON.stringify({
              verified: true,
              purpose: 'password_reset',
              reset_token: 'tok-abc-123',
              message: 'Code verified.',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/api/auth/reset-password/')) {
          resetDone = true;
          return new Response(
            JSON.stringify({ message: 'Your password has been updated.' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('{}', { status: 200 });
      }),
    );

    renderAuthRoute('/password-reset');
    await screen.findByRole('heading', { name: /Reset your password/i });

    fireEvent.change(screen.getByLabelText('Registered email'), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send Reset Code/i }));

    await screen.findByRole('heading', { name: /Verify reset code/i });
    fireEvent.paste(screen.getByLabelText('Digit 1 of 6'), {
      clipboardData: { getData: () => '123456' },
    });

    await screen.findByRole('heading', { name: /Create a new password/i });
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'NewStrongPass123!' },
    });
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'NewStrongPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Update Password/i }));

    await screen.findByRole('heading', { name: /Password updated/i });
    expect(resetDone).toBe(true);
  });

  it('redirects signed-in users away from auth routes and ignores external ?next= open redirects', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/auth/me/')) {
          return new Response(JSON.stringify({ user: verifiedUser }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/api/documents/')) {
          return new Response(JSON.stringify({ count: 0, results: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('{}', { status: 200 });
      }),
    );

    renderAuthRoute('/login?next=//evil.example.com');
    expect(screen.queryByRole('heading', { name: /Welcome back/i })).not.toBeInTheDocument();
    await screen.findByRole('heading', { name: /Your Documents/i });
  });

  it('preserves OTP expiry and resend cooldown deadlines across page reload via sessionStorage ISO timestamps', async () => {
    const expiresAt = new Date(Date.now() + 185_000).toISOString();
    const resendAvailableAt = new Date(Date.now() + 19_000).toISOString();
    sessionStorage.setItem(
      'dp_pending_otp',
      JSON.stringify({
        email: 'alex@example.com',
        maskedEmail: 'al***@example.com',
        expiresAt,
        resendAvailableAt,
      }),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/auth/me/')) {
          return new Response('{}', { status: 401 });
        }
        return new Response('{}', { status: 200 });
      }),
    );

    renderAuthRoute('/verify-otp');
    await screen.findByRole('heading', { name: /Enter verification code/i });
    expect(screen.getByText(/Code expires in 03:0/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Resend in 1[89]s/i })).toBeDisabled();
  });

  it('displays register API error cleanly without crashing the Register component', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/auth/me/')) {
          return new Response('{}', { status: 401 });
        }
        if (url.includes('/api/auth/register/')) {
          return new Response(
            JSON.stringify({ message: 'Unable to send email right now.', code: 'email_delivery_failed' }),
            { status: 502, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('{}', { status: 200 });
      }),
    );

    renderAuthRoute('/register');
    await screen.findByRole('heading', { name: /Create your Docrift account/i });

    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Alex Morgan' } });
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'alex@example.com' } });
    fireEvent.change(screen.getByLabelText('Password (min 10 characters)'), {
      target: { value: 'StrongPassword!99' },
    });
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'StrongPassword!99' },
    });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }));

    await screen.findByText('Unable to send email right now.');
    expect(screen.getByRole('heading', { name: /Create your Docrift account/i })).toBeInTheDocument();
  });

  it('catches unexpected render errors inside ErrorBoundary instead of rendering a blank white screen', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    function Bomb(): never {
      throw new Error('boom during render');
    }

    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(/Something went wrong/i);
    expect(screen.getByRole('button', { name: /Refresh Page/i })).toBeInTheDocument();
    spy.mockRestore();
  });
});
