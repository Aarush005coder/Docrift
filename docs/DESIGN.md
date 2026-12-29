# DocuPolish — Design System (`Stitch` Source of Truth)

Derived directly from Stitch project **`DocuPolish AI Document Enhancer`** (`projects/4954556686077802485`), its design system (`assets/canvas_node_node_1680140556069189819`), and the latest export in `stitch-export/stitch_docupolish_ai_document_enhancer/stitch_docupolish_ai_document_enhancer/docupolish_design_system.md` (note: `stitch-export/latest-export` is not present on disk; the nested export serves as the active Stitch design reference).

## 1. Visual Philosophy & Voice

- **Editorial Calm:** Inspired by Linear, Notion, and Stripe. The app chrome recedes using whisper-light off-white (`#FCF8FF`) and tonal surface stepping so the crisp white document page (`#FFFFFF`) remains the hero.
- **Zero Visual Clutter:** Hairline `1px` borders (`#C7C4D8`), no decorative gradients, no neon accents, no glassmorphism/backdrop blurs.
- **Plain-Spoken Copy:** Sentence-case headings, verb-noun CTAs (`Enhance My Document`, `Download as PDF`, `Move Below`), and calm one-sentence error messages with a clear next action.

## 2. Color Tokens

### Light Theme (MVP Default)
| Token | Hex | Usage |
|---|---|---|
| `primary` | `#3525CD` | Primary CTAs, active nav pills, selected visual outline |
| `on-primary` | `#FFFFFF` | Text/icons on primary buttons |
| `primary-container` | `#4F46E5` | Primary hover, active highlights |
| `on-primary-container` | `#DAD7FF` | Text on primary container |
| `secondary` | `#58579B` | Secondary accents / swatches |
| `background` / `surface` | `#FCF8FF` | Page background |
| `surface-container-lowest` | `#FFFFFF` | Paper canvas, cards, headers, sidebars |
| `surface-container-low` | `#F5F2FF` | Editor workspace backdrop, active row tint |
| `surface-container` | `#F0ECF9` | Segmented tab track, muted containers |
| `surface-container-high` | `#EAE6F4` | Numeric badges |
| `on-surface` | `#1B1B24` | Primary ink |
| `on-surface-variant` | `#464555` | Secondary ink & labels |
| `outline` | `#777587` | Radio icons, subtle dividers |
| `outline-variant` | `#C7C4D8` | Hairline 1px borders |
| `success` / `success-container` / `on-success-container` | `#166534` / `#DCFCE7` / `#14532D` | Done stages, placed badges, export success |
| `warning` / `warning-container` / `on-warning-container` | `#92400E` / `#FEF3C7` / `#78350F` | Pre-export warnings, offline/fallback notices |
| `error` / `error-container` / `on-error-container` | `#BA1A1A` / `#FFDAD6` / `#93000A` | Destructive actions, validation errors |

### Dark Theme (`[V1]` App Shell Only)
Defined in `docupolish_design_system.md` (`#13121B` surface, `#0E0D16` lowest, `#1F1F28` container, `#C3C0FF` primary, `#E4E1EE` on-surface). Note: the document paper preview stays crisp paper-white unless explicitly themed.

## 3. Typography

- **Display & Headings:** `"Mulish"`, sans-serif (`display-lg` 44/52 `-0.5px` 700, `display-lg-mobile` 30/38, `headline-lg` 32/40 700, `headline-lg-mobile` 24/32 700, `headline-md` 24/32 600, `headline-sm` 18/26 600).
- **UI & Document Body:** `"Radio Canada Big"`, sans-serif (`title-md` 16/24 600, `title-sm` 14/20 600, `body-lg` 16/26 400, `body-md` 14/22 400, `body-sm` 12/18 400, `label-lg` 14/20 500, `label-md` 12/16 500).
- **Technical Metadata / Extensions / Shortcuts:** `"Source Code Pro"`, monospace (`label-sm` 11/16 `0.2px` 500).
- **Unicode / Devanagari Fallback:** Include `"Nirmala UI"`, `"Noto Sans Devanagari"` in document paper CSS and `python-docx` / LibreOffice style definitions so Devanagari text renders cleanly on-screen and survives PDF export.

## 4. Spacing, Shape, Elevation & Motion

- **Spacing (4px/8px grid):** `gutter-xs: 4px`, `gutter-sm: 8px`, `gutter-md: 16px`, `gutter-lg: 24px`, `gutter-xl: 32px`, `section: 48px`, `page-margin: 24px`.
- **Radius:** `sm: 4px` (badges, paper sheet), `DEFAULT: 8px` (buttons, inputs), `md: 12px` (cards, dropzones, panels), `lg: 16px`, `full: 9999px` (pills).
- **Elevation:** Flat tonal stepping + `1px` `outline-variant` borders; only the document paper sheet uses `0 4px 24px rgba(27, 27, 36, 0.06)`.
- **Motion:** `state-change`: `120ms ease-out`; `surface-enter`: `220ms cubic-bezier(0.2, 0, 0, 1)`. Respect `prefers-reduced-motion: reduce`.
- **Keyboard Focus & Scroll Containers (`frontend/src/styles/tokens.css`):** Explicit `2px solid #3525CD` (`outline-offset: 2px`) focus rings across interactive elements and `[tabindex='0']` scroll regions; independent fixed-viewport `.sidebar-scroll` (thin thumb revealed on hover/focus) and `.center-scroll` (`overscroll-behavior: contain`) containers for the Export workspace.

## 5. Chart Color-Blind-Safe Palette

Default Matplotlib and preview palette (Okabe-Ito-derived, high contrast on `#FFFFFF`):
`["#3525CD", "#0072B2", "#D55E00", "#009E73", "#CC79A7", "#E69F00"]`

## 6. Document Theme Presets (Content-Preserving)

| Style | Heading Font | Body Font | Accent | Table & Callout Treatment |
|---|---|---|---|---|
| **Professional** | Mulish | Radio Canada Big | `#3525CD` | Subtle `#F5F2FF` header tint, 1px hairline rules |
| **Academic** | Georgia / Liberation Serif | Georgia / Serif | `#302F39` | Numbered sections, top/bottom rule tables, formal captions |
| **Minimal** | Mulish | Radio Canada Big | `#58579B` | Wider `64px` paper padding, quiet horizontal dividers |
| **Creative** | Mulish | Radio Canada Big | `#3525CD` | `4px` top primary accent bar on paper, pull-quote callouts |
