import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { AppHeader } from '../components/layout/AppHeader';
import { Button, StatusBanner } from '../components/common/StitchPrimitives';
import { useAuth } from '../features/auth/AuthProvider';
import { apiRequest, ApiError } from '../services/apiClient';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.'),
});

const registerSchema = z.object({
  full_name: z.string().min(1, 'Enter your name.').max(150),
  email: z.string().email('Enter a valid email address.'),
  password: z.string().min(10, 'Password must be at least 10 characters.'),
});

const resetSchema = z.object({
  email: z.string().email('Enter a valid email address.'),
});

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof loginSchema>>({ resolver: zodResolver(loginSchema) });

  const onSubmit = async (vals: z.infer<typeof loginSchema>) => {
    setServerError(null);
    try {
      await login(vals.email, vals.password);
      navigate('/dashboard');
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : 'Unable to sign in right now.');
    }
  };

  return (
    <div className="min-h-screen bg-light-surface flex flex-col">
      <AppHeader />
      <main className="flex-1 flex items-center justify-center px-gutter-md py-section">
        <section className="w-full max-w-[420px] bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-xl flex flex-col gap-gutter-lg">
          <div className="flex flex-col gap-gutter-xs">
            <h1 className="font-headline text-headline-md text-light-on-surface">
              Sign in to DocuPolish
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Continue editing and exporting your documents.
            </p>
          </div>
          {serverError && <StatusBanner tone="error" message={serverError} />}
          <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-gutter-md" noValidate>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="login-email" className="font-label text-label-md text-light-on-surface">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                {...register('email')}
                className="rounded border border-light-outline-variant px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface focus:border-light-primary focus:outline-none"
              />
              {errors.email && (
                <span className="font-body text-body-sm text-light-error">{errors.email.message}</span>
              )}
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="login-password"
                  className="font-label text-label-md text-light-on-surface"
                >
                  Password
                </label>
                <Link
                  to="/password-reset"
                  className="font-label text-label-md text-light-primary hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                {...register('password')}
                className="rounded border border-light-outline-variant px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface focus:border-light-primary focus:outline-none"
              />
              {errors.password && (
                <span className="font-body text-body-sm text-light-error">
                  {errors.password.message}
                </span>
              )}
            </div>
            <Button type="submit" variant="primary" size="lg" disabled={isSubmitting}>
              {isSubmitting ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>
          <p className="font-body text-body-sm text-light-on-surface-variant text-center">
            New here?{' '}
            <Link to="/register" className="text-light-primary font-label hover:underline">
              Create an account
            </Link>
          </p>
        </section>
      </main>
    </div>
  );
}

export function RegisterPage() {
  const { register: registerAccount } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof registerSchema>>({ resolver: zodResolver(registerSchema) });

  const onSubmit = async (vals: z.infer<typeof registerSchema>) => {
    setServerError(null);
    try {
      await registerAccount(vals.email, vals.password, vals.full_name);
      navigate('/');
    } catch (err) {
      setServerError(
        err instanceof ApiError ? err.message : 'Unable to create your account right now.',
      );
    }
  };

  return (
    <div className="min-h-screen bg-light-surface flex flex-col">
      <AppHeader />
      <main className="flex-1 flex items-center justify-center px-gutter-md py-section">
        <section className="w-full max-w-[420px] bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-xl flex flex-col gap-gutter-lg">
          <div className="flex flex-col gap-gutter-xs">
            <h1 className="font-headline text-headline-md text-light-on-surface">
              Create your DocuPolish account
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Keep your enhanced documents, visual edits, and export history private.
            </p>
          </div>
          {serverError && <StatusBanner tone="error" message={serverError} />}
          <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-gutter-md" noValidate>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="reg-name" className="font-label text-label-md text-light-on-surface">
                Full name
              </label>
              <input
                id="reg-name"
                type="text"
                autoComplete="name"
                {...register('full_name')}
                className="rounded border border-light-outline-variant px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface focus:border-light-primary focus:outline-none"
              />
              {errors.full_name && (
                <span className="font-body text-body-sm text-light-error">
                  {errors.full_name.message}
                </span>
              )}
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="reg-email" className="font-label text-label-md text-light-on-surface">
                Email
              </label>
              <input
                id="reg-email"
                type="email"
                autoComplete="email"
                {...register('email')}
                className="rounded border border-light-outline-variant px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface focus:border-light-primary focus:outline-none"
              />
              {errors.email && (
                <span className="font-body text-body-sm text-light-error">{errors.email.message}</span>
              )}
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label
                htmlFor="reg-password"
                className="font-label text-label-md text-light-on-surface"
              >
                Password (min 10 characters)
              </label>
              <input
                id="reg-password"
                type="password"
                autoComplete="new-password"
                {...register('password')}
                className="rounded border border-light-outline-variant px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface focus:border-light-primary focus:outline-none"
              />
              {errors.password && (
                <span className="font-body text-body-sm text-light-error">
                  {errors.password.message}
                </span>
              )}
            </div>
            <Button type="submit" variant="primary" size="lg" disabled={isSubmitting}>
              {isSubmitting ? 'Creating account...' : 'Create Account'}
            </Button>
          </form>
          <p className="font-body text-body-sm text-light-on-surface-variant text-center">
            Already have an account?{' '}
            <Link to="/login" className="text-light-primary font-label hover:underline">
              Sign in
            </Link>
          </p>
        </section>
      </main>
    </div>
  );
}

export function PasswordResetPage() {
  const [doneMsg, setDoneMsg] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof resetSchema>>({ resolver: zodResolver(resetSchema) });

  const onSubmit = async (vals: z.infer<typeof resetSchema>) => {
    const res = await apiRequest<{ message: string }>('/api/auth/password-reset/', {
      method: 'POST',
      body: JSON.stringify(vals),
    });
    setDoneMsg(res.message);
  };

  return (
    <div className="min-h-screen bg-light-surface flex flex-col">
      <AppHeader />
      <main className="flex-1 flex items-center justify-center px-gutter-md py-section">
        <section className="w-full max-w-[420px] bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-xl flex flex-col gap-gutter-lg">
          <div className="flex flex-col gap-gutter-xs">
            <h1 className="font-headline text-headline-md text-light-on-surface">
              Reset your password
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Enter your email address to receive password reset instructions.
            </p>
          </div>
          {doneMsg && <StatusBanner tone="success" message={doneMsg} />}
          <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-gutter-md" noValidate>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="rst-email" className="font-label text-label-md text-light-on-surface">
                Email
              </label>
              <input
                id="rst-email"
                type="email"
                {...register('email')}
                className="rounded border border-light-outline-variant px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface focus:border-light-primary focus:outline-none"
              />
              {errors.email && (
                <span className="font-body text-body-sm text-light-error">{errors.email.message}</span>
              )}
            </div>
            <Button type="submit" variant="primary" size="lg" disabled={isSubmitting}>
              Send Reset Link
            </Button>
          </form>
          <Link to="/login" className="text-center font-label text-label-md text-light-primary hover:underline">
            Back to Sign In
          </Link>
        </section>
      </main>
    </div>
  );
}
