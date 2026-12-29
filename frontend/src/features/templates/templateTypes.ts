import type { DocumentStyleKey } from '../../types/docupolish';

export type LayoutArchetype =
  | 'single-column'
  | 'two-column'
  | 'left-sidebar'
  | 'right-sidebar'
  | 'editorial-grid'
  | 'swiss-grid'
  | 'top-band'
  | 'side-rail'
  | 'cover-led'
  | 'margin-notes'
  | 'card-sections'
  | 'timeline'
  | 'form-grid'
  | 'ledger'
  | 'landscape-board'
  | 'certificate-frame';

export interface TemplateFieldDef {
  key: string;
  label: string;
  type: 'text' | 'date' | 'number' | 'email';
  required?: boolean;
  defaultValue?: string;
}

export interface ExportFallbackItem {
  feature: string;
  docxBehavior: string;
  note: string;
}

export interface TemplateConfig {
  schemaVersion?: number;
  id?: string;
  slug?: string;
  version: string;
  name: string;
  description: string;
  category: string;
  document_type: string;
  purpose: string | string[];
  audience_type: string;
  recommended_audience_label?: string;
  recommendedAudienceLabel?: string;
  page?: {
    size: 'A4';
    orientation: 'portrait' | 'landscape';
    marginsMm: number[];
  };
  layout?: {
    archetype: LayoutArchetype;
    titleBlock: string;
    columns: 1 | 2;
  };
  tokens?: {
    fonts: { heading: string; body: string; mono: string };
    colors: {
      text: string;
      muted: string;
      accent: string;
      heading: string;
      surface: string;
      tableHeader: string;
      calloutBg: string;
      paperBg: string;
    };
    typeScalePt: {
      body: number;
      h1: number;
      h2: number;
      h3: number;
      h4: number;
      h5: number;
      h6: number;
    };
    lineHeight: number;
    paragraphSpacingPt: number;
  };
  styles?: {
    headingNumbering: 'none' | 'decimal' | 'roman-decimal' | 'section-prefix';
    lists: string;
    table: string;
    caption: string;
    chart: string;
    image: string;
  };
  header?: {
    enabled: boolean;
    content: string;
    alignment: 'left' | 'center' | 'right';
  };
  footer?: {
    enabled: boolean;
    content: string;
    differentFirstPage: boolean;
    placement: 'left' | 'center' | 'right' | 'none';
  };
  blocks?: string[];
  fields?: TemplateFieldDef[];
  exportFallbacks?: ExportFallbackItem[];
  atsFriendly?: boolean;
  disclaimerKind?: 'none' | 'finance_non_statutory' | 'legal_draft' | 'government_draft' | 'certificate_original';
  sampleBlocks?: Array<Record<string, unknown>>;

  // Backwards-compatible flattened config fields
  document_style: DocumentStyleKey;
  page_size: 'A4' | 'Letter' | 'Custom';
  orientation: 'portrait' | 'landscape';
  margins: {
    preset: 'normal' | 'standard' | 'narrow' | 'moderate' | 'wide' | 'custom';
    top_mm: number;
    bottom_mm: number;
    left_mm: number;
    right_mm: number;
  };
  typography: {
    default_font: string;
    heading_font: string;
    mono_font?: string;
    body_font_pt: number;
    line_spacing: number;
  };
  heading_styles: {
    title_pt?: number;
    h1_pt: number;
    h2_pt: number;
    h3_pt: number;
    h4_pt: number;
    heading_color: string;
  };
  paragraph_styles: {
    text_color: string;
    first_line_indent_pt: number;
    align: string;
  };
  spacing: {
    paragraph_after_pt: number;
    section_rhythm: string;
    image_gap_pt: number;
    table_gap_pt: number;
  };
  image_styles: {
    layout: string;
    width_pct: number;
    rounded: boolean;
  };
  table_styles: {
    header_bg: string;
    border_style: 'grid' | 'horizontal' | 'minimal';
    variant?: string;
    cell_align: string;
  };
  chart_styles: {
    theme: 'indigo' | 'slate' | 'forest' | 'terracotta';
    accent_color: string;
  };
  caption_styles: {
    align: string;
    italic: boolean;
    size_pt: number;
  };
  header_footer_settings: {
    show_header: boolean;
    header_text: string;
    show_footer: boolean;
    footer_text: string;
    page_number_placement: string;
    different_first_page?: boolean;
    include_cover_page: boolean;
  };
  visual_density: 'light' | 'balanced' | 'rich';
  colors: {
    primary: string;
    accent: string;
    heading: string;
    muted?: string;
    table_header: string;
    callout_bg: string;
    paper_bg: string;
  };
}

export interface TemplateItem {
  id: string;
  slug: string;
  version: string;
  schema_version?: number;
  name: string;
  description: string;
  category: string;
  document_type: string;
  audience_type: string;
  orientation?: 'portrait' | 'landscape';
  columns?: number;
  ats_friendly?: boolean;
  usage_count?: number;
  is_builtin: boolean;
  is_owner: boolean;
  is_favorite: boolean;
  recommendation: {
    is_recommended: boolean;
    score: number;
    reason: string;
  };
  theme_slug: DocumentStyleKey;
  brand_kit_json: { accent?: string; header?: string; footer?: string };
  config_json: TemplateConfig;
  created_at: string;
  updated_at: string;
}

export interface TemplateCategoryItem {
  key: string;
  label: string;
  count: number;
}

export interface TemplatePreviewPage {
  page_number: number;
  kind: 'cover' | 'content' | 'visuals';
  title: string;
  subtitle?: string;
  meta_line?: string;
  elements: string[];
  sample_table?: { headers: string[]; rows: string[][] };
  sample_chart?: { title: string; labels: string[]; values: number[] };
  sample_flow?: string[];
  sample_blocks?: Array<Record<string, unknown>>;
}

export interface TemplatePreviewPayload {
  template_id: string;
  slug?: string;
  name: string;
  version: string;
  config_json?: TemplateConfig;
  formatting_settings: Record<string, unknown>;
  export_fallbacks?: ExportFallbackItem[];
  accessibility_warnings?: Array<{ code: string; severity: string; message: string }>;
  pages: TemplatePreviewPage[];
  document_blocks?: Array<Record<string, unknown>>;
}

export interface BrandKit {
  organisation: string;
  author: string;
  tagline: string;
  heading_font: string;
  body_font: string;
  accent: string;
  heading: string;
  muted: string;
  logo_data_url: string;
}
