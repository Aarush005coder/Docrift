import type { Editor } from '@tiptap/react';
import type {
  DocumentBlock,
  DocumentFormattingSettings,
  DocumentStyleKey,
  ParagraphFormatMeta,
  RichTextRun,
  SemanticTextRole,
  TextAlignment,
} from '../../types/docupolish';

export interface FontOption {
  label: string;
  value: string;
  category: 'Sans' | 'Serif' | 'System / Unicode';
  cssStack: string;
}

export const DOCUMENT_FONTS: FontOption[] = [
  {
    label: 'Noto Sans (Self-Hosted Sans)',
    value: 'Noto Sans',
    category: 'Sans',
    cssStack: '"Noto Sans", "Nirmala UI", sans-serif',
  },
  {
    label: 'Noto Serif (Self-Hosted Serif)',
    value: 'Noto Serif',
    category: 'Serif',
    cssStack: '"Noto Serif", "Nirmala UI", serif',
  },
  {
    label: 'Carlito (Clean Report Sans)',
    value: 'Carlito',
    category: 'Sans',
    cssStack: '"Carlito", "Noto Sans", "Nirmala UI", sans-serif',
  },
  {
    label: 'Caladea (Book & Thesis Serif)',
    value: 'Caladea',
    category: 'Serif',
    cssStack: '"Caladea", "Noto Serif", "Nirmala UI", serif',
  },
  {
    label: 'Liberation Sans',
    value: 'Liberation Sans',
    category: 'Sans',
    cssStack: '"Liberation Sans", "Noto Sans", "Nirmala UI", sans-serif',
  },
  {
    label: 'Liberation Serif',
    value: 'Liberation Serif',
    category: 'Serif',
    cssStack: '"Liberation Serif", "Noto Serif", "Nirmala UI", serif',
  },
  {
    label: 'DejaVu Sans Condensed',
    value: 'DejaVu Sans Condensed',
    category: 'Sans',
    cssStack: '"DejaVu Sans Condensed", "Noto Sans", "Nirmala UI", sans-serif',
  },
  {
    label: 'DejaVu Serif',
    value: 'DejaVu Serif',
    category: 'Serif',
    cssStack: '"DejaVu Serif", "Noto Serif", "Nirmala UI", serif',
  },
  {
    label: 'Liberation Mono (Code & Specs)',
    value: 'Liberation Mono',
    category: 'System / Unicode',
    cssStack: '"Liberation Mono", "DejaVu Sans Mono", monospace',
  },
  {
    label: 'Arial',
    value: 'Arial',
    category: 'Sans',
    cssStack: 'Arial, "Liberation Sans", sans-serif',
  },
  {
    label: 'Georgia',
    value: 'Georgia',
    category: 'Serif',
    cssStack: 'Georgia, "Caladea", serif',
  },
  {
    label: 'Nirmala UI (Unicode / Devanagari)',
    value: 'Nirmala UI',
    category: 'System / Unicode',
    cssStack: '"Nirmala UI", "Noto Sans", sans-serif',
  },
];

export const FONT_SIZE_PRESETS = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72] as const;

export const FONT_WEIGHT_OPTIONS = [
  { label: 'Regular (400)', value: 400 },
  { label: 'Medium (500)', value: 500 },
  { label: 'Semibold (600)', value: 600 },
  { label: 'Bold (700)', value: 700 },
] as const;

export const TEXT_COLOR_SWATCHES = [
  { label: 'Charcoal Ink', hex: '#1B1B24' },
  { label: 'DocuPolish Indigo', hex: '#3525CD' },
  { label: 'Slate Violet', hex: '#58579B' },
  { label: 'Muted Slate', hex: '#464555' },
  { label: 'Forest Green', hex: '#166534' },
  { label: 'Terracotta', hex: '#7E3000' },
  { label: 'Crimson', hex: '#BA1A1A' },
  { label: 'Royal Blue', hex: '#1D4ED8' },
];

export const HIGHLIGHT_SWATCHES = [
  { label: 'Soft Yellow', hex: '#FEF08A' },
  { label: 'Lavender Tint', hex: '#E3E0F4' },
  { label: 'Mint Highlight', hex: '#DCFCE7' },
  { label: 'Peach Highlight', hex: '#FED7AA' },
  { label: 'Sky Highlight', hex: '#DBEAFE' },
];

