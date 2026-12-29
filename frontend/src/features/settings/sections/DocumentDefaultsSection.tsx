import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Badge, Button } from '../../../components/common/StitchPrimitives';
import { DOCUMENT_FONTS } from '../../formatting/formattingCatalog';
import { apiRequest, ApiError } from '../../../services/apiClient';
import type {
  DocumentDefaultsSettings,
  DocumentStyleKey,
  DocumentSummary,
} from '../../../types/docupolish';
import { SectionActionBar, SettingsCard, ToggleSwitchRow } from '../settingsShared';

const INITIAL_DOC_DEFAULTS: DocumentDefaultsSettings = {
  page_size: 'A4',
  custom_page_width_mm: 210,
  custom_page_height_mm: 297,
  page_margins: 'standard',
  custom_margins_mm: { top: 20, bottom: 20, left: 20, right: 20 },
  default_font_family: 'Radio Canada Big',
  body_font_size_pt: 11,
  heading_font_family: 'Mulish',
  heading_color: '#1B1B24',
  default_text_color: '#1B1B24',
  line_spacing: 1.35,
  paragraph_spacing_pt: 8,
  heading_spacing_pt: 14,
  auto_add_visuals: true,
  auto_insert_illustrations: true,
  generate_flowcharts: true,
  generate_charts_numeric_only: true,
  suggest_comparison_tables: true,
  allow_timelines: true,
  use_uploaded_images_first: true,
  visual_density: 'balanced',
  preserve_original_wording: true,
  allow_grammar_improvements: false,
  allow_text_simplification: false,
};

