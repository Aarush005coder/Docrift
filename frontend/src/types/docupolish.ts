export type DocumentStyleKey = 'professional' | 'academic' | 'minimal' | 'creative';
export type AIMode = 'none' | 'local_only' | 'cloud_with_consent' | 'local_with_cloud_fallback';
export type AutosaveState = 'saved' | 'saving' | 'unsaved' | 'offline' | 'failed' | 'conflict';

export type AudienceType = 'school' | 'senior_secondary' | 'college' | 'professional';

export interface AudienceFormattingProfile {
  body_font_size: number;
  heading_scale: number;
  line_height: number;
  paragraph_spacing: 'tight' | 'balanced' | 'relaxed';
  section_spacing: 'tight' | 'balanced' | 'relaxed';
  visual_density: 'light' | 'balanced' | 'rich';
  text_density: string;
  complexity_level: string;
  recommended_visual_types: string[];
  summary: string;
}

export interface AudienceProfile {
  audience_type: AudienceType;
  class_level: number | null;
  stream: string;
  academic_field: string;
  custom_field?: string;
  professional_document_type: string;
  simplify_explanations?: boolean;
  tier_key?: string;
  audience_label?: string;
  formatting_profile?: AudienceFormattingProfile;
}

export type FlowchartNodeShape =
  | 'rectangle'
  | 'rounded'
  | 'diamond'
  | 'circle'
  | 'terminator'
  | 'input_output'
  | 'document'
  | 'database';
export type FlowchartOrientation = 'horizontal' | 'vertical' | 'auto';
export type FlowchartLayout = 'linear' | 'branching' | 'multi_level' | 'custom';

export type FlowchartNodeType =
  | 'start_end'
  | 'process'
  | 'decision'
  | 'input_output'
  | 'document'
  | 'database'
  | 'note';

export interface FlowchartNode {
  id: string;
  label: string;
  description?: string;
  shape?: FlowchartNodeShape;
  node_type?: FlowchartNodeType;
  color?: string;
  border_color?: string;
  text_color?: string;
  lane?: string;
  text_align?: 'left' | 'center' | 'right';
  width_px?: number;
  height_px?: number;
  position?: { x: number; y: number };
}

export type ChartTypeKey =
  | 'bar'
  | 'horizontal_bar'
  | 'grouped_bar'
  | 'stacked_bar'
  | 'line'
  | 'area'
  | 'stacked_area'
  | 'pie'
  | 'donut'
  | 'histogram'
  | 'box_plot'
  | 'scatter'
  | 'bubble'
  | 'heatmap'
  | 'waterfall'
  | 'radar';

export interface ChartSeries {
  name: string;
  values: number[];
}

export interface ChartSpec {
  chart_type: ChartTypeKey;
  title: string;
  subtitle?: string;
  labels: string[];
  series: ChartSeries[];
  x_values?: number[];
  sizes?: number[];
  x_label?: string;
  y_label?: string;
  unit?: string;
  colors?: string[];
  show_legend?: boolean;
  show_data_labels?: boolean;
  show_grid?: boolean;
  width_pct?: number;
  height_px?: number;
  align?: 'left' | 'center' | 'right';
  source_info?: string;
}

export interface FlowchartEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
}

export interface TimelineEventItem {
  id: string;
  period: string;
  title: string;
  description?: string;
  date?: string;
  label?: string;
}

export interface GeneralSettings {
  default_language: 'en' | 'hi' | 'es' | 'fr' | 'de';
  default_landing_page: '/' | '/dashboard' | '/templates' | '/settings';
  default_processing_mode: 'auto' | 'manual';
  autosave_enabled: boolean;
  confirm_before_delete: boolean;
}

export interface DocumentDefaultsSettings {
  page_size: 'A4' | 'Letter' | 'Custom';
  orientation?: 'portrait' | 'landscape';
  custom_page_width_mm: number;
  custom_page_height_mm: number;
  page_margins: 'normal' | 'standard' | 'narrow' | 'moderate' | 'wide' | 'custom';
  custom_margins_mm: { top: number; bottom: number; left: number; right: number };
  default_font_family: string;
  body_font_size_pt: number;
  heading_font_family: string;
  heading_color: string;
  default_text_color: string;
  line_spacing: number;
  paragraph_spacing_pt: number;
  heading_spacing_pt: number;
  auto_add_visuals: boolean;
  auto_insert_illustrations: boolean;
  generate_flowcharts: boolean;
  generate_charts_numeric_only: boolean;
  suggest_comparison_tables: boolean;
  allow_timelines: boolean;
  use_uploaded_images_first: boolean;
  visual_density: 'light' | 'balanced' | 'rich';
  preserve_original_wording: boolean;
  allow_grammar_improvements: boolean;
  allow_text_simplification: boolean;
}

