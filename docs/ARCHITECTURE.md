# DocuPolish — System Architecture

## 1. High-Level Architecture

DocuPolish uses a strict separation of concerns between a **React + TypeScript SPA** (`frontend/`) and a **Django + DRF API & Huey Worker** (`backend/`).

```
+-------------------------------------------------------------------+
|  Browser (React 19 / TypeScript / Vite / Tailwind / Tiptap)       |
|  - Stitch Design System tokens & components                       |
|  - TanStack Query (server state) + Zustand (UI/editor state)      |
|  - Open-source Tiptap editor + custom visual node views           |
+---------------------------------+---------------------------------+
                                  | HTTPS / JSON + Cookie Auth + CSRF
                                  v
+-------------------------------------------------------------------+
|  Django 6.x + Django REST Framework (backend/)                    |
|  - Apps: accounts, documents, processing, ai, visuals,            |
|          editor, exports                                          |
|  - drf-spectacular OpenAPI schema -> generated TS types           |
|  - Services layer (extraction, analysis, grounding, charts,       |
|    diagrams, images, docx, pdf, validation)                       |
+----------------+----------------------------------+---------------+
                 |                                  |
                 v                                  v
+--------------------------------+   +------------------------------+
|  SQLite (dev) / PostgreSQL     |   |  Huey Worker (SQLite queue)  |
|  - Authoritative Django models |   |  - Idempotent analysis jobs  |
|  - DocumentVersion JSON (SSOT) |   |  - Chart/diagram rendering   |
|  - Derived DocumentBlock index |   |  - DOCX / LibreOffice PDF    |
+--------------------------------+   +--------------+---------------+
                                                    |
                 +----------------------------------+---------------+
                 |                                  |               |
                 v                                  v               v
      +------------------+              +------------------+  +------------+
      |  NoAIProvider    |              |  OllamaProvider  |  | OpenRouter |
      |  (Rule-based,    |              |  (Local daemon,  |  | (:free     |
      |   always ready)  |              |   installed only)|  |  allowlist)|
      +------------------+              +------------------+  +------------+
```

## 2. Environment Inspection & Verified Runtime Baseline (2026-12-14)

Inspected directly on the target Windows host:
- **OS:** Windows (PowerShell 5.1)
- **Python:** `3.13.7` (`uv 0.12.10` available for isolated virtualenvs and deterministic lockfiles)
- **Node.js / npm:** `v24.11.1` / `11.6.2` (`pnpm` is not installed; use `npm` cleanly for frontend & Mermaid CLI)
- **Git:** `2.50.1.windows.1` (repository not yet initialized)
- **Ollama:** `0.40.21` running on `http://localhost:11434` with local models `llama3.1:8b` (4.9 GB, 131k ctx, tools), `translategemma:4b` (3.3 GB, vision), `gemma3:1b` (815 MB, 32k ctx).
- **LibreOffice:** **Not currently installed** on the host. `LIBREOFFICE_PATH` will default to empty/auto-detect; PDF export endpoints and UI will report PDF engine unavailable until LibreOffice is installed.
- **Unicode / Devanagari Fonts:** `Nirmala.ttc` (Nirmala UI) verified in `C:\Windows\Fonts`, providing Devanagari glyph coverage for DOCX and LibreOffice PDF export.

## 3. Technology Stack & Licensing

> **Pinning Policy:** During Milestone 1 (`Foundation`), exact compatible versions will be installed into an isolated `backend/.venv` and `frontend/package-lock.json`, verified by running tests, and updated in the pinned table below. All dependencies are free and open-source (FOSS).

### 3.1 Backend (`backend/requirements.txt`)

| Package | Role | License | Host / Planned Status |
|---|---|---|---|
| `Django` (`>=6.1,<6.2`) | Core web framework, ORM, auth, migrations | BSD-3-Clause | `6.1` observed on host |
| `djangorestframework` (`>=3.18,<4.0`) | REST API serialization & permissions | BSD-3-Clause | `3.18.0` observed |
| `drf-spectacular` (`>=0.30,<0.31`) | OpenAPI 3.1 schema generation | BSD-3-Clause | `0.30.0` observed |
| `django-cors-headers` (`>=4.9,<5.0`) | Strict origin CORS headers | MIT | `4.9.0` observed |
| `pydantic` (`>=2.13,<3.0`) | AI output & visual spec validation | MIT | `2.13.4` observed |
| `huey` (`>=2.5,<3.0`) | Lightweight SQLite-backed background jobs (Windows-safe) | MIT | Install in Milestone 1 |
| `python-docx` (`>=1.2,<2.0`) | DOCX extraction and generation | MIT | `1.2.0` observed |
| `Pillow` (`>=12.0,<13.0`) | Image validation, EXIF/GPS stripping, resizing | HPND / MIT-CMU | `12.3.0` observed |
| `matplotlib` (`>=3.10,<4.0`) | Server-side chart rendering (PNG/SVG) | PSF-based | `3.10.1` observed |
| `defusedxml` (`>=0.7,<1.0`) | XXE-safe XML/SVG/DOCX inspection | PSF-2.0 | `0.7.1` observed |
| `nh3` (`>=0.2,<1.0`) | Rust-backed fast HTML sanitization | MIT | Install in Milestone 1 |
| `filetype` (`>=1.2,<2.0`) | Content-based magic-byte MIME detection (Windows native, no libmagic DLL issues) | MIT | `1.2.0` observed |
| `httpx` (`>=0.28,<1.0`) | Bounded timeout HTTP client for OpenRouter/Ollama | BSD-3-Clause | `0.28.1` observed |
| `psycopg[binary]` (`>=3.3,<4.0`) | Production PostgreSQL driver | LGPL-3.0 | `3.3.4` observed |
| `pytest`, `pytest-django`, `ruff`, `mypy`, `django-stubs` | Backend testing, linting, type checking | MIT / Apache-2.0 | Install in Milestone 1 |
| `[V1]` `pypdf` (`6.16.0`), `pdfplumber` (`0.11.10`), `pytesseract` (`0.3.13`), `textstat` | PDF input, OCR, readability metrics | BSD / MIT / Apache-2.0 | Deferred to V1 |

