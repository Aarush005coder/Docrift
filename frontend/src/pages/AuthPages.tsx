import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { AuthLayoutShell } from '../components/auth/AuthLayoutShell';
import { OtpInputGroup } from '../components/auth/OtpInputGroup';
import { Button, StatusBanner } from '../components/common/StitchPrimitives';
import { isSafeRedirectPath, useAuth } from '../features/auth/AuthProvider';
import { apiRequest, ApiError } from '../services/apiClient';

const PENDING_OTP_STORAGE_KEY = 'dp_pending_otp';

const COMMON_WEAK_PASSWORDS = new Set([
  'password1234',
  '1234567890',
  'qwerty12345',
  'letmein12345',
  'welcome12345',
  'admin123456',
  'docrift1234',
]);

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.'),
  remember_me: z.boolean().optional(),
});

const registerSchema = z
  .object({
    full_name: z.string().trim().min(2, 'Enter your full name (at least 2 characters).').max(150),
    email: z.string().trim().email('Enter a valid email address.'),
    password: z
      .string()
      .min(10, 'Password must be at least 10 characters.')
      .regex(/[A-Za-z]/, 'Include at least one letter.')
      .refine((v) => !/^\d+$/.test(v), 'Password cannot be entirely numbers.'),
    confirm_password: z.string().min(1, 'Confirm your password.'),
    accept_terms: z.boolean().refine((v) => v === true, {
      message: 'Please accept the Docrift terms and privacy commitments to continue.',
    }),
  })
  .refine((data) => data.password === data.confirm_password, {
    message: 'Passwords do not match.',
    path: ['confirm_password'],
  });

const forgotEmailSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
});

