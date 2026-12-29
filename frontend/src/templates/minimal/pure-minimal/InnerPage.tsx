import { PageFrame } from '../../shared/PageFrame';
import type { TemplateRenderProps } from '../../shared/types';

export function PureMinimalInnerPage({
  tokens,
  content,
  pageKind = 'text',
  pageNumber = 2,
  isThumbnail = false,
}: TemplateRenderProps) {
  if (pageKind === 'visual') {
    return (
      <PageFrame tokens={tokens} isThumbnail={isThumbnail}>
        <div className="w-full h-full px-[86px] py-[78px] flex flex-col justify-between box-border">
          <div className="flex-1 flex flex-col justify-center gap-10">
            <div>
              <h2 className="text-[15px] font-medium mb-6" style={{ color: tokens.colors.ink }}>
                {content.tableTitle}
              </h2>
              <table className="w-full border-collapse text-[11px] text-left">
                <thead>
                  <tr style={{ borderBottom: `1px solid ${tokens.colors.rule}`, color: tokens.colors.muted }}>
                    {content.tableHeaders.map((h) => (
                      <th key={h} className="pb-2.5 font-normal">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {content.tableRows.map((row, i) => (
                    <tr key={i} style={{ borderBottom: `1px solid #F4F4F5` }}>
                      {row.map((c, ci) => (
                        <td key={ci} className="py-3">
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pt-4">
              <svg viewBox="0 0 400 70" className="w-full h-[70px]" aria-hidden="true">
                <polyline
                  fill="none"
                  stroke={tokens.colors.ink}
                  strokeWidth="1.3"
                  points="10,55 130,38 260,44 390,18"
                />
              </svg>
              <p className="text-[10px] mt-2" style={{ color: tokens.colors.muted }}>
                {content.figureCaption}
              </p>
            </div>
          </div>

          <div className="text-center text-[10px]" style={{ color: tokens.colors.muted }}>
            {pageNumber}
          </div>
        </div>
      </PageFrame>
    );
  }

  return (
    <PageFrame tokens={tokens} isThumbnail={isThumbnail}>
      <div className="w-full h-full px-[96px] py-[82px] flex flex-col justify-between box-border">
        <div className="my-auto flex flex-col gap-6">
          <h2 className="text-[17px] font-medium tracking-tight" style={{ color: tokens.colors.ink }}>
            {content.sectionOneTitle}
          </h2>
          {content.paragraphs.map((p, i) => (
            <p key={i} className="text-[12.5px] leading-[1.72]" style={{ color: tokens.colors.ink }}>
              {p}
            </p>
          ))}
          <ul className="space-y-2 text-[11.5px] leading-relaxed pl-4 list-disc" style={{ color: tokens.colors.muted }}>
            {content.bullets.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        </div>

        <div className="text-center text-[10px]" style={{ color: tokens.colors.muted }}>
          {pageNumber}
        </div>
      </div>
    </PageFrame>
  );
}
