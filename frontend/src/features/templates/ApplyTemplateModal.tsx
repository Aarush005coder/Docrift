import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, FilePlus2, FolderOpen, RotateCcw, X } from 'lucide-react';
import { Button, StatusBanner } from '../../components/common/StitchPrimitives';
import { apiRequest, ApiError } from '../../services/apiClient';
import type { DocumentSummary } from '../../types/docupolish';
import { TemplateSheetRenderer } from './TemplateSheetRenderer';
import type { BrandKit, TemplateItem, TemplatePreviewPayload } from './templateTypes';

interface ConflictCheckResult {
  has_conflicts: boolean;
  conflicts: Array<{ section: string; message: string }>;
  inline_override_count: number;
  mapping_summary?: {
    headings: number;
    paragraphs: number;
    lists: number;
    tables: number;
    images: number;
    ambiguous: number;
  };
  ambiguous_blocks?: Array<{ block_id: string; text: string; note: string }>;
}

const SECTION_CHOICES = [
  { key: 'typography', label: 'Typography & Headings' },
  { key: 'colors', label: 'Theme & Accent Colors' },
  { key: 'margins', label: 'Page Size, Orientation & Margins' },
  { key: 'spacing', label: 'Paragraph & Visual Spacing' },
  { key: 'visuals', label: 'Chart, Table, Image & Caption Styles' },
  { key: 'header_footer', label: 'Headers, Footers & Cover Page' },
] as const;