const newPasswordSchema = z
  .object({
    new_password: z
      .string()
      .min(10, 'Password must be at least 10 characters.')
      .regex(/[A-Za-z]/, 'Include at least one letter.')
      .refine((v) => !/^\d+$/.test(v), 'Password cannot be entirely numbers.'),
    confirm_password: z.string().min(1, 'Confirm your new password.'),
  })
  .refine((d) => d.new_password === d.confirm_password, {
    message: 'Passwords do not match.',
    path: ['confirm_password'],
  });

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = String(Math.floor(safe / 60)).padStart(2, '0');
  const s = String(safe % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function secondsUntilIso(iso: string | null | undefined, fallbackSeconds: number): number {
  if (iso) {
    const ms = Date.parse(iso) - Date.now();
    if (Number.isFinite(ms)) return Math.max(0, Math.ceil(ms / 1000));
  }
  return Math.max(0, fallbackSeconds);
}

function resolveDeadlineIso(iso: string | undefined, fallbackSeconds: number): string {
  if (iso && Number.isFinite(Date.parse(iso))) return iso;
  return new Date(Date.now() + fallbackSeconds * 1000).toISOString();
}

function maskEmailAddress(email: string): string {
  const clean = email.trim().toLowerCase();
  if (!clean.includes('@')) return clean;
  const [local, domain] = clean.split('@');
  const prefix = local.length >= 2 ? local.slice(0, 2) : local.slice(0, 1);
  return `${prefix}***@${domain}`;
}

function evaluatePasswordStrength(pwd: string, email?: string, fullName?: string) {
  const lowerPwd = pwd.toLowerCase();
  const checks = {
    length: pwd.length >= 10,
    notNumericOnly: pwd.length > 0 && !/^\d+$/.test(pwd) && /[A-Za-z]/.test(pwd),
    mixedCase: /[A-Z]/.test(pwd) && /[a-z]/.test(pwd),
    numOrSym: /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(pwd),
  };

  let tooSimilar = false;
  if (email) {
    const localPart = email.trim().toLowerCase().split('@')[0] || '';
    if (localPart.length >= 3 && lowerPwd.includes(localPart)) tooSimilar = true;
  }
  if (!tooSimilar && fullName) {
    const parts = fullName
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((p) => p.length >= 3);
    if (parts.some((p) => lowerPwd.includes(p))) tooSimilar = true;
  }

  const isCommon = COMMON_WEAK_PASSWORDS.has(lowerPwd);
  let score = Object.values(checks).filter(Boolean).length;
  if (tooSimilar || isCommon) score = Math.min(score, 1);

  const label =
    score <= 1 ? 'Weak' : score === 2 ? 'Fair' : score === 3 ? 'Good' : 'Strong';
  const barColor =
    score <= 1
      ? 'bg-rose-500'
      : score === 2
        ? 'bg-amber-500'
        : score === 3
          ? 'bg-indigo-500'
          : 'bg-emerald-600';

  return { checks, tooSimilar, isCommon, score, label, barColor };
}

function PasswordStrengthMeter({
  password,
  email,
  fullName,
}: {
  password: string;
  email?: string;
  fullName?: string;
}) {
  const { checks, tooSimilar, isCommon, score, label, barColor } = useMemo(
    () => evaluatePasswordStrength(password, email, fullName),
    [email, fullName, password],
  );
  if (!password) return null;

  return (
    <div className="mt-1.5 flex flex-col gap-1.5" aria-live="polite">
      <div className="flex items-center justify-between text-[11px] font-label">
        <span className="text-light-on-surface-variant dark:text-[#A8B0C0]">Password strength</span>
        <span className="text-light-on-surface dark:text-[#F5F7FA] font-semibold">{label}</span>
      </div>
      <div className="grid grid-cols-4 gap-1">
        {[1, 2, 3, 4].map((idx) => (
          <div
            key={idx}
            className={`h-1.5 rounded-full transition-colors ${
              idx <= score ? barColor : 'bg-light-surface-container-high dark:bg-[#262D3A]'
            }`}
          />
        ))}
      </div>
      <ul className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] text-light-on-surface-variant dark:text-[#A8B0C0]">
        {[
          { ok: checks.length, text: '10+ characters' },
          { ok: checks.notNumericOnly, text: 'Not only numbers' },
          { ok: checks.mixedCase, text: 'Upper & lowercase' },
          { ok: checks.numOrSym, text: 'Number or symbol' },
        ].map((item) => (
          <li
            key={item.text}
            className={`inline-flex items-center gap-1 ${
              item.ok ? 'text-emerald-700 dark:text-emerald-400' : ''
            }`}
          >
            <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>{item.text}</span>
          </li>
        ))}
      </ul>
      {(tooSimilar || isCommon) && (
        <p className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-300">
          <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>
            {isCommon
              ? 'Avoid commonly guessed passwords.'
              : 'Avoid using your name or email inside your password.'}
          </span>
        </p>
      )}
    </div>
  );
}

const INPUT_CLS =
  'w-full rounded-lg border border-light-outline-variant dark:border-[#2E3648] bg-light-surface-container-lowest dark:bg-[#111622] py-2.5 font-body text-body-md text-light-on-surface dark:text-[#F5F7FA] placeholder:text-light-on-surface-variant/65 dark:placeholder:text-[#6B7280] focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none';

export function LoginPage() {
  const { login, resendOtp } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [serverError, setServerError] = useState<string | null>(null);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [showPwd, setShowPwd] = useState(false);

  const safeNext = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return isSafeRedirectPath(params.get('next'));
  }, [location.search]);

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    defaultValues: { remember_me: false },
  });

  const onSubmit = async (vals: z.infer<typeof loginSchema>) => {
    setServerError(null);
    setUnverifiedEmail(null);
    try {
      const logged = await login(vals.email, vals.password, Boolean(vals.remember_me));
      const fallbackLanding =
        isSafeRedirectPath(logged.preferences?.general_settings_json?.default_landing_page) ||
        '/dashboard';
      navigate(safeNext || fallbackLanding, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'email_not_verified') {
        setUnverifiedEmail(vals.email.trim().toLowerCase());
        setServerError(err.message);
        return;
      }
      if (err instanceof ApiError && (err.status === 401 || err.status === 400)) {
        setServerError('Incorrect email or password.');
        return;
      }
      setServerError(err instanceof ApiError ? err.message : 'Unable to sign in right now.');
    }
  };

  const handleGoVerify = async () => {
    const email = unverifiedEmail || getValues('email').trim().toLowerCase();
    if (!email) return;
    try {
      const challenge = await resendOtp(email, 'register');
      const expSec = challenge.expires_in_seconds || 300;
      const cdSec = challenge.resend_cooldown_seconds || 30;
      const state: PendingOtpState = {
        email,
        maskedEmail: challenge.masked_email || maskEmailAddress(email),
        expiresInSeconds: expSec,
        cooldownSeconds: cdSec,
        expiresAt: resolveDeadlineIso(challenge.expires_at, expSec),
        resendAvailableAt: resolveDeadlineIso(challenge.resend_available_at, cdSec),
        notice: challenge.message || "We've sent a verification code to your email address.",
        nextPath: safeNext || undefined,
      };
      sessionStorage.setItem(PENDING_OTP_STORAGE_KEY, JSON.stringify(state));
      navigate('/verify-otp', { state });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'otp_cooldown') {
        const state: PendingOtpState = {
          email,
          maskedEmail: maskEmailAddress(email),
          expiresInSeconds: 300,
          cooldownSeconds: 30,
          expiresAt: resolveDeadlineIso(undefined, 300),
          resendAvailableAt: resolveDeadlineIso(undefined, 30),
          notice: "We've sent a verification code to your email address.",
          nextPath: safeNext || undefined,
        };
        sessionStorage.setItem(PENDING_OTP_STORAGE_KEY, JSON.stringify(state));
        navigate('/verify-otp', { state });
        return;
      }
      setServerError(
        err instanceof ApiError ? err.message : 'Unable to resend verification code right now.',
      );
    }
  };

  return (
    <AuthLayoutShell>
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <h1 className="font-headline text-headline-md text-light-on-surface dark:text-[#F5F7FA]">
            Welcome back
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-[#A8B0C0]">
            Sign in to continue creating beautifully crafted documents.
          </p>
        </div>

        <div aria-live="polite">
          {serverError && (
            <StatusBanner
              tone="error"
              message={serverError}
              action={
                unverifiedEmail ? (
                  <button
                    type="button"
                    onClick={handleGoVerify}
                    className="font-label text-label-md underline text-light-primary dark:text-[#818CF8] hover:opacity-80 shrink-0 min-h-[32px]"
                  >
                    Verify OTP
                  </button>
                ) : undefined
              }
            />
          )}
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="login-email"
              className="font-label text-label-md text-light-on-surface dark:text-[#E5E7EB]"
            >
              Email address
            </label>
            <div className="relative">
              <Mail
                className="w-4 h-4 text-light-on-surface-variant dark:text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                autoCapitalize="off"
                spellCheck={false}
                placeholder="you@company.com"
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? 'login-email-error' : undefined}
                {...register('email')}
                className={`${INPUT_CLS} pl-9 pr-3`}
              />
            </div>
            {errors.email && (
              <span id="login-email-error" className="font-body text-body-sm text-light-error">
                {errors.email.message}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="login-password"
                className="font-label text-label-md text-light-on-surface dark:text-[#E5E7EB]"
              >
                Password
              </label>
              <Link
                to="/password-reset"
                className="font-label text-label-md text-light-primary dark:text-[#818CF8] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary rounded"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <Lock
                className="w-4 h-4 text-light-on-surface-variant dark:text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="login-password"
                type={showPwd ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Enter your password"
                aria-invalid={Boolean(errors.password)}
                aria-describedby={errors.password ? 'login-password-error' : undefined}
                {...register('password')}
                className={`${INPUT_CLS} pl-9 pr-10`}
              />
              <button
                type="button"
                aria-label={showPwd ? 'Hide password' : 'Show password'}
                onClick={() => setShowPwd((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded text-light-on-surface-variant dark:text-[#9CA3AF] hover:text-light-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary"
              >
                {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {errors.password && (
              <span id="login-password-error" className="font-body text-body-sm text-light-error">
                {errors.password.message}
              </span>
            )}
          </div>

          <label className="inline-flex items-center gap-2 font-body text-body-sm text-light-on-surface-variant dark:text-[#A8B0C0] cursor-pointer min-h-[32px]">
            <input
              type="checkbox"
              {...register('remember_me')}
              className="rounded border-light-outline-variant text-light-primary focus:ring-light-primary"
            />
            <span>Remember me for 14 days</span>
          </label>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={isSubmitting}
            className="w-full min-h-[44px] justify-center"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                <span>Signing in...</span>
              </>
            ) : (
              <span>Sign In</span>
            )}
          </Button>
        </form>

        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-[#A8B0C0] text-center pt-1">
          New to Docrift?{' '}
          <Link
            to="/register"
            className="text-light-primary dark:text-[#818CF8] font-label font-semibold hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary rounded"
          >
            Create an account
          </Link>
        </p>
      </div>
    </AuthLayoutShell>
  );
}

export function RegisterPage() {
  const { register: registerAccount } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const initialEmail =
    (location.state as { email?: string } | null)?.email || '';
  const initialName =
    (location.state as { fullName?: string } | null)?.fullName || '';

  const [serverError, setServerError] = useState<string | null>(null);
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const {
    register,
    watch,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof registerSchema>>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      full_name: initialName,
      email: initialEmail,
      accept_terms: false,
    },
  });

  const watchedPassword = watch('password') || '';
  const watchedEmail = watch('email') || '';
  const watchedName = watch('full_name') || '';

  const onSubmit = async (vals: z.infer<typeof registerSchema>) => {
    setServerError(null);
    try {
      const challenge = await registerAccount(
        vals.email,
        vals.password,
        vals.full_name,
        vals.confirm_password,
        vals.accept_terms,
      );
      if (challenge.user && !challenge.requires_verification) {
        navigate('/dashboard');
        return;
      }
      const expSec = challenge.expires_in_seconds || 300;
      const cdSec = challenge.resend_cooldown_seconds || 30;
      const nextState: PendingOtpState = {
        email: challenge.email || vals.email.trim().toLowerCase(),
        fullName: vals.full_name,
        maskedEmail: challenge.masked_email || maskEmailAddress(vals.email),
        expiresInSeconds: expSec,
        cooldownSeconds: cdSec,
        expiresAt: resolveDeadlineIso(challenge.expires_at, expSec),
        resendAvailableAt: resolveDeadlineIso(challenge.resend_available_at, cdSec),
        notice: challenge.message || "We've sent a verification code to your email address.",
      };
      try {
        sessionStorage.setItem(PENDING_OTP_STORAGE_KEY, JSON.stringify(nextState));
      } catch {
        // ignore storage errors in restricted browser contexts
      }
      navigate('/verify-otp', { state: nextState });
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error && err.message
            ? err.message
            : 'Unable to send verification code right now.';
      setServerError(msg);
    }
  };

  return (
    <AuthLayoutShell>
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <h1 className="font-headline text-headline-md text-light-on-surface dark:text-[#F5F7FA]">
            Create your Docrift account
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-[#A8B0C0]">
            Verify your email to keep enhanced documents and exports private.
          </p>
        </div>

        <div aria-live="polite">{serverError && <StatusBanner tone="error" message={serverError} />}</div>

        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-3.5" noValidate>
          <div className="flex flex-col gap-1">
            <label
              htmlFor="reg-name"
              className="font-label text-label-md text-light-on-surface dark:text-[#E5E7EB]"
            >
              Full name
            </label>
            <div className="relative">
              <UserIcon
                className="w-4 h-4 text-light-on-surface-variant dark:text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="reg-name"
                type="text"
                autoComplete="name"
                placeholder="Alex Morgan"
                aria-invalid={Boolean(errors.full_name)}
                aria-describedby={errors.full_name ? 'reg-name-error' : undefined}
                {...register('full_name')}
                className={`${INPUT_CLS} py-2 pl-9 pr-3`}
              />
            </div>
            {errors.full_name && (
              <span id="reg-name-error" className="font-body text-body-sm text-light-error">
                {errors.full_name.message}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="reg-email"
              className="font-label text-label-md text-light-on-surface dark:text-[#E5E7EB]"
            >
              Email address
            </label>
            <div className="relative">
              <Mail
                className="w-4 h-4 text-light-on-surface-variant dark:text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="reg-email"
                type="email"
                autoComplete="email"
                autoCapitalize="off"
                spellCheck={false}
                placeholder="alex@organization.org"
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? 'reg-email-error' : undefined}
                {...register('email')}
                className={`${INPUT_CLS} py-2 pl-9 pr-3`}
              />
            </div>
            {errors.email && (
              <span id="reg-email-error" className="font-body text-body-sm text-light-error">
                {errors.email.message}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="reg-password"
              className="font-label text-label-md text-light-on-surface dark:text-[#E5E7EB]"
            >
              Password (min 10 characters)
            </label>
            <div className="relative">
              <Lock
                className="w-4 h-4 text-light-on-surface-variant dark:text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="reg-password"
                type={showPwd ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Create a strong password"
                aria-invalid={Boolean(errors.password)}
                aria-describedby={errors.password ? 'reg-password-error' : undefined}
                {...register('password')}
                className={`${INPUT_CLS} py-2 pl-9 pr-10`}
              />
              <button
                type="button"
                aria-label={showPwd ? 'Hide password' : 'Show password'}
                onClick={() => setShowPwd((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded text-light-on-surface-variant dark:text-[#9CA3AF] hover:text-light-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary"
              >
                {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {errors.password && (
              <span id="reg-password-error" className="font-body text-body-sm text-light-error">
                {errors.password.message}
              </span>
            )}
            <PasswordStrengthMeter
              password={watchedPassword}
              email={watchedEmail}
              fullName={watchedName}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="reg-confirm-password"
              className="font-label text-label-md text-light-on-surface dark:text-[#E5E7EB]"
            >
              Confirm password
            </label>
            <div className="relative">
              <Lock
                className="w-4 h-4 text-light-on-surface-variant dark:text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="reg-confirm-password"
                type={showConfirm ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Re-enter your password"
                aria-invalid={Boolean(errors.confirm_password)}
                aria-describedby={errors.confirm_password ? 'reg-confirm-password-error' : undefined}
                {...register('confirm_password')}
                className={`${INPUT_CLS} py-2 pl-9 pr-10`}
              />
              <button
                type="button"
                aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                onClick={() => setShowConfirm((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded text-light-on-surface-variant dark:text-[#9CA3AF] hover:text-light-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary"
              >
                {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {errors.confirm_password && (
              <span
                id="reg-confirm-password-error"
                className="font-body text-body-sm text-light-error"
              >
                {errors.confirm_password.message}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <label className="inline-flex items-start gap-2 font-body text-body-sm text-light-on-surface-variant dark:text-[#A8B0C0] cursor-pointer">
              <input
                type="checkbox"
                aria-invalid={Boolean(errors.accept_terms)}
                aria-describedby={errors.accept_terms ? 'reg-terms-error' : undefined}
                {...register('accept_terms')}
                className="mt-0.5 rounded border-light-outline-variant text-light-primary focus:ring-light-primary"
              />
              <span>
                I accept the Docrift terms of use and privacy commitments (original document facts
                stay private; cloud AI is optional and consent-gated).
              </span>
            </label>
            {errors.accept_terms && (
              <span id="reg-terms-error" className="font-body text-body-sm text-light-error">
                {errors.accept_terms.message}
              </span>
            )}
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={isSubmitting}
            className="w-full min-h-[44px] justify-center"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                <span>Sending verification code...</span>
              </>
            ) : (
              <span>Create Account</span>
            )}
          </Button>
        </form>

        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-[#A8B0C0] text-center">
          Already have an account?{' '}
          <Link
            to="/login"
            className="text-light-primary dark:text-[#818CF8] font-label font-semibold hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary rounded"
          >
            Sign in
          </Link>
        </p>
      </div>
    </AuthLayoutShell>
  );
}

interface PendingOtpState {
  email?: string;
  fullName?: string;
  maskedEmail?: string;
  expiresInSeconds?: number;
  cooldownSeconds?: number;
  expiresAt?: string;
  resendAvailableAt?: string;
  notice?: string;
  nextPath?: string;
}

export function VerifyOtpPage() {
  const { verifyOtp, resendOtp } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const initialData: PendingOtpState = useMemo(() => {
    const fromState = (location.state as PendingOtpState | null) || null;
    if (fromState?.email) return fromState;
    try {
      const saved = sessionStorage.getItem(PENDING_OTP_STORAGE_KEY);
      if (saved) return JSON.parse(saved) as PendingOtpState;
    } catch {
      // ignore storage errors
    }
    return {};
  }, [location.state]);

  const email = initialData.email || '';
  const maskedEmail = initialData.maskedEmail || (email ? maskEmailAddress(email) : '');

  const [expiresAtIso, setExpiresAtIso] = useState<string>(() =>
    resolveDeadlineIso(initialData.expiresAt, initialData.expiresInSeconds || 300),
  );
  const [resendAtIso, setResendAtIso] = useState<string>(() =>
    resolveDeadlineIso(initialData.resendAvailableAt, initialData.cooldownSeconds ?? 30),
  );

  const [otp, setOtp] = useState('');
  const [expiresLeft, setExpiresLeft] = useState<number>(() =>
    secondsUntilIso(expiresAtIso, initialData.expiresInSeconds || 300),
  );
  const [cooldownLeft, setCooldownLeft] = useState<number>(() =>
    secondsUntilIso(resendAtIso, initialData.cooldownSeconds ?? 30),
  );
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(
    initialData.notice || "We've sent a verification code to your email address.",
  );
  const submitLockRef = useRef(false);

  useEffect(() => {
    if (!email) return;
    const sync = () => {
      setExpiresLeft(secondsUntilIso(expiresAtIso, 0));
      setCooldownLeft(secondsUntilIso(resendAtIso, 0));
    };
    sync();
    const timer = window.setInterval(sync, 1000);
    return () => window.clearInterval(timer);
  }, [email, expiresAtIso, resendAtIso]);

  if (!email) {
    return (
      <AuthLayoutShell>
        <div className="flex flex-col gap-4">
          <h1 className="font-headline text-headline-md text-light-on-surface dark:text-[#F5F7FA]">
            Verify your email
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-[#A8B0C0]">
            Start creating your account first so we can send a 6-digit verification code to your
            inbox.
          </p>
          <Button
            variant="primary"
            size="lg"
            onClick={() => navigate('/register')}
            className="w-full min-h-[44px] justify-center"
          >
            Go to Sign Up
          </Button>
        </div>
      </AuthLayoutShell>
    );
  }

  const handleVerify = async (codeToSubmit = otp) => {
    if (submitLockRef.current || submitting) return;
    if (codeToSubmit.length !== 6) {
      setErrorMsg('Enter all 6 digits of your verification code.');
      return;
    }
    submitLockRef.current = true;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await verifyOtp(email, codeToSubmit, 'register');
      sessionStorage.removeItem(PENDING_OTP_STORAGE_KEY);
      setStatusMsg(res.message || 'Email verified! Redirecting...');
      const landing =
        isSafeRedirectPath(initialData.nextPath) ||
        isSafeRedirectPath(res.user?.preferences?.general_settings_json?.default_landing_page) ||
        '/dashboard';
      navigate(landing, { replace: true });
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Unable to verify code. Check digits and try again.',
      );
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    setErrorMsg(null);
    setResending(true);
    try {
      const res = await resendOtp(email, 'register');
      const expSec = res.expires_in_seconds || 300;
      const cdSec = res.resend_cooldown_seconds || 30;
      const nextExpIso = resolveDeadlineIso(res.expires_at, expSec);
      const nextResendIso = resolveDeadlineIso(res.resend_available_at, cdSec);
      setExpiresAtIso(nextExpIso);
      setResendAtIso(nextResendIso);
      setExpiresLeft(secondsUntilIso(nextExpIso, expSec));
      setCooldownLeft(secondsUntilIso(nextResendIso, cdSec));
      setOtp('');
      const msg = res.message || 'A fresh 6-digit verification code has been sent.';
      setStatusMsg(msg);
      const updatedState: PendingOtpState = {
        ...initialData,
        expiresInSeconds: expSec,
        cooldownSeconds: cdSec,
        expiresAt: nextExpIso,
        resendAvailableAt: nextResendIso,
        notice: msg,
      };
      sessionStorage.setItem(PENDING_OTP_STORAGE_KEY, JSON.stringify(updatedState));
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Unable to resend verification code right now.',
      );
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthLayoutShell>
      <div className="flex flex-col gap-5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-col gap-1.5">
            <span className="inline-flex items-center gap-1.5 text-light-primary dark:text-[#818CF8] font-label text-label-sm uppercase tracking-wide">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>Email Verification</span>
            </span>
            <h1 className="font-headline text-headline-md text-light-on-surface dark:text-[#F5F7FA]">
              Enter verification code
            </h1>
          </div>
          <button
            type="button"
            onClick={() =>
              navigate('/register', {
                state: { email, fullName: initialData.fullName },
              })
            }
            className="inline-flex items-center gap-1 font-label text-label-sm text-light-primary dark:text-[#818CF8] hover:underline shrink-0 min-h-[32px]"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Change email</span>
          </button>
        </div>

        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-[#A8B0C0]">
          {statusMsg} Sent to{' '}
          <strong className="text-light-on-surface dark:text-[#F5F7FA] font-semibold">
            {maskedEmail}
          </strong>
          .
        </p>

        <div aria-live="polite">{errorMsg && <StatusBanner tone="error" message={errorMsg} />}</div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleVerify(otp);
          }}
          className="flex flex-col gap-4"
        >
          <OtpInputGroup
            value={otp}
            onChange={setOtp}
            onComplete={(code) => void handleVerify(code)}
            disabled={submitting || expiresLeft === 0}
          />

          <div className="flex items-center justify-between text-[12px] font-body">
            <span
              className={`inline-flex items-center gap-1 tabular-nums ${
                expiresLeft <= 60
                  ? 'text-amber-700 dark:text-amber-300 font-medium'
                  : 'text-light-on-surface-variant dark:text-[#A8B0C0]'
              }`}
            >
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              {expiresLeft > 0
                ? `Code expires in ${formatCountdown(expiresLeft)}`
                : 'Code expired — request a new code'}
            </span>

            <button
              type="button"
              disabled={cooldownLeft > 0 || resending}
              onClick={handleResend}
              className="inline-flex items-center gap-1 font-label text-label-sm text-light-primary dark:text-[#818CF8] hover:underline disabled:text-light-on-surface-variant disabled:no-underline disabled:opacity-60 min-h-[32px]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>
                {resending
                  ? 'Sending...'
                  : cooldownLeft > 0
                    ? `Resend in ${cooldownLeft}s`
                    : 'Resend OTP'}
              </span>
            </button>
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={submitting || otp.length !== 6 || expiresLeft === 0}
            className="w-full min-h-[44px] justify-center"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                <span>Verifying...</span>
              </>
            ) : (
              <span>Verify OTP &amp; Activate Account</span>
            )}
          </Button>
        </form>

        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-[#A8B0C0] text-center">
          Already verified?{' '}
          <Link
            to="/login"
            className="text-light-primary dark:text-[#818CF8] font-label font-semibold hover:underline"
          >
            Sign in
          </Link>
        </p>
      </div>
    </AuthLayoutShell>
  );
}

export function PasswordResetPage() {
  const { verifyOtp, resendOtp } = useAuth();
  const [step, setStep] = useState<'email' | 'otp' | 'password' | 'done'>('email');
  const [targetEmail, setTargetEmail] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [expiresAtIso, setExpiresAtIso] = useState<string>(() => resolveDeadlineIso(undefined, 300));
  const [resendAtIso, setResendAtIso] = useState<string>(() => resolveDeadlineIso(undefined, 30));
  const [expiresLeft, setExpiresLeft] = useState(300);
  const [cooldownLeft, setCooldownLeft] = useState(30);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const resetOtpLockRef = useRef(false);

  const emailForm = useForm<z.infer<typeof forgotEmailSchema>>({
    resolver: zodResolver(forgotEmailSchema),
  });
  const passwordForm = useForm<z.infer<typeof newPasswordSchema>>({
    resolver: zodResolver(newPasswordSchema),
  });
  const watchedNewPwd = passwordForm.watch('new_password') || '';

  useEffect(() => {
    if (step !== 'otp') return;
    const sync = () => {
      setExpiresLeft(secondsUntilIso(expiresAtIso, 0));
      setCooldownLeft(secondsUntilIso(resendAtIso, 0));
    };
    sync();
    const t = window.setInterval(sync, 1000);
    return () => window.clearInterval(t);
  }, [expiresAtIso, resendAtIso, step]);

  const handleRequestResetOtp = async (vals: z.infer<typeof forgotEmailSchema>) => {
    setErrorMsg(null);
    const cleanEmail = vals.email.trim().toLowerCase();
    try {
      const res = await apiRequest<{
        masked_email?: string;
        expires_in_seconds?: number;
        resend_cooldown_seconds?: number;
        expires_at?: string;
        resend_available_at?: string;
        message: string;
      }>('/api/auth/forgot-password/', {
        method: 'POST',
        body: JSON.stringify({ email: cleanEmail }),
      });
      const expSec = res.expires_in_seconds || 300;
      const cdSec = res.resend_cooldown_seconds || 30;
      const nextExp = resolveDeadlineIso(res.expires_at, expSec);
      const nextCd = resolveDeadlineIso(res.resend_available_at, cdSec);
      setTargetEmail(cleanEmail);
      setMaskedEmail(res.masked_email || maskEmailAddress(cleanEmail));
      setExpiresAtIso(nextExp);
      setResendAtIso(nextCd);
      setExpiresLeft(secondsUntilIso(nextExp, expSec));
      setCooldownLeft(secondsUntilIso(nextCd, cdSec));
      setStatusMsg(res.message);
      setStep('otp');
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Unable to send reset code right now.',
      );
    }
  };

  const handleVerifyResetOtp = async (codeToVerify = otp) => {
    if (resetOtpLockRef.current || busy) return;
    if (codeToVerify.length !== 6) {
      setErrorMsg('Enter the 6-digit reset code from your email.');
      return;
    }
    resetOtpLockRef.current = true;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await verifyOtp(targetEmail, codeToVerify, 'password_reset');
      setResetToken(res.reset_token || '');
      setStatusMsg(res.message || 'Code verified. Set your new password below.');
      setStep('password');
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Verification failed. Check your code and try again.',
      );
    } finally {
      resetOtpLockRef.current = false;
      setBusy(false);
    }
  };

  const handleResendResetOtp = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await resendOtp(targetEmail, 'password_reset');
      const expSec = res.expires_in_seconds || 300;
      const cdSec = res.resend_cooldown_seconds || 30;
      const nextExp = resolveDeadlineIso(res.expires_at, expSec);
      const nextCd = resolveDeadlineIso(res.resend_available_at, cdSec);
      setExpiresAtIso(nextExp);
      setResendAtIso(nextCd);
      setExpiresLeft(secondsUntilIso(nextExp, expSec));
      setCooldownLeft(secondsUntilIso(nextCd, cdSec));
      setOtp('');
      setStatusMsg(res.message || 'If your email is registered, a fresh reset code was sent.');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to resend reset code.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNewPassword = async (vals: z.infer<typeof newPasswordSchema>) => {
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/reset-password/', {
        method: 'POST',
        body: JSON.stringify({
          email: targetEmail,
          otp,
          reset_token: resetToken,
          new_password: vals.new_password,
          confirm_password: vals.confirm_password,
        }),
      });
      setStatusMsg(res.message);
      setStep('done');
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Unable to update your password right now.',
      );
    }
  };

  return (
    <AuthLayoutShell>
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <span className="inline-flex items-center gap-1.5 text-light-primary dark:text-[#818CF8] font-label text-label-sm uppercase tracking-wide">
            <KeyRound className="w-4 h-4" aria-hidden="true" />
            <span>Password Recovery</span>
          </span>
          <h1 className="font-headline text-headline-md text-light-on-surface dark:text-[#F5F7FA]">
            {step === 'email'
              ? 'Reset your password'
              : step === 'otp'
                ? 'Verify reset code'
                : step === 'password'
                  ? 'Create a new password'
                  : 'Password updated'}
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-[#A8B0C0]">
            {step === 'email'
              ? "Enter your registered email address and we'll send a 6-digit security code."
              : step === 'otp'
                ? `${statusMsg} (${maskedEmail})`
                : step === 'password'
                  ? 'Choose a strong password at least 10 characters long.'
                  : statusMsg}
          </p>
        </div>

        <div aria-live="polite">{errorMsg && <StatusBanner tone="error" message={errorMsg} />}</div>

        {step === 'email' && (
          <form
            onSubmit={emailForm.handleSubmit(handleRequestResetOtp)}
            className="flex flex-col gap-4"
            noValidate
          >
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="reset-email"
                className="font-label text-label-md text-light-on-surface dark:text-[#E5E7EB]"
              >
                Registered email
              </label>
              <input
                id="reset-email"
                type="email"
                autoComplete="email"
                autoCapitalize="off"
                spellCheck={false}
                placeholder="you@company.com"
                aria-invalid={Boolean(emailForm.formState.errors.email)}
                aria-describedby={emailForm.formState.errors.email ? 'reset-email-error' : undefined}
                {...emailForm.register('email')}
                className={`${INPUT_CLS} px-3`}
              />
              {emailForm.formState.errors.email && (
                <span id="reset-email-error" className="font-body text-body-sm text-light-error">
                  {emailForm.formState.errors.email.message}
                </span>
              )}
            </div>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={emailForm.formState.isSubmitting}
              className="w-full min-h-[44px] justify-center"
            >
              {emailForm.formState.isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                  <span>Sending code...</span>
                </>
              ) : (
                <span>Send Reset Code</span>
              )}
            </Button>
          </form>
        )}

        {step === 'otp' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleVerifyResetOtp(otp);
            }}
            className="flex flex-col gap-4"
          >
            <OtpInputGroup
              value={otp}
              onChange={setOtp}
              onComplete={(code) => void handleVerifyResetOtp(code)}
              disabled={busy || expiresLeft === 0}
            />
            <div className="flex items-center justify-between text-[12px] font-body">
              <span className="text-light-on-surface-variant dark:text-[#A8B0C0] tabular-nums">
                {expiresLeft > 0 ? `Expires in ${formatCountdown(expiresLeft)}` : 'Code expired'}
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setOtp('');
                    setErrorMsg(null);
                  }}
                  className="font-label text-label-sm text-light-on-surface-variant dark:text-[#A8B0C0] hover:underline"
                >
                  Change email
                </button>
                <button
                  type="button"
                  disabled={cooldownLeft > 0 || busy}
                  onClick={handleResendResetOtp}
                  className="font-label text-label-sm text-light-primary dark:text-[#818CF8] hover:underline disabled:opacity-60 disabled:no-underline"
                >
                  {cooldownLeft > 0 ? `Resend in ${cooldownLeft}s` : 'Resend OTP'}
                </button>
              </div>
            </div>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={busy || otp.length !== 6 || expiresLeft === 0}
              className="w-full min-h-[44px] justify-center"
            >
              {busy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                  <span>Verifying...</span>
                </>
              ) : (
                <span>Verify Reset Code</span>
              )}
            </Button>
          </form>
        )}

        {step === 'password' && (
          <form
            onSubmit={passwordForm.handleSubmit(handleSaveNewPassword)}
            className="flex flex-col gap-4"
            noValidate
          >
            <div className="flex flex-col gap-1">
              <label
                htmlFor="reset-new-password"
                className="font-label text-label-md text-light-on-surface dark:text-[#E5E7EB]"
              >
                New password
              </label>
              <div className="relative">
                <input
                  id="reset-new-password"
                  type={showNewPwd ? 'text' : 'password'}
                  autoComplete="new-password"
                  aria-invalid={Boolean(passwordForm.formState.errors.new_password)}
                  aria-describedby={
                    passwordForm.formState.errors.new_password ? 'reset-new-pwd-error' : undefined
                  }
                  {...passwordForm.register('new_password')}
                  className={`${INPUT_CLS} py-2 px-3 pr-10`}
                />
                <button
                  type="button"
                  aria-label={showNewPwd ? 'Hide new password' : 'Show new password'}
                  onClick={() => setShowNewPwd((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-light-on-surface-variant dark:text-[#9CA3AF]"
                >
                  {showNewPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {passwordForm.formState.errors.new_password && (
                <span id="reset-new-pwd-error" className="font-body text-body-sm text-light-error">
                  {passwordForm.formState.errors.new_password.message}
                </span>
              )}
              <PasswordStrengthMeter password={watchedNewPwd} email={targetEmail} />
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="reset-confirm-password"
                className="font-label text-label-md text-light-on-surface dark:text-[#E5E7EB]"
              >
                Confirm new password
              </label>
              <div className="relative">
                <input
                  id="reset-confirm-password"
                  type={showConfirmPwd ? 'text' : 'password'}
                  autoComplete="new-password"
                  aria-invalid={Boolean(passwordForm.formState.errors.confirm_password)}
                  aria-describedby={
                    passwordForm.formState.errors.confirm_password
                      ? 'reset-confirm-pwd-error'
                      : undefined
                  }
                  {...passwordForm.register('confirm_password')}
                  className={`${INPUT_CLS} py-2 px-3 pr-10`}
                />
                <button
                  type="button"
                  aria-label={showConfirmPwd ? 'Hide confirm password' : 'Show confirm password'}
                  onClick={() => setShowConfirmPwd((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-light-on-surface-variant dark:text-[#9CA3AF]"
                >
                  {showConfirmPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {passwordForm.formState.errors.confirm_password && (
                <span
                  id="reset-confirm-pwd-error"
                  className="font-body text-body-sm text-light-error"
                >
                  {passwordForm.formState.errors.confirm_password.message}
                </span>
              )}
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={passwordForm.formState.isSubmitting}
              className="w-full min-h-[44px] justify-center"
            >
              {passwordForm.formState.isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                  <span>Updating password...</span>
                </>
              ) : (
                <span>Update Password</span>
              )}
            </Button>
          </form>
        )}

        {step === 'done' && (
          <div className="flex flex-col gap-4">
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 p-4 flex items-center gap-3 text-emerald-900 dark:text-emerald-200">
              <CheckCircle2
                className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0"
                aria-hidden="true"
              />
              <span className="font-body text-body-sm">
                Password reset complete. You can now sign in with your new credentials.
              </span>
            </div>
            <Link
              to="/login"
              className="inline-flex items-center justify-center gap-2 rounded bg-light-primary text-light-on-primary font-label text-label-lg py-2.5 px-4 min-h-[44px] hover:bg-light-primary-container"
            >
              <span>Continue to Sign In</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        )}

        {step !== 'done' && (
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-[#A8B0C0] text-center">
            Remember your password?{' '}
            <Link
              to="/login"
              className="text-light-primary dark:text-[#818CF8] font-label font-semibold hover:underline"
            >
              Back to Sign in
            </Link>
          </p>
        )}
      </div>
    </AuthLayoutShell>
  );
}