export const LINE_SPACING_PRESETS = [1.0, 1.15, 1.5, 2.0] as const;

export const MARGIN_PRESETS_MM: Record<
  'normal' | 'standard' | 'narrow' | 'moderate' | 'wide',
  { label: string; top: number; bottom: number; left: number; right: number; pxX: number }
> = {
  normal: { label: 'Normal (25 mm)', top: 25, bottom: 25, left: 25, right: 25, pxX: 94 },
  standard: { label: 'Standard (25 mm)', top: 25, bottom: 25, left: 25, right: 25, pxX: 94 },
  narrow: { label: 'Narrow (13 mm)', top: 13, bottom: 13, left: 13, right: 13, pxX: 49 },
  moderate: { label: 'Moderate (19 mm)', top: 25, bottom: 25, left: 19, right: 19, pxX: 72 },
  wide: { label: 'Wide (32 mm)', top: 25, bottom: 25, left: 32, right: 32, pxX: 121 },
};

export interface SemanticStyleDefinition {
  role: SemanticTextRole;
  label: string;
  blockType: 'paragraph' | 'heading' | 'callout';
  level?: number;
  fontSizePt: number;
  fontWeight: number;
  spaceBeforePt: number;
  spaceAfterPt: number;
  lineSpacing: number;
  italic?: boolean;
  align?: TextAlignment;
  indentLeftPt?: number;
}

export const SEMANTIC_STYLE_PRESETS: SemanticStyleDefinition[] = [
  {
    role: 'normal',
    label: 'Normal text',
    blockType: 'paragraph',
    fontSizePt: 11,
    fontWeight: 400,
    spaceBeforePt: 0,
    spaceAfterPt: 8,
    lineSpacing: 1.35,
  },
  {
    role: 'title',
    label: 'Title',
    blockType: 'heading',
    level: 1,
    fontSizePt: 28,
    fontWeight: 700,
    spaceBeforePt: 4,
    spaceAfterPt: 14,
    lineSpacing: 1.15,
  },
  {
    role: 'subtitle',
    label: 'Subtitle',
    blockType: 'paragraph',
    fontSizePt: 14,
    fontWeight: 500,
    spaceBeforePt: 0,
    spaceAfterPt: 12,
    lineSpacing: 1.25,
  },
  {
    role: 'h1',
    label: 'Heading 1',
    blockType: 'heading',
    level: 1,
    fontSizePt: 22,
    fontWeight: 700,
    spaceBeforePt: 16,
    spaceAfterPt: 6,
    lineSpacing: 1.2,
  },
  {
    role: 'h2',
    label: 'Heading 2',
    blockType: 'heading',
    level: 2,
    fontSizePt: 18,
    fontWeight: 600,
    spaceBeforePt: 13,
    spaceAfterPt: 5,
    lineSpacing: 1.22,
  },
  {
    role: 'h3',
    label: 'Heading 3',
    blockType: 'heading',
    level: 3,
    fontSizePt: 15,
    fontWeight: 600,
    spaceBeforePt: 10,
    spaceAfterPt: 4,
    lineSpacing: 1.25,
  },
  {
    role: 'h4',
    label: 'Heading 4',
    blockType: 'heading',
    level: 4,
    fontSizePt: 13,
    fontWeight: 600,
    spaceBeforePt: 8,
    spaceAfterPt: 3,
    lineSpacing: 1.25,
  },
  {
    role: 'caption',
    label: 'Caption',
    blockType: 'paragraph',
    fontSizePt: 9.5,
    fontWeight: 400,
    spaceBeforePt: 2,
    spaceAfterPt: 8,
    lineSpacing: 1.25,
    italic: true,
  },
  {
    role: 'quote',
    label: 'Quote',
    blockType: 'paragraph',
    fontSizePt: 11,
    fontWeight: 400,
    spaceBeforePt: 8,
    spaceAfterPt: 8,
    lineSpacing: 1.45,
    italic: true,
    indentLeftPt: 18,
  },
  {
    role: 'callout',
    label: 'Callout',
    blockType: 'callout',
    fontSizePt: 11,
    fontWeight: 500,
    spaceBeforePt: 8,
    spaceAfterPt: 8,
    lineSpacing: 1.4,
  },
];

export const DEFAULT_FORMATTING_BY_STYLE: Record<
  DocumentStyleKey,
  Partial<DocumentFormattingSettings>
