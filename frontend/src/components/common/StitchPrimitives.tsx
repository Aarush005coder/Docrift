import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'tertiary' | 'icon' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  children: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...props
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-gutter-xs rounded font-label transition-colors duration-state-change ease-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary disabled:opacity-40 disabled:pointer-events-none';
  const variants: Record<string, string> = {
    primary: 'bg-light-primary text-light-on-primary hover:bg-light-primary-container',
    secondary:
      'bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low',
    tertiary:
      'text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface',
    icon: 'w-[36px] h-[36px] bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface',
    danger: 'text-light-error hover:bg-light-error-container border border-light-outline-variant',
  };
  const sizes: Record<string, string> = {
    sm: variant === 'icon' ? '' : 'px-gutter-sm py-gutter-xs text-label-md min-h-[32px]',
    md: variant === 'icon' ? '' : 'px-gutter-md py-gutter-sm text-label-lg min-h-[40px]',
    lg: variant === 'icon' ? '' : 'px-gutter-xl py-gutter-sm text-label-lg min-h-[44px]',
  };
  return (
    <button
      type="button"
      className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: 'numeric' | 'status' | 'success' | 'warning' | 'error';
  children: ReactNode;
  className?: string;
}

export function Badge({ variant = 'status', children, className = '', ...props }: BadgeProps) {
  const styles: Record<string, string> = {
    numeric: 'bg-light-surface-container-high text-light-on-surface tabular-nums',
    status:
      'bg-light-surface-container-low border border-light-outline-variant text-light-primary',
    success: 'bg-success-container text-on-success-container',
    warning: 'bg-warning-container text-on-warning-container',
    error: 'bg-light-error-container text-light-on-error-container',
  };
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full font-label text-label-md shrink-0 ${styles[variant]} ${className}`}
      {...props}
    >
      {children}
    </span>
  );
}

export function StatusBanner({
  tone = 'info',
  message,
  action,
  onDismiss,
}: {
  tone?: 'info' | 'success' | 'warning' | 'error';
  message: string;
  action?: ReactNode;
  onDismiss?: () => void;
}) {
  const tones: Record<string, string> = {
    info: 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface',
    success: 'bg-success-container border-success/30 text-on-success-container',
    warning: 'bg-warning-container border-warning/30 text-on-warning-container',
    error: 'bg-light-error-container border-light-error/30 text-light-on-error-container',
  };
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
      className={`rounded-md border px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-md font-body text-body-sm ${tones[tone]}`}
    >
      <span>{message}</span>
      <div className="flex items-center gap-gutter-sm shrink-0">
        {action}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notice"
            className="p-gutter-xs rounded hover:bg-black/5"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  destructive = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/30 z-40" />
        <Dialog.Content className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[92vw] max-w-[420px] bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md shadow-lg">
          <Dialog.Title className="font-headline text-headline-sm text-light-on-surface">
            {title}
          </Dialog.Title>
          <Dialog.Description className="font-body text-body-md text-light-on-surface-variant">
            {description}
          </Dialog.Description>
          <div className="flex items-center justify-end gap-gutter-sm pt-gutter-sm">
            <Button variant="tertiary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              variant={destructive ? 'danger' : 'primary'}
              onClick={() => {
                onConfirm();
                onOpenChange(false);
              }}
            >
              {confirmLabel}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
