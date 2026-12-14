---
name: "DocuPolish Design System"
description: "Minimal, editorial SaaS design system for transforming plain documents into structured, visually rich publications."
---

## Overview

DocuPolish is a calm, high-craft document workspace inspired by Linear, Notion, and Stripe. The interface recedes so the user's document remains the hero: crisp white paper surfaces, dark charcoal typography, subtle hairline borders, and a restrained indigo-violet accent reserved for primary actions and active selections. Every control is plain-spoken and approachable for non-technical users, avoiding decorative gradients, neon hues, or visual clutter.

## Colors

The palette pairs high-legibility dark charcoal ink (`#1B1B24`) with pure white (`#FFFFFF`) and whisper-light off-white (`#FCF8FF`) surfaces. Indigo-violet (`#3525CD` / `#4F46E5`) signals primary actions, active outlines, and focus states without overpowering the document preview.

- **Primary:** Indigo-violet for primary CTAs, active navigation indicators, and selected visual handles.
- **Surface tiers:** Pure white (`surface-container-lowest`) for the document page and primary cards, stepped against subtle off-white (`surface`, `surface-container-low`) for sidebars and app chrome.
- **Semantic status:** Green (`success`) for completed processing and export states; amber (`warning`) for attention states; red (`error`) for destructive actions and upload errors.

```yaml
colors:
  success: "#166534"
  on-success: "#FFFFFF"
  success-container: "#DCFCE7"
  on-success-container: "#14532D"
  warning: "#92400E"
  on-warning: "#FFFFFF"
  warning-container: "#FEF3C7"
  on-warning-container: "#78350F"
  light:
    primary: "#3525CD"
    on-primary: "#FFFFFF"
    primary-container: "#4F46E5"
    on-primary-container: "#DAD7FF"
    secondary: "#58579B"
    on-secondary: "#FFFFFF"
    secondary-container: "#B6B4FF"
    on-secondary-container: "#454386"
    tertiary: "#7E3000"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#A44100"
    on-tertiary-container: "#FFD2BE"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#FCF8FF"
    on-background: "#1B1B24"
    surface: "#FCF8FF"
    surface-dim: "#DCD8E5"
    surface-bright: "#FCF8FF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F5F2FF"
    surface-container: "#F0ECF9"
    surface-container-high: "#EAE6F4"
    surface-container-highest: "#E4E1EE"
    on-surface: "#1B1B24"
    surface-variant: "#E3E0F4"
    on-surface-variant: "#464555"
    outline: "#777587"
    outline-variant: "#C7C4D8"
    inverse-surface: "#302F39"
    inverse-on-surface: "#F3EFFC"
    inverse-primary: "#C3C0FF"
    shadow: "#000000"
    scrim: "#000000"
  dark:
    primary: "#C3C0FF"
    on-primary: "#1D00A5"
    primary-container: "#4F46E5"
    on-primary-container: "#DAD7FF"
    secondary: "#C3C0FF"
    on-secondary: "#2A276A"
    secondary-container: "#413F82"
    on-secondary-container: "#B0AEF9"
    tertiary: "#FFB695"
    on-tertiary: "#571F00"
    tertiary-container: "#A44100"
    on-tertiary-container: "#FFD2BE"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#13121B"
    on-background: "#E4E1EE"
    surface: "#13121B"
    surface-dim: "#13121B"
    surface-bright: "#393842"
    surface-container-lowest: "#0E0D16"
    surface-container-low: "#1B1B24"
    surface-container: "#1F1F28"
    surface-container-high: "#2A2933"
    surface-container-highest: "#35343E"
    on-surface: "#E4E1EE"
    surface-variant: "#464555"
    on-surface-variant: "#C7C4D8"
    outline: "#918FA1"
    outline-variant: "#464555"
    inverse-surface: "#E4E1EE"
    inverse-on-surface: "#302F39"
    inverse-primary: "#4D44E3"
    shadow: "#000000"
    scrim: "#000000"
```

## Typography

**Mulish** provides clean, geometric clarity for headings and page titles. **Radio Canada Big** serves as the UI and document body face with open counters and comfortable reading rhythm. **Source Code Pro** is reserved for file extensions, keyboard shortcuts, and tabular metadata.

```yaml
typography:
  display-lg:
    fontFamily: "Mulish"
    fontSize: 44px
    fontWeight: 700
    lineHeight: 52px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Mulish"
    fontSize: 30px
    fontWeight: 700
    lineHeight: 38px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Mulish"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 40px
    letterSpacing: -0.25px
  headline-lg-mobile:
    fontFamily: "Mulish"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 32px
    letterSpacing: -0.2px
  headline-md:
    fontFamily: "Mulish"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.15px
  headline-sm:
    fontFamily: "Mulish"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: 0px
  title-md:
    fontFamily: "Radio Canada Big"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  title-sm:
    fontFamily: "Radio Canada Big"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Radio Canada Big"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 26px
    letterSpacing: 0px
  body-md:
    fontFamily: "Radio Canada Big"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Radio Canada Big"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Radio Canada Big"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Radio Canada Big"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Source Code Pro"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.2px
```

## Layout & Spacing

Desktop layouts use a structured grid: a centered 1120px max-width container for Upload, Processing, Image Management, and Export flows, and a full-width three-column workspace (`240px` left outline, fluid centered document canvas, `320px` right inspector) for the Document Editor. Mobile screens (`390px`) collapse multi-column panels into single-column stacks with bottom sheets or tab toggles for sidebars. All spacing follows a strict 4px/8px scale.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 48px
  page-margin: 24px
```

## Elevation & Depth

Hierarchy relies on tonal surface stepping and crisp 1px `outline-variant` hairline borders rather than heavy drop shadows. Only the realistic document page in the Editor and Export preview uses a soft, diffused paper shadow (`0 4px 24px rgba(27, 27, 36, 0.06)`) to lift the sheet off the `surface-container-low` canvas. Glassmorphism and backdrop blurs are never used.

## Shapes

Corners are crisp and restrained: `8px` (`DEFAULT`) for buttons, inputs, and list items; `12px` (`md`) for cards, upload dropzones, and inspector panels; `4px` (`sm`) for badges, inline tags, and document page corners; and `9999px` (`full`) for status pills and toggles.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  full: 9999px
```

## Motion & Micro-interaction

Transitions are immediate and understated: `120ms` ease-out for hover, focus, and button states; `220ms` decelerated transitions for drawer or modal reveals. No looping decorative animations; progress indicators move smoothly to reflect real stage transitions.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

Copy is calm, direct, and free of technical jargon or AI hype. Headings use sentence case; action buttons use clear verb-noun phrases ("Enhance My Document", "Download as PDF", "Move Below Section"). Empty, loading, and error states explain what happened in one sentence and offer a single clear next step.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