> = {
  professional: {
    default_font_family: 'Radio Canada Big',
    heading_font_family: 'Mulish',
    primary_color: '#3525CD',
    heading_color: '#1B1B24',
    accent_color: '#3525CD',
    table_header_color: '#F5F2FF',
    callout_color: '#F5F2FF',
    chart_theme: 'indigo',
  },
  academic: {
    default_font_family: 'Georgia',
    heading_font_family: 'Georgia',
    primary_color: '#1B1B24',
    heading_color: '#1B1B24',
    accent_color: '#302F39',
    table_header_color: '#EAE6F4',
    callout_color: '#F0ECF9',
    chart_theme: 'slate',
  },
  minimal: {
    default_font_family: 'Arial',
    heading_font_family: 'Arial',
    primary_color: '#302F39',
    heading_color: '#1B1B24',
    accent_color: '#58579B',
    table_header_color: '#F5F2FF',
    callout_color: '#FFFFFF',
    chart_theme: 'slate',
  },
  creative: {
    default_font_family: 'Trebuchet MS',
    heading_font_family: 'Mulish',
    primary_color: '#3525CD',
    heading_color: '#3525CD',
    accent_color: '#7E3000',
    table_header_color: '#DAD7FF',
    callout_color: '#FEF3C7',
    chart_theme: 'terracotta',
  },
};

export const BASE_DOCUMENT_SETTINGS: DocumentFormattingSettings = {
  style: 'professional',
  default_font_family: 'Radio Canada Big',
  heading_font_family: 'Mulish',
  body_font_size_pt: 11,
  heading_styles: {
    title_pt: 28,
    h1_pt: 22,
    h2_pt: 18,
    h3_pt: 15,
    h4_pt: 13,
  },
  default_line_height: 1.35,
  paragraph_spacing_pt: 8,
  section_spacing: 'balanced',
  image_spacing_pt: 12,
  table_spacing_pt: 12,
  caption_spacing_pt: 6,
  page_size: 'A4',
  custom_page_width_mm: 210,
  custom_page_height_mm: 297,
  page_margins: 'normal',
  custom_margins_mm: { top: 25, bottom: 25, left: 25, right: 25 },
  show_header: true,
  show_footer: true,
  header_text: '',
  footer_text: '',
  page_number_placement: 'right',
  primary_color: '#3525CD',
  heading_color: '#1B1B24',
  accent_color: '#3525CD',
  table_header_color: '#F5F2FF',
  callout_color: '#F5F2FF',
  chart_theme: 'indigo',
  page_background_color: '#FFFFFF',
};

const RECENT_FONTS_KEY = 'docupolish_recent_fonts_v1';
const RECENT_COLORS_KEY = 'docupolish_recent_colors_v1';

export function getRecentFonts(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_FONTS_KEY);
    if (!raw) return ['Arial', 'Calibri', 'Georgia'];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string').slice(0, 5) : [];
  } catch {
    return ['Arial', 'Calibri', 'Georgia'];
  }
}