export function ApplyTemplateModal({
  template,
  open,
  onOpenChange,
  onApplied,
}: {
  template: TemplateItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApplied: (msg: string) => void;
}) {
  const navigate = useNavigate();
  const [targetType, setTargetType] = useState<'new' | 'existing'>('new');
  const [newTitle, setNewTitle] = useState('');
  const [selectedDocId, setSelectedDocId] = useState('');
  const [applyMode, setApplyMode] = useState<'keep_manual' | 'reset' | 'selected'>('keep_manual');
  const [selectedSections, setSelectedSections] = useState<string[]>([
    'typography',
    'colors',
    'margins',
    'spacing',
    'visuals',
    'header_footer',
  ]);
  const [smartAuthor, setSmartAuthor] = useState('');
  const [smartOrg, setSmartOrg] = useState('');
  const [conflictInfo, setConflictInfo] = useState<ConflictCheckResult | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const docsQuery = useQuery<{ count: number; results: DocumentSummary[] }>({
    queryKey: ['documents', 'apply-template-picker'],
    queryFn: () => apiRequest('/api/documents/?page_size=30'),
    enabled: Boolean(open),
  });

  const brandKitQuery = useQuery<{ brand_kit: Partial<BrandKit> }>({
    queryKey: ['template-brand-kit'],
    queryFn: () => apiRequest('/api/templates/brand-kit/'),
    enabled: Boolean(open),
  });

  const afterPreviewQuery = useQuery<TemplatePreviewPayload>({
    queryKey: ['template-apply-preview', template?.id, selectedDocId],
    queryFn: () => apiRequest(`/api/templates/${template?.id}/preview/?document_id=${selectedDocId}`),
    enabled: Boolean(open && targetType === 'existing' && selectedDocId && template?.id),
  });

  useEffect(() => {
    if (open && template) {
      setNewTitle(`${template.name} Draft`);
      setConflictInfo(null);
      setErrMsg(null);
      setApplyMode('keep_manual');
      const bk = brandKitQuery.data?.brand_kit;
      if (bk?.author) setSmartAuthor(bk.author);
      if (bk?.organisation) setSmartOrg(bk.organisation);
    }
  }, [open, template, brandKitQuery.data]);

  useEffect(() => {
    if (!open || targetType !== 'existing' || !selectedDocId || !template) {
      setConflictInfo(null);
      return;
    }
    let cancelled = false;
    apiRequest<ConflictCheckResult>(`/api/documents/${selectedDocId}/apply-template/`, {
      method: 'POST',
      body: JSON.stringify({ template_id: template.id, mode: 'check' }),
    })
      .then((res) => {
        if (!cancelled) setConflictInfo(res);
      })
      .catch(() => {
        if (!cancelled) setConflictInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, targetType, selectedDocId, template]);

  const useNewMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ document_id: string }>(`/api/templates/${template?.id}/use-new/`, {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle.trim() || `${template?.name} Draft`,
          smart_fields: { author: smartAuthor, organisation: smartOrg },
        }),
      }),
    onSuccess: (res) => {
      onOpenChange(false);
      navigate(`/documents/${res.document_id}/editor`);
    },
    onError: (err) => setErrMsg(err instanceof ApiError ? err.message : 'Unable to create document.'),
  });

  const applyExistingMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ document_id: string }>(`/api/documents/${selectedDocId}/apply-template/`, {
        method: 'POST',
        body: JSON.stringify({
          template_id: template?.id,
          mode: applyMode,
          selected_sections: applyMode === 'selected' ? selectedSections : undefined,
          smart_fields: { author: smartAuthor, organisation: smartOrg },
        }),
      }),
    onSuccess: (res) => {
      onOpenChange(false);
      onApplied(`Template "${template?.name}" applied cleanly while preserving all content and visuals.`);
      navigate(`/documents/${res.document_id}/export`);
    },
    onError: (err) => setErrMsg(err instanceof ApiError ? err.message : 'Unable to apply template.'),
  });

  const revertMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ reverted: boolean }>(`/api/documents/${selectedDocId}/revert-template/`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: () => {
      onApplied('Reverted document formatting to previous pre-template state.');
    },
    onError: (err) => setErrMsg(err instanceof ApiError ? err.message : 'No previous template snapshot available.'),
  });

  if (!template) return null;

  const toggleSection = (key: string) => {
    setSelectedSections((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const cfg = template.config_json;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-light-inverse-surface/50 z-40" />
        <Dialog.Content
          aria-label={`Apply ${template.name}`}
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[94vw] max-w-[680px] max-h-[90vh] overflow-y-auto rounded-lg border border-light-outline-variant bg-light-surface-container-lowest p-gutter-lg shadow-2xl flex flex-col gap-gutter-md"
        >
          <div className="flex items-start justify-between gap-gutter-sm border-b border-light-outline-variant pb-gutter-sm">
            <div>
              <Dialog.Title className="font-headline text-headline-sm text-light-on-surface">
                Apply Template: {template.name}
              </Dialog.Title>
              <Dialog.Description className="font-body text-body-sm text-light-on-surface-variant">
                Uses {cfg?.tokens?.fonts?.body || cfg?.typography?.default_font} ({cfg?.tokens?.typeScalePt?.body || cfg?.typography?.body_font_pt}pt),{' '}
                {cfg?.orientation}, A4 sheet rules while keeping content 100% intact.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close apply template modal"
                className="p-1 rounded border border-light-outline-variant text-light-on-surface-variant"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          {errMsg && <StatusBanner tone="error" message={errMsg} onDismiss={() => setErrMsg(null)} />}

          {/* Choice: New Document vs Existing Document */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
            <button
              type="button"
              aria-pressed={targetType === 'new'}
              onClick={() => setTargetType('new')}
              className={`text-left p-gutter-sm rounded border flex items-start gap-2 transition-colors ${
                targetType === 'new'
                  ? 'border-light-primary bg-light-surface-container-low text-light-primary'
                  : 'border-light-outline-variant text-light-on-surface'
              }`}
            >
              <FilePlus2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <div className="font-title text-title-sm">Apply to New Document</div>
                <div className="font-body text-body-sm text-light-on-surface-variant">
                  Start an editable draft or upload DOCX/TXT with this design.
                </div>
              </div>
            </button>
            <button
              type="button"
              aria-pressed={targetType === 'existing'}
              onClick={() => setTargetType('existing')}
              className={`text-left p-gutter-sm rounded border flex items-start gap-2 transition-colors ${
                targetType === 'existing'
                  ? 'border-light-primary bg-light-surface-container-low text-light-primary'
                  : 'border-light-outline-variant text-light-on-surface'
              }`}
            >
              <FolderOpen className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <div className="font-title text-title-sm">Apply to Current Document</div>
                <div className="font-body text-body-sm text-light-on-surface-variant">
                  Keep all text, links, images &amp; tables; update styling only.
                </div>
              </div>
            </button>
          </div>

          {/* Smart Fields Filled Once */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-[11.5px] font-label text-light-on-surface-variant">
              Author Field (&#123;&#123;author&#125;&#125;)
              <input
                type="text"
                value={smartAuthor}
                onChange={(e) => setSmartAuthor(e.target.value)}
                placeholder="Filled from Brand Kit or custom"
                className="h-8 rounded border border-light-outline-variant px-2 text-[12.5px] text-light-on-surface"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11.5px] font-label text-light-on-surface-variant">
              Organisation (&#123;&#123;organisation&#125;&#125;)
              <input
                type="text"
                value={smartOrg}
                onChange={(e) => setSmartOrg(e.target.value)}
                placeholder="Organisation / Institution"
                className="h-8 rounded border border-light-outline-variant px-2 text-[12.5px] text-light-on-surface"
              />
            </label>
          </div>

          {targetType === 'new' ? (
            <div className="flex flex-col gap-gutter-md">
              <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
                New Document Title
                <input
                  type="text"
                  aria-label="New document title"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
                />
              </label>
              <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    onOpenChange(false);
                    navigate(`/?template_id=${template.id}`);
                  }}
                >
                  Upload DOCX / TXT With Template
                </Button>
                <div className="flex items-center gap-gutter-xs">
                  <Button variant="tertiary" size="sm" onClick={() => onOpenChange(false)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={useNewMutation.isPending}
                    onClick={() => useNewMutation.mutate()}
                  >
                    {useNewMutation.isPending ? 'Creating...' : 'Create Editable Draft'}
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-gutter-md">
              <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
                Select Existing Document
                <select
                  aria-label="Choose document to apply template"
                  value={selectedDocId}
                  onChange={(e) => setSelectedDocId(e.target.value)}
                  className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
                >
                  <option value="">Select one of your documents...</option>
                  {(docsQuery.data?.results || []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title} ({d.word_count} words)
                    </option>
                  ))}
                </select>
              </label>

              {selectedDocId && afterPreviewQuery.data && (
                <div className="rounded border border-light-outline-variant p-3 bg-light-surface-container-low/60 flex flex-col sm:flex-row items-center gap-4">
                  <div className="shrink-0 shadow-sm border border-light-outline-variant rounded-sm overflow-hidden">
                    <TemplateSheetRenderer
                      config={{ ...cfg, name: template.name }}
                      baseWidthPx={cfg?.orientation === 'landscape' ? 190 : 134}
                      baseHeightPx={cfg?.orientation === 'landscape' ? 134 : 190}
                      smartFields={{ author: smartAuthor, organisation: smartOrg }}
                      documentBlocks={afterPreviewQuery.data.document_blocks}
                      compact
                    />
                  </div>
                  <div className="text-[12px] text-light-on-surface-variant space-y-1">
                    <div className="font-label text-light-on-surface font-semibold">
                      Live After Preview (Using Your Content)
                    </div>
                    {conflictInfo?.mapping_summary && (
                      <div>
                        Mapped: {conflictInfo.mapping_summary.headings} headings,{' '}
                        {conflictInfo.mapping_summary.paragraphs} paragraphs,{' '}
                        {conflictInfo.mapping_summary.lists} lists,{' '}
                        {conflictInfo.mapping_summary.tables} tables,{' '}
                        {conflictInfo.mapping_summary.images} visuals.
                        {conflictInfo.mapping_summary.ambiguous > 0 && (
                          <span className="block text-amber-700 mt-0.5">
                            Flagged {conflictInfo.mapping_summary.ambiguous} ambiguous short paragraph(s) as body text.
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {selectedDocId && conflictInfo?.has_conflicts && (
                <div className="rounded-md border border-warning bg-warning-container p-gutter-sm flex flex-col gap-2">
                  <div className="flex items-center gap-2 font-title text-title-sm text-on-warning-container">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Custom formatting detected on this document</span>
                  </div>
                  <ul className="text-body-sm font-body text-on-warning-container pl-4 list-disc">
                    {conflictInfo.conflicts.map((c, idx) => (
                      <li key={idx}>{c.message}</li>
                    ))}
                  </ul>
                </div>
              )}

              {selectedDocId && (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-gutter-sm">
                    <label className="inline-flex items-center gap-1.5 font-label text-label-md cursor-pointer">
                      <input
                        type="radio"
                        name="tpl_apply_mode"
                        checked={applyMode === 'keep_manual'}
                        onChange={() => setApplyMode('keep_manual')}
                      />
                      <span>Keep manual formatting (Recommended)</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 font-label text-label-md cursor-pointer">
                      <input
                        type="radio"
                        name="tpl_apply_mode"
                        checked={applyMode === 'reset'}
                        onChange={() => setApplyMode('reset')}
                      />
                      <span>Reset to template styles</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 font-label text-label-md cursor-pointer">
                      <input
                        type="radio"
                        name="tpl_apply_mode"
                        checked={applyMode === 'selected'}
                        onChange={() => setApplyMode('selected')}
                      />
                      <span>Selected sections only</span>
                    </label>
                  </div>

                  {applyMode === 'selected' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 rounded border border-light-outline-variant p-gutter-sm bg-light-surface-container-low/50">
                      {SECTION_CHOICES.map((sec) => (
                        <label
                          key={sec.key}
                          className="inline-flex items-center gap-2 font-body text-body-sm cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={selectedSections.includes(sec.key)}
                            onChange={() => toggleSection(sec.key)}
                          />
                          <span>{sec.label}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-gutter-xs pt-gutter-sm border-t border-light-outline-variant">
                <div>
                  {selectedDocId && (
                    <Button
                      variant="tertiary"
                      size="sm"
                      disabled={revertMutation.isPending}
                      onClick={() => revertMutation.mutate()}
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Revert Last Template</span>
                    </Button>
                  )}
                </div>
                <div className="flex items-center gap-gutter-xs">
                  <Button variant="tertiary" size="sm" onClick={() => onOpenChange(false)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={
                      !selectedDocId ||
                      (applyMode === 'selected' && selectedSections.length === 0) ||
                      applyExistingMutation.isPending
                    }
                    onClick={() => applyExistingMutation.mutate()}
                  >
                    {applyExistingMutation.isPending ? 'Applying...' : 'Confirm & Apply Template'}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
