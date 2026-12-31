import { useEffect } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import type { ExtractionNote, ImportReport, ImportState } from '../../types/docupolish';
import { Button } from '../common/StitchPrimitives';

export function pluralize(count: number, singular: string, plural: string): string {
  return count === 1 ? singular : plural;
}

export function resolveImportState(report: ImportReport | null | undefined, failed = false): ImportState {
  if (failed) return 'failed';
  if (!report) return 'clean';
  if (report.import_state) return report.import_state;
  const notes = report.extraction_notes || [];
  if (notes.some((n) => n.severity === 'error' || n.category === 'not_extracted')) {
    return 'partial';
  }
  if (notes.some((n) => n.severity === 'warning') || (report.warnings?.length || 0) > 0) {
    return 'notes';
  }
  return 'clean';
}

export function getActiveExtractionNotes(report: ImportReport | null | undefined): ExtractionNote[] {
  if (!report) return [];
  const raw = report.extraction_notes || [];
  if (raw.length > 0) {
    return raw.filter((n) => !n.dismissed && !n.reviewed);
  }
  // Graceful synthesis only if legacy report carried warnings without extraction_notes
  return (report.warnings || []).map((w, idx) => ({
    id: `legacy-${idx}`,
    code: w.element_type || 'note',
    severity: 'warning' as const,
    category: 'note' as const,
    block_id: null,
    page_number: null,
    location_label: w.location || null,
    message: w.reason,
    reviewed: false,
    dismissed: false,
  }));
}

const EXTRACTION_FAILURE_CODES = new Set([
  'unsupported_file_type',
  'mime_mismatch',
  'invalid_pdf_magic',
  'invalid_docx_magic',
  'corrupt_pdf',
  'corrupt_docx',
  'invalid_docx_xml',
  'invalid_docx_structure',
  'unsafe_or_invalid_xml',
  'macro_enabled_rejected',
  'encrypted_pdf_rejected',
  'encrypted_or_legacy_doc_rejected',
  'encrypted_docx_rejected',
  'empty_file',
  'empty_document',
  'empty_pdf_pages',
  'empty_pdf_text',
  'file_too_large',
  'pdf_too_many_pages',
  'ocr_timeout',
  'ocr_language_unavailable',
  'invalid_text_encoding',
  'invalid_txt_binary',
  'zip_bomb_entries',
  'zip_bomb_size',
  'zip_bomb_ratio',
  'zip_path_traversal',
  'unsafe_pdf_action',
  'extraction_failed',
]);

export function isExtractionFailureCode(code?: string): boolean {
  return Boolean(code && EXTRACTION_FAILURE_CODES.has(code));
}

export function getImportFailureHint(code?: string): string {
  switch (code) {
    case 'unsupported_file_type':
    case 'mime_mismatch':
    case 'invalid_pdf_magic':
    case 'invalid_docx_magic':
      return 'Supported formats are DOCX, PDF, and plain UTF-8/UTF-16 TXT.';
    case 'corrupt_pdf':
    case 'corrupt_docx':
    case 'invalid_docx_xml':
    case 'invalid_docx_structure':
    case 'unsafe_or_invalid_xml':
      return 'The uploaded file appears corrupted or incomplete.';
    case 'encrypted_pdf_rejected':
    case 'encrypted_or_legacy_doc_rejected':
    case 'encrypted_docx_rejected':
      return 'The file is password-protected. Remove protection and try again.';
    case 'empty_file':
    case 'empty_document':
    case 'empty_pdf_pages':
    case 'empty_pdf_text':
      return 'No readable content was found in this file.';
    case 'file_too_large':
    case 'pdf_too_many_pages':
      return 'This file exceeds the allowed upload size or page limit.';
    case 'ocr_timeout':
      return 'Tesseract OCR timed out on a complex scanned page. Try a clearer scan or fewer pages.';
    case 'ocr_language_unavailable':
      return 'Requested OCR language traineddata model was missing; fallback text recognition ran where available.';
    case 'storage_unauthorized':
    case 'storage_bucket_missing':
    case 'storage_unavailable':
    case 'storage_read_failed':
    case 'storage_integrity_failed':
    case 'storage_quota_exceeded':
    case 'storage_timeout':
    case 'storage_write_failed':
      return 'The file could not be stored or retrieved cleanly from document storage. Retry upload or check server storage configuration.';
    case 'temp_file_failed':
      return 'Server temporary file staging failed during extraction. Please retry shortly.';
    default:
      return '';
  }
}