*Note on `filetype` vs `python-magic`:* `filetype` is pure-Python magic-byte inspection with zero native DLL dependencies on Windows, paired with strict ZIP/OOXML structure validation for `.docx`.

### 3.2 Frontend (`frontend/package.json`)

| Package | Role | License | Notes |
|---|---|---|---|
| `react`, `react-dom` | UI runtime | MIT | Strict TypeScript |
| `vite`, `@vitejs/plugin-react` | Bundler & dev server | MIT | Lazy-loaded editor/diagram chunks |
| `tailwindcss`, `postcss`, `autoprefixer` | Styling matching Stitch tokens | MIT | Tokenized from `docupolish_design_system.md` |
| `@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-table*`, `@tiptap/extension-image` | Rich document editor | MIT | **Zero `@tiptap-pro/*` packages** |
| `lucide-react` | Crisp UI icons (alongside Stitch Material Symbols where matched) | ISC | Tree-shaken |
| `react-router-dom` | Client routing | MIT | Route-level code splitting |
| `zustand` | Editor selection, undo/redo UI state, autosave state | MIT | Lightweight store |
| `@tanstack/react-query` | Server state, polling job status, optimistic caching | MIT | Deduplication & retries |
| `react-hook-form`, `zod`, `@hookform/resolvers` | Form handling & validation | MIT | |
| `@radix-ui/react-dialog`, `react-tabs`, `react-select`, `react-tooltip`, `react-dropdown-menu` | Accessible headless primitives | MIT | Styled to Stitch tokens |
| `@dnd-kit/core`, `@dnd-kit/sortable` | Accessible drag-and-drop + keyboard block reordering | MIT | Paired with Move Up/Down buttons |
| `mermaid` (plus `@mermaid-js/mermaid-cli` for backend PNG export) | Flowchart/diagram preview (`securityLevel: 'strict'`) | MIT | Lazy-loaded chunk |
| `openapi-typescript` | Generate TS API types from `drf-spectacular` schema | MIT | Dev dependency |
| `vitest`, `@testing-library/react`, `msw`, `@playwright/test`, `@axe-core/playwright`, `eslint`, `prettier` | Unit, integration, E2E, a11y, lint | MIT / MPL-2.0 | |

## 4. Key Architectural Decisions

### 4.1 Single Source of Truth for Document Content
- **`DocumentVersion.content_json`** is the **canonical, authoritative state** of a document at version `N`.
- **`DocumentBlock`** database rows are a **derived relational index** rebuilt/updated from `content_json` on save so queries (like finding blocks by UUID, mapping suggestions to source blocks, and building outlines) remain fast without dual-write drift.
- **Original extracted blocks** are stored separately in an immutable initial `DocumentVersion` (`version_number=1`, `kind="original"`) and never overwritten by AI or user edits, enabling reliable before/after comparison and source-text jump links.

### 4.2 Approximate On-Screen Pagination vs. Authoritative PDF
Because `@tiptap-pro/extension-pages` is commercial/paid and disallowed, the editor renders a paper-sheet preview (`max-w-[660px]` / A4 or Letter aspect width, `0 4px 24px rgba(27,27,36,0.06)` paper shadow) with explicit `page_break` blocks and CSS page-height markers. The UI clearly labels on-screen page breaks as **approximate** and designates the **LibreOffice PDF export** as the authoritative paginated output.

### 4.3 Unified Visual Rendering Pipeline (Preview == Export)
- **Charts:** Stored as a declarative JSON specification (`chart_type`, `title`, `labels`, `series`, `units`, `palette`, `source_block_ids`). Matplotlib renders the chart server-side to SVG (for crisp editor preview) and high-DPI PNG (`300 DPI`, for DOCX/PDF export) from the exact same spec and color-blind-safe Okabe-Ito-inspired palette.
- **Diagrams:** Stored as validated Mermaid DSL (`flowchart`, `sequenceDiagram` / `timeline` / `graph`) or structured node/edge JSON compiled to Mermaid DSL. Rendered in-browser via Mermaid (`securityLevel: 'strict'`) for interactive editing and server-side via `mmdc` (or headless Chromium fallback) to high-DPI PNG for DOCX/PDF.

### 4.4 Background Job Architecture (Huey + SQLite)
- Django's built-in Tasks API does not include a production worker. **Huey** with `SqliteHuey` runs smoothly on Windows with zero Redis dependency (`python manage.py run_huey`).
- All analysis and export tasks are **idempotent**, track 5 real backend stages in `ProcessingJob`, support cooperative cancellation checks between stages, and clean up temporary artifacts in `storage/temp/`.

### 4.5 Zero-Cost AI Provider Abstraction
- `providers/base.py` defines `AIProvider` (`analyze_chunks(...) -> AnalysisResult`).
- Implementations: `NoAIProvider`, `OllamaProvider`, `OpenRouterProvider`.
- Every AI output passes strict Pydantic schema validation AND a deterministic **grounding verifier** (`services/validation/grounding.py`) before persisting as a `VisualSuggestion`.
