# DocuPolish — Security & Privacy Architecture

Security and privacy are **Priority #1** and override convenience or feature additions.

## 1. Authentication & Authorization

- **Custom User Model:** UUID primary keys, Argon2/PBKDF2 strong password hashing (Django default PBKDF2-SHA256 or Argon2 if enabled), minimum 10-character password policy with Django common-password & similarity validators.
- **Session Cookies & CSRF:** `HttpOnly`, `SameSite=Lax`, `Secure` (in production HTTPS), Django CSRF middleware enforced on all mutating API endpoints (`X-CSRFToken`).
- **Strict Ownership Enforcement:** Every query (`Document`, `DocumentVersion`, `UploadedAsset`, `VisualSuggestion`, `ProcessingJob`, `ExportJob`, `UsageRecord`) filters by `owner=request.user` via a centralized DRF permission class (`IsObjectOwner`). Cross-user IDs return `404` or `403` without leaking existence or filenames.
- **Rate Limiting:** DRF scoped/anon/user throttles on login (`5/min`), registration (`5/hour`), password reset (`3/hour`), upload (`20/hour`), analysis (`15/hour`), and export (`20/hour`).

## 2. File Upload, Parsing & Storage Security

- **Multi-Layer Upload Validation (`services/validation/upload_validator.py`):**
  1. Extension allowlist (`.docx`, `.txt` for documents; `.png`, `.jpg`, `.jpeg`, `.webp` for images).
  2. Content-based magic-byte detection via `filetype` (never trust `Content-Type` header or filename alone).
  3. Size & count caps: `10 MB` max document, ~50-page soft check, `20` images max per document (`5 MB` per image).
  4. **Archive / Zip-Bomb Defense (for `.docx`):** Inspect ZIP entry count, uncompressed total size (`<= 50 MB`), compression ratio (`<= 100:1`), reject encrypted/password-protected OOXML, reject macro-enabled (`vbaProject.bin`, `.docm`), and reject path-traversal entry names (`..`, leading `/`).
  5. **XXE Defense:** Parse all XML inside `.docx` (`document.xml`, `rels`, `styles.xml`, footnotes) and any `.svg` exclusively using `defusedxml` (`forbid_dtd=True`, `forbid_entities=True`, `forbid_external=True`).
- **Image Sanitization (`services/image_processing/`):** Decode via Pillow, reject decompression bombs (`Image.MAX_IMAGE_PIXELS`), re-encode to strip **all EXIF/GPS/camera metadata**, and store under UUID storage keys.
- **Private Storage:** Uploaded originals, processed assets, and exports reside in `storage/{originals,processed,assets,exports}/` outside the web root, served only through authorized Django streaming views with `Content-Disposition`, `X-Content-Type-Options: nosniff`, and safe sanitized filenames. Never expose internal filesystem paths in API responses.

## 3. Output & Rendering Sanitization

- **HTML Sanitization:** Any rich text or imported HTML fragment is sanitized server-side with `nh3` (strict tag/attribute allowlist, stripping `<script>`, `on*` handlers, `javascript:` URLs).
- **SVG Sanitization:** Procedural or diagram SVGs strip `<script>`, `<foreignObject>`, external `<image href="http...">`, and event attributes.
- **Mermaid Strict Mode:** Client and server Mermaid rendering enforce `securityLevel: 'strict'`; model-generated text is never `eval()`'d or executed as code.
- **CSP & CORS:** Strict `CORS_ALLOWED_ORIGINS` (explicit frontend origin only, `CORS_ALLOW_CREDENTIALS = True`); production `Content-Security-Policy` (`default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`).

## 4. Zero-Cost & AI Privacy Controls

- **Cloud AI Off by Default:** `OPENROUTER_ENABLED=false` and user `ai_mode="none"` (or `"local_only"`) by default.
- **Explicit Informed Consent:** Before sending any document text to OpenRouter, the user must affirmatively accept a `ConsentRecord` whose text explicitly discloses that third-party free model providers may log or train on inputs.
- **Strict Data Policy:** `OpenRouterProvider` always passes `provider: {"data_collection": "deny", "allow_fallbacks": false}`. If OpenRouter rejects the request due to no compliant free route, DocuPolish **refuses to loosen the policy** and falls back to `NoAIProvider`.
- **Zero-Paid-API Guardrails:**
  - Model IDs must end in `:free`, belong to the central server-side `APPROVED_FREE_MODELS` allowlist, and pass live `/api/v1/models` metadata check confirming `pricing.prompt == "0"` and `pricing.completion == "0"`.
  - Frontend clients cannot pass arbitrary model IDs.
  - Hard-blocked: paid fallback arrays, auto top-up, credit purchases, paid `@tiptap-pro/*` packages.
- **Prompt-Injection Defense:** System prompts explicitly instruct the model that document content is untrusted data, wrapped in clear delimiters (`<DOCUMENT_DATA>...</DOCUMENT_DATA>`), with **zero tools** exposed to the model, followed by strict Pydantic schema validation and deterministic factual grounding verification.
- **Secret & Content Hygiene:** API keys exist only in `.env` / environment variables; never bundled in Vite/React, never returned in API JSON, and document text/secrets are never written to application logs (logs emit structured metadata + `request_id` only).

## 5. Retention, Cleanup & Account Deletion

- Temporary conversion files in `storage/temp/` are cleaned immediately in `finally` blocks plus a scheduled Huey cleanup sweep for orphaned temp files > 1 hour old.
- Deleting a document (`[MVP]` soft delete -> permanent purge after 30 days in `[V1]`) or deleting an account (`DELETE /api/account/`) purges all owned DB rows and associated files in `storage/`.