export interface AppearanceSettings {
  theme_mode: 'light' | 'dark' | 'system';
  layout_density: 'comfortable' | 'compact';
  sidebar_collapsed_default: boolean;
  interface_scale: 90 | 100 | 110;
  reduced_motion: boolean;
}

export interface NotificationSettings {
  processing_completed: boolean;
  processing_failed: boolean;
  export_completed: boolean;
  export_failed: boolean;
  autosave_failure: boolean;
  ai_limit_reached: boolean;
  security_alerts: boolean;
  email_notifications_enabled: boolean;
}

export interface UserPreferences {
  default_style: DocumentStyleKey;
  default_audience: string;
  audience_profile_json?: AudienceProfile;
  default_density: 'light' | 'balanced' | 'rich';
  default_page_size: 'A4' | 'Letter';
  allowed_visual_types: string[];
  ai_mode: AIMode;
  default_selected_openrouter_model?: string;
  default_selected_ollama_model?: string;
  ui_theme: 'light' | 'dark' | 'system';
  general_settings_json?: GeneralSettings;
  document_defaults_json?: DocumentDefaultsSettings;
  appearance_json?: AppearanceSettings;
  notifications_json?: NotificationSettings;
  onboarding_completed: boolean;
}

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  is_guest: boolean;
  date_joined: string;
  last_login?: string | null;
  last_password_changed_at?: string | null;
  has_avatar?: boolean;
  avatar_url?: string | null;
  email_verified?: boolean;
  email_verification_note?: string;
  preferences: UserPreferences;
  cloud_consent_granted: boolean;
}

export interface DocumentTheme {
  id: string;
  slug: string;
  name: string;
  style_key: DocumentStyleKey;
  tokens_json: Record<string, unknown>;
  is_system_preset: boolean;
}

