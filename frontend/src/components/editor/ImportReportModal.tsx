import * as Dialog from '@radix-ui/react-dialog';
import { AlertCircle, AlertTriangle, Check, CheckCircle2, Info, MapPin, X } from 'lucide-react';
import type { ExtractionNote, ImportReport } from '../../types/docupolish';
import { Button } from '../common/StitchPrimitives';
import { resolveImportState } from './ImportReportBanner';

interface ImportReportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  report?: ImportReport | null;
  onViewBlock: (blockId: string) => void;
  onMarkReviewed: (noteId: string) => void;
  onDismissNote: (noteId: string) => void;
}

function formatLocationLabel(note: ExtractionNote, sourceType: string): string {
  if (sourceType === 'pdf' && note.page_number != null) {
    return `Page ${note.page_number}`;
  }
  if (note.location_label) {
    return note.location_label;
  }
  return sourceType === 'docx' ? 'Document body' : 'Imported text';
}

export function ImportReportModal({
  open,
  onOpenChange,
  report,
  onViewBlock,
  onMarkReviewed,
  onDismissNote,
}: ImportReportModalProps) {
  if (!report) return null;

  const state = resolveImportState(report);
  const notes = report.extraction_notes?.length
    ? report.extraction_notes
    : (report.warnings || []).map((w, idx) => ({
        id: `legacy-${idx}`,
        code: w.element_type,
        severity: 'warning' as const,
        category: 'note' as const,
        block_id: null,
        page_number: null,
        location_label: w.location || null,
        message: w.reason,
        reviewed: false,
        dismissed: false,
      }));

  const visibleNotes = notes.filter((n) => !n.dismissed);
  const notExtractedNotes = visibleNotes.filter((n) => n.category === 'not_extracted');
  const needsReviewNotes = visibleNotes.filter((n) => n.category === 'needs_review');
  const generalNotes = visibleNotes.filter(
    (n) => n.category !== 'not_extracted' && n.category !== 'needs_review',
  );

  const importedStats = [
    { label: 'Headings', value: report.heading_count || 0 },
    { label: 'Paragraphs', value: report.paragraph_count || 0 },
    { label: 'Lists', value: report.list_count || 0 },
    { label: 'Tables', value: report.table_count || 0 },
    { label: 'Images', value: report.image_count || 0 },
  ].filter((item) => item.value > 0);

  const renderGroup = (title: string, items: ExtractionNote[]) => {
    if (items.length === 0) return null;
    return (
      <section className="flex flex-col gap-2">
        <h3 className="font-title text-title-sm text-light-on-surface">{title}</h3>
        <div className="flex flex-col gap-2">
          {items.map((n) => {
            const locText = formatLocationLabel(n, report.source_type);
            const icon =
              n.severity === 'error' ? (
                <AlertCircle className="w-4 h-4 text-light-error shrink-0 mt-0.5" aria-hidden="true" />
              ) : n.severity === 'info' ? (
                <Info className="w-4 h-4 text-light-primary shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
              );
            return (
              <article
                key={n.id}
                className={`rounded-md border p-gutter-sm flex flex-col gap-2 ${
                  n.reviewed
                    ? 'border-light-outline-variant bg-light-surface opacity-75'
                    : n.severity === 'error'
                      ? 'border-light-error/30 bg-light-error-container/50'
                      : n.severity === 'info'
                        ? 'border-light-outline-variant bg-light-surface-container-low'
                        : 'border-warning/30 bg-warning-container/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    {icon}
                    <div className="flex flex-col min-w-0">
                      <p className="font-body text-body-sm text-light-on-surface">{n.message}</p>
                      <span className="inline-flex items-center gap-1 text-[11px] font-label text-light-on-surface-variant mt-0.5">
                        <MapPin className="w-3 h-3" aria-hidden="true" />
                        <span>{locText}</span>
                        {n.reviewed && (
                          <span className="ml-2 inline-flex items-center gap-0.5 text-success font-medium">
                            <Check className="w-3 h-3" aria-hidden="true" /> Reviewed
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pl-6">
                  {n.block_id && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        onViewBlock(n.block_id!);
                        onOpenChange(false);
                      }}
                      className="min-h-[36px]"
                    >
                      View affected content
                    </Button>
                  )}
                  {!n.reviewed && (
                    <Button
                      size="sm"
                      variant="tertiary"
                      onClick={() => onMarkReviewed(n.id)}
                      className="min-h-[36px]"
                    >
                      Mark as reviewed
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="tertiary"
                    onClick={() => onDismissNote(n.id)}
                    className="min-h-[36px]"
                  >
                    Dismiss
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/35 z-40" />
        <Dialog.Content
          aria-describedby="import-report-summary-desc"
          className="fixed inset-x-0 bottom-0 sm:inset-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 w-full sm:w-[92vw] max-w-[560px] max-h-[85vh] overflow-y-auto z-50 bg-light-surface-container-lowest border border-light-outline-variant rounded-t-xl sm:rounded-md p-gutter-lg flex flex-col gap-gutter-md shadow-xl"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <Dialog.Title className="font-headline text-headline-sm text-light-on-surface flex items-center gap-2">
                {state === 'clean' && (
                  <CheckCircle2 className="w-5 h-5 text-success shrink-0" aria-hidden="true" />
                )}
                <span>Document Import Details</span>
              </Dialog.Title>
              <Dialog.Description
                id="import-report-summary-desc"
                className="font-body text-body-sm text-light-on-surface-variant mt-0.5"
              >
                Summary of extracted structure from your {(report.source_type || 'document').toUpperCase()} file
                {report.source_type === 'pdf' && report.page_count
                  ? ` (${report.page_count} ${report.page_count === 1 ? 'page' : 'pages'})`
                  : ''}
                .
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close import details"
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] rounded hover:bg-light-surface-container-low text-light-on-surface-variant"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          {/* Imported counts (only non-zero real counts) */}
          {importedStats.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="font-title text-title-sm text-light-on-surface">Imported</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {importedStats.map((st) => (
                  <div
                    key={st.label}
                    className="rounded border border-light-outline-variant bg-light-surface p-2 flex items-center justify-between"
                  >
                    <span className="font-body text-body-sm text-light-on-surface-variant">
                      {st.label}
                    </span>
                    <span className="font-label text-label-lg text-light-on-surface tabular-nums">
                      {st.value}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {report.source_type === 'pdf' && report.is_scanned && (
            <section className="flex flex-col gap-2 rounded border border-light-outline-variant bg-light-surface-container-low p-gutter-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-title text-title-sm text-light-on-surface">
                  OCR &amp; Source PDF Status
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-label border border-light-outline-variant bg-light-surface text-light-on-surface">
                  {report.ocr_status === 'applied'
                    ? 'OCR Applied'
                    : report.ocr_status === 'partial'
                      ? 'Partial OCR'
                      : report.ocr_status === 'unavailable'
                        ? 'OCR Unavailable'
                        : 'OCR Failed'}
                </span>
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Scanned pages: {report.scanned_page_count ?? 1} · OCR extracted:{' '}
                {report.ocr_page_count ?? (report.ocr_used ? 1 : 0)}
                {report.ocr_pages && report.ocr_pages.length > 0
                  ? ` (Page ${report.ocr_pages.join(', ')})`
                  : ''}
                {report.ocr_languages_used && report.ocr_languages_used.length > 0
                  ? ` · Model: ${report.ocr_languages_used.join(', ')}`
                  : ''}
                {' · Original PDF preserved.'}
              </p>
            </section>
          )}

          {visibleNotes.length === 0 ? (
            <p className="font-body text-body-sm text-success bg-success-container/60 border border-success/30 rounded p-gutter-sm">
              All extracted sections imported cleanly with zero active notes.
            </p>
          ) : (
            <div className="flex flex-col gap-gutter-md">
              {renderGroup('Not extracted', notExtractedNotes)}
              {renderGroup('Needs review', needsReviewNotes)}
              {renderGroup('Notes', generalNotes)}
            </div>
          )}

          <div className="flex justify-end pt-2 border-t border-light-outline-variant">
            <Button size="md" variant="primary" onClick={() => onOpenChange(false)} className="min-h-[44px] sm:min-h-[36px]">
              Close
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
