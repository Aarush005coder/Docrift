# DocuPolish — Screen Flow & Non-Stitch Wireframes

## 1. Stitch-Backed Screens (Source of Truth)

Verified in both Stitch MCP (`projects/4954556686077802485`) and the latest export at `stitch-export/stitch_docupolish_ai_document_enhancer/stitch_docupolish_ai_document_enhancer/`:
1. **Home & Upload** — Desktop (`HomeUploadPage.tsx`) & Mobile (`390px` stacked layout)
2. **Processing Document** — Desktop & Mobile (`ProcessingPage.tsx`, currently 5 stages; target milestone updates to 7 sequential stages)
3. **Document Editor** — Desktop 3-column (`240px | 1fr | 320px`) & Mobile 3-tab (`Document`, `Outline`, `Visuals`) (`DocumentEditorPage.tsx`)
4. **Image Management** — Desktop & Mobile (`ImageManagementPage.tsx`)
5. **Export Document** — Desktop 3-region fixed viewport (`240px | 1fr | 340px`, independent scroll) & Mobile stacked scrollable preview (`ExportPage.tsx`)

## 2. End-to-End Navigation Flow

```
[Sign In / Sign Up] <---> [Home & Upload] ---("Sample Report" / Guest [V1])---> [Document Editor]
       |                         |                                                    ^
       v                         | ("Enhance My Document")                            |
  [Dashboard]                    v                                                    |
  - Recent docs           [Processing Document] ---(Stages complete)--------------------+
  - Duplicate/Rename             |    (MVP 5 stages -> upcoming 7 sequential stages)   |
  - Duplicate/Rename             |                                                    |
  - Restore [V1]                 +--(Cancel/Error)--> [Home & Upload]                 |
       |                                                                              |
       +---(Open)---------------------------------------------------------------------+
                                                                                      |
       [Document Editor] <---(Back)---> [Image Management]                            |
              |                                                                       |
              +---(History Drawer)---> [Version History]                              |
              +---("Export Document")---> [Export Document]                           |
              +---(Header Account)------> [Settings & AI Usage]                       |
```

## 3. Screens Not in Stitch (Require Approval Before Building)

All screens below strictly reuse Stitch tokens (`#FCF8FF` surface, `#FFFFFF` cards, `1px #C7C4D8` hairline borders, `#3525CD` primary buttons, `Mulish` headings, `Radio Canada Big` body) and Stitch components (`button-*`, `card-*`, `badge-*`, `tabs-*`).

### 3.1 Sign In (`/login`) — `[MVP]`
```
+-----------------------------------------------------------------------+
| [Logo] DocuPolish                                    [Try Sample Doc] |
+-----------------------------------------------------------------------+
|                                                                       |
|                +-------------------------------------+                |
|                |  Sign in to DocuPolish              |                |
|                |  Continue editing your documents.   |                |
|                |                                     |                |
|                |  Email                              |                |
|                |  [ name@company.com               ] |                |
|                |  Password         Forgot password?  |                |
|                |  [ ••••••••••••                   ] |                |
|                |                                     |                |
|                |  [         Sign In (Primary)      ] |                |
|                |                                     |                |
|                |  New here? Create an account ->     |                |
|                +-------------------------------------+                |
+-----------------------------------------------------------------------+
```
*Mobile (`390px`): Full-width card inside `px-gutter-md`, identical fields.*

### 3.2 Sign Up (`/register`) — `[MVP]`
```
+-----------------------------------------------------------------------+
| [Logo] DocuPolish                                    [Sign In]        |
+-----------------------------------------------------------------------+
|                +-------------------------------------+                |
|                |  Create your DocuPolish account     |                |
|                |  Full Name                          |                |
|                |  [ Priya Sharma                   ] |                |
|                |  Email                              |                |
|                |  [ priya@example.com              ] |                |
|                |  Password (min 10 chars)            |                |
|                |  [ ••••••••••••                   ] |                |
|                |  [   Create Account (Primary)     ] |                |
|                |  Already have an account? Sign in   |                |
|                +-------------------------------------+                |
+-----------------------------------------------------------------------+
```

### 3.3 Password Reset (`/password-reset`) — `[MVP]`
```
+-----------------------------------------------------------------------+
| [Logo] DocuPolish                                    [Back to Sign In]|
+-----------------------------------------------------------------------+
|                +-------------------------------------+                |
|                |  Reset your password                |                |
|                |  Enter your email for a reset link. |                |
|                |  [ name@company.com               ] |                |
|                |  [   Send Reset Link (Primary)    ] |                |
|                |  (Calm confirmation / console note) |                |
|                +-------------------------------------+                |
+-----------------------------------------------------------------------+
```

