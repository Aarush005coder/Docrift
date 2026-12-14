# DocuPolish — API Design

All endpoints live under `/api/`, return JSON (except binary file downloads), require authenticated session cookies (with CSRF) unless marked Public, enforce `owner == request.user` on every object, and are documented via `drf-spectacular` (`/api/schema/`).

## 1. Conventions

### 1.1 Standard Error Envelope
Every non-2xx error returns:
```json
{
  "code": "version_conflict",
  "message": "Your document was updated elsewhere. Reload the latest version before saving.",
  "details": {
    "expected_version": 4,
    "current_version": 5
  },
  "request_id": "req_01JFX..."
}
```
No stack traces, internal filesystem paths, or secret values are ever returned.

### 1.2 Pagination & Optimistic Concurrency
- All list endpoints use standard DRF page-number pagination (`?page=1&page_size=20`, max `page_size=100`).
- `PUT /api/documents/{id}/content/` and `PATCH/DELETE /api/documents/{id}/blocks/{block_id}/` require `version_number` (or `If-Match`). A stale version returns **`409 Conflict`** (`code: "version_conflict"`).

## 2. Endpoint Inventory

### 2.1 Health & Schema
- `GET /api/health/` *(Public)* -> `{ "status": "ok", "database": "ok", "libreoffice_available": false, "ollama_available": true, "openrouter_enabled": false }`
- `GET /api/schema/` *(Admin/Dev)* -> OpenAPI 3.1 YAML/JSON for `openapi-typescript`.

### 2.2 Auth (`/api/auth/`)
| Method & Path | Auth | Request | Response |
|---|---|---|---|
| `POST /api/auth/register/` | Public (rate-limited) | `{email, password, full_name}` | `201 {user}` + session cookie |
| `POST /api/auth/login/` | Public (rate-limited) | `{email, password}` | `200 {user}` + session + CSRF cookie |
| `POST /api/auth/logout/` | Auth | `{}` | `204` |
| `POST /api/auth/password-reset/` | Public (rate-limited) | `{email}` | `202 {message}` (console email in dev) |
| `GET /api/auth/me/` | Auth | — | `200 {id, email, full_name, preferences, consent}` |

### 2.3 Documents (`/api/documents/`)
| Method & Path | Request / Params | Response |
|---|---|---|
| `POST /api/documents/` | `{title?, source_type, text_content?, preferences?}` or `{use_sample: true}` | `201 {document}` |
| `GET /api/documents/` | `?q=&sort=-updated_at&status=&page=` | `200 {count, next, previous, results: [DocumentSummary]}` |
| `GET /api/documents/{id}/` | — | `200 {document, latest_version_meta, import_report, capabilities}` |
| `PATCH /api/documents/{id}/` | `{title?, theme_id?, preferences?}` | `200 {document}` |
| `DELETE /api/documents/{id}/` | Soft delete (`deleted_at=now`) | `204` |
| `POST /api/documents/{id}/duplicate/` | `{title?}` | `201 {document}` |
| `POST /api/documents/{id}/restore/` | Restores soft-deleted doc (`[V1]` trash UI, backend hook ready) | `200 {document}` |

### 2.4 Upload & Processing
| Method & Path | Request | Response |
|---|---|---|
| `POST /api/documents/{id}/upload/` | `multipart/form-data` (`file`: `.docx` or `.txt`, <= 10 MB) | `200 {document, word_count, import_report}` |
| `POST /api/documents/{id}/analyze/` | `{ai_mode?, force_refresh?}` | `202 {job_id, status, current_stage, stages}` |
| `POST /api/documents/{id}/cancel/` | `{}` | `200 {job_id, status: "cancelled"}` |
| `GET /api/documents/{id}/status/` | — | `200 {job_id, status, current_stage, stages[], ai_notice?}` |