export interface DocumentSummary {
  id: string;
  title: string;
  original_filename: string;
  source_type: string;
  file_size_bytes: number;
  word_count: number;
  status: 'uploaded' | 'processing' | 'ready' | 'failed' | 'cancelled';
  theme: DocumentTheme | null;
  preferences_json: Record<string, unknown>;
  current_version: number;
  is_sample: boolean;
  last_opened_at?: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export type BlockType =
  | 'heading'
  | 'paragraph'
  | 'bullet_list'
  | 'numbered_list'
  | 'image'
  | 'table'
  | 'chart'
  | 'flowchart'
  | 'diagram'
  | 'timeline'
  | 'callout'
  | 'page_break'
  | 'cover_page'
  | 'table_of_contents'
  | 'list_of_figures'
  | 'footnote';

export interface DocumentBlock {
  id: string;
  type: BlockType;
  text: string;
  level?: number | null;
  items?: string[];
  rows?: string[][];
  has_header?: boolean;
  source_block_id?: string | null;
  origin?: 'original' | 'ai_suggestion' | 'user';
  caption?: string;
  alt_text?: string;
  asset_id?: string | null;
  width_pct?: number;
  visual_id?: string | null;
  visual_spec?: Record<string, unknown>;
  callout_kind?: 'info' | 'warning' | 'summary' | 'quote';
  is_confirmed?: boolean;
  confirmed_at?: string | null;
  render_status?: 'ready' | 'needs_attention' | 'failed';
  updated_at?: string | null;
  meta?: Record<string, unknown>;
}

export interface DocumentContent {
  schema_version: string;
  title: string;
  blocks: DocumentBlock[];
}

export type ImportState = 'clean' | 'notes' | 'partial' | 'failed';

export interface ExtractionNote {
  id: string;
  code: string;
  severity: 'info' | 'warning' | 'error';
  category: 'note' | 'not_extracted' | 'needs_review';
  block_id: string | null;
  page_number: number | null;
  location_label: string | null;
  message: string;
  reviewed: boolean;
  dismissed: boolean;
}

export interface ImportReport {
  source_type: string;
  import_state?: ImportState;
  paragraph_count: number;
  heading_count: number;
  list_count: number;
  table_count: number;
  image_count: number;
  hyperlink_count: number;
  footnote_count: number;
  word_count: number;
  has_unicode_non_ascii: boolean;
  has_devanagari: boolean;
  page_count?: number;
  is_scanned?: boolean;
  ocr_used?: boolean;
  ocr_available?: boolean;
  scanned_page_count?: number;
  ocr_page_count?: number;
  ocr_pages?: number[];
  ocr_languages_used?: string[];
  ocr_available_languages?: string[];
  ocr_status?: 'not_needed' | 'applied' | 'partial' | 'unavailable' | 'failed' | string;
  multi_column_suspected?: boolean;
  banner_dismissed?: boolean;
  extraction_notes?: ExtractionNote[];
  warnings: Array<{ element_type: string; location: string; reason: string; count: number }>;
  enhancement_warnings?: string[];
}

export interface ProcessingStage {
  key: string;
  label: string;
  status: 'pending' | 'working' | 'done' | 'failed';
  detail: string;
}

export interface ProcessingJob {
  id: string;
  document_id: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  current_stage: string;
  stages_json: ProcessingStage[];
  ai_notice: string;
  provider_used: string;
  error_code: string;
  error_message: string;
}

export interface VisualSuggestion {
  id: string;
  document_id: string;
  visual_type: string;
  title: string;
  source_block_ids: string[];
  insertion_position: { anchor_block_id?: string; placement?: 'after' | 'before' };
  recommendation_reason: string;
  visual_content: Record<string, unknown>;
  confidence_score: number;
  review_status: 'pending' | 'accepted' | 'rejected' | 'edited';
  grounding_passed: boolean;
  provider_used: string;
  applied_block_uuid: string | null;
  generated_visual_id: string | null;
  preview_url: string | null;
}

export interface UploadedAsset {
  id: string;
  document_id: string;
  original_filename: string;
  mime_type: string;
  width_px: number;
  height_px: number;
  file_size_bytes: number;
  alt_text: string;
  caption: string;
  recommended_section_block_id: string | null;
  recommendation_reason: string;
  file_url: string;
}

export interface ExportJob {
  id: string;
  document_id: string;
  version_number: number;
  export_format: 'docx' | 'pdf';
  status: 'queued' | 'running' | 'completed' | 'failed';
  output_filename: string;
  file_size_bytes: number | null;
  checklist_warnings_json: Array<{ code: string; block_id: string; message: string }>;
  error_code: string;
  error_message: string;
  download_url: string | null;
  created_at: string;
}

export interface DocumentVersionMeta {
  id: string;
  version_number: number;
  kind: string;
  summary: string;
  content_hash: string;
  block_count?: number;
  document_title?: string;
  diff_summary?: string;
  created_at: string;
}

export interface VersionDiffChange {
  block_id: string;
  block_type: string;
  change_type: 'added' | 'modified' | 'removed';
  label: string;
}

export interface VersionDiffSummary {
  summary_text: string;
  title_changed: boolean;
  counts: {
    added: number;
    modified: number;
    removed: number;
    unchanged: number;
  };
  changes: VersionDiffChange[];
}

export interface DocumentVersionDetailResponse {
  version: DocumentVersionMeta;
  content_json: DocumentContent;
  diff_from_previous: VersionDiffSummary | null;
  diff_vs_current: VersionDiffSummary | null;
}

export interface ActivityLogItem {
  id: string;
  activity_type: string;
  activity_label: string;
  title: string;
  document_id: string | null;
  document_name: string;
  document_deleted: boolean;
  metadata_json: Record<string, unknown>;
  created_at: string;
}

export interface ActivityHistoryResponse {
  count: number;
  total_entries: number;
  next: string | null;
  previous: string | null;
  results: ActivityLogItem[];
  recently_opened: DocumentSummary[];
}

export type SemanticTextRole =
  | 'normal'
  | 'title'
  | 'subtitle'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'caption'
  | 'quote'
  | 'callout';

export type TextAlignment = 'left' | 'center' | 'right' | 'justify';
export type ElementAlignment = 'left' | 'center' | 'right';

export interface RichTextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  superscript?: boolean;
  subscript?: boolean;
  font_family?: string;
  font_size_pt?: number;
  font_weight?: number;
  color?: string;
  highlight?: string;
}

export interface ParagraphFormatMeta {
  align?: TextAlignment;
  line_spacing?: number;
  space_before_pt?: number;
  space_after_pt?: number;
  indent_left_pt?: number;
  indent_right_pt?: number;
  first_line_indent_pt?: number;
  direction?: 'ltr' | 'rtl';
  semantic_role?: SemanticTextRole;
  item_levels?: number[];
}

export interface ElementStyleMeta {
  align?: ElementAlignment;
  height_px?: number | null;
  lock_aspect?: boolean;
  table_header_color?: string;
  table_border_style?: 'grid' | 'horizontal' | 'minimal';
  table_cell_align?: ElementAlignment;
}

