import { PageFrame } from '../../shared/PageFrame';
import { EditorialGeometryBlock } from '../../shared/Shapes';
import type { TemplateRenderProps } from '../../shared/types';

export function CreativeEditorialInnerPage({
  tokens,
  content,
  pageKind = 'text',
  pageNumber = 2,
  isThumbnail = false,
}: TemplateRenderProps) {
  if (pageKind === 'visual') {
    return (
      <PageFrame tokens={tokens} isThumbnail={isThumbnail}>
        <div className="w-full h-full p-[34px] flex flex-col justify-between box-border">
          <div
            style={{ borderBottom: `1.5px solid ${tokens.colors.ink}` }}
            className="pb-1.5 flex items-center justify-between text-[9px] font-bold uppercase tracking-[0.14em]"
          >
            <span style={{ color: tokens.colors.accent }}>{content.issueOrRef} · DATA SPECIMENS</span>
            <span>0{pageNumber}</span>
          </div>

          <div className="grid grid-cols-[175px_1fr] gap-5 flex-1 pt-5 items-start">
            {/* Lilac sidebar index rail */}
            <div className="flex flex-col gap-4">
              <div style={{ backgroundColor: tokens.colors.surface }} className="p-3 text-[#2B2D42]">
                <div className="text-[9px] font-bold uppercase tracking-wider mb-1">Specimen Notes</div>
                <div className="text-[10.5px] leading-snug font-medium">{content.figureCaption}</div>
              </div>
              <EditorialGeometryBlock variant="cross" />
            </div>

            {/* Unruled asymmetric data table + violet proportion bars */}
            <div className="flex flex-col gap-5">
              <h2
                style={{
                  fontFamily: `"${tokens.fonts.heading}", sans-serif`,
                  fontSize: '24px',
                  fontWeight: 700,
                }}
                className="uppercase tracking-tight leading-none"
              >
                {content.tableTitle}
              </h2>

              <table className="w-full border-collapse text-[10px] text-left">
                <thead>
                  <tr style={{ backgroundColor: tokens.colors.ink, color: '#F5F5F0' }}>
                    {content.tableHeaders.map((h) => (
                      <th key={h} className="px-2 py-1.5 font-semibold text-[8.5px] tracking-wider uppercase">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {content.tableRows.map((row, ri) => (
                    <tr
                      key={ri}
                      style={{
                        borderBottom: `1px solid ${tokens.colors.muted}`,
                        backgroundColor: ri % 2 === 1 ? '#ECEBE4' : undefined,
                      }}
                    >
                      {row.map((c, ci) => (
                        <td key={ci} className="px-2 py-2">
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="border-t pt-3 flex flex-col gap-2" style={{ borderColor: tokens.colors.ink }}>
                <div className="text-[9px] font-bold uppercase tracking-wider" style={{ color: tokens.colors.accent }}>
                  COLUMN WEIGHT ALLOCATION (%)
                </div>
                {[42, 26, 32].map((pct, i) => (
                  <div key={i} className="grid grid-cols-[64px_1fr_32px] items-center gap-2 text-[9px] font-mono">
                    <span>TRACK 0{i + 1}</span>
                    <div className="h-3 bg-[#E3E1D9]">
                      <div
                        style={{
                          width: `${pct * 2}%`,
                          backgroundColor: i === 0 ? tokens.colors.ink : i === 1 ? tokens.colors.accent : tokens.colors.surface,
                        }}
                        className="h-full"
                      />
                    </div>
                    <span>{pct}%</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div
            style={{ borderTop: `1px solid ${tokens.colors.ink}` }}
            className="pt-2 flex justify-between text-[8.5px] uppercase tracking-widest"
          >
            <span>{content.coverTitle}</span>
            <span>PAGE 0{pageNumber}</span>
          </div>
        </div>
      </PageFrame>
    );
  }

  // Text Page: Asymmetric 3-column magazine spread + top violet drop band
  return (
    <PageFrame tokens={tokens} isThumbnail={isThumbnail}>
      <div className="w-full h-full p-[34px] flex flex-col justify-between box-border">
        <div
          style={{ borderBottom: `1.5px solid ${tokens.colors.ink}` }}
          className="pb-1.5 flex items-center justify-between text-[9px] font-bold uppercase tracking-[0.14em]"
        >
          <span>{content.coverTitle}</span>
          <span style={{ color: tokens.colors.accent }}>ESSAY · 0{pageNumber}</span>
        </div>

        <div className="pt-5 flex-1 flex flex-col gap-5">
          <div className="grid grid-cols-[80px_1fr] gap-4 items-baseline">
            <span
              style={{
                fontFamily: `"${tokens.fonts.heading}", sans-serif`,
                color: tokens.colors.accent,
                fontSize: '42px',
              }}
              className="font-bold leading-none"
            >
              {content.sectionOneNumber}
            </span>
            <h2
              style={{
                fontFamily: `"${tokens.fonts.heading}", sans-serif`,
                fontSize: '26px',
                lineHeight: 1.05,
              }}
              className="font-bold uppercase tracking-tight"
            >
              {content.sectionOneTitle}
            </h2>
          </div>

          {/* 3 Uneven Editorial Columns */}
          <div className="grid grid-cols-[1.25fr_1fr_0.9fr] gap-4 items-start pt-2 border-t border-[#2B2D42]">
            <p className="text-[10.5px] leading-[1.52] pr-2 border-r border-[#8D99AE]/50">
              {content.paragraphs[0]}
            </p>
            <div className="flex flex-col gap-3 pr-2 border-r border-[#8D99AE]/50">
              <p className="text-[10.5px] leading-[1.52]">{content.paragraphs[1]}</p>
              <p className="text-[10px] leading-[1.48]" style={{ color: tokens.colors.muted }}>
                {content.paragraphs[2]}
              </p>
            </div>
            <div className="flex flex-col gap-3">
              <EditorialGeometryBlock variant="squares" />
              <div
                style={{ backgroundColor: tokens.colors.ink, color: '#F5F5F0' }}
                className="p-2.5 text-[10px] leading-snug font-medium"
              >
                {content.pullQuote}
              </div>
              <ul className="space-y-1.5 text-[9px] list-square pl-3" style={{ color: tokens.colors.ink }}>
                {content.bullets.slice(0, 2).map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        <div
          style={{ borderTop: `1px solid ${tokens.colors.ink}`, color: tokens.colors.muted }}
          className="pt-2 flex justify-between text-[8.5px] uppercase tracking-widest"
        >
          <span>{content.issueOrRef}</span>
          <span>0{pageNumber}</span>
        </div>
      </div>
    </PageFrame>
  );
}