export function ImportReportBanner({
  report,
  failed = false,
  failureCode,
  failureMessage,
  failureStage,
  retryLabel,
  localDismissed = false,
  onViewDetails,
  onDismiss,
  onRetry,
}: {
  report?: ImportReport | null;
  failed?: boolean;
  failureCode?: string;
  failureMessage?: string;
  failureStage?: string;
  retryLabel?: string;
  localDismissed?: boolean;
  onViewDetails: () => void;
  onDismiss: () => void;
  onRetry?: () => void;
}) {
  const state = resolveImportState(report, failed);
  const allNotes = report?.extraction_notes || [];
  const activeNotes = getActiveExtractionNotes(report);
  const warningOrErrorNotes = activeNotes.filter((n) => n.severity !== 'info');
  const infoOnlyNotes = activeNotes.length > 0 && warningOrErrorNotes.length === 0;
  const isDismissed = localDismissed || Boolean(report?.banner_dismissed);

  useEffect(() => {
    // Only auto-dismiss truly clean banners with zero active notes
    if (state === 'clean' && activeNotes.length === 0 && !isDismissed && !failed) {
      const t = window.setTimeout(() => onDismiss(), 5000);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [state, activeNotes.length, isDismissed, failed, onDismiss]);

  if (isDismissed && !failed) {
    return null;
  }

  let message = 'Document imported successfully. Your document is ready to edit.';
  let toneClass =
    'bg-success-container border-success/30 text-on-success-container';
  let IconComp = CheckCircle2;
  let roleAttr: 'status' | 'alert' = 'status';
  let failureHint = '';

  if (state === 'failed') {
    const extractionFailure = !failureCode || isExtractionFailureCode(failureCode);
    if (!failureMessage || extractionFailure) {
      message = 'Unable to extract document content. Please try another file or upload a supported document.';
      failureHint =
        getImportFailureHint(failureCode) ||
        (failureMessage && failureMessage !== message ? failureMessage : '');
    } else {
      message = failureMessage;
      failureHint = getImportFailureHint(failureCode);
    }
    toneClass = 'bg-light-error-container border-light-error/40 text-light-on-error-container';
    IconComp = AlertCircle;
    roleAttr = 'alert';
  } else if (state === 'partial') {
    message = 'Your document was imported, but some content may need manual review.';
    toneClass = 'bg-warning-container border-warning/40 text-on-warning-container';
    IconComp = AlertTriangle;
    roleAttr = 'status';
  } else if (state === 'notes' && warningOrErrorNotes.length > 0) {
    const n = warningOrErrorNotes.length;
    message = `Document imported successfully. ${n} ${pluralize(
      n,
      'extraction note needs',
      'extraction notes need',
    )} your attention.`;
    toneClass = 'bg-warning-container border-warning/40 text-on-warning-container';
    IconComp = AlertTriangle;
  } else if (infoOnlyNotes) {
    const n = activeNotes.length;
    message = `Document imported cleanly with ${n} ${pluralize(n, 'quiet detail', 'quiet details')}.`;
    toneClass = 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface';
    IconComp = Info;
  } else if (!report || (allNotes.length === 0 && (report.warnings?.length || 0) === 0)) {
    return null;
  }

  return (
    <div
      role={roleAttr}
      aria-live={roleAttr === 'alert' ? 'assertive' : 'polite'}
      className={`rounded-md border px-gutter-md py-gutter-sm flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm font-body text-body-sm ${toneClass}`}
    >
      <div className="flex items-start gap-gutter-sm min-w-0">
        <IconComp className="w-[18px] h-[18px] mt-0.5 shrink-0" aria-hidden="true" />
        <div className="flex flex-col min-w-0">
          <span className="font-medium break-words">{message}</span>
          {failureHint && (
            <span className="text-[12px] opacity-90 mt-0.5">{failureHint}</span>
          )}
          {state === 'failed' && failureCode && (
            <span className="text-[11px] font-mono opacity-80 mt-0.5">
              Error code: {failureCode}
              {failureStage ? ` (${failureStage})` : ''}
            </span>
          )}
        </div>
      </div>
      <div className="flex items-center gap-gutter-xs shrink-0 self-end sm:self-center">
        {failed && onRetry ? (
          <Button size="sm" variant="secondary" onClick={onRetry} className="min-h-[44px] sm:min-h-[34px]">
            {retryLabel || (isExtractionFailureCode(failureCode) || !failureCode ? 'Try another file' : 'Retry')}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            onClick={onViewDetails}
            className="min-h-[44px] sm:min-h-[34px]"
          >
            View details
          </Button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss import notice"
          className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] rounded hover:bg-black/5"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
