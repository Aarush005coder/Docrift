# DocuPolish — Component Inventory

Mapped directly from `stitch-export/stitch_docupolish_ai_document_enhancer/docupolish_design_system.md`, Stitch `list_design_systems` sticker sheets, and the 10 Stitch screen exports.

## 1. Stitch Canonical UI Primitives (`frontend/src/components/common/`)

| Stitch Component ID | React Component | Variants / Props | Stitch Reference |
|---|---|---|---|
| `button-primary`, `button-secondary`, `button-tertiary`, `button-icon`, `button-with-icon` | `Button` | `variant: 'primary' \| 'secondary' \| 'tertiary' \| 'icon' \| 'danger'`, `size: 'sm' \| 'md' \| 'lg'`, `leftIcon`, `rightIcon`, `loading` | `components/button.html` |
| `badge-numeric`, `badge-status`, `badge-success`, `badge-dot` | `Badge` | `variant: 'numeric' \| 'status' \| 'success' \| 'warning' \| 'error' \| 'dot'` | `components/badge.html` |
| `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2` | `Card` | `variant: 'elevated' \| 'action' \| 'interactive'`, `selected`, `header`, `footer` | `components/card.html` |
| `tabs-horizontal`, `tabs-with-icon` | `Tabs` (wraps `@radix-ui/react-tabs`) | `variant: 'segmented' \| 'underline'`, `items[{id, label, icon}]` | `components/tabs.html` |
| `typography-display`, `typography-body`, `typography-label` | `Text` / `Heading` | `token: 'display-lg' \| 'headline-lg' \| 'headline-md' \| 'headline-sm' \| 'title-md' \| 'title-sm' \| 'body-lg' \| 'body-md' \| 'body-sm' \| 'label-lg' \| 'label-md' \| 'label-sm'` | `components/typography.html` |
| — | `Modal` / `ConfirmDialog` | Wraps `@radix-ui/react-dialog` for destructive confirmations, consent, version restore | Stitch surface tokens |
| — | `StatusBanner` | Calm inline banner (`info \| success \| warning \| error`) with single next-step action | Stitch mobile & voice rules |
| — | `EmptyState` / `ErrorState` | Centered calm state card matching Stitch Image Management empty card | `image_management_desktop` |

## 2. Layout Components (`frontend/src/components/layout/`)

- `AppHeader`: Top navigation bar (`h-[64px]`, `max-w-[1120px]`, logo mark `auto_awesome_mosaic`, workflow breadcrumb `1. Upload / 2. Review / 3. Export`, right action slot + account menu).
- `MobileHeader`: Compact `h-[52px]` / `h-[56px]` mobile bar matching Stitch mobile exports.
- `EditorToolbar`: Sticky `h-[56px]` full-width toolbar (`Back`, doc title, autosave status pill `Saved / Saving / Offline / Failed`, `Undo`/`Redo`, quick insert `Add Image / Chart / Table / Flowchart`, `Before/After` toggle, `History`, `Export Document`).
- `ThreeColumnWorkspace`: `240px` left outline | fluid center canvas | `320px` right inspector on desktop; collapses cleanly into the 3-tab mobile view (`Document`, `Outline`, `Visuals`) below `lg`.

## 3. Domain Feature Components

### 3.1 Upload (`components/upload/`, `features/upload/`)
- `DocumentDropzone`: Drag-and-drop + browse `.docx`/`.txt`, file size/type validation, selected file summary row with remove button.
- `PasteTextTab`: Alternative direct text input with word counter.
- `StyleSelectorGrid`: 4-card (`grid-cols-4` desktop, `grid-cols-2` mobile) interactive selector for `Professional`, `Academic`, `Minimal`, `Creative`.
- `PreferencesPanel`: Collapsible / skippable settings (audience, visual density, page size `A4`/`Letter`, allowed visual types, AI mode).
- `HowItWorksRow`: 3-card (`Upload`, `Review`, `Export`) footer explanation from Stitch Home.

### 3.2 Processing (`features/processing/`)
- `StageProgressList`: Ordered 5-stage indicator (`Reading document`, `Understanding content`, `Identifying visual opportunities`, `Generating visual elements`, `Preparing document preview`) with `Done` (green check), `Working` (primary), `Next` (muted), and factual stage summaries. No fake percentages.
- `ProcessingStatusCard`: Persists across reloads; supports `Cancel` and `Retry`.

### 3.3 Document Editor (`components/editor/`, `components/document/`, `components/visuals/`, `features/document-editor/`, `features/visual-suggestions/`)
- `DocumentPaper`: Paper sheet container (`max-w-[660px]`, paper shadow, running header/footer, explicit page-break indicator + approximate-break notice).
- `OutlineSidebar`: Heading tree + approximate page thumbnail grid (`Page 1..N`) + zoom/style indicator.
- `TiptapDocumentCanvas`: Open-source Tiptap instance with custom NodeViews:
  - `ChartNodeView`: Renders server SVG chart + inline toolbar (`Edit Data`, `Move Above`, `Move Below`, `Remove`).
  - `DiagramNodeView`: Renders Mermaid (`securityLevel: 'strict'`) / SVG flowchart, hierarchy, concept map, or timeline + node/label editor.
  - `TableNodeView`: Editable structured table.
  - `ImageNodeView`: Width selector (`50% / 75% / 100%`), caption, alt text, `Replace`, `Move`, `Remove`.
  - `CalloutNodeView`: Styled callout / visual summary box.
  - `PageBreakNodeView`: Explicit page break block.
- `SuggestionCard`: Displays title, visual type icon, target section, `"Why this?"` reason, confidence badge, `"Show source"` jump button, inline preview, `Accept`, `Edit`, `Regenerate`, `Dismiss`.
- `BulkSuggestionBar`: Select multiple + `Accept Selected` / `Reject Selected` (single undo entry).
- `BeforeAfterModal` / `SplitCompareView`: Side-by-side comparison against immutable original blocks.
- `FindReplaceBar`: Document text search & replace.
- `ImportReportBanner` / `ImportReportDrawer`: Lists any unsupported DOCX elements or conversion notes transparently.
- `VersionHistoryDrawer`: Timeline of `DocumentVersion` snapshots with `Restore` and `Compare`.

### 3.4 Image Management (`features/image-management/`)
- `MultiImageDropzone`: Multi-file JPG/PNG/WebP uploader (max 20 per doc).
- `ImageAssetCard`: Thumbnail, `Placed` / `Suggested` badge, recommended section, `Insert`, `Replace`, `Delete`, alt-text & caption inline edit. (`[V1]` adds Crop/Rotate modal).

### 3.5 Export (`features/export/`)
- `FinalPreviewPane`: Realistic page-by-page paper preview (`max-w-[600px]`) + approximate-preview disclaimer.
- `PreExportChecklist`: Actionable list (missing alt text, missing captions, empty blocks, oversized visuals, PDF engine availability).
- `ExportActionsCard`: `Download as PDF` (disabled with calm explanation if LibreOffice unavailable) & `Download as DOCX`, live `ExportJob` status bar, and `ExportHistoryList`.
