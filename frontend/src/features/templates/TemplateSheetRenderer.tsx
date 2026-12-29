import type { CSSProperties } from 'react';
import type { TemplateConfig, TemplatePreviewPage } from './templateTypes';

export interface SmartFieldValues {
  title?: string;
  author?: string;
  organisation?: string;
  date?: string;
}

export function interpolateSmartFields(
  text: string,
  values: SmartFieldValues,
  pageNumber = 1,
  totalPages = 1,
): string {
  if (!text) return '';
  const today = values.date || new Date().toISOString().slice(0, 10);
  return text
    .replace(/\{\{\s*title\s*\}\}/g, values.title || 'Untitled Document')
    .replace(/\{\{\s*author\s*\}\}/g, values.author || '{{author}}')
    .replace(/\{\{\s*organi[sz]ation\s*\}\}/g, values.organisation || '{{organisation}}')
    .replace(/\{\{\s*date\s*\}\}/g, today)
    .replace(/\{\{\s*page\s*\}\}/g, String(pageNumber))
    .replace(/\{\{\s*pages\s*\}\}/g, String(totalPages));
}

export function resolveFontStack(fontName: string | undefined, fallbackSans = true): string {
  const clean = (fontName || (fallbackSans ? 'Noto Sans' : 'Noto Serif')).trim();
  return `"${clean}", "Nirmala UI", ${fallbackSans ? 'sans-serif' : 'serif'}`;
}

export interface RenderedSheetProps {
  config: TemplateConfig;
  page?: TemplatePreviewPage;
  pageNumber?: number;
  totalPages?: number;
  baseWidthPx: number;
  baseHeightPx: number;
  scale?: number;
  smartFields?: SmartFieldValues;
  documentBlocks?: Array<Record<string, unknown>>;
  compact?: boolean;
}

/**
 * Single authoritative A4 sheet renderer shared across Gallery Thumbnails,
 * Multi-page Preview Modal, Side-by-Side Comparison, and Before/After Apply Preview.
 */
