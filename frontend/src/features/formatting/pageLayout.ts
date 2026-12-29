import type {
  DocumentBlock,
  DocumentFormattingSettings,
  ParagraphFormatMeta,
} from '../../types/docupolish';
import { MARGIN_PRESETS_MM } from './formattingCatalog';

export const MM_TO_PX = 96 / 25.4; // ~3.779527559 px per mm
export const PT_TO_PX = 96 / 72; // 1.333333... px per pt

export interface PageMarginsMm {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface PageGeometryPx {
  widthMm: number;
  heightMm: number;
  orientation: 'portrait' | 'landscape';
  widthPx: number;
  heightPx: number;
  marginsMm: PageMarginsMm;
  marginTopPx: number;
  marginRightPx: number;
  marginBottomPx: number;
  marginLeftPx: number;
  contentWidthPx: number;
  contentHeightPx: number;
  headerHeightPx: number;
  footerHeightPx: number;
  printableHeightPx: number;
}

export interface PaginatedBlockEntry {
  block: DocumentBlock;
  /** Original block ID in canonical DocumentContent (identical unless split table continuation). */
  sourceBlockId: string;
  isTableContinuation?: boolean;
}

export interface ExportPageSlice {
  pageNumber: number;
  headingLabel: string;
  geometry: PageGeometryPx;
  entries: PaginatedBlockEntry[];
}

export function resolveMarginsMm(docSettings: DocumentFormattingSettings): PageMarginsMm {
  const mode = String(docSettings.page_margins || 'normal').toLowerCase();
  if (mode === 'custom' && docSettings.custom_margins_mm) {
    return {
      top: clampMarginMm(docSettings.custom_margins_mm.top, 25),
      bottom: clampMarginMm(docSettings.custom_margins_mm.bottom, 25),
      left: clampMarginMm(docSettings.custom_margins_mm.left, 25),
      right: clampMarginMm(docSettings.custom_margins_mm.right, 25),
    };
  }
  const preset =
    MARGIN_PRESETS_MM[mode as keyof typeof MARGIN_PRESETS_MM] || MARGIN_PRESETS_MM.normal;
  return {
    top: preset.top,
    bottom: preset.bottom,
    left: preset.left,
    right: preset.right,
  };
}

function clampMarginMm(val: unknown, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(5, Math.min(60, Math.round(num)));
}

export function resolvePageDimensionsMm(
  docSettings: DocumentFormattingSettings,
  sectionOrientation?: 'portrait' | 'landscape',
): { widthMm: number; heightMm: number; orientation: 'portrait' | 'landscape' } {
  const size = String(docSettings.page_size || 'A4').toUpperCase();
  let baseW = 210;
  let baseH = 297;
  if (size === 'LETTER') {
    baseW = 215.9;
    baseH = 279.4;
  } else if (size === 'CUSTOM') {
    baseW = Math.max(100, Math.min(450, Number(docSettings.custom_page_width_mm || 210)));
    baseH = Math.max(120, Math.min(600, Number(docSettings.custom_page_height_mm || 297)));
  }

  const rawOrient =
    sectionOrientation ||
    (String((docSettings as unknown as { orientation?: string }).orientation || 'portrait').toLowerCase() ===
    'landscape'
      ? 'landscape'
      : 'portrait');

  if (rawOrient === 'landscape') {
    return {
      widthMm: Math.max(baseW, baseH),
      heightMm: Math.min(baseW, baseH),
      orientation: 'landscape',
    };
  }
  return {
    widthMm: Math.min(baseW, baseH),
    heightMm: Math.max(baseW, baseH),
    orientation: 'portrait',
  };
}

export function resolvePageGeometryPx(
  docSettings: DocumentFormattingSettings,
  sectionOrientation?: 'portrait' | 'landscape',
): PageGeometryPx {
  const { widthMm, heightMm, orientation } = resolvePageDimensionsMm(
    docSettings,
    sectionOrientation,
  );
  const marginsMm = resolveMarginsMm(docSettings);
  const widthPx = Math.round(widthMm * MM_TO_PX);
  const heightPx = Math.round(heightMm * MM_TO_PX);
  const marginTopPx = Math.round(marginsMm.top * MM_TO_PX);
  const marginRightPx = Math.round(marginsMm.right * MM_TO_PX);
  const marginBottomPx = Math.round(marginsMm.bottom * MM_TO_PX);
  const marginLeftPx = Math.round(marginsMm.left * MM_TO_PX);
  const headerHeightPx = docSettings.show_header ? 30 : 0;
  const footerHeightPx = docSettings.show_footer ? 30 : 0;
  const contentWidthPx = Math.max(160, widthPx - marginLeftPx - marginRightPx);
  const contentHeightPx = Math.max(200, heightPx - marginTopPx - marginBottomPx);
  const printableHeightPx = Math.max(140, contentHeightPx - headerHeightPx - footerHeightPx - 12);

  return {
    widthMm,
    heightMm,
    orientation,
    widthPx,
    heightPx,
    marginsMm,
    marginTopPx,
    marginRightPx,
    marginBottomPx,
    marginLeftPx,
    contentWidthPx,
    contentHeightPx,
    headerHeightPx,
    footerHeightPx,
    printableHeightPx,
  };
}

function estimateBlockHeightPx(
  blk: DocumentBlock,
  docSettings: DocumentFormattingSettings,
  geometry: PageGeometryPx,
  blockGapPx: number,
): number {
  const pf = (blk.meta as { paragraph_format?: ParagraphFormatMeta } | undefined)?.paragraph_format;
  const role = pf?.semantic_role || '';
  const bodyPt = docSettings.body_font_size_pt || 11;
  const hs = docSettings.heading_styles;
  const lhDefault = docSettings.default_line_height || 1.35;

  const extraMarginPx =
    ((pf?.space_before_pt ?? 0) + (pf?.space_after_pt ?? 0)) * PT_TO_PX + blockGapPx;

  if (blk.type === 'heading') {
    const pt =
      role === 'title'
        ? hs?.title_pt ?? 28
        : blk.level === 1
          ? hs?.h1_pt ?? 22
          : blk.level === 2
            ? hs?.h2_pt ?? 18
            : blk.level === 3
              ? hs?.h3_pt ?? 15
              : hs?.h4_pt ?? 13;
    const fontPx = pt * PT_TO_PX;
    const avgCharW = fontPx * 0.54;
    const charsPerLine = Math.max(12, Math.floor(geometry.contentWidthPx / avgCharW));
    const lines = Math.max(1, Math.ceil((blk.text || '').length / charsPerLine));
    const marginFallback = extraMarginPx > blockGapPx ? extraMarginPx : blockGapPx + 14;
    return lines * fontPx * 1.25 + marginFallback;
  }

  if (blk.type === 'paragraph') {
    const pt = role === 'subtitle' ? 15 : role === 'caption' ? 9.5 : bodyPt;
    const fontPx = pt * PT_TO_PX;
    const avgCharW = fontPx * 0.52;
    const charsPerLine = Math.max(18, Math.floor(geometry.contentWidthPx / avgCharW));
    const lines = Math.max(1, Math.ceil(Math.max(1, (blk.text || '').length) / charsPerLine));
    const lh = pf?.line_spacing || lhDefault;
    return lines * fontPx * lh + extraMarginPx;
  }

  if (blk.type === 'bullet_list' || blk.type === 'numbered_list') {
    const fontPx = bodyPt * PT_TO_PX;
    const avgCharW = fontPx * 0.52;
    const listWidth = Math.max(140, geometry.contentWidthPx - 28);
    const charsPerLine = Math.max(16, Math.floor(listWidth / avgCharW));
    const items = blk.items || [];
    let itemsHeight = 0;
    for (const item of items) {
      const lines = Math.max(1, Math.ceil(Math.max(1, item.length) / charsPerLine));
      itemsHeight += lines * fontPx * 1.45 + 6;
    }
    return Math.max(28, itemsHeight + extraMarginPx + 6);
  }

  if (blk.type === 'table') {
    const rows = blk.rows || [];
    const headerH = blk.has_header !== false ? 36 : 30;
    const bodyRows = Math.max(0, rows.length - (blk.has_header !== false ? 1 : 0));
    const spacing = (docSettings.table_spacing_pt || 12) * PT_TO_PX;
    return headerH + bodyRows * 30 + 36 + spacing + blockGapPx;
  }

  if (blk.type === 'callout') {
    const fontPx = bodyPt * PT_TO_PX;
    const avgCharW = fontPx * 0.52;
    const charsPerLine = Math.max(16, Math.floor((geometry.contentWidthPx - 36) / avgCharW));
    const lines = Math.max(1, Math.ceil(Math.max(1, (blk.text || '').length) / charsPerLine));
    return 56 + lines * fontPx * lhDefault + blockGapPx;
  }

  if (blk.type === 'image' || blk.type === 'chart' || blk.type === 'flowchart' || blk.type === 'diagram' || blk.type === 'timeline') {
    const elStyle = (blk.meta as { element_style?: { height_px?: number } } | undefined)
      ?.element_style;
    const visualH = elStyle?.height_px ? Math.min(340, elStyle.height_px) : 230;
    const captionH = blk.caption ? 24 : 0;
    const spacing = (docSettings.image_spacing_pt || 12) * PT_TO_PX;
    return Math.min(geometry.printableHeightPx - 20, visualH + 46 + captionH + spacing + blockGapPx);
  }

  return 40 + blockGapPx;
}

/**
 * Paginate blocks into uniform fixed-dimension page slices based on actual printable height,
 * respecting keep-with-next on headings, explicit page/section breaks, and multi-page tables.
 */
export function paginateDocumentBlocks(
  blocks: DocumentBlock[],
  docSettings: DocumentFormattingSettings,
  fallbackTitle: string,
): ExportPageSlice[] {
  const blockGapPx =
    docSettings.section_spacing === 'tight'
      ? 10
      : docSettings.section_spacing === 'relaxed'
        ? 22
        : 16;

  const baseOrient: 'portrait' | 'landscape' =
    String((docSettings as unknown as { orientation?: string }).orientation || 'portrait').toLowerCase() ===
    'landscape'
      ? 'landscape'
      : 'portrait';

  let activeGeom = resolvePageGeometryPx(docSettings, baseOrient);
  const rawPages: Array<{ geometry: PageGeometryPx; entries: PaginatedBlockEntry[] }> = [];
  let curEntries: PaginatedBlockEntry[] = [];
  let curUsedH = 0;

  const flushPage = () => {
    if (curEntries.length > 0) {
      rawPages.push({ geometry: activeGeom, entries: curEntries });
      curEntries = [];
      curUsedH = 0;
    }
  };

  for (let idx = 0; idx < blocks.length; idx++) {
    const blk = blocks[idx];

    if (blk.type === 'page_break') {
      flushPage();
      const secOrient = String(
        (blk.meta as { section_orientation?: string } | undefined)?.section_orientation || '',
      ).toLowerCase();
      if (secOrient === 'portrait' || secOrient === 'landscape') {
        activeGeom = resolvePageGeometryPx(docSettings, secOrient);
      }
      continue;
    }

    if (blk.type === 'cover_page') {
      flushPage();
      rawPages.push({
        geometry: activeGeom,
        entries: [{ block: blk, sourceBlockId: blk.id }],
      });
      continue;
    }

    // Include Page-1 Document Title banner budget on very first page
    const page1TitleOffset = rawPages.length === 0 && curEntries.length === 0 ? 54 : 0;
    const budgetH = activeGeom.printableHeightPx - page1TitleOffset;

    // Multi-page table splitting (repeats header row across continuation pages cleanly)
    if (blk.type === 'table' && blk.rows && blk.rows.length > 2) {
      const hasHeader = blk.has_header !== false;
      const headerRow = hasHeader ? blk.rows[0] : null;
      const dataRows = hasHeader ? blk.rows.slice(1) : blk.rows;
      const rowH = 30;
      const overhead = 76 + blockGapPx;

      let remainingBudget = Math.max(0, budgetH - curUsedH);
      const minRowsForStart = Math.min(dataRows.length, 3);
      if (remainingBudget < overhead + minRowsForStart * rowH && curEntries.length > 0) {
        flushPage();
        remainingBudget = activeGeom.printableHeightPx;
      }

      const firstEstH = estimateBlockHeightPx(blk, docSettings, activeGeom, blockGapPx);
      if (firstEstH <= remainingBudget) {
        curEntries.push({ block: blk, sourceBlockId: blk.id });
        curUsedH += firstEstH;
        continue;
      }

      // Slice rows across sequential A4 pages
      let cursor = 0;
      let chunkIndex = 0;
      while (cursor < dataRows.length) {
        const avail =
          chunkIndex === 0
            ? Math.max(overhead + rowH, budgetH - curUsedH)
            : activeGeom.printableHeightPx;
        const maxRowsHere = Math.max(1, Math.floor((avail - overhead) / rowH));
        const sliceRows = dataRows.slice(cursor, cursor + maxRowsHere);
        const combinedRows = headerRow ? [headerRow, ...sliceRows] : sliceRows;
        const sliceBlock: DocumentBlock = {
          ...blk,
          id: chunkIndex === 0 ? blk.id : `${blk.id}__slice_${chunkIndex}`,
          rows: combinedRows,
        };
        curEntries.push({
          block: sliceBlock,
          sourceBlockId: blk.id,
          isTableContinuation: chunkIndex > 0,
        });
        cursor += sliceRows.length;
        chunkIndex += 1;
        if (cursor < dataRows.length) {
          flushPage();
        } else {
          curUsedH += sliceRows.length * rowH + overhead;
        }
      }
      continue;
    }

    const blkH = estimateBlockHeightPx(blk, docSettings, activeGeom, blockGapPx);

    // Keep-with-next: avoid orphan headings at page bottom
    let effectiveRequiredH = blkH;
    if (blk.type === 'heading' && idx + 1 < blocks.length && blocks[idx + 1].type !== 'page_break') {
      const nextH = estimateBlockHeightPx(blocks[idx + 1], docSettings, activeGeom, blockGapPx);
      // Require room for heading + at least 64px (~2 lines) of its following block
      effectiveRequiredH = blkH + Math.min(nextH, 68);
    }

    if (curEntries.length > 0 && curUsedH + effectiveRequiredH > budgetH) {
      flushPage();
    }

    curEntries.push({ block: blk, sourceBlockId: blk.id });
    curUsedH += blkH;
  }

  flushPage();

  if (rawPages.length === 0) {
    rawPages.push({ geometry: activeGeom, entries: [] });
  }

  return rawPages.map((pg, idx) => {
    const firstHeading = pg.entries.find((e) => e.block.type === 'heading')?.block.text;
    return {
      pageNumber: idx + 1,
      headingLabel: firstHeading || (idx === 0 ? fallbackTitle : `Page ${idx + 1}`),
      geometry: pg.geometry,
      entries: pg.entries,
    };
  });
}
