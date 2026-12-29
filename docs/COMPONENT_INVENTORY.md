# DocuPolish — Component Inventory

Mapped directly from Stitch (`docupolish_design_system.md` + 10 desktop/mobile HTML screens in `stitch-export/stitch_docupolish_ai_document_enhancer/stitch_docupolish_ai_document_enhancer/`) into modular React + TypeScript components in `frontend/src/`.

## 1. Stitch Canonical UI Primitives (`frontend/src/components/common/StitchPrimitives.tsx`)

| Stitch Component ID | React Component | Implemented Props / Variants |
|---|---|---|
| `button-primary`, `button-secondary`, `button-tertiary`, `button-icon`, `button-with-icon` | `Button` | `variant: 'primary' \| 'secondary' \| 'tertiary' \| 'icon' \| 'danger'`, `size: 'sm' \| 'md' \| 'lg'` |
| `badge-numeric`, `badge-status`, `badge-success` | `Badge` | `variant: 'numeric' \| 'status' \| 'success' \| 'warning' \| 'error'` (forwards HTML attributes e.g. `aria-live="polite"`) |
| `role="status"` / `role="alert"` banner | `StatusBanner` | `tone: 'info' \| 'success' \| 'warning' \| 'error'`, `action`, `onDismiss` (`role="alert"` + `aria-live="assertive"` for errors) |
| Confirm dialog | `ConfirmDialog` | Wraps `@radix-ui/react-dialog` for destructive action confirmations |

## 2. Layout & Navigation (`frontend/src/components/layout/AppHeader.tsx`)

- `AppHeader`: Responsive navigation bar (`min-h-[56px] md:min-h-[64px]`, `max-w-[1120px]`, `flex-wrap`, `auto_awesome_mosaic` logo mark, authenticated links `Dashboard`/`Templates`/`Settings`, workflow breadcrumb `1. Upload / 2. Review / 3. Export`, `rightSlot`, `Sign in`/`Sign out`).

## 3. Domain & Editor Components (`frontend/src/components/editor/`)

- `TiptapTextBlock`: Open-source `@tiptap/react` (`StarterKit`, `Underline`, `Placeholder`) editor node for `heading`, `paragraph`, `bullet_list`, and `numbered_list` blocks with selection focus & change debounce.
- `VisualBlockCard`: Interactive node card for `chart`, `flowchart`, `diagram`, `timeline`, `table`, `image`, `callout`, and `page_break` blocks with inline chart/table/Mermaid data editing, `Move Above`/`Move Below`, width resizing (`50%`/`75%`/`100%`), `Duplicate`, `Replace`, `Delete`, `Zoom`, and individual `Confirm <Type>` status bar.
- `VisualInspectModal`: Universal visual preview & confirmation modal supporting `image`, `table`, `chart`, `flowchart`, `diagram`, `timeline`, and `callout` with Zoom In (`+`), Zoom Out (`-`), percentage readout, `Fit to Screen`, `Reset Zoom`, `Fullscreen preview`, wheel zoom, clamped drag pan, individual `Confirm <Type>`, `Edit`, `Replace/Regenerate`, and `Delete`.
- `ExportFormattingSidebar`: Export workspace right sidebar (~360–400px with collapse toggle) providing `Text`, `Para`, `Style`, `Layout`, `Page` formatting controls, `Visual Review Before Export` list with per-visual badges and `Confirm All Visuals`, Pre-export Checklist, and Export History.
- `MermaidDiagram`: Lazy-loaded Mermaid (`securityLevel: 'strict'`) SVG renderer for flowcharts, concept diagrams, and timelines.
- `SuggestionMiniPreview` (inside `DocumentEditorPage.tsx`): Renders backend SVG/PNG visual preview or semantic mini-SVG thumbnail on suggestion cards.
- `ExportBlockPreview` (inside `ExportPage.tsx`): Renders paginated document blocks inside the 3-region fixed-viewport export preview.

## 4. Implemented Page Modules (`frontend/src/pages/`)

| Route | Component | Stitch Alignment & Implemented Functionality |
|---|---|---|
| `/` | `HomeUploadPage.tsx` | Desktop & mobile dropzone, DOCX/TXT upload + Paste Text, optional multi-image upload, 4 style cards, Sample Report, collapsible Preferences (free-text audience upcoming upgrade to School/College/Pro selector), SR live announcements |
| `/documents/:id/processing` | `ProcessingPage.tsx` | Stage progress list backed by real `ProcessingJob` polling, `Cancel`, `Retry`, `aria-live` status updates, leaves/returns safely (updating 5 stages -> 7 sequential stages in next milestone) |
| `/documents/:id/editor` | `DocumentEditorPage.tsx` | 3-column desktop (`240px \| 1fr \| 320px`) & 3-tab mobile (`Document`, `Outline`, `Visuals`), WAI-ARIA arrow/Home/End tablist nav, `@dnd-kit` + keyboard reorder, suggestion `Accept`/`Edit`/`Show source`/`Regenerate`/`Reject`, bulk actions, `Document Formatting` (`Style`, `Heading Style`, `Body Text Size`, `Section Spacing`, `Page Margins`, `Accent Color`), Before/After compare, Find & Replace, Version History, Health Report, Command Palette, Autosave (`409` conflict guard) |
| `/documents/:id/images` | `ImageManagementPage.tsx` | Multi-image drag-and-drop, EXIF/GPS-stripped gallery, recommended placement hints, `Insert`, `Replace`, crop/rotate, `Delete`, empty & error states |
| `/documents/:id/export` | `ExportPage.tsx` | Fixed-viewport 3-region workspace (`lg:h-[100dvh]`), independent scroll `.sidebar-scroll` & `.center-scroll`, left Outline & Page Thumbnails (`IntersectionObserver`), center multi-page sheet preview (`tabIndex={0}`), right `Page & Style Settings`, DOCX/PDF downloads, live status polling, pre-export checklist, export history |
| `/login`, `/register`, `/password-reset` | `AuthPages.tsx` | Auth screens styled with Stitch surface/button/focus tokens |
| `/dashboard` | `DashboardPage.tsx` | Search, sort, duplicate, rename, soft-delete, 30-day Trash restore |
| `/templates` | `TemplatesPage.tsx` | Preset & custom templates / brand kit management |
| `/settings` | `SettingsPage.tsx` | AI mode (`NoAI`/`Ollama`/`OpenRouter Free`), explicit cloud consent, daily usage stats, GDPR data export & account deletion |
| `*` | `ErrorPage.tsx` | Calm 404/error state with single clear recovery link |
