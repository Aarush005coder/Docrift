import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'An unexpected rendering error occurred.';
    return {
      hasError: true,
      errorMessage: message,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Docrift UI ErrorBoundary caught an error:', error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="min-h-[100dvh] bg-[#FAF8FF] dark:bg-[#0B0D12] text-light-on-surface dark:text-[#F5F7FA] flex items-center justify-center px-4 py-10"
        >
          <div className="w-full max-w-[440px] rounded-xl border border-light-outline-variant/85 dark:border-[#262D3A] bg-light-surface-container-lowest dark:bg-[#171C26] p-6 sm:p-8 shadow-[0_14px_40px_rgba(27,27,36,0.07)] flex flex-col gap-4 text-center">
            <div className="mx-auto w-11 h-11 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="flex flex-col gap-1.5">
              <h1 className="font-headline text-headline-md text-light-on-surface dark:text-[#F5F7FA]">
                {this.props.fallbackTitle || 'Something went wrong'}
              </h1>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-[#A8B0C0]">
                Please refresh the page or try again. Your saved documents are safe.
              </p>
              {import.meta.env.DEV && this.state.errorMessage && (
                <p className="mt-1 rounded-md bg-light-surface-container-high dark:bg-[#111622] px-3 py-2 font-mono text-xs text-rose-600 dark:text-rose-400 break-words">
                  {this.state.errorMessage}
                </p>
              )}
            </div>
            <div className="flex items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={this.handleReset}
                className="inline-flex items-center justify-center h-10 px-4 rounded-lg border border-light-outline-variant dark:border-[#2E3648] font-label text-label-md text-light-on-surface dark:text-[#F5F7FA] hover:bg-light-surface-container-low dark:hover:bg-[#1E2433] transition-colors"
              >
                Try Again
              </button>
              <button
                type="button"
                onClick={this.handleReload}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg bg-light-primary text-white font-label text-label-md hover:opacity-95 transition-opacity"
              >
                <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Refresh Page</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