export function pushRecentFont(font: string): string[] {
  const next = [font, ...getRecentFonts().filter((f) => f !== font)].slice(0, 5);
  try {
    localStorage.setItem(RECENT_FONTS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function getRecentColors(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_COLORS_KEY);
    if (!raw) return ['#1B1B24', '#3525CD', '#166534'];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string').slice(0, 6) : [];
  } catch {
    return ['#1B1B24', '#3525CD', '#166534'];
  }
}

export function pushRecentColor(hex: string): string[] {
  const next = [hex, ...getRecentColors().filter((c) => c.toLowerCase() !== hex.toLowerCase())].slice(
    0,
    6,
  );
  try {
    localStorage.setItem(RECENT_COLORS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function runsToHtml(runs: RichTextRun[]): string {
  return runs
    .map((run) => {
      let inner = escapeHtml(run.text);
      if (run.bold) inner = `<strong>${inner}</strong>`;
      if (run.italic) inner = `<em>${inner}</em>`;
      if (run.underline) inner = `<u>${inner}</u>`;
      if (run.strike) inner = `<s>${inner}</s>`;
      if (run.subscript) inner = `<sub>${inner}</sub>`;
      if (run.superscript) inner = `<sup>${inner}</sup>`;
      if (run.highlight) {
        inner = `<mark data-color="${escapeHtml(run.highlight)}" style="background-color: ${escapeHtml(
          run.highlight,
        )}; border-radius: 2px; padding: 0 1px;">${inner}</mark>`;
      }
      const styles: string[] = [];
      if (run.font_family) styles.push(`font-family: ${run.font_family}`);
      if (typeof run.font_size_pt === 'number') styles.push(`font-size: ${run.font_size_pt}pt`);
      if (typeof run.font_weight === 'number') styles.push(`font-weight: ${run.font_weight}`);
      if (run.color) styles.push(`color: ${run.color}`);
      if (styles.length > 0) {
        inner = `<span style="${escapeHtml(styles.join('; '))}">${inner}</span>`;
      }
      return inner;
    })
    .join('');
}

function buildBlockStyleAttrs(fmt?: ParagraphFormatMeta): string {
  if (!fmt) return '';
  const styles: string[] = [];
  const dataAttrs: string[] = [];
  if (fmt.align && fmt.align !== 'left') styles.push(`text-align: ${fmt.align}`);
  if (typeof fmt.line_spacing === 'number') styles.push(`line-height: ${fmt.line_spacing}`);
  if (typeof fmt.space_before_pt === 'number') {
    styles.push(`margin-top: ${fmt.space_before_pt}pt`);
    dataAttrs.push(`data-space-before="${fmt.space_before_pt}"`);
  }
  if (typeof fmt.space_after_pt === 'number') {
    styles.push(`margin-bottom: ${fmt.space_after_pt}pt`);
    dataAttrs.push(`data-space-after="${fmt.space_after_pt}"`);
  }
  if (typeof fmt.indent_left_pt === 'number' && fmt.indent_left_pt > 0) {
    styles.push(`padding-left: ${fmt.indent_left_pt}pt`);
    dataAttrs.push(`data-indent-left="${fmt.indent_left_pt}"`);
  }
  if (typeof fmt.indent_right_pt === 'number' && fmt.indent_right_pt > 0) {
    styles.push(`padding-right: ${fmt.indent_right_pt}pt`);
    dataAttrs.push(`data-indent-right="${fmt.indent_right_pt}"`);
  }
  if (typeof fmt.first_line_indent_pt === 'number' && fmt.first_line_indent_pt !== 0) {
    styles.push(`text-indent: ${fmt.first_line_indent_pt}pt`);
    dataAttrs.push(`data-first-indent="${fmt.first_line_indent_pt}"`);
  }
  if (fmt.direction === 'rtl') dataAttrs.push('dir="rtl"');
  if (fmt.semantic_role) dataAttrs.push(`data-semantic-role="${escapeHtml(fmt.semantic_role)}"`);

  const parts = [...dataAttrs];
  if (styles.length > 0) parts.push(`style="${escapeHtml(styles.join('; '))}"`);
  return parts.length > 0 ? ` ${parts.join(' ')}` : '';
}

function renderNestedListHtml(
  items: string[],
  levels: number[],
  ordered: boolean,
  outerAttrs: string,
): string {
  const tag = ordered ? 'ol' : 'ul';
  const buildLevel = (startIdx: number, targetLevel: number): { html: string; nextIdx: number } => {
    const chunks: string[] = [];
    let i = startIdx;
    while (i < items.length) {
      const lvl = Math.max(0, Math.min(2, Number(levels[i] ?? 0)));
      if (lvl < targetLevel) break;
      if (lvl > targetLevel) {
        const sub = buildLevel(i, lvl);
        if (chunks.length > 0) {
          // Attach nested list cleanly inside the preceding <li>
          chunks[chunks.length - 1] = chunks[chunks.length - 1].replace(
            /<\/li>$/,
            `<${tag}>${sub.html}</${tag}></li>`,
          );
        } else {
          chunks.push(`<li><p></p><${tag}>${sub.html}</${tag}></li>`);
        }
        i = sub.nextIdx;
        continue;
      }
      chunks.push(`<li><p>${escapeHtml(items[i] || '')}</p></li>`);
      i += 1;
    }
    return { html: chunks.join(''), nextIdx: i };
  };

  const { html } = buildLevel(0, 0);
  return `<${tag}${outerAttrs}>${html}</${tag}>`;
}

export function blockToRichHtml(block: DocumentBlock): string {
  const meta = (block.meta || {}) as {
    rich_runs?: RichTextRun[];
    paragraph_format?: ParagraphFormatMeta;
  };
  const paraAttrs = buildBlockStyleAttrs(meta.paragraph_format);
  const innerHtml =
    Array.isArray(meta.rich_runs) && meta.rich_runs.length > 0
      ? runsToHtml(meta.rich_runs)
      : escapeHtml(block.text || '');

  if (block.type === 'heading') {
    const lvl = Math.min(Math.max(block.level || 2, 1), 6);
    return `<h${lvl}${paraAttrs}>${innerHtml}</h${lvl}>`;
  }
  if (block.type === 'bullet_list') {
    const items = block.items || [];
    const levels = meta.paragraph_format?.item_levels || [];
    if (levels.some((l) => Number(l) > 0)) {
      return renderNestedListHtml(items, levels, false, paraAttrs);
    }
    return `<ul${paraAttrs}>${items
      .map((item) => `<li><p>${escapeHtml(item)}</p></li>`)
      .join('')}</ul>`;
  }
  if (block.type === 'numbered_list') {
    const items = block.items || [];
    const levels = meta.paragraph_format?.item_levels || [];
    if (levels.some((l) => Number(l) > 0)) {
      return renderNestedListHtml(items, levels, true, paraAttrs);
    }
    return `<ol${paraAttrs}>${items
      .map((item) => `<li><p>${escapeHtml(item)}</p></li>`)
      .join('')}</ol>`;
  }
  return `<p${paraAttrs}>${innerHtml}</p>`;
}

interface TiptapMarkNode {
  type: string;
  attrs?: Record<string, unknown>;
}

interface TiptapJsonNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: TiptapMarkNode[];
  content?: TiptapJsonNode[];
}

function parsePtValue(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string') return undefined;
  const num = parseFloat(raw.replace(/[^\d.-]/g, ''));
  return Number.isFinite(num) ? num : undefined;
}

function extractRunsFromNodes(nodes: TiptapJsonNode[] = []): RichTextRun[] {
  const runs: RichTextRun[] = [];
  for (const node of nodes) {
    if (node.type === 'text' && typeof node.text === 'string') {
      const run: RichTextRun = { text: node.text };
      for (const mark of node.marks || []) {
        if (mark.type === 'bold') run.bold = true;
        if (mark.type === 'italic') run.italic = true;
        if (mark.type === 'underline') run.underline = true;
        if (mark.type === 'strike') run.strike = true;
        if (mark.type === 'superscript') run.superscript = true;
        if (mark.type === 'subscript') run.subscript = true;
        if (mark.type === 'highlight') {
          run.highlight = String(mark.attrs?.color || '#FEF08A');
        }
        if (mark.type === 'textStyle' && mark.attrs) {
          if (mark.attrs.fontFamily) run.font_family = String(mark.attrs.fontFamily);
          if (mark.attrs.fontSize) {
            const pt = parsePtValue(mark.attrs.fontSize);
            if (pt) run.font_size_pt = pt;
          }
          if (mark.attrs.fontWeight) {
            const w = Number(mark.attrs.fontWeight);
            if (Number.isFinite(w)) run.font_weight = w;
          }
          if (mark.attrs.color) run.color = String(mark.attrs.color);
        }
      }
      runs.push(run);
    } else if (node.type === 'hardBreak') {
      runs.push({ text: '\n' });
    } else if (Array.isArray(node.content)) {
      runs.push(...extractRunsFromNodes(node.content));
    }
  }
  return runs;
}

function extractParagraphFormat(node?: TiptapJsonNode): ParagraphFormatMeta {
  const attrs = node?.attrs || {};
  const fmt: ParagraphFormatMeta = {};
  if (attrs.textAlign && attrs.textAlign !== 'left') {
    fmt.align = String(attrs.textAlign) as TextAlignment;
  }
  if (attrs.lineHeight) {
    const lh = Number(attrs.lineHeight);
    if (Number.isFinite(lh) && lh > 0) fmt.line_spacing = lh;
  }
  if (typeof attrs.spaceBeforePt === 'number') fmt.space_before_pt = attrs.spaceBeforePt;
  if (typeof attrs.spaceAfterPt === 'number') fmt.space_after_pt = attrs.spaceAfterPt;
  if (typeof attrs.indentLeftPt === 'number' && attrs.indentLeftPt > 0) {
    fmt.indent_left_pt = attrs.indentLeftPt;
  }
  if (typeof attrs.indentRightPt === 'number' && attrs.indentRightPt > 0) {
    fmt.indent_right_pt = attrs.indentRightPt;
  }
  if (typeof attrs.firstLineIndentPt === 'number' && attrs.firstLineIndentPt !== 0) {
    fmt.first_line_indent_pt = attrs.firstLineIndentPt;
  }
  if (attrs.dir === 'rtl') fmt.direction = 'rtl';
  if (attrs.semanticRole) fmt.semantic_role = String(attrs.semanticRole) as SemanticTextRole;
  return fmt;
}

function extractListItems(listNode: TiptapJsonNode, depth = 0): { items: string[]; levels: number[] } {
  const items: string[] = [];
  const levels: number[] = [];
  for (const child of listNode.content || []) {
    if (child.type === 'listItem') {
      const ownTextParts: string[] = [];
      for (const inner of child.content || []) {
        if (inner.type === 'bulletList' || inner.type === 'orderedList') {
          if (ownTextParts.join('').trim()) {
            items.push(ownTextParts.join('').trim());
            levels.push(depth);
            ownTextParts.length = 0;
          }
          const nested = extractListItems(inner, depth + 1);
          items.push(...nested.items);
          levels.push(...nested.levels);
        } else {
          const txt = extractRunsFromNodes(inner.content || [])
            .map((r) => r.text)
            .join('');
          if (txt) ownTextParts.push(txt);
        }
      }
      if (ownTextParts.join('').trim()) {
        items.push(ownTextParts.join('').trim());
        levels.push(depth);
      }
    }
  }
  return { items, levels };
}

export function tiptapDocToBlockUpdate(
  block: DocumentBlock,
  ed: Editor,
): Pick<DocumentBlock, 'text' | 'items' | 'meta' | 'type' | 'level'> {
  const json = ed.getJSON() as TiptapJsonNode;
  const firstNode = json.content?.[0];
  const prevMeta = { ...(block.meta || {}) };

  if (
    firstNode?.type === 'bulletList' ||
    firstNode?.type === 'orderedList' ||
    block.type === 'bullet_list' ||
    block.type === 'numbered_list'
  ) {
    const listType =
      firstNode?.type === 'orderedList'
        ? 'numbered_list'
        : firstNode?.type === 'bulletList'
          ? 'bullet_list'
          : block.type;
    const { items, levels } = firstNode
      ? extractListItems(firstNode)
      : { items: block.items || [], levels: [] };
    const fmt = extractParagraphFormat(firstNode?.content?.[0]?.content?.[0]);
    if (levels.length > 0) fmt.item_levels = levels;
    return {
      type: listType as DocumentBlock['type'],
      level: block.level,
      text: items.join('\n'),
      items,
      meta: {
        ...prevMeta,
        paragraph_format: fmt,
      },
    };
  }

  const runs = extractRunsFromNodes(firstNode?.content || []);
  const plainText = ed.getText();
  const fmt = extractParagraphFormat(firstNode);
  const nextType =
    firstNode?.type === 'heading'
      ? 'heading'
      : block.type === 'callout'
        ? 'callout'
        : 'paragraph';
  const nextLevel =
    firstNode?.type === 'heading' ? Number(firstNode.attrs?.level || block.level || 2) : null;

  return {
    type: nextType,
    level: nextLevel,
    text: plainText,
    items: block.items,
    meta: {
      ...prevMeta,
      rich_runs: runs,
      paragraph_format: fmt,
    },
  };
}

export interface SelectionFormattingState {
  hasSelection: boolean;
  selectedPreview: string;
  fontFamily: string;
  fontSizePt: number;
  fontWeight: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  superscript: boolean;
  subscript: boolean;
  color: string;
  highlight: string;
  textAlign: TextAlignment;
  lineHeight: number;
  spaceBeforePt: number;
  spaceAfterPt: number;
  indentLeftPt: number;
  indentRightPt: number;
  firstLineIndentPt: number;
  direction: 'ltr' | 'rtl';
  isBulletList: boolean;
  isOrderedList: boolean;
  semanticRole: SemanticTextRole;
}

export function readSelectionFormattingState(
  editor: Editor | null,
  block: DocumentBlock | null,
  defaults: DocumentFormattingSettings,
): SelectionFormattingState {
  if (!editor || !block) {
    return {
      hasSelection: false,
      selectedPreview: '',
      fontFamily: defaults.default_font_family,
      fontSizePt: defaults.body_font_size_pt,
      fontWeight: 400,
      bold: false,
      italic: false,
      underline: false,
      strike: false,
      superscript: false,
      subscript: false,
      color: '#1B1B24',
      highlight: '',
      textAlign: 'left',
      lineHeight: defaults.default_line_height,
      spaceBeforePt: 0,
      spaceAfterPt: defaults.paragraph_spacing_pt,
      indentLeftPt: 0,
      indentRightPt: 0,
      firstLineIndentPt: 0,
      direction: 'ltr',
      isBulletList: false,
      isOrderedList: false,
      semanticRole: 'normal',
    };
  }

  const { from, to } = editor.state.selection;
  const selectedPreview =
    to > from ? editor.state.doc.textBetween(from, to, ' ').slice(0, 48) : '';
  const textStyleAttrs = editor.getAttributes('textStyle') || {};
  const highlightAttrs = editor.getAttributes('highlight') || {};
  const nodeName = editor.isActive('heading')
    ? 'heading'
    : editor.isActive('blockquote')
      ? 'blockquote'
      : 'paragraph';
  const nodeAttrs = editor.getAttributes(nodeName) || {};

  const parsedSize = parsePtValue(textStyleAttrs.fontSize);
  const defaultRole: SemanticTextRole =
    block.type === 'heading'
      ? ((`h${Math.min(Math.max(block.level || 2, 1), 4)}` as SemanticTextRole) || 'h2')
      : block.type === 'callout'
        ? 'callout'
        : 'normal';

  const role = (nodeAttrs.semanticRole as SemanticTextRole) || defaultRole;
  const rolePreset = SEMANTIC_STYLE_PRESETS.find((p) => p.role === role);

  return {
    hasSelection: to > from,
    selectedPreview,
    fontFamily: String(
      textStyleAttrs.fontFamily ||
        (block.type === 'heading' ? defaults.heading_font_family : defaults.default_font_family),
    ),
    fontSizePt: parsedSize || rolePreset?.fontSizePt || defaults.body_font_size_pt,
    fontWeight:
      Number(textStyleAttrs.fontWeight) ||
      (editor.isActive('bold') ? 700 : rolePreset?.fontWeight || 400),
    bold: editor.isActive('bold') || Number(textStyleAttrs.fontWeight) >= 700,
    italic: editor.isActive('italic'),
    underline: editor.isActive('underline'),
    strike: editor.isActive('strike'),
    superscript: editor.isActive('superscript'),
    subscript: editor.isActive('subscript'),
    color: String(
      textStyleAttrs.color ||
        (block.type === 'heading' ? defaults.heading_color : '#1B1B24'),
    ),
    highlight: editor.isActive('highlight') ? String(highlightAttrs.color || '#FEF08A') : '',
    textAlign: (nodeAttrs.textAlign as TextAlignment) || 'left',
    lineHeight: Number(nodeAttrs.lineHeight) || defaults.default_line_height,
    spaceBeforePt:
      typeof nodeAttrs.spaceBeforePt === 'number'
        ? nodeAttrs.spaceBeforePt
        : rolePreset?.spaceBeforePt || 0,
    spaceAfterPt:
      typeof nodeAttrs.spaceAfterPt === 'number'
        ? nodeAttrs.spaceAfterPt
        : rolePreset?.spaceAfterPt ?? defaults.paragraph_spacing_pt,
    indentLeftPt: typeof nodeAttrs.indentLeftPt === 'number' ? nodeAttrs.indentLeftPt : 0,
    indentRightPt: typeof nodeAttrs.indentRightPt === 'number' ? nodeAttrs.indentRightPt : 0,
    firstLineIndentPt:
      typeof nodeAttrs.firstLineIndentPt === 'number' ? nodeAttrs.firstLineIndentPt : 0,
    direction: nodeAttrs.dir === 'rtl' ? 'rtl' : 'ltr',
    isBulletList: editor.isActive('bulletList'),
    isOrderedList: editor.isActive('orderedList'),
    semanticRole: role,
  };
}