### 3.4 Dashboard (`/dashboard`) — `[MVP]` (+ Trash tab `[V1]`)
```
+-----------------------------------------------------------------------+
| [Logo] DocuPolish   [Dashboard] [New Document]     [Settings] [User]  |
+-----------------------------------------------------------------------+
|  Your Documents                            [+ New Document (Primary)] |
|  [ Search documents...         ]  [Sort: Last updated v] [All|Trash*] |
|  +-----------------------+ +-----------------------+ +--------------+ |
|  | Q3_Operations.docx    | | Lab_Methodology.txt   | | SOP_Draft... | |
|  | [Ready] · 2,840 words | | [Processing] · 1,120w | | [Sample]     | |
|  | Updated 10m ago       | | Updated 2h ago        | | Updated 1d   | |
|  | [Open] [Dup] [More v] | | [View Status] [More v]| | [Open]       | |
|  +-----------------------+ +-----------------------+ +--------------+ |
|  Empty state: "No documents yet." -> [Upload Your First Document]     |
+-----------------------------------------------------------------------+
```

### 3.5 Settings & AI Usage (`/settings`) — `[MVP]` (+ Export Data / Delete Account `[V1]`)
```
+-----------------------------------------------------------------------+
| [Logo] DocuPolish   [<- Back to Dashboard]                            |
+-----------------------------------------------------------------------+
|  Settings                                                             |
|  [Profile]  [Document Defaults]  [AI & Privacy]  [Today's Usage]      |
|  +------------------------------------------------------------------+ |
|  | AI Processing Mode                                               | |
|  | ( ) Rule-based only (No AI — 100% offline, instant)              | |
|  | ( ) Local AI (Ollama — runs on this machine; Status: Ready)      | |
|  | ( ) Cloud AI (OpenRouter Free — requires explicit consent)       | |
|  |                                                                  | |
|  | [ ] I understand free cloud providers may log/train on inputs    | |
|  |     when data_collection:"deny" is unavailable (fallback: NoAI). | |
|  |                                                                  | |
|  | Today's AI Usage:  3 / 15 daily requests · 2 cached hits         | |
|  | [Save Preferences (Primary)]                                     | |
|  +------------------------------------------------------------------+ |
+-----------------------------------------------------------------------+
```

### 3.6 Version History Drawer / View (inside Editor) — `[MVP]`
```
+--------------------------------------------+
| Version History                        [X] |
+--------------------------------------------+
| * v5 (Current) · 2m ago                    |
|   Accepted EV Range Chart                  |
|                                            |
|   v4 · 14m ago                   [Restore] |
|   Edited Section 2 narrative               |
|                                            |
|   v1 (Original) · Immutable      [Compare] |
|   Initial DOCX import (2,840 words)        |
+--------------------------------------------+
```

### 3.7 Templates & Brand Kit (`/templates`) — `[V1]`
```
+-----------------------------------------------------------------------+
| [Logo] DocuPolish   [Dashboard] [Templates]           [+ New Template]|
+-----------------------------------------------------------------------+
|  Saved Templates & Brand Kits                                         |
|  +-----------------------------+  +---------------------------------+ |
|  | Northstar Brand Kit         |  | Academic Paper Preset           | |
|  | Logo · #3525CD · Header/Ftr |  | Numbered headings · Letter      | |
|  | [Apply to New Doc] [Edit]   |  | [Use Template]                  | |
|  +-----------------------------+  +---------------------------------+ |
+-----------------------------------------------------------------------+
```

### 3.8 First-Run Onboarding Tour — `[V1]`
A calm 3-step anchored popover overlay (`Upload or paste -> Review grounded visuals with "Show source" -> Export editable DOCX or PDF`) with explicit **Skip tour** and **Next (1/3)** controls (`role="dialog"`, `Esc` closes).

### 3.9 Error Pages (`404`, `403`, `500`, `Offline / Failed`) — `[MVP]`
```
+-----------------------------------------------------------------------+
| [Logo] DocuPolish                                                     |
+-----------------------------------------------------------------------+
|                +-------------------------------------+                |
|                | [Icon] Document not found (404)     |                |
|                | This document may have been deleted |                |
|                | or you don't have access to it.     |                |
|                | [Return to Dashboard (Primary)]     |                |
|                +-------------------------------------+                |
+-----------------------------------------------------------------------+
```
Every error screen follows Stitch's calm voice: one sentence explaining what happened + one clear action button, never raw stack traces.
