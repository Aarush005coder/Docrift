import { PageFrame } from '../../shared/PageFrame';
import { TextSlot } from '../../shared/Slots';
import type { TemplateRenderProps } from '../../shared/types';

export function SwissGridCover({
  tokens,
  content,
  isThumbnail = false,
  editable,
  onEditField,
}: TemplateRenderProps) {
  const titleLines = content.coverTitle.split('\n');

  return (
    <PageFrame tokens={tokens} isThumbnail={isThumbnail}>
      {/* Subtle visible 12-column guide hairlines */}
      <div className="absolute inset-0 px-[34px] grid grid-cols-12 gap-2 pointer-events-none opacity-25">
        {Array.from({ length: 12 }).map((_, i) => (
          <div key={i} className="border-l border-[#C9CDD4] h-full last:border-r" />
        ))}
      </div>

      <div className="relative w-full h-full p-[34px] flex flex-col justify-between box-border">
        {/* Top Row: Bold Swiss Red Square left (Cols 1-4) + Metadata top-right (Cols 9-12) */}
        <div className="grid grid-cols-12 gap-2 items-start">
          <div className="col-span-4">
            <div
              style={{ backgroundColor: tokens.colors.accent }}
              className="w-[148px] h-[148px] flex items-end p-3 text-white font-bold text-[12px] tracking-widest uppercase"
            >
              {content.issueOrRef}
            </div>
          </div>
          <div
            className="col-span-8 grid grid-cols-2 gap-3 pt-1 text-[9.5px] uppercase tracking-wider"
            style={{ borderTop: `2px solid ${tokens.colors.ink}` }}
          >
            <div>
              <div style={{ color: tokens.colors.muted }}>AUTHORITY</div>
              <div className="font-bold mt-0.5">{content.authorOrSender}</div>
            </div>
            <div className="text-right">
              <div style={{ color: tokens.colors.muted }}>YEAR</div>
              <div className="font-bold mt-0.5">{content.dateLabel}</div>
            </div>
          </div>
        </div>

        {/* Flush-left huge sans title anchored strictly at Cols 4-12 */}
        <div className="grid grid-cols-12 gap-2 my-auto">
          <div className="col-span-3 pt-3">
            <div className="w-full h-[2px] bg-[#111111]" />
            <div className="text-[9px] uppercase tracking-widest mt-2 font-bold" style={{ color: tokens.colors.accent }}>
              INTERNATIONAL STYLE
            </div>
          </div>
          <div className="col-span-9">
            <TextSlot
              field="coverTitle"
              value={titleLines[0] || content.coverTitle}
              editable={editable}
              onEditField={onEditField}
              style={{
                fontFamily: `"${tokens.fonts.heading}", sans-serif`,
                fontSize: '54px',
                fontWeight: 700,
                lineHeight: 0.96,
                letterSpacing: '-0.03em',
                color: tokens.colors.ink,
              }}
            />
            {titleLines.slice(1).map((line, i) => (
              <div
                key={i}
                style={{
                  fontFamily: `"${tokens.fonts.heading}", sans-serif`,
                  fontSize: '54px',
                  fontWeight: 700,
                  lineHeight: 0.96,
                  letterSpacing: '-0.03em',
                  color: tokens.colors.ink,
                }}
              >
                {line}
              </div>
            ))}
            <p className="mt-4 text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: tokens.colors.muted }}>
              {content.coverSubtitle}
            </p>
          </div>
        </div>

        {/* Lower 12-col metadata matrix snapped cleanly to black rules */}
        <div className="grid grid-cols-12 gap-2 pt-3" style={{ borderTop: `2px solid ${tokens.colors.ink}` }}>
          {content.metadataRows.map(([k, v]) => (
            <div key={k} className="col-span-4 text-[9.5px] uppercase tracking-wider">
              <div style={{ color: tokens.colors.muted }}>{k}</div>
              <div className="font-bold mt-0.5">{v}</div>
            </div>
          ))}
        </div>
      </div>
    </PageFrame>
  );
}
