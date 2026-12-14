# DocuPolish — Project Plan

## 1. Product Vision & Scope

DocuPolish is a production-oriented SaaS platform that transforms ordinary, unformatted, or text-heavy documents (`DOCX`, `TXT`, and pasted text in MVP; `PDF` + OCR in `[V1]`) into structured, visually rich publications. Users upload a document, optionally attach their own images, select a visual style (`Professional`, `Academic`, `Minimal`, `Creative`), review grounded AI or rule-based visual suggestions (charts, tables, flowcharts, diagrams, timelines, callouts, and image placements), customize every block in an interactive editor, and export editable `DOCX` and print-ready `PDF` files.

### Core Workflow

`Upload -> Analyze -> Enhance -> Review -> Customize -> Export`

### Conflict Resolution Priority Order

All architectural, UX, and implementation trade-offs are resolved strictly in this order:
1. **Security and privacy** (zero unauthorized data access, prompt-injection defense, consent before external AI, safe file handling).
2. **Zero-paid-API operation** (no paid external APIs, no `@tiptap-pro/*` packages, strict `:free` allowlist + zero-price metadata check).
3. **Content preservation and factual accuracy** (original blocks immutable, deterministic grounding verification on all AI suggestions, no fabricated numbers/dates/entities, nothing applied without user approval).
4. **A working end-to-end MVP** (complete Upload -> Analyze -> Edit -> Export loop before V1/LATER features).
5. **Fidelity to the Stitch design** (exact Stitch tokens, typography, surface hierarchy, and component grammar; calm editorial voice).
6. **Additional features** (`[V1]` and `[LATER]` tiers).

## 2. Target Users & Core Journeys

| User Persona | Typical Document | Primary Needs |
|---|---|---|
| Student | Report, assignment, project synopsis | Academic style, TOC (`[V1]`), figures, page limits |
| Teacher / trainer | Notes, handouts | Diagrams, visual summaries, readability |
| Job seeker / freelancer | Proposal, portfolio write-up | Polished editorial look, fast export |
| Small business / team lead | Report, SOP | Consistent visual style, charts, brand kit (`[V1]`) |
| Researcher | Long technical draft | Factual accuracy, citations preserved, zero hallucination |

### Core User Journeys (MVP & V1)
1. **First-time visitor:** Opens Home & Upload -> clicks **Sample Report** / tries a built-in sample document -> previews enhanced output in Editor -> signs up to save and export work (`[V1]` Guest mode allows 1 temporary 24h document before sign-up).
2. **Quick enhance:** Uploads DOCX/TXT (or pastes text) -> keeps default preferences or tweaks audience/density/page size -> waits through real 5-stage Processing -> clicks bulk "Accept Selected" -> exports DOCX/PDF.
3. **Careful editor:** Uploads document -> inspects each suggestion's "Why this?" rationale and clicks **Show source** to jump to source paragraphs -> edits chart data, diagram labels, captions, and block order -> compares before/after against original -> exports.
4. **Returning user:** Opens Dashboard -> searches/sorts documents -> reopens, duplicates, or restores an earlier `DocumentVersion` -> exports.
5. **AI unavailable / offline / quota exhausted:** Every upload, extraction, rule-based suggestion (`NoAIProvider`), interactive editing, versioning, and DOCX/PDF export continues working normally, with a calm notice explaining that rule-based analysis was used.

## 3. Feature Tier Boundaries

### `[MVP]` (First Usable Release)
- Email/password authentication (`accounts`: register, login, logout, password reset via console email in dev).
- Dashboard (recent documents, search, sort, rename, duplicate, soft delete).
- Home & Upload: DOCX/TXT drag-and-drop, paste text, optional multi-image upload, 4 styles (`Professional`, `Academic`, `Minimal`, `Creative`), built-in sample document, preferences (audience, visual density, page size, allowed visual types, AI mode).
- Processing screen with 5 persistent backend stages (`Reading document`, `Understanding content`, `Identifying visual opportunities`, `Generating visual elements`, `Preparing preview`), cancel/retry, leave-and-return persistence.
- Extraction & Import Report: `python-docx` and TXT extraction with stable UUIDs, Unicode/Devanagari support, unsupported-element import report, immutable original snapshot.
- AI & Visual Engine: `NoAIProvider` (rule-based), `OllamaProvider` (local), `OpenRouterProvider` (`:free` + zero-price verified + `data_collection: "deny"` + explicit user consent + daily quota & content-hash caching), Pydantic validation, deterministic grounding check.
- Server-rendered Matplotlib charts (single JSON spec for editor preview & export), Mermaid/SVG diagrams (strict security level, editable nodes/labels, PNG export for DOCX/PDF), procedural SVG illustrations/icons, uploaded image management (EXIF/GPS stripped, recommended placements, captions, alt text, resize, replace, delete).
- Tiptap-based Document Editor (open-source packages only): 3-column Stitch layout, outline & approximate page navigation, custom visual nodes, accept/reject/edit/regenerate suggestions, bulk accept/reject with single undo, before/after comparison, find & replace, autosave (`Saved / Saving / Offline / Failed`) with optimistic version conflict (`409`), version history & restore, 4 theme presets.
- Export: Pre-export checklist, editable `DOCX` (`python-docx`) with native headings/tables and high-res visual PNGs, `PDF` via LibreOffice headless (only offered when LibreOffice is available), export history.

### `[V1]` (Built After MVP Acceptance Criteria Pass)
- PDF input (`pypdf`/`pdfplumber`) and scanned-page OCR (`pytesseract` + Tesseract).
- Document health report (rule-based readability via `textstat`, long paragraphs, skipped headings, repeated headings, missing captions, unexplained acronyms).
- Convert visuals between compatible types (e.g., table <-> chart, list <-> flowchart).
- Command palette (`Ctrl/Cmd+K`) and expanded keyboard shortcuts.
- Image basic crop and rotate.
- Additional block types: `cover_page`, `table_of_contents`, `list_of_figures`, `footnote`.
- Custom brand kit (logo, colors, fonts), saved templates, headers/footers.
- Guest mode (1 temporary document, 24h TTL, convertible to account).
- Trash restore (30-day retention), account data export (`POST /api/account/export-data/`) and full account deletion (`DELETE /api/account/`), dark mode for app shell, skippable first-run tour.

### `[LATER]` (Do Not Build Unless Requested)
- Read-only share links with expiry (`ShareLink` model reserved in design only).
- Comments and annotations across collaborators.
- Real-time collaboration (self-hosted Hocuspocus).
- Team workspaces, installable PWA, additional UI languages, plug-in visual types, HTML/Markdown/PPTX export.

## 4. MVP Acceptance Criteria

1. A new user uploads a real `.docx` file and receives at least rule-based visual suggestions with all AI providers disabled (`NoAIProvider`).
2. Every original paragraph is preserved in content and order unless explicitly edited by the user.
3. No generated visual contains a number, date, unit, or named entity absent from its cited source blocks (enforced by deterministic grounding validation).
4. The user can accept, edit, move, resize, and delete visuals, undo/redo, reload the browser, and find their work intact.
5. Exported `.docx` opens cleanly in Microsoft Word and LibreOffice; exported `.pdf` (when LibreOffice is configured) matches the editor/DOCX within documented pagination limits.
6. Automated tests prove no paid API endpoint or paid model can ever be called.
