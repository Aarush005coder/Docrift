import type { TemplateSampleContent } from '../../shared/types';

export const SWISS_GRID_SAMPLE: TemplateSampleContent = {
  coverTitle: 'SWISS\nSYSTEMS\nSPEC 12',
  coverSubtitle: 'MODULAR GRID PRECISION & TYPOGRAPHIC ORDER',
  issueOrRef: 'GRID-012 / ZRH',
  authorOrSender: 'Helvetia Industrial Standards',
  addressLines: ['BASLE TECHNICAL PRESS', 'MODULAR EDITION'],
  recipientLines: ['INDUSTRIAL DESIGN GROUP'],
  dateLabel: '2026',
  metadataRows: [
    ['DIVISION', 'GRID ENGINEERING'],
    ['CLASS', 'DOCUMENT STANDARD'],
    ['EDITION', 'TWELVE COLUMN A4'],
  ],
  sectionOneNumber: '01',
  sectionOneTitle: 'Strict Mathematical Alignment',
  paragraphs: [
    'Every heading, table border, and caption snaps onto one of twelve equal vertical grid intervals. Optical hierarchy arises from scale contrast and solid rectangular accents rather than ornamental framing.',
    'Objective prose retains uniform 1.38 leading and zero decorative indentation so multi-language schedules remain compact and clear across enterprise manuals.',
  ],
  bullets: [
    'Flush-left alignment exclusively; zero centered headlines or paragraphs.',
    'Solid 1pt black hairline dividers demarcate hierarchical data zones.',
    'Swiss red square marks chapter origin and figure cross-references.',
  ],
  pullQuote: 'Order creates clarity when density increases.',
  tableTitle: '12-Column Track Allocation',
  tableHeaders: ['Zone', 'Grid Span', 'Measure (mm)', 'Function'],
  tableRows: [
    ['Left Index', 'Cols 1–3', '42 mm', 'Section Num & Key'],
    ['Primary Col A', 'Cols 4–7', '58 mm', 'Main Prose Stream'],
    ['Primary Col B', 'Cols 8–12', '74 mm', 'Data & Figures'],
    ['Summary Row', 'Cols 1–12', '182 mm', 'Full Span Footer'],
  ],
  figureCaption: 'Fig 03 — Twelve-column structural proportions rendered in pure Swiss red accent.',
};
