# DocuPolish — Test & Quality Plan

All tests must run for real against actual Django/SQLite/React/Playwright code before any milestone is marked complete.

## 1. Automated Quality Gates (CI & Pre-commit)

- **Backend:** `ruff check`, `ruff format --check`, `mypy`, `pytest` (Django test DB + Huey eager/test mode).
- **Frontend:** `eslint`, `prettier --check`, `tsc --noEmit`, `vitest run`, `npm run build`.
- **E2E & Accessibility:** `@playwright/test` + `@axe-core/playwright` (WCAG 2.2 AA).

## 2. Sample Test Corpus (`samples/`)

Public, non-private synthetic documents covering:
1. `short_memo.txt` — Plain unformatted 1-page memo with implicit headings and 3 numbers.
2. `q3_operations_report.docx` — Multi-section report with tables, percentages, dates, and process steps (mirrors Stitch example).
3. `long_technical_50p.docx` — ~50-page structured document for performance & responsiveness benchmarks.
4. `table_heavy_budget.docx` — Multiple multi-column numeric tables.
5. `unicode_devanagari.docx` — Mixed English & Devanagari (`हिन्दी / मराठी` Unicode) headings, paragraphs, and table cells to verify PDF font survival.
6. `malformed/` (generated in test fixtures, not committed as dangerous payloads): zip-bomb stub, macro-enabled `.docm` disguised as `.docx`, password-protected `.docx`, oversized > 10 MB file, invalid MIME `.exe` renamed to `.docx`.

## 3. Backend Test Suites (`backend/tests/`)

| Suite | Coverage Targets |
|---|---|
| `test_auth_ownership.py` | Register, login, logout, password reset; User A cannot read, edit, export, or download User B's documents, versions, suggestions, or assets (`403`/`404`). |
| `test_upload_security.py` | Extension + magic-byte mismatch rejection, >10 MB rejection, >20 images rejection, zip bomb & path-traversal ZIP rejection, macro-enabled & encrypted DOCX rejection, XXE entity rejection, EXIF/GPS stripping on images. |
| `test_extraction.py` | DOCX & TXT extraction preserves exact paragraph text and order; detects headings in unformatted TXT; assigns stable UUIDs; preserves Unicode/Devanagari; records unsupported elements in `ImportReport`. |
| `test_ai_providers.py` | `NoAIProvider` generates rule-based suggestions offline; `OpenRouterProvider` rejects paid models, rejects non-allowlisted models, verifies `pricing == "0"`, enforces `data_collection: "deny"`, blocks frontend model override, respects consent gate & daily quota, caches by content hash, handles 429/timeout without infinite retry; `OllamaProvider` checks daemon & installed models only and falls back to `NoAI` when stopped. |
| `test_grounding_and_charts.py` | Grounding verifier rejects AI suggestions citing nonexistent block IDs or containing numbers/dates/entities absent from source blocks; Matplotlib chart generator produces SVG & PNG with exact input numbers and color-blind-safe palette; Mermaid validator blocks unsafe syntax/scripts. |
| `test_editor_versions.py` | Stale `version_number` save returns `409 Conflict`; `DocumentVersion.content_json` updates `DocumentBlock` index atomically; original version remains immutable; version restore creates new version cleanly. |
| `test_exports.py` | `python-docx` produces valid DOCX opening without XML errors, preserves headings/tables/images/captions/alt text/Unicode; LibreOffice PDF export (when `LIBREOFFICE_PATH` present, else explicit unavailable-status test) produces valid non-empty PDF with Devanagari glyphs intact. |

## 4. Frontend Test Suites (`frontend/src/tests/` & `e2e/`)

- **Unit / Component (Vitest + RTL + MSW):**
  - Upload dropzone validation, paste-text toggle, style card selection, sample document flow.
  - Processing 5-stage state rendering (no fake percentages), cancel & retry, reload persistence.
  - Editor visual block selection, resize (`50%`/`75%`/`100%`), move up/down, replace/delete image, chart data edit, suggestion accept/dismiss/bulk accept + single undo, autosave `Saving -> Saved / Offline / Failed` indicator, `409` conflict banner.
  - Mobile responsive tab switching (`Document / Outline / Visuals` at `390px`).
  - Export pre-flight checklist and download button states.
- **E2E + Accessibility (Playwright + `axe-core`):**
  - Full journey: Sign up -> Upload DOCX (with AI off) -> Processing -> Review & accept suggestion -> Reorder & undo -> Reload browser & confirm persisted -> Export DOCX -> Download verified.
  - Keyboard-only navigation & non-drag block reordering (`Move Above` / `Move Below`).
  - `axe-core` scan passes with zero critical/serious WCAG 2.2 AA violations across all desktop & mobile routes.

## 5. Performance Benchmarks

- Measure and report in Milestone 10:
  - 20-page DOCX processed via `NoAIProvider`: target **< 30 seconds**.
  - 50-page document typing latency in Tiptap editor: smooth interactive typing without main-thread stalls (lazy-loaded Mermaid/heavy inspector panels).