export function DocumentDefaultsSection({
  onSuccess,
  onError,
}: {
  onSuccess: (msg: string) => Promise<void> | void;
  onError: (msg: string) => void;
}) {
  const [form, setForm] = useState<DocumentDefaultsSettings>(INITIAL_DOC_DEFAULTS);
  const [defaultStyle, setDefaultStyle] = useState<DocumentStyleKey>('professional');
  const [selectedDocId, setSelectedDocId] = useState('');
  const [dirty, setDirty] = useState(false);

  const defaultsQuery = useQuery<{
    document_defaults: DocumentDefaultsSettings;
    default_style: DocumentStyleKey;
  }>({
    queryKey: ['settings', 'document-defaults'],
    queryFn: () => apiRequest('/api/settings/document-defaults/'),
  });

  const docsQuery = useQuery<{ count: number; results: DocumentSummary[] }>({
    queryKey: ['documents', 'for-apply-defaults'],
    queryFn: () => apiRequest('/api/documents/?page_size=25'),
  });

  useEffect(() => {
    if (defaultsQuery.data) {
      setForm({ ...INITIAL_DOC_DEFAULTS, ...defaultsQuery.data.document_defaults });
      setDefaultStyle(defaultsQuery.data.default_style || 'professional');
      setDirty(false);
    }
  }, [defaultsQuery.data]);

  const updateField = <K extends keyof DocumentDefaultsSettings>(
    key: K,
    val: DocumentDefaultsSettings[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: val }));
    setDirty(true);
  };

  const saveMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/settings/document-defaults/', {
        method: 'PATCH',
        body: JSON.stringify({
          default_style: defaultStyle,
          document_defaults: form,
        }),
      }),
    onSuccess: async () => {
      setDirty(false);
      await defaultsQuery.refetch();
      await onSuccess('Document default formatting and visual rules saved for future documents.');
    },
    onError: (err) =>
      onError(err instanceof ApiError ? err.message : 'Unable to save document defaults.'),
  });

  const resetMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/settings/document-defaults/reset/', { method: 'POST', body: '{}' }),
    onSuccess: async () => {
      setDirty(false);
      await defaultsQuery.refetch();
      await onSuccess('Document defaults restored.');
    },
    onError: (err) =>
      onError(err instanceof ApiError ? err.message : 'Unable to reset document defaults.'),
  });

  const applyDocMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ message: string }>('/api/settings/document-defaults/apply/', {
        method: 'POST',
        body: JSON.stringify({ document_id: selectedDocId }),
      }),
    onSuccess: (res) => onSuccess(res.message),
    onError: (err) =>
      onError(err instanceof ApiError ? err.message : 'Unable to update selected document.'),
  });

  return (
    <div className="flex flex-col gap-gutter-lg">
      <SettingsCard
        title="Default Page & Typography"
        description="Applied automatically to new documents. Existing documents stay untouched unless you apply them explicitly."
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
          <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
            Default Theme
            <select
              aria-label="Defaults theme"
              value={defaultStyle}
              onChange={(e) => {
                setDefaultStyle(e.target.value as DocumentStyleKey);
                setDirty(true);
              }}
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
            >
              <option value="professional">Professional</option>
              <option value="academic">Academic</option>
              <option value="minimal">Minimal</option>
              <option value="creative">Creative</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
            Page Size
            <select
              aria-label="Default page size"
              value={form.page_size}
              onChange={(e) =>
                updateField('page_size', e.target.value as DocumentDefaultsSettings['page_size'])
              }
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
            >
              <option value="A4">A4 (210 × 297 mm)</option>
              <option value="Letter">US Letter (8.5 × 11 in)</option>
              <option value="Custom">Custom Size (mm)</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
            Page Margins
            <select
              aria-label="Default page margins"
              value={form.page_margins}
              onChange={(e) =>
                updateField(
                  'page_margins',
                  e.target.value as DocumentDefaultsSettings['page_margins'],
                )
              }
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
            >
              <option value="normal">Normal (25.4 mm)</option>
              <option value="standard">Standard (20 mm)</option>
              <option value="narrow">Narrow (12.7 mm)</option>
              <option value="moderate">Moderate (19 mm)</option>
              <option value="wide">Wide (30 mm)</option>
              <option value="custom">Custom Margins (mm)</option>
            </select>
          </label>
        </div>

        {form.page_size === 'Custom' && (
          <div className="grid grid-cols-2 gap-gutter-md">
            <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
              Custom Page Width (mm)
              <input
                type="number"
                min={100}
                max={450}
                value={form.custom_page_width_mm}
                onChange={(e) => updateField('custom_page_width_mm', Number(e.target.value || 210))}
                className="rounded border border-light-outline-variant px-2.5 py-1.5"
              />
            </label>
            <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
              Custom Page Height (mm)
              <input
                type="number"
                min={120}
                max={600}
                value={form.custom_page_height_mm}
                onChange={(e) => updateField('custom_page_height_mm', Number(e.target.value || 297))}
                className="rounded border border-light-outline-variant px-2.5 py-1.5"
              />
            </label>
          </div>
        )}

        {form.page_margins === 'custom' && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-gutter-sm">
            {(['top', 'bottom', 'left', 'right'] as const).map((side) => (
              <label
                key={side}
                className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant capitalize"
              >
                {side} (mm)
                <input
                  type="number"
                  min={5}
                  max={60}
                  value={form.custom_margins_mm[side]}
                  onChange={(e) =>
                    updateField('custom_margins_mm', {
                      ...form.custom_margins_mm,
                      [side]: Number(e.target.value || 20),
                    })
                  }
                  className="rounded border border-light-outline-variant px-2 py-1"
                />
              </label>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md pt-gutter-sm border-t border-light-outline-variant">
          <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
            Default Body Font
            <select
              aria-label="Defaults body font"
              value={form.default_font_family}
              onChange={(e) => updateField('default_font_family', e.target.value)}
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
            >
              {DOCUMENT_FONTS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
            Default Heading Font
            <select
              aria-label="Defaults heading font"
              value={form.heading_font_family}
              onChange={(e) => updateField('heading_font_family', e.target.value)}
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
            >
              {DOCUMENT_FONTS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-gutter-sm">
          <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
            Body Size (pt)
            <input
              type="number"
              aria-label="Defaults body size pt"
              min={8}
              max={24}
              value={form.body_font_size_pt}
              onChange={(e) => updateField('body_font_size_pt', Number(e.target.value || 11))}
              className="rounded border border-light-outline-variant px-2 py-1.5 tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
            Line Spacing
            <input
              type="number"
              aria-label="Defaults line spacing"
              min={1.0}
              max={2.5}
              step={0.05}
              value={form.line_spacing}
              onChange={(e) => updateField('line_spacing', Number(e.target.value || 1.35))}
              className="rounded border border-light-outline-variant px-2 py-1.5 tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
            Paragraph Space (pt)
            <input
              type="number"
              aria-label="Defaults paragraph spacing pt"
              min={0}
              max={36}
              value={form.paragraph_spacing_pt}
              onChange={(e) => updateField('paragraph_spacing_pt', Number(e.target.value || 8))}
              className="rounded border border-light-outline-variant px-2 py-1.5 tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 font-body text-body-sm text-light-on-surface-variant">
            Heading Space (pt)
            <input
              type="number"
              aria-label="Defaults heading spacing pt"
              min={2}
              max={48}
              value={form.heading_spacing_pt}
              onChange={(e) => updateField('heading_spacing_pt', Number(e.target.value || 14))}
              className="rounded border border-light-outline-variant px-2 py-1.5 tabular-nums"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
          <label className="flex items-center justify-between gap-2 rounded border border-light-outline-variant px-gutter-sm py-2 font-body text-body-sm">
            <span>Default Heading Color</span>
            <input
              type="color"
              aria-label="Default heading color"
              value={form.heading_color}
              onChange={(e) => updateField('heading_color', e.target.value)}
              className="w-7 h-7 rounded cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between gap-2 rounded border border-light-outline-variant px-gutter-sm py-2 font-body text-body-sm">
            <span>Default Body Text Color</span>
            <input
              type="color"
              aria-label="Default body text color"
              value={form.default_text_color}
              onChange={(e) => updateField('default_text_color', e.target.value)}
              className="w-7 h-7 rounded cursor-pointer"
            />
          </label>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Visual Generation & Factual Preservation"
        description="Configure which visual types are inserted automatically and enforce strict source grounding."
        headerRight={<Badge variant="numeric">Zero Fabricated Data</Badge>}
      >
        <div className="grid grid-cols-3 gap-gutter-sm">
          {(
            [
              ['rich', 'More Visuals'],
              ['balanced', 'Balanced'],
              ['light', 'Text Focused'],
            ] as const
          ).map(([val, lbl]) => (
            <button
              key={val}
              type="button"
              aria-pressed={form.visual_density === val}
              onClick={() => updateField('visual_density', val)}
              className={`py-2 px-3 rounded border font-label text-label-md transition-colors ${
                form.visual_density === val
                  ? 'border-light-primary bg-light-surface-container-low text-light-primary'
                  : 'border-light-outline-variant text-light-on-surface-variant'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="divide-y divide-light-outline-variant">
          <ToggleSwitchRow
            id="vis-auto-add"
            label="Automatically add relevant visuals"
            checked={form.auto_add_visuals}
            onChange={(v) => updateField('auto_add_visuals', v)}
          />
          <ToggleSwitchRow
            id="vis-illustrations"
            label="Automatically insert local topic illustrations"
            checked={form.auto_insert_illustrations}
            onChange={(v) => updateField('auto_insert_illustrations', v)}
          />
          <ToggleSwitchRow
            id="vis-flowcharts"
            label="Generate flowcharts where processes exist"
            checked={form.generate_flowcharts}
            onChange={(v) => updateField('generate_flowcharts', v)}
          />
          <ToggleSwitchRow
            id="vis-tables"
            label="Suggest comparison tables"
            checked={form.suggest_comparison_tables}
            onChange={(v) => updateField('suggest_comparison_tables', v)}
          />
          <ToggleSwitchRow
            id="vis-timelines"
            label="Allow chronological timelines"
            checked={form.allow_timelines}
            onChange={(v) => updateField('allow_timelines', v)}
          />
          <ToggleSwitchRow
            id="vis-uploaded-first"
            label="Use uploaded personal images first"
            checked={form.use_uploaded_images_first}
            onChange={(v) => updateField('use_uploaded_images_first', v)}
          />
          <ToggleSwitchRow
            id="vis-numeric-only"
            label="Generate charts only when real numerical data exists (enforced)"
            description="Charts are deterministically grounded in source values; fabricated data is always blocked."
            checked={true}
            disabled={true}
            onChange={() => {}}
          />
          <ToggleSwitchRow
            id="pres-wording"
            label="Preserve original wording"
            checked={form.preserve_original_wording}
            onChange={(v) => updateField('preserve_original_wording', v)}
          />
          <ToggleSwitchRow
            id="pres-grammar"
            label="Allow optional grammar improvements"
            checked={form.allow_grammar_improvements}
            onChange={(v) => updateField('allow_grammar_improvements', v)}
          />
          <ToggleSwitchRow
            id="pres-simplify"
            label="Allow optional text simplification for younger audiences"
            checked={form.allow_text_simplification}
            onChange={(v) => updateField('allow_text_simplification', v)}
          />
        </div>

        <SectionActionBar
          dirty={dirty}
          saving={saveMutation.isPending || resetMutation.isPending}
          onRestoreDefaults={() => resetMutation.mutate()}
          onCancel={() => {
            if (defaultsQuery.data) {
              setForm({ ...INITIAL_DOC_DEFAULTS, ...defaultsQuery.data.document_defaults });
              setDefaultStyle(defaultsQuery.data.default_style);
            }
            setDirty(false);
          }}
          onSave={() => saveMutation.mutate()}
        />
      </SettingsCard>

      <SettingsCard
        title="Apply Updated Defaults to an Existing Document"
        description="Changing defaults above never silently alters existing documents. Choose a specific document below to update it explicitly."
      >
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <select
            aria-label="Select existing document to apply defaults"
            value={selectedDocId}
            onChange={(e) => setSelectedDocId(e.target.value)}
            className="flex-1 min-w-[220px] rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
          >
            <option value="">Choose an existing document...</option>
            {(docsQuery.data?.results || []).map((doc) => (
              <option key={doc.id} value={doc.id}>
                {doc.title}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            variant="secondary"
            disabled={!selectedDocId || applyDocMutation.isPending}
            onClick={() => applyDocMutation.mutate()}
          >
            {applyDocMutation.isPending ? 'Applying...' : 'Apply to Selected Document'}
          </Button>
        </div>
      </SettingsCard>
    </div>
  );
}
