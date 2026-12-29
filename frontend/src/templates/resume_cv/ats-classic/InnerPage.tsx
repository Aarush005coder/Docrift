import { PageFrame } from '../../shared/PageFrame';
import type { TemplateRenderProps } from '../../shared/types';

function AtsSectionHeading({ title, ruleColor }: { title: string; ruleColor: string }) {
  return (
    <h2
      style={{ borderBottom: `1.5px solid ${ruleColor}` }}
      className="pb-1 mb-2.5 text-[11px] font-bold uppercase tracking-[0.08em]"
    >
      {title}
    </h2>
  );
}

export function AtsClassicInnerPage({
  tokens,
  content,
  pageKind = 'text',
  pageNumber = 2,
  isThumbnail = false,
}: TemplateRenderProps) {
  if (pageKind === 'visual') {
    return (
      <PageFrame tokens={tokens} isThumbnail={isThumbnail}>
        <div className="w-full h-full px-[44px] py-[40px] flex flex-col justify-between box-border">
          <div className="flex flex-col gap-5">
            <div className="flex justify-between items-baseline text-[10px] pb-2 border-b border-[#E5E7EB]" style={{ color: tokens.colors.muted }}>
              <span className="font-bold text-[#111827] uppercase tracking-wider">{content.authorOrSender}</span>
              <span>Page {pageNumber}</span>
            </div>

            <section>
              <AtsSectionHeading title={content.tableTitle} ruleColor={tokens.colors.rule} />
              <table className="w-full border-collapse text-[10.5px] text-left">
                <thead>
                  <tr style={{ borderBottom: `1.5px solid ${tokens.colors.rule}` }}>
                    {content.tableHeaders.map((h) => (
                      <th key={h} className="py-2 pr-3 font-bold uppercase text-[9.5px]">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {content.tableRows.map((row, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid #D1D5DB' }}>
                      {row.map((cell, ci) => (
                        <td key={ci} className="py-2.5 pr-3">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section>
              <AtsSectionHeading title="Selected Publications & Talks" ruleColor={tokens.colors.rule} />
              <ul className="list-disc pl-5 space-y-2 text-[10.5px] leading-[1.45]">
                <li>Mehta A. &quot;Deterministic A4 Document Serialization Pipelines.&quot; Systems Conf 2025.</li>
                <li>Mehta A. &quot;Zero-Loss Style Application over Versioned Block Trees.&quot; Engineering Review 2024.</li>
              </ul>
            </section>
          </div>

          <div className="text-right text-[9.5px]" style={{ color: tokens.colors.muted }}>
            Selectable Pure Text · Page {pageNumber}
          </div>
        </div>
      </PageFrame>
    );
  }

  return (
    <PageFrame tokens={tokens} isThumbnail={isThumbnail}>
      <div className="w-full h-full px-[44px] py-[40px] flex flex-col justify-between box-border">
        <div className="flex flex-col gap-5">
          <div className="flex justify-between items-baseline text-[10px] pb-2 border-b border-[#E5E7EB]" style={{ color: tokens.colors.muted }}>
            <span className="font-bold text-[#111827] uppercase tracking-wider">{content.authorOrSender}</span>
            <span>Page {pageNumber}</span>
          </div>

          <section>
            <AtsSectionHeading title={content.sectionOneTitle} ruleColor={tokens.colors.rule} />
            <p className="text-[11px] leading-[1.52] mb-3">{content.paragraphs[1]}</p>
            <ul className="list-disc pl-5 space-y-2 text-[10.5px] leading-[1.48]">
              {content.bullets.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          </section>

          <section>
            <AtsSectionHeading title="Open Source & Leadership" ruleColor={tokens.colors.rule} />
            <div className="flex justify-between items-baseline text-[11px] font-bold">
              <span>DOCRIFT OPEN LAYOUT SUITE — Core Maintainer</span>
              <span className="font-normal text-[10px]" style={{ color: tokens.colors.muted }}>
                2024 – Present
              </span>
            </div>
            <ul className="list-disc pl-5 mt-1.5 space-y-1.5 text-[10.5px] leading-[1.48]">
              <li>Maintained reproducible Word/LibreOffice typography mappings ensuring identical metrics across desktop engines.</li>
              <li>Published regression benchmarks verifying sub-second client rendering on 100+ page templates.</li>
            </ul>
          </section>
        </div>

        <div className="text-right text-[9.5px]" style={{ color: tokens.colors.muted }}>
          ATS Single-Column Standard · Page {pageNumber}
        </div>
      </div>
    </PageFrame>
  );
}
