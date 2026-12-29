import { useEffect, useRef, type ClipboardEvent, type KeyboardEvent } from 'react';

interface OtpInputGroupProps {
  value: string;
  onChange: (nextOtp: string) => void;
  disabled?: boolean;
  onComplete?: (code: string) => void;
}

export function OtpInputGroup({
  value,
  onChange,
  disabled = false,
  onComplete,
}: OtpInputGroupProps) {
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const lastCompletedRef = useRef<string>('');
  const digits = Array.from({ length: 6 }, (_, i) => value[i] || '');

  useEffect(() => {
    inputRefs.current[0]?.focus();
  }, []);

  useEffect(() => {
    if (value.length < 6) {
      lastCompletedRef.current = '';
    }
  }, [value]);

  const commitDigits = (nextArr: string[]) => {
    const joined = nextArr.join('').slice(0, 6);
    onChange(joined);
    if (
      joined.length === 6 &&
      /^\d{6}$/.test(joined) &&
      onComplete &&
      lastCompletedRef.current !== joined
    ) {
      lastCompletedRef.current = joined;
      onComplete(joined);
    }
  };

  const handleDigitInput = (idx: number, raw: string) => {
    const onlyDigits = raw.replace(/\D/g, '');
    if (!onlyDigits) {
      const next = [...digits];
      next[idx] = '';
      commitDigits(next);
      return;
    }
    if (onlyDigits.length > 1) {
      const pasted = onlyDigits.slice(0, 6).split('');
      const next = Array.from({ length: 6 }, (_, i) => pasted[i] || '');
      commitDigits(next);
      const focusIdx = Math.min(5, pasted.length);
      inputRefs.current[focusIdx]?.focus();
      return;
    }
    const next = [...digits];
    next[idx] = onlyDigits;
    commitDigits(next);
    if (idx < 5) {
      inputRefs.current[idx + 1]?.focus();
    }
  };

  const handleKeyDown = (idx: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (digits[idx]) {
        const next = [...digits];
        next[idx] = '';
        commitDigits(next);
      } else if (idx > 0) {
        const next = [...digits];
        next[idx - 1] = '';
        commitDigits(next);
        inputRefs.current[idx - 1]?.focus();
      }
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      inputRefs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowRight' && idx < 5) {
      inputRefs.current[idx + 1]?.focus();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = Array.from({ length: 6 }, (_, i) => pasted[i] || '');
    commitDigits(next);
    inputRefs.current[Math.min(5, pasted.length - 1)]?.focus();
  };

  return (
    <div
      role="group"
      aria-label="6-digit verification code"
      className="grid grid-cols-6 gap-2 sm:gap-2.5"
    >
      {digits.map((digit, idx) => (
        <input
          key={idx}
          ref={(el) => {
            inputRefs.current[idx] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={idx === 0 ? 'one-time-code' : 'off'}
          maxLength={6}
          disabled={disabled}
          aria-label={`Digit ${idx + 1} of 6`}
          value={digit}
          onChange={(e) => handleDigitInput(idx, e.target.value)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          onPaste={handlePaste}
          className="h-12 sm:h-13 w-full text-center font-mono text-xl font-bold rounded-lg border border-light-outline-variant dark:border-[#2E3648] bg-light-surface-container-lowest dark:bg-[#111622] text-light-on-surface dark:text-[#F5F7FA] focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none disabled:opacity-50"
        />
      ))}
    </div>
  );
}
