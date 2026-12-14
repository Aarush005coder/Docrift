# DocuPolish — Database Schema

Django owns all models and migrations (`backend/apps/*/migrations/`). Development uses SQLite (`WAL` mode enabled for concurrent Huey worker + web server reads/writes); production uses PostgreSQL. `database/` holds documentation, ER diagrams, and seed utilities only—never a duplicate schema.

## 1. Entity Relationship Diagram

```mermaid
erDiagram
    User ||--|| UserPreference : has
    User ||--o{ ConsentRecord : grants
    User ||--o{ Document : owns
    User ||--o{ UsageRecord : incurs
    Document ||--o{ DocumentVersion : versions
    Document ||--o{ DocumentBlock : indexes
    Document ||--o{ UploadedAsset : stores
    Document ||--o{ VisualSuggestion : suggests
    Document ||--o{ GeneratedVisual : generates
    Document ||--o{ ProcessingJob : runs
    Document ||--o{ ExportJob : exports
    Document }o--|| DocumentTheme : uses
    DocumentVersion ||--o{ DocumentBlock : snapshot_blocks
    VisualSuggestion ||--o{ SuggestionFeedback : receives
    VisualSuggestion ||--o| GeneratedVisual : produces
    AIProviderConfiguration ||--o{ UsageRecord : tracks

    User {
        uuid id PK
        string email UK
        string full_name
        boolean is_active
        datetime created_at
    }
    Document {
        uuid id PK
        uuid owner_id FK
        string title
        string source_type
        string status
        uuid theme_id FK
        int current_version
        boolean is_sample
        datetime deleted_at
    }
    DocumentVersion {
        uuid id PK
        uuid document_id FK
        int version_number
        string kind
        json content_json
        json import_report
        string content_hash
        uuid created_by_id FK
        datetime created_at
    }
    VisualSuggestion {
        uuid id PK
        uuid document_id FK
        string visual_type
        json source_block_ids
        json insertion_position
        text recommendation_reason
        json visual_content
        float confidence_score
        string review_status
        boolean grounding_passed
        json grounding_issues
    }
```

## 2. Model Specifications

### 2.1 `accounts` App
- **`User`** (Custom `AbstractBaseUser` + `PermissionsMixin`, UUID PK, created in `0001_initial`):
  - `id` (UUIDField, PK), `email` (EmailField, unique, indexed), `full_name` (CharField 150), `is_active`, `is_staff`, `date_joined`, `updated_at`.
  - `[V1]` `is_guest` (BooleanField), `guest_expires_at` (DateTimeField, nullable).
- **`UserPreference`**:
  - `user` (OneToOneField -> User, cascade), `default_style` (enum: `professional|academic|minimal|creative`), `default_audience` (CharField 80), `default_density` (enum: `light|balanced|rich`), `default_page_size` (enum: `A4|Letter`), `allowed_visual_types` (JSONField list), `ai_mode` (enum: `none|local_only|cloud_with_consent`), `ui_theme` (`light|dark` for `[V1]`), `updated_at`.
- **`ConsentRecord`**:
  - `id` (UUIDField PK), `user` (FK -> User), `consent_type` (`cloud_ai_processing`), `granted` (BooleanField), `consent_text_version` (CharField 32), `policy_summary` (TextField), `granted_at` (DateTimeField), `revoked_at` (DateTimeField, nullable), `ip_address` (GenericIPAddressField, nullable).
  - *Constraint:* Index on `(user, consent_type, granted_at)`.

### 2.2 `documents` App
- **`DocumentTheme`**:
  - `id` (UUIDField PK), `slug` (SlugField, unique for presets), `name` (CharField 80), `is_system_preset` (BooleanField), `owner` (FK -> User, nullable for presets), `style_key` (`professional|academic|minimal|creative`), `tokens_json` (JSONField: font_family, heading_font, accent_color, margins_mm, table_style, callout_style), `created_at`.
- **`Template`** (`[V1]`):
  - `id` (UUIDField PK), `owner` (FK -> User, nullable), `name`, `theme` (FK -> DocumentTheme), `brand_kit_json` (logo asset ref, palette, header/footer config).
- **`Document`**:
  - `id` (UUIDField PK), `owner` (FK -> User, cascade), `title` (CharField 255), `original_filename` (CharField 255), `source_type` (`docx|txt|paste|sample|pdf_v1`), `original_storage_key` (CharField 512, never exposed in API), `original_sha256` (CharField 64), `file_size_bytes` (PositiveBigIntegerField), `word_count` (PositiveIntegerField), `status` (`uploaded|processing|ready|failed|cancelled`), `theme` (FK -> DocumentTheme), `preferences_json` (JSONField: style, audience, density, page_size, allowed_visual_types, ai_mode, accent_color), `current_version` (PositiveIntegerField, default 1), `is_sample` (BooleanField, default False), `deleted_at` (DateTimeField, nullable — soft delete), `created_at`, `updated_at`.
  - *Indexes:* `(owner, deleted_at, updated_at)`, `(owner, status)`.
- **`DocumentVersion`** (Canonical Single Source of Truth):
  - `id` (UUIDField PK), `document` (FK -> Document, cascade), `version_number` (PositiveIntegerField), `kind` (`original|auto_enhanced|manual_edit|restore`), `summary` (CharField 255), `content_json` (JSONField — ordered list of typed blocks with stable block UUIDs), `import_report_json` (JSONField — unsupported elements, warnings, unicode/font notes), `content_hash` (CharField 64), `created_by` (FK -> User, SET_NULL null), `created_at`.
  - *Unique Constraint:* `(document, version_number)`.