### 2.5 Suggestions (`/api/documents/{id}/suggestions/`, `/api/suggestions/{id}/`)
| Method & Path | Request | Response |
|---|---|---|
| `GET /api/documents/{id}/suggestions/` | `?review_status=&visual_type=` | `200 {count, results: [VisualSuggestion]}` |
| `POST /api/suggestions/{id}/accept/` | `{insertion_position?, edited_visual_content?}` | `200 {suggestion, created_block, version_number}` |
| `POST /api/suggestions/{id}/reject/` | `{reason_code?}` | `200 {suggestion}` |
| `POST /api/suggestions/{id}/regenerate/` | `{instructions?}` | `200 {suggestion}` |
| `POST /api/suggestions/{id}/feedback/` | `{action, reason_code?, comment?}` | `201 {feedback}` |
| `POST /api/documents/{id}/suggestions/bulk/` | `{action: "accept"|"reject", suggestion_ids: [uuid]}` | `200 {updated_count, version_number, created_block_ids}` |

### 2.6 Editor & Versions
| Method & Path | Request | Response |
|---|---|---|
| `GET /api/documents/{id}/content/` | `?include_original=true` | `200 {version_number, content_json, original_content_json?, theme, import_report}` |
| `PUT /api/documents/{id}/content/` | `{version_number, content_json, summary?}` | `200 {version_number, content_hash, saved_at}` or `409` |
| `POST /api/documents/{id}/blocks/` | `{version_number, block, position}` | `201 {block, version_number}` or `409` |
| `PATCH /api/documents/{id}/blocks/{block_id}/` | `{version_number, patch}` | `200 {block, version_number}` or `409` |
| `DELETE /api/documents/{id}/blocks/{block_id}/` | `?version_number=` | `200 {version_number}` or `409` |
| `GET /api/documents/{id}/versions/` | `?page=` | `200 {count, results: [VersionMeta]}` |
| `POST /api/documents/{id}/versions/{version_id}/restore/` | `{}` | `200 {version_number, content_json}` |

### 2.7 Assets (Images)
| Method & Path | Request | Response |
|---|---|---|
| `POST /api/documents/{id}/assets/` | `multipart/form-data` (`files[]` PNG/JPG/WebP, max 20 per doc) | `201 {assets: [UploadedAsset]}` |
| `GET /api/documents/{id}/assets/` | — | `200 {count, results: [UploadedAsset]}` |
| `GET /api/assets/{id}/file/` | Authorized binary stream (private storage, never direct static URL) | `200 image/*` |
| `DELETE /api/assets/{id}/` | — | `204` |

### 2.8 Exports
| Method & Path | Request | Response |
|---|---|---|
| `POST /api/documents/{id}/export/` | `{format: "docx"|"pdf"}` | `202 {export_id, status, checklist_warnings}` (or `400` if PDF requested & LibreOffice unavailable) |
| `GET /api/exports/{id}/status/` | — | `200 {export_id, format, status, file_size_bytes, checklist_warnings, error_message}` |
| `GET /api/exports/{id}/download/` | — | `200 application/vnd.openxmlformats...` or `application/pdf` with `Content-Disposition: attachment` |
| `GET /api/documents/{id}/exports/` | — | `200 {count, results: [ExportJob]}` (export history) |

### 2.9 Settings & Account
| Method & Path | Request | Response |
|---|---|---|
| `GET /api/settings/ai/` | — | `200 {ai_mode, consent_granted, consent_text, ollama_status, openrouter_status, allowed_models_display}` |
| `PATCH /api/settings/ai/` | `{ai_mode, cloud_consent_granted?}` (model IDs cannot be supplied by frontend) | `200 {ai_mode, consent_granted}` |
| `GET, PATCH /api/settings/preferences/` | `{default_style, default_audience, default_density, default_page_size, allowed_visual_types}` | `200 {preferences}` |
| `GET /api/settings/usage/` | — | `200 {date, user_requests_used, user_daily_limit, cache_hits, provider_available}` |
| `POST /api/account/export-data/` | `[V1]` | `202` ZIP archive of user JSON/documents |
| `DELETE /api/account/` | `{password_confirmation}` (`[V1]` UI, service wired early) | `204` |