export interface DocumentFormattingSettings {
  style: DocumentStyleKey;
  default_font_family: string;
  heading_font_family: string;
  body_font_size_pt: number;
  heading_styles?: {
    title_pt?: number;
    h1_pt?: number;
    h2_pt?: number;
    h3_pt?: number;
    h4_pt?: number;
  };
  default_line_height: number;
  paragraph_spacing_pt: number;
  section_spacing: 'tight' | 'balanced' | 'relaxed';
  image_spacing_pt: number;
  table_spacing_pt: number;
  caption_spacing_pt: number;
  page_size: 'A4' | 'Letter' | 'Custom';
  orientation?: 'portrait' | 'landscape';
  custom_page_width_mm: number;
  custom_page_height_mm: number;
  page_margins: 'normal' | 'standard' | 'narrow' | 'moderate' | 'wide' | 'custom';
  custom_margins_mm: { top: number; bottom: number; left: number; right: number };
  show_header: boolean;
  show_footer: boolean;
  header_text: string;
  footer_text: string;
  page_number_placement: 'left' | 'center' | 'right' | 'none';
  primary_color: string;
  heading_color: string;
  accent_color: string;
  table_header_color: string;
  callout_color: string;
  chart_theme: 'indigo' | 'slate' | 'forest' | 'terracotta';
  page_background_color: string;
}

export type AIReviewDocumentType =
  | 'auto'
  | 'academic'
  | 'professional'
  | 'technical'
  | 'educational'
  | 'creative';

export type AIReviewIssueType =
  | 'grammar'
  | 'clarity'
  | 'content'
  | 'structure'
  | 'consistency'
  | 'missing_content';

export type AIReviewPriority = 'high' | 'medium' | 'low';

export type AISuggestionStatus =
  | 'pending'
  | 'applied'
  | 'ignored'
  | 'stale'
  | 'needs_input'
  | 'reverted';

export interface AISuggestion {
  id: string;
  review_id: string;
  document_id: string;
  block_id: string;
  section_title: string;
  page_number: number | null;
  block_position: number;
  issue_type: AIReviewIssueType;
  priority: AIReviewPriority;
  change_type: 'replace' | 'delete' | 'insert' | 'restructure' | 'add_section' | 'flag_only';
  original_text: string;
  match_start: number | null;
  match_end: number | null;
  suggested_text: string;
  explanation: string;
  why_better: string;
  confidence: 'low' | 'medium' | 'high';
  requires_user_information: boolean;
  evidence_checked: string;
  suggested_outline_json: string[];
  extraction_warning: string;
  has_conflict: boolean;
  status: AISuggestionStatus;
  edited_text: string;
  edited_by_user: boolean;
  applied_in_version: number | null;
  original_block_hash: string;
  chunk_index: number;
  created_at: string;
  updated_at: string;
}

export interface AIReviewStage {
  key: string;
  label: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  detail?: string;
}

export interface AIReview {
  id: string;
  review_id: string;
  document_id: string;
  version_number: number;
  content_hash: string;
  options_json: Record<string, unknown>;
  status: 'queued' | 'running' | 'validating' | 'completed' | 'partial' | 'failed' | 'cancelled';
  progress_message: string;
  current_stage?: string;
  stages_json?: AIReviewStage[];
  sections_total: number;
  sections_analyzed: number;
  chunks_total: number;
  chunks_completed: number;
  sections_skipped_json: Array<{
    block_id: string;
    section_title: string;
    block_type: string;
    reason: string;
  }>;
  failed_chunks_json: Array<{ chunk_index: number; reason: string }>;
  summary_json: {
    total?: number;
    by_type?: Record<AIReviewIssueType, number>;
    by_priority?: Record<AIReviewPriority, number>;
    by_status?: Record<AISuggestionStatus, number>;
    sections_analyzed?: number;
    sections_skipped_count?: number;
    reading_order_uncertain?: boolean;
    good_points?: string[];
    main_problems?: string[];
    top_recommendations?: string[];
    needs_more_info?: string[];
  };
  overall_assessment: string;
  provider_used: string;
  model_id: string;
  request_count: number;
  estimated_requests: number;
  error_code: string;
  error_message: string;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface AIReviewPreflight {
  version_number: number;
  sections_count: number;
  reviewable_blocks: number;
  skipped_count: number;
  estimated_requests: number;
  remaining_daily_requests: number;
  daily_limit: number;
  used_today: number;
  exceeds_remaining: boolean;
  exceeds_quota: boolean;
  cloud_configured: boolean;
  ollama_enabled: boolean;
  active_model: string;
  consent_granted: boolean;
  consent_text: string;
  consent_version: string;
  enhance_my_doc_running: boolean;
  review_running: boolean;
  disabled_reasons: string[];
}
