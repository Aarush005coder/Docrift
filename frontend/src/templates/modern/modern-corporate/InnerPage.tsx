import { PageFrame } from '../../shared/PageFrame';
import { ArchitecturalSectionSvg } from '../../shared/Shapes';
import { ImageSlot } from '../../shared/Slots';
import type { TemplateRenderProps } from '../../shared/types';

export function ModernCorporateInnerPage({
  tokens,
  content,
  pageKind = 'text',
  pageNumber = 2,
  isThumbnail = false,
}: TemplateRenderProps) {
  if (pageKind === 'visual') {
    return (
      <PageFrame tokens={tokens} isThumbnail={isThumbnail}>
        <div className="w-full h-full p-[48px] flex flex-col justify-between box-border">
          <div className="flex items-center justify-between text-[9.5px]" style={{ color: tokens.colors.muted }}>
            <span className="uppercase tracking-widest">02 · SCHEDULE &amp; SECTION</span>
            <span>{content.issueOrRef}</span>
          </div>

          <div className="my-6 flex flex-col gap-5">
            <h2
              style={{
                fontFamily: `"${tokens.fonts.heading}", sans-serif`,
                fontSize: '20px',
                fontWeight: 300,
                letterSpacing: '-0.015em',
              }}
            >
              {content.tableTitle}
            </h2>

            <table className="w-full border-collapse text-[11px] text-left">
              <thead>
                <tr style={{ borderBottom: `1.5px solid ${tokens.colors.ink}`, color: tokens.colors.muted }}>
                  {content.tableHeaders.map((h) => (
                    <th key={h} className="py-2 pr-4 font-normal text-[9.5px] uppercase tracking-wider">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {content.tableRows.map((row, idx) => (
                  <tr key={idx} style={{ borderBottom: `1px solid ${tokens.colors.rule}` }}>
                    {row.map((cell, ci) => (
                      <td key={ci} className={`py-2.5 pr-4 ${ci === 0 ? 'font-mono text-[10px]' : ''}`}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-2">
            <ImageSlot className="w-full h-[220px]">
              <ArchitecturalSectionSvg ink={tokens.colors.ink} surface={tokens.colors.surface} />
            </ImageSlot>
            <div style={{ color: tokens.colors.muted, fontSize: '9.5px' }}>{content.figureCaption}</div>
          </div>

          <div className="flex items-center justify-between text-[9.5px]" style={{ color: tokens.colors.muted }}>
            <span>0{pageNumber}</span>
            <span>{content.authorOrSender}</span>
          </div>
        </div>
      </PageFrame>
    );
  }

  // Asymmetric spacious offset column (34% empty left index gutter, 66% light narrative)
  return (
    <PageFrame tokens={tokens} isThumbnail={isThumbnail}>
      <div className="w-full h-full p-[48px] flex flex-col justify-between box-border">
        <div className="flex justify-end text-[9.5px]" style={{ color: tokens.colors.muted }}>
          <span className="uppercase tracking-widest">{content.coverSubtitle}</span>
        </div>

        <div className="grid grid-cols-[150px_1fr] gap-8 my-auto items-start">
          <div style={{ color: tokens.colors.muted }} className="pt-2">
            <div className="text-[28px] font-light text-[#1C1E24] leading-none mb-2">
              {content.sectionOneNumber}
            </div>
            <div className="text-[9.5px] uppercase tracking-wider leading-relaxed">
              {content.dateLabel}
            </div>
          </div>

          <div className="flex flex-col gap-5">
            <h2
              style={{
                fontFamily: `"${tokens.fonts.heading}", sans-serif`,
                fontSize: '21px',
                fontWeight: 300,
                lineHeight: 1.25,
              }}
            >
              {content.sectionOneTitle}
            </h2>
            {content.paragraphs.map((p, i) => (
              <p key={i} className="text-[12.5px] leading-[1.68]" style={{ color: tokens.colors.ink }}>
                {p}
              </p>
            ))}
            <ul className="pl-4 list-disc space-y-2 text-[11.5px] leading-relaxed" style={{ color: tokens.colors.muted }}>
              {content.bullets.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          </div>
        </div>

        <div className="flex items-center justify-between text-[9.5px]" style={{ color: tokens.colors.muted }}>
          <span>0{pageNumber}</span>
          <span>{content.issueOrRef}</span>
        </div>
      </div>
    </PageFrame>
  );
}