export function TemplateSheetRenderer({
  config,
  page,
  pageNumber = 1,
  totalPages = 2,
  baseWidthPx,
  baseHeightPx,
  scale = 1,
  smartFields = {},
  documentBlocks,
  compact = false,
}: RenderedSheetProps) {
  const isLandscape = (config.page?.orientation || config.orientation) === 'landscape';
  const pageWmm = isLandscape ? 297 : 210;
  const pageHmm = isLandscape ? 210 : 297;

  const marginsMm = config.page?.marginsMm || [
    config.margins?.top_mm || 25,
    config.margins?.right_mm || 25,
    config.margins?.bottom_mm || 25,
    config.margins?.left_mm || 25,
  ];
  const scaleX = baseWidthPx / pageWmm;
  const scaleY = baseHeightPx / pageHmm;
  const padTop = Math.max(4, Math.round(marginsMm[0] * scaleY));
  const padRight = Math.max(4, Math.round(marginsMm[1] * scaleX));
  const padBottom = Math.max(4, Math.round(marginsMm[2] * scaleY));
  const padLeft = Math.max(4, Math.round(marginsMm[3] * scaleX));

  const accent = config.tokens?.colors?.accent || config.colors?.accent || '#3525CD';
  const headingHex = config.tokens?.colors?.heading || config.colors?.heading || '#1B1B24';
  const textHex = config.tokens?.colors?.text || config.paragraph_styles?.text_color || '#1F2328';
  const mutedHex = config.tokens?.colors?.muted || config.colors?.muted || '#59636E';
  const tableHeaderBg =
    config.tokens?.colors?.tableHeader || config.colors?.table_header || '#F5F2FF';
  const calloutBg = config.tokens?.colors?.calloutBg || config.colors?.callout_bg || '#F5F2FF';
  const paperBg = config.tokens?.colors?.paperBg || config.colors?.paper_bg || '#FFFFFF';

  const headingFont = resolveFontStack(
    config.tokens?.fonts?.heading || config.typography?.heading_font,
    false,
  );
  const bodyFont = resolveFontStack(
    config.tokens?.fonts?.body || config.typography?.default_font,
    true,
  );
  const bodyPt = config.tokens?.typeScalePt?.body || config.typography?.body_font_pt || 10.5;
  const h1Pt = config.tokens?.typeScalePt?.h1 || config.heading_styles?.h1_pt || 22;
  const h2Pt = config.tokens?.typeScalePt?.h2 || config.heading_styles?.h2_pt || 16;
  const lineH = config.tokens?.lineHeight || config.typography?.line_spacing || 1.45;
  const paraAfterPt =
    config.tokens?.paragraphSpacingPt ?? config.spacing?.paragraph_after_pt ?? 6;

  const archetype = config.layout?.archetype || 'single-column';
  const titleBlock = config.layout?.titleBlock || 'left-rule';
  const columns = config.layout?.columns || 1;
  const headingNumbering = config.styles?.headingNumbering || 'none';
  const tableVariant = config.styles?.table || config.table_styles?.variant || 'horizontal-rules';

  const showHeader = config.header?.enabled ?? config.header_footer_settings?.show_header ?? true;
  const headerRaw =
    config.header?.content ?? config.header_footer_settings?.header_text ?? '{{title}}';
  const headerText = interpolateSmartFields(
    headerRaw,
    { title: config.name, ...smartFields },
    pageNumber,
    totalPages,
  );

  const showFooter = config.footer?.enabled ?? config.header_footer_settings?.show_footer ?? true;
  const diffFirst =
    config.footer?.differentFirstPage ?? config.header_footer_settings?.different_first_page ?? false;
  const renderFooter = showFooter && !(diffFirst && pageNumber === 1);
  const footerRaw =
    config.footer?.content ??
    config.header_footer_settings?.footer_text ??
    '{{page}} / {{pages}}';
  const footerText = interpolateSmartFields(
    footerRaw,
    { title: config.name, ...smartFields },
    pageNumber,
    totalPages,
  );

  const ptScale = baseWidthPx / 595; // 595px = 72dpi A4 portrait reference
  const effectiveBodyPx = Math.max(compact ? 4 : 9, bodyPt * (96 / 72) * ptScale);
  const effectiveH1Px = Math.max(compact ? 7 : 15, h1Pt * (96 / 72) * ptScale);
  const effectiveH2Px = Math.max(compact ? 5.5 : 12, h2Pt * (96 / 72) * ptScale);

  const frameStyle: CSSProperties =
    archetype === 'certificate-frame'
      ? {
          border: `${compact ? 2 : 5}px double ${accent}`,
          outline: `1px solid ${mutedHex}40`,
          outlineOffset: compact ? '-4px' : '-10px',
        }
      : archetype === 'side-rail'
        ? { borderLeft: `${compact ? 3 : 7}px solid ${accent}` }
        : {};

  const numPrefix = (idx: number) =>
    headingNumbering === 'decimal'
      ? `${idx}. `
      : headingNumbering === 'roman-decimal'
        ? `${['I', 'II', 'III', 'IV'][idx - 1] || idx}. `
        : headingNumbering === 'section-prefix'
          ? `§${idx} `
          : '';

  const activeBlocks =
    documentBlocks && documentBlocks.length > 0
      ? documentBlocks
      : page?.sample_blocks && page.sample_blocks.length > 0
        ? page.sample_blocks
        : (config.sampleBlocks || []);

  const renderTitleBanner = (titleStr: string, subStr?: string) => {
    if (titleBlock === 'band') {
      return (
        <div
          style={{ backgroundColor: accent, color: '#FFFFFF' }}
          className={compact ? 'px-1.5 py-1 rounded-sm mb-1' : 'px-4 py-3 rounded mb-3'}
        >
          <div style={{ fontFamily: headingFont, fontSize: `${effectiveH1Px}px` }} className="font-bold leading-tight">
            {titleStr}
          </div>
          {subStr && <div className="opacity-90 text-[0.75em] mt-0.5">{subStr}</div>}
        </div>
      );
    }
    if (titleBlock === 'centered' || titleBlock === 'certificate-crested') {
      return (
        <div
          className={`text-center ${compact ? 'mb-1 pb-0.5' : 'mb-3 pb-2'}`}
          style={{ borderBottom: `1.5px solid ${accent}` }}
        >
          <div style={{ fontFamily: headingFont, color: headingHex, fontSize: `${effectiveH1Px}px` }} className="font-bold leading-tight">
            {titleStr}
          </div>
          {subStr && (
            <div style={{ color: mutedHex }} className="text-[0.8em] mt-0.5">
              {subStr}
            </div>
          )}
        </div>
      );
    }
    if (titleBlock === 'boxed-badge') {
      return (
        <div className={compact ? 'mb-1' : 'mb-3'}>
          <span
            style={{ backgroundColor: calloutBg, color: accent }}
            className="inline-block px-1.5 py-0.5 rounded text-[0.65em] font-semibold uppercase tracking-wide mb-0.5"
          >
            {config.category.replace(/_/g, ' ')}
          </span>
          <div style={{ fontFamily: headingFont, color: headingHex, fontSize: `${effectiveH1Px}px` }} className="font-bold leading-tight">
            {titleStr}
          </div>
        </div>
      );
    }
    // left-rule / academic-formal / editorial-serif / minimal-clean
    return (
      <div
        className={compact ? 'pl-1 mb-1' : 'pl-3 mb-3'}
        style={{
          borderLeft: titleBlock === 'minimal-clean' ? undefined : `${compact ? 2 : 3}px solid ${accent}`,
        }}
      >
        <div style={{ fontFamily: headingFont, color: headingHex, fontSize: `${effectiveH1Px}px` }} className="font-bold leading-tight">
          {titleStr}
        </div>
        {subStr && (
          <div style={{ color: mutedHex }} className="text-[0.8em] mt-0.5">
            {subStr}
          </div>
        )}
      </div>
    );
  };

  const renderBodyFlow = () => {
    if (page?.kind === 'cover') {
      return (
        <div className="my-auto py-4 flex flex-col items-center text-center gap-3">
          <span
            style={{ backgroundColor: calloutBg, color: accent }}
            className="px-3 py-1 rounded-full text-[0.78em] font-semibold"
          >
            {page.meta_line || `${config.category.replace(/_/g, ' ')} · A4`}
          </span>
          <h2
            style={{
              fontFamily: headingFont,
              color: headingHex,
              fontSize: `${Math.round(effectiveH1Px * 1.18)}px`,
            }}
            className="font-bold leading-tight max-w-[85%]"
          >
            {interpolateSmartFields(page.title || config.name, smartFields, pageNumber, totalPages)}
          </h2>
          <p style={{ color: mutedHex }} className="text-[0.95em] max-w-[78%]">
            {page.subtitle || config.description}
          </p>
          <div style={{ backgroundColor: accent }} className="w-16 h-1 rounded-full mt-1" />
        </div>
      );
    }

    if (page?.kind === 'visuals' && page.sample_chart) {
      return (
        <div className="flex flex-col gap-3">
          <h2 style={{ fontFamily: headingFont, color: accent, fontSize: `${effectiveH1Px}px` }} className="font-bold">
            {numPrefix(2)}
            {page.title}
          </h2>
          <div style={{ borderColor: `${mutedHex}44` }} className="border rounded p-2.5 flex flex-col gap-1.5">
            <div className="font-semibold text-[0.85em]">{page.sample_chart.title}</div>
            {page.sample_chart.labels.map((lbl, i) => (
              <div key={lbl} className="grid grid-cols-[72px_1fr_32px] items-center gap-2 text-[0.78em]">
                <span>{lbl}</span>
                <div className="h-2.5 rounded bg-black/5 overflow-hidden">
                  <div
                    style={{
                      width: `${page.sample_chart!.values[i]}%`,
                      backgroundColor: i % 2 === 0 ? accent : headingHex,
                    }}
                    className="h-full rounded"
                  />
                </div>
                <span className="tabular-nums text-right">{page.sample_chart!.values[i]}%</span>
              </div>
            ))}
          </div>
          {page.sample_flow && (
            <div style={{ backgroundColor: calloutBg }} className="rounded p-2 flex flex-wrap items-center justify-center gap-1.5 text-[0.78em]">
              {page.sample_flow.map((step, idx) => (
                <span key={step} className="inline-flex items-center gap-1.5">
                  <span style={{ borderColor: accent }} className="px-2 py-0.5 border rounded bg-white">
                    {step}
                  </span>
                  {idx < page.sample_flow!.length - 1 && <span aria-hidden="true">→</span>}
                </span>
              ))}
            </div>
          )}
        </div>
      );
    }

    const contentNodes = (
      <div
        style={{
          columnCount: columns === 2 ? 2 : 1,
          columnGap: columns === 2 ? (compact ? '5px' : '18px') : undefined,
        }}
        className="w-full"
      >
        {activeBlocks.slice(0, compact ? 4 : 10).map((rawBlk, bIdx) => {
          const bType = String(rawBlk.type || 'paragraph');
          const bText = interpolateSmartFields(
            String(rawBlk.text || ''),
            { title: config.name, ...smartFields },
            pageNumber,
            totalPages,
          );
          if (bType === 'cover_page') return null;

          if (bType === 'heading') {
            const lvl = Number(rawBlk.level || 2);
            return (
              <div
                key={String(rawBlk.id || bIdx)}
                style={{
                  fontFamily: headingFont,
                  color: lvl === 1 ? accent : headingHex,
                  fontSize: `${lvl === 1 ? effectiveH1Px * 0.85 : effectiveH2Px}px`,
                  marginTop: compact ? '2px' : '8px',
                  marginBottom: compact ? '1px' : '3px',
                  breakAfter: 'avoid',
                }}
                className="font-bold leading-snug"
              >
                {numPrefix(bIdx + 1)}
                {bText}
              </div>
            );
          }

          if (bType === 'table' && Array.isArray(rawBlk.rows)) {
            const rows = (rawBlk.rows as string[][]).slice(0, compact ? 3 : 7);
            const borderCls =
              tableVariant === 'grid' || tableVariant === 'ledger-double'
                ? 'border'
                : tableVariant === 'minimal'
                  ? ''
                  : 'border-b';
            return (
              <table
                key={String(rawBlk.id || bIdx)}
                style={{
                  fontSize: compact ? '0.68em' : '0.82em',
                  borderColor: `${mutedHex}55`,
                  marginBottom: `${Math.round(paraAfterPt * ptScale)}px`,
                }}
                className="w-full border-collapse text-left break-inside-avoid"
              >
                <tbody>
                  {rows.map((r, ri) => (
                    <tr
                      key={ri}
                      style={{
                        backgroundColor:
                          ri === 0
                            ? tableHeaderBg
                            : tableVariant === 'striped' && ri % 2 === 1
                              ? `${calloutBg}80`
                              : undefined,
                        fontWeight: ri === 0 ? 600 : 400,
                      }}
                    >
                      {r.slice(0, 4).map((cell, ci) => (
                        <td
                          key={ci}
                          style={{ borderColor: `${mutedHex}44` }}
                          className={`${borderCls} ${compact ? 'px-0.5 py-[1px]' : 'px-1.5 py-1'}`}
                        >
                          {interpolateSmartFields(String(cell), smartFields, pageNumber, totalPages)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          }

          if (bType === 'callout') {
            return (
              <div
                key={String(rawBlk.id || bIdx)}
                style={{
                  backgroundColor: calloutBg,
                  borderLeft: `${compact ? 2 : 3}px solid ${accent}`,
                  marginBottom: `${Math.round(paraAfterPt * ptScale)}px`,
                }}
                className={`${compact ? 'p-1 text-[0.72em]' : 'p-2 rounded-r text-[0.86em]'} break-inside-avoid`}
              >
                {bText}
              </div>
            );
          }

          if ((bType === 'bullet_list' || bType === 'numbered_list') && Array.isArray(rawBlk.items)) {
            const ListTag = bType === 'numbered_list' ? 'ol' : 'ul';
            return (
              <ListTag
                key={String(rawBlk.id || bIdx)}
                style={{ marginBottom: `${Math.round(paraAfterPt * ptScale)}px` }}
                className={`${
                  bType === 'numbered_list' ? 'list-decimal' : 'list-disc'
                } ${compact ? 'pl-2.5 text-[0.75em]' : 'pl-4 text-[0.92em]'}`}
              >
                {(rawBlk.items as string[]).slice(0, compact ? 2 : 5).map((it, li) => (
                  <li key={li}>{it}</li>
                ))}
              </ListTag>
            );
          }

          if (bType === 'footnote') {
            return (
              <div
                key={String(rawBlk.id || bIdx)}
                style={{ color: mutedHex, borderTop: `1px solid ${mutedHex}44` }}
                className={compact ? 'mt-1 pt-0.5 text-[0.65em]' : 'mt-2 pt-1 text-[0.76em]'}
              >
                Note: {bText}
              </div>
            );
          }

          return (
            <p
              key={String(rawBlk.id || bIdx)}
              style={{
                marginBottom: `${Math.max(2, Math.round(paraAfterPt * ptScale))}px`,
                lineHeight: String(lineH),
              }}
              className={compact ? 'text-[0.8em] leading-snug' : ''}
            >
              {bText}
            </p>
          );
        })}
      </div>
    );

    if (archetype === 'left-sidebar' || archetype === 'right-sidebar') {
      const rail = (
        <aside
          style={{ backgroundColor: calloutBg, borderColor: `${accent}30` }}
          className={`border rounded ${compact ? 'p-1 text-[0.68em]' : 'p-2.5 text-[0.82em]'} flex flex-col gap-1`}
        >
          <div style={{ color: accent }} className="font-semibold uppercase tracking-wide text-[0.8em]">
            {archetype === 'left-sidebar' ? 'Key Details' : 'Highlights'}
          </div>
          <div style={{ color: mutedHex }}>
            {smartFields.organisation || '{{organisation}}'}
          </div>
          <div style={{ color: mutedHex }}>{smartFields.author || '{{author}}'}</div>
        </aside>
      );
      return (
        <div
          className={`grid ${
            archetype === 'left-sidebar' ? 'grid-cols-[28%_1fr]' : 'grid-cols-[1fr_28%]'
          } ${compact ? 'gap-1.5' : 'gap-4'} items-start`}
        >
          {archetype === 'left-sidebar' ? (
            <>
              {rail}
              <div>{contentNodes}</div>
            </>
          ) : (
            <>
              <div>{contentNodes}</div>
              {rail}
            </>
          )}
        </div>
      );
    }

    return contentNodes;
  };

  return (
    <article
      data-page-aspect={isLandscape ? '297/210' : '210/297'}
      data-archetype={archetype}
      style={{
        width: `${baseWidthPx}px`,
        height: `${baseHeightPx}px`,
        paddingTop: `${padTop}px`,
        paddingRight: `${padRight}px`,
        paddingBottom: `${padBottom}px`,
        paddingLeft: `${padLeft}px`,
        backgroundColor: paperBg,
        fontFamily: bodyFont,
        fontSize: `${effectiveBodyPx}px`,
        color: textHex,
        transform: scale === 1 ? undefined : `scale(${scale})`,
        transformOrigin: 'top left',
        ...frameStyle,
      }}
      className="document-page border border-light-outline-variant rounded-sm select-text"
    >
      {showHeader && (
        <div
          style={{ color: mutedHex, borderColor: `${mutedHex}35` }}
          className={`flex items-center justify-between border-b shrink-0 ${
            compact ? 'pb-0.5 mb-1 text-[5px]' : 'pb-1.5 mb-2.5 text-[10px]'
          }`}
        >
          <span className="truncate max-w-[75%]">{headerText}</span>
          <span>{isLandscape ? 'A4 Landscape' : 'A4'}</span>
        </div>
      )}

      <div className="document-page-content overflow-hidden">
        {page?.kind !== 'cover' &&
          renderTitleBanner(
            page?.title || config.name,
            compact ? undefined : page?.subtitle || config.description,
          )}
        {renderBodyFlow()}
      </div>

      {renderFooter && (
        <div
          style={{ color: mutedHex, borderColor: `${mutedHex}35` }}
          className={`mt-auto border-t flex items-center justify-between shrink-0 ${
            compact ? 'pt-0.5 text-[5px]' : 'pt-1.5 text-[10px]'
          }`}
        >
          <span className="truncate max-w-[75%]">{footerText}</span>
          <span className="tabular-nums">
            {pageNumber} / {totalPages}
          </span>
        </div>
      )}
    </article>
  );
}
