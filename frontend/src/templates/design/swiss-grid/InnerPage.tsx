import { PageFrame } from '../../shared/PageFrame';
import type { TemplateRenderProps } from '../../shared/types';

export function SwissGridInnerPage({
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
          <div className="grid grid-cols-12 gap-2 items-center pb-2" style={{ borderBottom: `2px solid ${tokens.colors.ink}` }}>
            <div className="col-span-9 text-[9.5px] font-bold uppercase tracking-widest">
              {content.tableTitle}
            </div>
            <div className="col-span-3 flex justify-end">
              <span
                style={{ backgroundColor: tokens.colors.accent }}
                className="px-2 py-0.5 text-white font-bold text-[10px]"
              >
                0{pageNumber}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-12 gap-4 my-auto">
            <div className="col-span-12">
              <table className="w-full border-collapse text-[10.5px] text-left">
                <thead>
                  <tr style={{ borderBottom: `2px solid ${tokens.colors.ink}` }}>
                    {content.tableHeaders.map((h) => (
                      <th key={h} className="py-2 pr-3 font-bold uppercase text-[9px] tracking-wider">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {content.tableRows.map((row, ri) => (
                    <tr key={ri} style={{ borderBottom: '1px solid #D1D5DB' }}>
                      {row.map((c, ci) => (
                        <td key={ci} className={`py-2.5 pr-3 ${ci === 0 ? 'font-bold' : ''}`}>
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="col-span-12 pt-5" style={{ borderTop: `1px solid ${tokens.colors.ink}` }}>
              <div className="text-[9.5px] font-bold uppercase tracking-widest mb-3" style={{ color: tokens.colors.accent }}>
                GRID MODULE DISTRIBUTION
              </div>
              <div className="grid grid-cols-12 gap-2 items-end h-[110px]">
                {[82, 46, 95, 64, 72, 58].map((val, idx) => (
                  <div key={idx} className="col-span-2 flex flex-col items-center gap-1 h-full justify-end">
                    <div
                      style={{
                        height: `${val}%`,
                        backgroundColor: idx % 2 === 0 ? tokens.colors.ink : tokens.colors.accent,
                      }}
                      className="w-full"
                    />
                    <span className="text-[8.5px] font-mono">M0{idx + 1}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-12 gap-2 pt-2 text-[8.5px] uppercase tracking-widest" style={{ borderTop: `1px solid ${tokens.colors.ink}`, color: tokens.colors.muted }}>
            <div className="col-span-9">{content.figureCaption}</div>
            <div className="col-span-3 text-right">SWISS-GRID 12</div>
          </div>
        </div>
      </PageFrame>
    );
  }

  // Strict 12-column text page: red section numeral cols 1-3, dual crisp columns 4-12
  return (
    <PageFrame tokens={tokens} isThumbnail={isThumbnail}>
      <div className="w-full h-full p-[34px] flex flex-col justify-between box-border">
        <div className="grid grid-cols-12 gap-2 pb-2" style={{ borderBottom: `2px solid ${tokens.colors.ink}` }}>
          <div className="col-span-8 text-[9px] font-bold uppercase tracking-widest">{content.issueOrRef}</div>
          <div className="col-span-4 text-right text-[9px] font-bold">PAGE 0{pageNumber}</div>
        </div>

        <div className="grid grid-cols-12 gap-3 pt-6 flex-1 items-start">
          <div className="col-span-3 flex flex-col gap-2">
            <div
              style={{ color: tokens.colors.accent, fontFamily: `"${tokens.fonts.heading}", sans-serif` }}
              className="text-[48px] font-bold leading-none"
            >
              {content.sectionOneNumber}
            </div>
            <div className="w-10 h-[3px] bg-[#111111]" />
            <div className="text-[9px] font-bold uppercase tracking-wider mt-1" style={{ color: tokens.colors.muted }}>
              SPECIFICATION NOTES
            </div>
          </div>

          <div className="col-span-9 flex flex-col gap-5">
            <h2
              style={{
                fontFamily: `"${tokens.fonts.heading}", sans-serif`,
                fontSize: '26px',
                lineHeight: 1.05,
                letterSpacing: '-0.02em',
              }}
              className="font-bold uppercase"
            >
              {content.sectionOneTitle}
            </h2>

            <div className="grid grid-cols-2 gap-4 pt-3 border-t border-[#111111]">
              <p className="text-[11px] leading-[1.48]">{content.paragraphs[0]}</p>
              <div className="flex flex-col gap-3">
                <p className="text-[11px] leading-[1.48]">{content.paragraphs[1]}</p>
                <ul className="space-y-1.5 text-[10px] list-disc pl-4" style={{ color: tokens.colors.muted }}>
                  {content.bullets.map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-12 gap-2 pt-2 text-[8.5px] uppercase tracking-widest" style={{ borderTop: `1px solid ${tokens.colors.ink}`, color: tokens.colors.muted }}>
          <div className="col-span-9">{content.authorOrSender}</div>
          <div className="col-span-3 text-right">0{pageNumber}</div>
        </div>
      </div>
    </PageFrame>
  );
}
