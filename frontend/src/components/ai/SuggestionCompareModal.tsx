import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { AlertTriangle, Check, Edit3, X } from 'lucide-react';
import type { AISuggestion } from '../../types/docupolish';
import { computeWordDiff } from '../../features/aiReview/diffUtils';
import { Badge, Button } from '../common/StitchPrimitives';

interface SuggestionCompareModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  suggestion: AISuggestion | null;
  formattingWarning?: string | null;
  onApply: (sug: AISuggestion, replacementText: string, editedByUser: boolean) => void;
  onIgnore: (sug: AISuggestion) => void;
}

export function SuggestionCompareModal({
  open,
  onOpenChange,
  suggestion,
  formattingWarning,
  onApply,
  onIgnore,
}: SuggestionCompareModalProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [confirmedFormatLoss, setConfirmedFormatLoss] = useState(false);

  useEffect(() => {
    if (suggestion) {
      setDraft(suggestion.edited_by_user && suggestion.edited_text ? suggestion.edited_text : suggestion.suggested_text);
      setEditing(false);
      setConfirmedFormatLoss(false);
    }
  }, [suggestion]);

  if (!suggestion) return null;

  const activeReplacement = editing
    ? draft
    : suggestion.edited_by_user && suggestion.edited_text
      ? suggestion.edited_text
      : suggestion.suggested_text;

  const diffTokens = computeWordDiff(suggestion.original_text, activeReplacement);
  const isStaleOrBlocked = suggestion.status === 'stale' || suggestion.status === 'applied';
  const requiresFormatConfirm = Boolean(formattingWarning) && !confirmedFormatLoss;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/40 z-40" />
        <Dialog.Content
          aria-describedby="compare-suggestion-desc"
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[94vw] max-w-[780px] max-h-[88vh] overflow-y-auto z-50 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md shadow-xl"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Dialog.Title className="font-headline text-headline-sm text-light-on-surface">
                Compare Suggested Change
              </Dialog.Title>
              <Badge variant={suggestion.priority === 'high' ? 'error' : suggestion.priority === 'medium' ? 'warning' : 'status'}>
                {suggestion.priority} · {suggestion.issue_type.replace('_', ' ')}
              </Badge>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close compare dialog"
                className="inline-flex items-center justify-center w-8 h-8 rounded hover:bg-light-surface-container-low"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          <p id="compare-suggestion-desc" className="font-body text-body-sm text-light-on-surface-variant">
            {suggestion.explanation}
            {suggestion.why_better ? ` Why this helps: ${suggestion.why_better}` : ''}
          </p>

          {/* Word-Level Accessible Diff Banner (Underline additions + Strike-through removals) */}
          <div className="rounded border border-light-outline-variant bg-light-surface p-gutter-sm">
            <span className="block font-label text-label-sm text-light-on-surface-variant mb-1">
              Word-level changes
            </span>
            <p className="font-body text-body-sm text-light-on-surface leading-relaxed whitespace-pre-wrap break-words">
              {diffTokens.map((tok, i) => {
                if (tok.kind === 'remove') {
                  return (
                    <del
                      key={i}
                      className="bg-light-error-container text-light-error line-through decoration-2 px-0.5 rounded-sm"
                    >
                      {tok.text}
                    </del>
                  );
                }
                if (tok.kind === 'add') {
                  return (
                    <ins
                      key={i}
                      className="bg-success-container text-on-success-container underline decoration-2 px-0.5 rounded-sm"
                    >
                      {tok.text}
                    </ins>
                  );
                }
                return <span key={i}>{tok.text}</span>;
              })}
            </p>
          </div>

          {/* Side-by-side on desktop, stacked on mobile — strict plain-text rendering */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
            <section className="rounded border border-light-outline-variant bg-light-surface p-gutter-md flex flex-col gap-1.5">
              <span className="font-label text-label-sm text-light-on-surface-variant uppercase tracking-wider">
                Current text
              </span>
              <p className="font-body text-body-sm text-light-on-surface whitespace-pre-wrap break-words">
                {suggestion.original_text || '(New section addition)'}
              </p>
            </section>

            <section className="rounded border border-light-primary/40 bg-light-surface-container-low p-gutter-md flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-label-sm text-light-primary uppercase tracking-wider">
                  {editing || suggestion.edited_by_user ? 'Edited replacement' : 'Suggested replacement'}
                </span>
                <button
                  type="button"
                  onClick={() => setEditing((v) => !v)}
                  className="inline-flex items-center gap-1 text-[12px] font-label text-light-primary hover:underline"
                >
                  <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{editing ? 'Preview text' : 'Edit text'}</span>
                </button>
              </div>
              {editing ? (
                <textarea
                  aria-label="Edit replacement text"
                  rows={4}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest p-2 font-body text-body-sm text-light-on-surface"
                />
              ) : (
                <p className="font-body text-body-sm text-light-on-surface whitespace-pre-wrap break-words">
                  {activeReplacement || '(Requires your input in the document)'}
                </p>
              )}
            </section>
          </div>

          {formattingWarning && (
            <div className="rounded border border-warning/40 bg-warning-container p-gutter-sm flex flex-col gap-2 text-on-warning-container font-body text-body-sm">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{formattingWarning}</span>
              </div>
              <label className="inline-flex items-center gap-2 font-label text-label-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmedFormatLoss}
                  onChange={(e) => setConfirmedFormatLoss(e.target.checked)}
                />
                <span>Confirm applying even though inline span styling may change</span>
              </label>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-light-outline-variant">
            <Button
              variant="tertiary"
              size="sm"
              onClick={() => {
                onIgnore(suggestion);
                onOpenChange(false);
              }}
            >
              Ignore
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
              Close
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={isStaleOrBlocked || requiresFormatConfirm || (!activeReplacement && suggestion.change_type !== 'delete')}
              onClick={() => {
                onApply(suggestion, activeReplacement, editing || activeReplacement !== suggestion.suggested_text);
                onOpenChange(false);
              }}
            >
              <Check className="w-4 h-4" aria-hidden="true" />
              <span>Apply Change</span>
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
