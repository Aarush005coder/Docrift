import * as Dialog from '@radix-ui/react-dialog';
import { Lock, ShieldCheck, Sparkles, X } from 'lucide-react';
import { Button } from '../common/StitchPrimitives';

interface AIReviewConsentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeModel: string;
  consentText: string;
  sectionsCount: number;
  estimatedRequests: number;
  remainingToday: number;
  onGrantAndStart: () => void;
  onRunBasicChecks: () => void;
  busy?: boolean;
}

export function AIReviewConsentDialog({
  open,
  onOpenChange,
  activeModel,
  consentText,
  sectionsCount,
  estimatedRequests,
  remainingToday,
  onGrantAndStart,
  onRunBasicChecks,
  busy = false,
}: AIReviewConsentDialogProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/40 z-40" />
        <Dialog.Content
          aria-describedby="ai-consent-dialog-desc"
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[92vw] max-w-[520px] z-50 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md shadow-xl"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-light-primary shrink-0" aria-hidden="true" />
              <Dialog.Title className="font-headline text-headline-sm text-light-on-surface">
                Cloud AI Privacy Consent
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close consent dialog"
                className="inline-flex items-center justify-center w-8 h-8 rounded hover:bg-light-surface-container-low"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          <Dialog.Description
            id="ai-consent-dialog-desc"
            className="font-body text-body-sm text-light-on-surface leading-relaxed bg-light-surface-container-low border border-light-outline-variant rounded p-gutter-md"
          >
            {consentText ||
              "Your document content is processed by the configured cloud AI provider. Free cloud model providers may log prompts or use them to improve their models. Docrift requests data_collection: 'deny', and you can cancel or choose local or basic checks instead."}
          </Dialog.Description>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-body-sm">
            <div className="rounded border border-light-outline-variant bg-light-surface p-2.5 flex items-start gap-2">
              <Lock className="w-4 h-4 text-light-primary shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <span className="block font-label text-label-sm text-light-on-surface">
                  Verified Free Model
                </span>
                <span className="font-mono text-[11px] text-light-on-surface-variant break-all">
                  {activeModel || 'google/gemma-4-26b-a4b-it:free'}
                </span>
              </div>
            </div>
            <div className="rounded border border-light-outline-variant bg-light-surface p-2.5 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-light-primary shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <span className="block font-label text-label-sm text-light-on-surface">
                  Estimated Request Scope
                </span>
                <span className="font-body text-[12px] text-light-on-surface-variant tabular-nums">
                  {sectionsCount} sections · ~{estimatedRequests} req · {remainingToday} left today
                </span>
              </div>
            </div>
          </div>

          <p className="font-body text-[12px] text-light-on-surface-variant">
            Only reviewable prose sections (block IDs and text) are sent—account emails, file names,
            tables, images, and unextracted blocks are omitted. You can withdraw consent anytime in
            Settings.
          </p>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-light-outline-variant">
            <Button variant="tertiary" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="secondary" size="sm" onClick={onRunBasicChecks} disabled={busy}>
              Use Basic Checks (No AI)
            </Button>
            <Button variant="primary" size="sm" onClick={onGrantAndStart} disabled={busy}>
              {busy ? 'Starting...' : 'Agree & Start AI Review'}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
