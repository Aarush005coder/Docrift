import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, BarChart3, GitBranch } from 'lucide-react';

interface AuthLayoutShellProps {
  children: ReactNode;
}

export function AuthLayoutShell({ children }: AuthLayoutShellProps) {
  const [isTabHidden, setIsTabHidden] = useState(
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false,
  );

  useEffect(() => {
    const onVis = () => setIsTabHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  return (
    <div
      data-anim-paused={isTabHidden ? 'true' : 'false'}
      className="relative min-h-[100dvh] w-full bg-[#FAF8FF] dark:bg-[#0B0D12] text-light-on-surface dark:text-[#F5F7FA] overflow-x-hidden"
    >
      {/* Subtle CSS animations; pause cleanly on hidden tab and respect prefers-reduced-motion */}
      <style>{`
        @keyframes drDriftSlow {
          0%, 100% { transform: translate3d(0, 0, 0); }
          50% { transform: translate3d(0, -7px, 0); }
        }
        @keyframes drDriftAlt {
          0%, 100% { transform: translate3d(0, 0, 0); }
          50% { transform: translate3d(0, 6px, 0); }
        }
        .dr-drift-slow { animation: drDriftSlow 9s ease-in-out infinite; }
        .dr-drift-alt { animation: drDriftAlt 11s ease-in-out infinite; }
        [data-anim-paused="true"] .dr-drift-slow,
        [data-anim-paused="true"] .dr-drift-alt {
          animation-play-state: paused !important;
        }
        @media (prefers-reduced-motion: reduce) {
          .dr-drift-slow, .dr-drift-alt { animation: none !important; }
        }
      `}</style>

      {/* Fixed Restrained Document-Themed Backdrop (Low contrast, zero third-party logos) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden select-none z-0"
      >
        {/* Soft paper grid & restrained indigo radial tint */}
        <div
          className="absolute inset-0 opacity-60 dark:opacity-25"
          style={{
            backgroundImage:
              'radial-gradient(circle at 22% 18%, rgba(53, 37, 205, 0.06), transparent 45%), radial-gradient(circle at 80% 82%, rgba(88, 87, 155, 0.07), transparent 42%), linear-gradient(to right, rgba(199, 196, 216, 0.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(199, 196, 216, 0.16) 1px, transparent 1px)',
            backgroundSize: '100% 100%, 100% 100%, 40px 40px, 40px 40px',
          }}
        />

        {/* Shape 1: Top-left clean document sheet wireframe */}
        <div className="hidden sm:block dr-drift-slow absolute top-[8%] left-[4%] xl:left-[7%] w-[184px] rounded-lg border border-[#C7C4D8]/60 dark:border-[#262D3A] bg-white/75 dark:bg-[#141822]/70 p-3.5 shadow-[0_8px_24px_rgba(27,27,36,0.03)] opacity-60 dark:opacity-35 -rotate-3">
          <div className="flex items-center justify-between mb-2.5">
            <span className="h-2 w-16 rounded-full bg-[#3525CD]/25 dark:bg-[#818CF8]/35" />
            <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold text-[#464555] dark:text-[#9CA3AF] bg-[#F5F2FF] dark:bg-[#1E2433] border border-[#C7C4D8]/60 dark:border-[#2E3648]">
              .docx
            </span>
          </div>
          <div className="space-y-1.5">
            <div className="h-1.5 w-full rounded bg-[#E6E2F5] dark:bg-[#232938]" />
            <div className="h-1.5 w-5/6 rounded bg-[#EFEBF9] dark:bg-[#1E2433]" />
            <div className="h-1.5 w-4/5 rounded bg-[#EFEBF9] dark:bg-[#1E2433]" />
            <div className="pt-1.5 h-1.5 w-2/3 rounded bg-[#E6E2F5] dark:bg-[#232938]" />
            <div className="h-1.5 w-full rounded bg-[#EFEBF9] dark:bg-[#1E2433]" />
          </div>
        </div>

        {/* Shape 2: Bottom-left bar chart document snippet */}
        <div className="hidden md:block dr-drift-alt absolute bottom-[10%] left-[5%] xl:left-[9%] w-[196px] rounded-lg border border-[#C7C4D8]/60 dark:border-[#262D3A] bg-white/75 dark:bg-[#141822]/70 p-3.5 shadow-[0_8px_24px_rgba(27,27,36,0.03)] opacity-55 dark:opacity-30 rotate-2">
          <div className="flex items-center justify-between mb-2.5">
            <span className="inline-flex items-center gap-1 text-[10px] font-label text-[#464555] dark:text-[#9CA3AF]">
              <BarChart3 className="w-3 h-3 text-[#3525CD]/70 dark:text-[#818CF8]/75" />
              <span>Summary Chart</span>
            </span>
            <span className="px-1.5 py-0.5 rounded text-[9px] font-mono text-[#464555] dark:text-[#9CA3AF] bg-[#F5F2FF] dark:bg-[#1E2433]">
              .pdf
            </span>
          </div>
          <div className="flex items-end gap-2 h-11 px-1 pt-1">
            <div className="flex-1 rounded-t bg-[#D9D5F7] dark:bg-[#283149] h-4" />
            <div className="flex-1 rounded-t bg-[#B9B3F0] dark:bg-[#343F61] h-6" />
            <div className="flex-1 rounded-t bg-[#8C84E6] dark:bg-[#46558A] h-8" />
            <div className="flex-1 rounded-t bg-[#5B52D6]/75 dark:bg-[#6366F1]/65 h-10" />
          </div>
        </div>

        {/* Shape 3: Top-right clean table preview */}
        <div className="hidden md:block dr-drift-alt absolute top-[11%] right-[5%] xl:right-[8%] w-[200px] rounded-lg border border-[#C7C4D8]/60 dark:border-[#262D3A] bg-white/75 dark:bg-[#141822]/70 p-3 shadow-[0_8px_24px_rgba(27,27,36,0.03)] opacity-55 dark:opacity-30 rotate-2">
          <div className="h-2 w-24 rounded-full bg-[#3525CD]/20 dark:bg-[#818CF8]/30 mb-2.5" />
          <div className="rounded border border-[#C7C4D8]/50 dark:border-[#262D3A] overflow-hidden space-y-px bg-[#EFEBF9] dark:bg-[#262D3A]">
            <div className="grid grid-cols-3 gap-1 bg-[#F5F2FF] dark:bg-[#1E2433] px-2 py-1.5">
              <div className="h-1.5 rounded bg-[#9E9AC2]/50 dark:bg-[#475569]" />
              <div className="h-1.5 rounded bg-[#9E9AC2]/40 dark:bg-[#475569]" />
              <div className="h-1.5 rounded bg-[#9E9AC2]/40 dark:bg-[#475569]" />
            </div>
            <div className="grid grid-cols-3 gap-1 bg-white/90 dark:bg-[#141822] px-2 py-1.5">
              <div className="h-1.5 rounded bg-[#E6E2F5] dark:bg-[#232938]" />
              <div className="h-1.5 rounded bg-[#E6E2F5] dark:bg-[#232938]" />
              <div className="h-1.5 rounded bg-[#3525CD]/25 dark:bg-[#6366F1]/35" />
            </div>
            <div className="grid grid-cols-3 gap-1 bg-white/90 dark:bg-[#141822] px-2 py-1.5">
              <div className="h-1.5 rounded bg-[#E6E2F5] dark:bg-[#232938]" />
              <div className="h-1.5 rounded bg-[#E6E2F5] dark:bg-[#232938]" />
              <div className="h-1.5 rounded bg-[#3525CD]/25 dark:bg-[#6366F1]/35" />
            </div>
          </div>
        </div>

        {/* Shape 4: Bottom-right flowchart node diagram SVG */}
        <div className="hidden sm:block dr-drift-slow absolute bottom-[9%] right-[4%] xl:right-[7%] w-[190px] rounded-lg border border-[#C7C4D8]/60 dark:border-[#262D3A] bg-white/75 dark:bg-[#141822]/70 p-3.5 shadow-[0_8px_24px_rgba(27,27,36,0.03)] opacity-60 dark:opacity-35 -rotate-2">
          <div className="flex items-center justify-between mb-2">
            <span className="inline-flex items-center gap-1 text-[10px] font-label text-[#464555] dark:text-[#9CA3AF]">
              <GitBranch className="w-3 h-3 text-[#3525CD]/70 dark:text-[#818CF8]/75" />
              <span>Process Flow</span>
            </span>
          </div>
          <svg viewBox="0 0 130 46" className="w-full h-11">
            <rect x="4" y="14" width="32" height="18" rx="4" fill="currentColor" className="text-[#F5F2FF] dark:text-[#1E2433]" stroke="#9490B5" strokeWidth="1" />
            <line x1="36" y1="23" x2="50" y2="23" stroke="#6355C7" strokeWidth="1.2" />
            <polygon points="65,7 81,23 65,39 49,23" fill="currentColor" className="text-[#ECE8FD] dark:text-[#232938]" stroke="#6355C7" strokeWidth="1" />
            <line x1="81" y1="23" x2="94" y2="23" stroke="#6355C7" strokeWidth="1.2" />
            <rect x="94" y="14" width="32" height="18" rx="8" fill="currentColor" className="text-[#F5F2FF] dark:text-[#1E2433]" stroke="#9490B5" strokeWidth="1" />
          </svg>
        </div>

        {/* Shape 5: Subtle mid-left compact outline sheet */}
        <div className="hidden xl:block dr-drift-slow absolute top-[46%] left-[3%] w-[156px] rounded-lg border border-[#C7C4D8]/50 dark:border-[#262D3A] bg-white/65 dark:bg-[#141822]/60 p-3 opacity-45 dark:opacity-25 -rotate-1">
          <div className="space-y-1.5">
            <div className="h-2 w-20 rounded bg-[#58579B]/25 dark:bg-[#818CF8]/25" />
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#3525CD]/40" />
              <div className="h-1.5 flex-1 rounded bg-[#E6E2F5] dark:bg-[#232938]" />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#3525CD]/40" />
              <div className="h-1.5 w-4/5 rounded bg-[#E6E2F5] dark:bg-[#232938]" />
            </div>
          </div>
        </div>

        {/* Shape 6: Subtle mid-right structured page lines */}
        <div className="hidden xl:block dr-drift-alt absolute top-[44%] right-[3%] w-[156px] rounded-lg border border-[#C7C4D8]/50 dark:border-[#262D3A] bg-white/65 dark:bg-[#141822]/60 p-3 opacity-45 dark:opacity-25 rotate-1">
          <div className="flex items-center justify-between mb-2">
            <span className="h-1.5 w-14 rounded bg-[#3525CD]/20 dark:bg-[#818CF8]/25" />
            <span className="text-[9px] font-mono text-[#6E6D7E]">A4</span>
          </div>
          <div className="space-y-1.5">
            <div className="h-1.5 w-full rounded bg-[#EFEBF9] dark:bg-[#1E2433]" />
            <div className="h-1.5 w-11/12 rounded bg-[#EFEBF9] dark:bg-[#1E2433]" />
            <div className="h-1.5 w-3/4 rounded bg-[#EFEBF9] dark:bg-[#1E2433]" />
          </div>
        </div>
      </div>

      {/* Centered Single-Card Grid Container (scrolls normally on short viewports or tall forms) */}
      <main className="relative z-10 min-h-[100dvh] w-full grid place-items-center px-4 py-8 sm:py-10">
        <div className="w-full max-w-[440px] flex flex-col gap-4">
          <div className="flex items-center justify-between px-1">
            <Link
              to="/"
              className="inline-flex items-center gap-2 h-9 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary"
            >
              <img
                src="/docrift-logo.png"
                alt="Docrift logo"
                className="w-7 h-7 object-contain shrink-0"
              />
              <span className="font-title text-title-md text-light-on-surface dark:text-[#F5F7FA] tracking-tight">
                Docrift
              </span>
            </Link>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-md font-label text-label-md text-light-on-surface-variant dark:text-[#A8B0C0] hover:text-light-primary dark:hover:text-[#818CF8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Back to Upload</span>
            </Link>
          </div>

          <div className="w-full rounded-xl border border-light-outline-variant/85 dark:border-[#262D3A] bg-light-surface-container-lowest dark:bg-[#171C26] p-6 sm:p-8 shadow-[0_14px_40px_rgba(27,27,36,0.07)] dark:shadow-[0_16px_44px_rgba(0,0,0,0.45)]">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