- **`DocumentBlock`** (Derived Index from latest `DocumentVersion.content_json`):
  - `id` (UUIDField PK — matches block UUID inside `content_json`), `document` (FK -> Document, cascade), `version` (FK -> DocumentVersion, cascade), `position` (PositiveIntegerField), `block_type` (`heading|paragraph|bullet_list|numbered_list|image|table|chart|flowchart|diagram|timeline|callout|page_break`), `heading_level` (PositiveSmallIntegerField, nullable), `text_content` (TextField, indexed/searchable), `source_block_id` (UUIDField, nullable — links to original immutable block), `metadata_json` (JSONField).
  - *Unique Constraint:* `(version, position)`.

### 2.3 `visuals` & `ai` Apps
- **`UploadedAsset`**:
  - `id` (UUIDField PK), `document` (FK -> Document, cascade), `owner` (FK -> User, cascade), `original_filename` (CharField 255), `mime_type` (CharField 64), `storage_key` (CharField 512), `width_px` (PositiveIntegerField), `height_px` (PositiveIntegerField), `file_size_bytes` (PositiveIntegerField), `alt_text` (CharField 500), `caption` (CharField 500), `exif_stripped` (BooleanField, default True), `recommended_section_block_id` (UUIDField, nullable), `recommendation_reason` (TextField, blank), `created_at`.
- **`VisualSuggestion`**:
  - `id` (UUIDField PK), `document` (FK -> Document, cascade), `analysis_job` (FK -> ProcessingJob, SET_NULL null), `visual_type` (`chart|flowchart|diagram|timeline|table|callout|image_placement|visual_summary`), `source_block_ids` (JSONField — list of UUID strings), `insertion_position` (JSONField — `{"anchor_block_id": "...", "placement": "after|before"}`), `recommendation_reason` (TextField), `visual_content` (JSONField — validated spec), `confidence_score` (FloatField 0.0–1.0), `review_status` (`pending|accepted|rejected|edited`), `grounding_passed` (BooleanField, default False), `grounding_issues` (JSONField, default list), `provider_used` (CharField 64), `content_hash` (CharField 64), `created_at`, `updated_at`.
- **`SuggestionFeedback`**:
  - `id` (UUIDField PK), `suggestion` (FK -> VisualSuggestion, cascade), `user` (FK -> User, cascade), `action` (`accepted|rejected|edited|regenerated`), `reason_code` (CharField 64, blank), `comment` (TextField, blank), `created_at`.
- **`GeneratedVisual`**:
  - `id` (UUIDField PK), `document` (FK -> Document, cascade), `suggestion` (OneToOneField -> VisualSuggestion, nullable), `visual_type` (CharField 32), `spec_json` (JSONField), `svg_storage_key` (CharField 512, blank), `png_storage_key` (CharField 512, blank), `spec_hash` (CharField 64), `created_at`, `updated_at`.
- **`AIProviderConfiguration`**:
  - `id` (UUIDField PK), `provider_name` (`no_ai|ollama|openrouter`, unique), `is_enabled` (BooleanField), `active_model_id` (CharField 128, blank), `allowlisted_models` (JSONField), `daily_global_limit` (PositiveIntegerField, default 50), `daily_per_user_limit` (PositiveIntegerField, default 15), `last_pricing_verified_at` (DateTimeField, nullable), `pricing_verified_free` (BooleanField, default False), `updated_at`.
- **`UsageRecord`**:
  - `id` (UUIDField PK), `user` (FK -> User, cascade), `provider_config` (FK -> AIProviderConfiguration, SET_NULL null), `document` (FK -> Document, SET_NULL null), `model_id` (CharField 128), `content_hash` (CharField 64), `cache_hit` (BooleanField, default False), `status` (`success|rate_limited|rejected_paid|error|fallback_no_ai`), `request_count` (PositiveIntegerField, default 1), `usage_date` (DateField, indexed), `created_at`.
  - *Index:* `(user, usage_date)`, `(usage_date, provider_config)`.

### 2.4 `processing` & `exports` Apps
- **`ProcessingJob`**:
  - `id` (UUIDField PK), `document` (FK -> Document, cascade), `owner` (FK -> User, cascade), `huey_task_id` (CharField 128, blank), `status` (`queued|running|completed|failed|cancelled`), `current_stage` (`reading|understanding|identifying|generating|preparing`), `stages_json` (JSONField — 5 stage statuses & factual summaries), `cancel_requested` (BooleanField, default False), `error_code` (CharField 64, blank), `error_message` (TextField, blank), `idempotency_key` (CharField 64, indexed), `started_at`, `finished_at`, `created_at`.
- **`ExportJob`**:
  - `id` (UUIDField PK), `document` (FK -> Document, cascade), `owner` (FK -> User, cascade), `version_number` (PositiveIntegerField), `export_format` (`docx|pdf`), `status` (`queued|running|completed|failed`), `output_storage_key` (CharField 512, blank), `file_size_bytes` (PositiveBigIntegerField, nullable), `checklist_warnings_json` (JSONField), `error_code` (CharField 64, blank), `error_message` (TextField, blank), `created_at`, `finished_at`.

### 2.5 `[LATER]` Reserved Design Note
- `ShareLink` (read-only tokenized links with expiry) is **not implemented** in MVP/V1, and all queries strictly filter by `owner=request.user` so future sharing can be introduced via an explicit permission service without refactoring ownership models.
