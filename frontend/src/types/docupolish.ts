export type DocumentStyleKey = 'professional' | 'academic' | 'minimal' | 'creative';
export type AIMode = 'none' | 'local_only' | 'cloud_with_consent';
export type AutosaveState = 'saved' | 'saving' | 'offline' | 'failed' | 'conflict';

export interface UserPreferences {
  default_style: DocumentStyleKey;
  default_audience: string;
  default_density: 'light' | 'balanced' | 'rich';
  default_page_size: 'A4' | 'Letter';
  allowed_visual_types: string[];
  ai_mode: AIMode;
  ui_theme: 'light' | 'dark';
  onboarding_completed: boolean;
}

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  is_guest: boolean;
  date_joined: string;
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
  meta?: Record<string, unknown>;
}

export interface DocumentContent {
  schema_version: string;
  title: string;
  blocks: DocumentBlock[];
}

export interface ImportReport {
  source_type: string;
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
  warnings: Array<{ element_type: string; location: string; reason: string; count: number }>;
}

export interface ProcessingStage {
  key: string;
  label: string;
  status: 'pending' | 'working' | 'done';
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
  created_at: string;
}
