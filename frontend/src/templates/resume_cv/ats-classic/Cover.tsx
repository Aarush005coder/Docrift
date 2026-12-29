import { PageFrame } from '../../shared/PageFrame';
import { TextSlot } from '../../shared/Slots';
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

export function AtsClassicCover({
  tokens,
  content,
  isThumbnail = false,
  editable,
  onEditField,
}: TemplateRenderProps) {
  return (
    <PageFrame tokens={tokens} isThumbnail={isThumbnail}>
      <div className="w-full h-full px-[44px] py-[40px] flex flex-col justify-between box-border">
        <div className="flex flex-col gap-4">
          {/* Centered uppercase nameplate + 1-line contact bar */}
          <div className="text-center pb-2">
            <TextSlot
              field="coverTitle"
              value={content.coverTitle}
              editable={editable}
              onEditField={onEditField}
              style={{
                fontFamily: `"${tokens.fonts.heading}", sans-serif`,
                fontSize: '23px',
                fontWeight: 700,
                letterSpacing: '0.06em',
                color: tokens.colors.ink,
              }}
              className="uppercase"
            />
            <div className="text-[10.5px] mt-1.5" style={{ color: tokens.colors.muted }}>
              {content.coverSubtitle}
            </div>
          </div>

          {/* SUMMARY */}
          <section>
            <AtsSectionHeading title="Summary" ruleColor={tokens.colors.rule} />
            <p className="text-[11px] leading-[1.48]">{content.paragraphs[0]}</p>
          </section>

          {/* EXPERIENCE */}
          <section>
            <AtsSectionHeading title="Experience" ruleColor={tokens.colors.rule} />
            <div className="flex flex-col gap-3">
              <div>
                <div className="flex justify-between items-baseline text-[11px] font-bold">
                  <span>{content.metadataRows[0]?.[0]}</span>
                  <span className="font-normal text-[10px]" style={{ color: tokens.colors.muted }}>
                    {content.metadataRows[0]?.[1]}
                  </span>
                </div>
                <ul className="list-disc pl-5 mt-1 space-y-1 text-[10.5px] leading-[1.45]">
                  {content.bullets.map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              </div>

              <div>
                <div className="flex justify-between items-baseline text-[11px] font-bold">
                  <span>{content.metadataRows[1]?.[0]}</span>
                  <span className="font-normal text-[10px]" style={{ color: tokens.colors.muted }}>
                    {content.metadataRows[1]?.[1]}
                  </span>
                </div>
                <ul className="list-disc pl-5 mt-1 space-y-1 text-[10.5px] leading-[1.45]">
                  <li>Built multi-tenant REST APIs serving real-time analytics across 40+ enterprise accounts.</li>
                  <li>Automated schema migrations and zero-downtime release pipelines across PostgreSQL clusters.</li>
                </ul>
              </div>
            </div>
          </section>

          {/* EDUCATION */}
          <section>
            <AtsSectionHeading title="Education" ruleColor={tokens.colors.rule} />
            <div className="flex justify-between items-baseline text-[11px]">
              <div>
                <strong>B.Tech in Computer Science &amp; Engineering</strong> — National Institute of Technology
              </div>
              <span className="text-[10px]" style={{ color: tokens.colors.muted }}>
                2016 – 2020
              </span>
            </div>
          </section>

          {/* SKILLS */}
          <section>
            <AtsSectionHeading title="Technical Skills" ruleColor={tokens.colors.rule} />
            <div className="text-[10.5px] leading-[1.5]">
              <strong>Languages:</strong> Python, TypeScript, SQL · <strong>Frameworks:</strong> Django, DRF, React, Vite ·{' '}
              <strong>Document &amp; Infra:</strong> OpenXML, LibreOffice, Docker, Pytest, Playwright
            </div>
          </section>
        </div>

        <div className="text-right text-[9.5px]" style={{ color: tokens.colors.muted }}>
          ATS Single-Column Standard · Page 1
        </div>
      </div>
    </PageFrame>
  );
}
