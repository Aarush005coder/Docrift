import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useMutation } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { Button, StatusBanner } from '../../components/common/StitchPrimitives';
import { DOCUMENT_FONTS } from '../formatting/formattingCatalog';
import { apiRequest, ApiError } from '../../services/apiClient';
import type { DocumentStyleKey } from '../../types/docupolish';
import type { TemplateConfig, TemplateItem } from './templateTypes';

export function TemplateCustomizerModal({
  initialTemplate,
  mode,
  open,
  onOpenChange,
  onSaved,
}: {
  initialTemplate: TemplateItem | null;
  mode: 'create' | 'edit' | 'customize_copy';
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (tpl: TemplateItem, msg: string) => void;
}) {
  const [name, setName] = useState('Custom Document Template');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('professional');
  const [docType, setDocType] = useState('general');
  const [audienceType, setAudienceType] = useState('professional');
  const [styleKey, setStyleKey] = useState<DocumentStyleKey>('professional');

  const [defaultFont, setDefaultFont] = useState('Radio Canada Big');
  const [headingFont, setHeadingFont] = useState('Mulish');
  const [bodyPt, setBodyPt] = useState(11);
  const [h1Pt, setH1Pt] = useState(20);
  const [h2Pt, setH2Pt] = useState(15);
  const [lineSpacing, setLineSpacing] = useState(1.35);
  const [paraAfterPt, setParaAfterPt] = useState(8);

  const [primaryColor, setPrimaryColor] = useState('#3525CD');
  const [accentColor, setAccentColor] = useState('#3525CD');
  const [headingColor, setHeadingColor] = useState('#1B1B24');
  const [tableHeaderColor, setTableHeaderColor] = useState('#F5F2FF');
  const [calloutColor, setCalloutColor] = useState('#F5F2FF');

  const [pageSize, setPageSize] = useState<'A4' | 'Letter' | 'Custom'>('A4');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [marginPreset, setMarginPreset] = useState<'normal' | 'standard' | 'narrow' | 'moderate' | 'wide'>('standard');

  const [density, setDensity] = useState<'light' | 'balanced' | 'rich'>('balanced');
  const [imageLayout, setImageLayout] = useState('centered');
  const [captionItalic, setCaptionItalic] = useState(true);
  const [chartTheme, setChartTheme] = useState<'indigo' | 'slate' | 'forest' | 'terracotta'>('indigo');
  const [tableBorder, setTableBorder] = useState<'grid' | 'horizontal' | 'minimal'>('grid');
  const [includeCover, setIncludeCover] = useState(false);
  const [headerText, setHeaderText] = useState('');
  const [footerText, setFooterText] = useState('');
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrMsg(null);
    if (!initialTemplate) {
      setName('Custom Document Template');
      setDescription('Reusable typography, color, and layout settings.');
      setCategory('professional');
      setDocType('general');
      setAudienceType('professional');
      setStyleKey('professional');
      setDefaultFont('Radio Canada Big');
      setHeadingFont('Mulish');
      setBodyPt(11);
      setH1Pt(20);
      setH2Pt(15);
      setLineSpacing(1.35);
      setParaAfterPt(8);
      setPrimaryColor('#3525CD');
      setAccentColor('#3525CD');
      setHeadingColor('#1B1B24');
      setTableHeaderColor('#F5F2FF');
      setCalloutColor('#F5F2FF');
      setPageSize('A4');
      setOrientation('portrait');
      setMarginPreset('standard');
      setDensity('balanced');
      setImageLayout('centered');
      setCaptionItalic(true);
      setChartTheme('indigo');
      setTableBorder('grid');
      setIncludeCover(false);
      setHeaderText('');
      setFooterText('');
      return;
    }

    const cfg: Partial<TemplateConfig> = initialTemplate.config_json || {};
    setName(
      mode === 'customize_copy' ? `${initialTemplate.name} (Custom)` : initialTemplate.name,
    );
    setDescription(initialTemplate.description || '');
    setCategory(initialTemplate.category || 'professional');
    setDocType(initialTemplate.document_type || 'general');
    setAudienceType(initialTemplate.audience_type || 'professional');
    setStyleKey((cfg.document_style || initialTemplate.theme_slug || 'professional') as DocumentStyleKey);
    setDefaultFont(cfg.typography?.default_font || 'Radio Canada Big');
    setHeadingFont(cfg.typography?.heading_font || 'Mulish');
    setBodyPt(cfg.typography?.body_font_pt || 11);
    setH1Pt(cfg.heading_styles?.h1_pt || 20);
    setH2Pt(cfg.heading_styles?.h2_pt || 15);
    setLineSpacing(cfg.typography?.line_spacing || 1.35);
    setParaAfterPt(cfg.spacing?.paragraph_after_pt || 8);
    setPrimaryColor(cfg.colors?.primary || '#3525CD');
    setAccentColor(cfg.colors?.accent || '#3525CD');
    setHeadingColor(cfg.colors?.heading || '#1B1B24');
    setTableHeaderColor(cfg.colors?.table_header || '#F5F2FF');
    setCalloutColor(cfg.colors?.callout_bg || '#F5F2FF');
    setPageSize(cfg.page_size || 'A4');
    setOrientation(cfg.orientation || 'portrait');
    setMarginPreset((cfg.margins?.preset as typeof marginPreset) || 'standard');
    setDensity(cfg.visual_density || 'balanced');
    setImageLayout(cfg.image_styles?.layout || 'centered');
    setCaptionItalic(cfg.caption_styles?.italic ?? true);
    setChartTheme(cfg.chart_styles?.theme || 'indigo');
    setTableBorder(cfg.table_styles?.border_style || 'grid');
    setIncludeCover(Boolean(cfg.header_footer_settings?.include_cover_page));
    setHeaderText(cfg.header_footer_settings?.header_text || '');
    setFooterText(cfg.header_footer_settings?.footer_text || '');
  }, [open, initialTemplate, mode]);

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: name.trim() || 'Custom Template',
        description: description.trim(),
        category,
        document_type: docType,
        audience_type: audienceType,
        style_key: styleKey,
        config_json: {
          document_style: styleKey,
          page_size: pageSize,
          orientation,
          margins: { preset: marginPreset },
          typography: {
            default_font: defaultFont,
            heading_font: headingFont,
            body_font_pt: bodyPt,
            line_spacing: lineSpacing,
          },
          heading_styles: { h1_pt: h1Pt, h2_pt: h2Pt, heading_color: headingColor },
          spacing: { paragraph_after_pt: paraAfterPt },
          colors: {
            primary: primaryColor,
            accent: accentColor,
            heading: headingColor,
            table_header: tableHeaderColor,
            callout_bg: calloutColor,
            paper_bg: '#FFFFFF',
          },
          visual_density: density,
          image_styles: { layout: imageLayout, width_pct: 85 },
          caption_styles: { italic: captionItalic, size_pt: 9.5, align: 'center' },
          chart_styles: { theme: chartTheme, accent_color: accentColor },
          table_styles: { border_style: tableBorder, header_bg: tableHeaderColor },
          header_footer_settings: {
            show_header: true,
            header_text: headerText,
            show_footer: true,
            footer_text: footerText,
            include_cover_page: includeCover,
          },
        },
      };
      if (mode === 'edit' && initialTemplate?.is_owner) {
        return apiRequest<{ template: TemplateItem }>(`/api/templates/${initialTemplate.id}/`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiRequest<{ template: TemplateItem }>('/api/templates/', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: (res) => {
      onOpenChange(false);
      onSaved(
        res.template,
        mode === 'edit' ? `Updated "${res.template.name}".` : `Saved "${res.template.name}" to My Templates.`,
      );
    },
    onError: (err) => setErrMsg(err instanceof ApiError ? err.message : 'Unable to save template.'),
  });

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-light-inverse-surface/50 z-40" />
        <Dialog.Content
          aria-label="Customize template"
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[95vw] max-w-[740px] max-h-[90vh] overflow-y-auto rounded-lg border border-light-outline-variant bg-light-surface-container-lowest p-gutter-lg shadow-2xl flex flex-col gap-gutter-md"
        >
          <div className="flex items-start justify-between border-b border-light-outline-variant pb-gutter-sm">
            <div>
              <Dialog.Title className="font-headline text-headline-sm text-light-on-surface">
                {mode === 'edit'
                  ? 'Customize Personal Template'
                  : mode === 'customize_copy'
                    ? 'Save Customized Template Copy'
                    : 'Create Personal Template'}
              </Dialog.Title>
              <Dialog.Description className="font-body text-body-sm text-light-on-surface-variant">
                Private to your account and reusable across any document.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close template customizer"
                className="p-1 rounded border border-light-outline-variant text-light-on-surface-variant"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          {errMsg && <StatusBanner tone="error" message={errMsg} onDismiss={() => setErrMsg(null)} />}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
            <label className="flex flex-col gap-1 font-label text-label-md">
              Template Name
              <input
                aria-label="Custom template name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="rounded border border-light-outline-variant px-2.5 py-1.5 font-body text-body-md"
              />
            </label>
            <label className="flex flex-col gap-1 font-label text-label-md">
              Category
              <select
                aria-label="Custom template category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="rounded border border-light-outline-variant px-2.5 py-1.5 font-body text-body-md"
              >
                <option value="modern">Modern</option>
                <option value="design">Design</option>
                <option value="minimal">Minimal</option>
                <option value="professional">Professional</option>
                <option value="academic">Academic</option>
                <option value="resume_cv">Resume &amp; CV</option>
                <option value="letters_correspondence">Letters &amp; Correspondence</option>
                <option value="finance_billing">Finance &amp; Billing</option>
                <option value="legal_agreements">Legal &amp; Agreements</option>
                <option value="marketing_sales">Marketing &amp; Sales</option>
                <option value="technical_developer">Technical &amp; Developer</option>
                <option value="education_teaching">Education &amp; Teaching</option>
                <option value="certificates_events">Certificates &amp; Events</option>
                <option value="government_applications">Government &amp; Applications</option>
              </select>
            </label>
            <label className="md:col-span-2 flex flex-col gap-1 font-label text-label-md">
              Description
              <input
                aria-label="Custom template description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="rounded border border-light-outline-variant px-2.5 py-1.5 font-body text-body-md"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant">
            <label className="flex flex-col gap-1 font-label text-label-md">
              Body Font
              <select
                aria-label="Customizer body font"
                value={defaultFont}
                onChange={(e) => setDefaultFont(e.target.value)}
                className="rounded border border-light-outline-variant px-2 py-1.5 font-body text-body-sm"
              >
                {DOCUMENT_FONTS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.value}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 font-label text-label-md">
              Heading Font
              <select
                aria-label="Customizer heading font"
                value={headingFont}
                onChange={(e) => setHeadingFont(e.target.value)}
                className="rounded border border-light-outline-variant px-2 py-1.5 font-body text-body-sm"
              >
                {DOCUMENT_FONTS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.value}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 font-label text-label-md">
              Base Style Preset
              <select
                aria-label="Customizer document style"
                value={styleKey}
                onChange={(e) => setStyleKey(e.target.value as DocumentStyleKey)}
                className="rounded border border-light-outline-variant px-2 py-1.5 font-body text-body-sm"
              >
                <option value="professional">Professional</option>
                <option value="academic">Academic</option>
                <option value="minimal">Minimal</option>
                <option value="creative">Creative</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 font-body text-body-sm">
              Body Size (pt)
              <input
                type="number"
                aria-label="Customizer body font size"
                min={9}
                max={18}
                step={0.5}
                value={bodyPt}
                onChange={(e) => setBodyPt(Number(e.target.value || 11))}
                className="rounded border border-light-outline-variant px-2 py-1"
              />
            </label>
            <label className="flex flex-col gap-1 font-body text-body-sm">
              Heading 1 Size (pt)
              <input
                type="number"
                aria-label="Customizer heading 1 size"
                min={14}
                max={32}
                value={h1Pt}
                onChange={(e) => setH1Pt(Number(e.target.value || 20))}
                className="rounded border border-light-outline-variant px-2 py-1"
              />
            </label>
            <label className="flex flex-col gap-1 font-body text-body-sm">
              Line Spacing
              <input
                type="number"
                aria-label="Customizer line spacing"
                min={1.0}
                max={2.2}
                step={0.05}
                value={lineSpacing}
                onChange={(e) => setLineSpacing(Number(e.target.value || 1.35))}
                className="rounded border border-light-outline-variant px-2 py-1"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-gutter-xs pt-gutter-sm border-t border-light-outline-variant">
            {(
              [
                ['Primary', primaryColor, setPrimaryColor],
                ['Accent', accentColor, setAccentColor],
                ['Heading', headingColor, setHeadingColor],
                ['Table Header', tableHeaderColor, setTableHeaderColor],
                ['Callout', calloutColor, setCalloutColor],
              ] as const
            ).map(([lbl, val, setter]) => (
              <label
                key={lbl}
                className="flex items-center justify-between gap-2 rounded border border-light-outline-variant px-2 py-1.5 font-body text-body-sm"
              >
                <span>{lbl}</span>
                <input
                  type="color"
                  aria-label={`Customizer ${lbl} color`}
                  value={val}
                  onChange={(e) => setter(e.target.value)}
                  className="w-6 h-6 rounded cursor-pointer"
                />
              </label>
            ))}
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant">
            <label className="flex flex-col gap-1 font-body text-body-sm">
              Page Size
              <select
                aria-label="Customizer page size"
                value={pageSize}
                onChange={(e) => setPageSize(e.target.value as 'A4' | 'Letter' | 'Custom')}
                className="rounded border border-light-outline-variant px-2 py-1.5"
              >
                <option value="A4">A4</option>
                <option value="Letter">US Letter</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 font-body text-body-sm">
              Orientation
              <select
                aria-label="Customizer orientation"
                value={orientation}
                onChange={(e) => setOrientation(e.target.value as 'portrait' | 'landscape')}
                className="rounded border border-light-outline-variant px-2 py-1.5"
              >
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 font-body text-body-sm">
              Margins
              <select
                aria-label="Customizer margins"
                value={marginPreset}
                onChange={(e) => setMarginPreset(e.target.value as typeof marginPreset)}
                className="rounded border border-light-outline-variant px-2 py-1.5"
              >
                <option value="standard">Standard</option>
                <option value="normal">Normal</option>
                <option value="narrow">Narrow</option>
                <option value="moderate">Moderate</option>
                <option value="wide">Wide</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 font-body text-body-sm">
              Visual Density
              <select
                aria-label="Customizer visual density"
                value={density}
                onChange={(e) => setDensity(e.target.value as 'light' | 'balanced' | 'rich')}
                className="rounded border border-light-outline-variant px-2 py-1.5"
              >
                <option value="light">Text Focused</option>
                <option value="balanced">Balanced</option>
                <option value="rich">More Images</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 font-body text-body-sm">
              Chart Palette
              <select
                aria-label="Customizer chart theme"
                value={chartTheme}
                onChange={(e) => setChartTheme(e.target.value as typeof chartTheme)}
                className="rounded border border-light-outline-variant px-2 py-1.5"
              >
                <option value="indigo">Indigo</option>
                <option value="slate">Slate</option>
                <option value="forest">Forest</option>
                <option value="terracotta">Terracotta</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 font-body text-body-sm">
              Table Design
              <select
                aria-label="Customizer table border"
                value={tableBorder}
                onChange={(e) => setTableBorder(e.target.value as typeof tableBorder)}
                className="rounded border border-light-outline-variant px-2 py-1.5"
              >
                <option value="grid">Full Grid</option>
                <option value="horizontal">Horizontal Lines</option>
                <option value="minimal">Minimal</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 font-body text-body-sm">
              Running Header
              <input
                aria-label="Customizer running header"
                value={headerText}
                onChange={(e) => setHeaderText(e.target.value)}
                placeholder="Optional header"
                className="rounded border border-light-outline-variant px-2 py-1"
              />
            </label>
            <label className="flex flex-col gap-1 font-body text-body-sm">
              Running Footer
              <input
                aria-label="Customizer running footer"
                value={footerText}
                onChange={(e) => setFooterText(e.target.value)}
                placeholder="Optional footer"
                className="rounded border border-light-outline-variant px-2 py-1"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-gutter-md">
            <label className="inline-flex items-center gap-2 font-body text-body-sm cursor-pointer">
              <input
                type="checkbox"
                checked={includeCover}
                onChange={(e) => setIncludeCover(e.target.checked)}
              />
              <span>Include Cover Page</span>
            </label>
            <label className="inline-flex items-center gap-2 font-body text-body-sm cursor-pointer">
              <input
                type="checkbox"
                checked={captionItalic}
                onChange={(e) => setCaptionItalic(e.target.checked)}
              />
              <span>Italicize Figure Captions</span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-gutter-xs pt-gutter-sm border-t border-light-outline-variant">
            <Button variant="tertiary" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button size="sm" disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
              {saveMutation.isPending ? 'Saving...' : 'Save to My Templates'}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
