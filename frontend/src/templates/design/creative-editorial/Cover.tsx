import { PageFrame } from '../../shared/PageFrame';
import { EditorialGeometryBlock } from '../../shared/Shapes';
import { TextSlot } from '../../shared/Slots';
import type { TemplateRenderProps } from '../../shared/types';

export function CreativeEditorialCover({
  tokens,
  content,
  isThumbnail = false,
  editable,
  onEditField,
}: TemplateRenderProps) {
  return (
    <PageFrame tokens={tokens} isThumbnail={isThumbnail}>
      <div className="w-full h-full p-[34px] flex flex-col justify-between box-border text-left">
        {/* Huge condensed uppercase masthead across full width */}
        <div>
          <TextSlot
            field="coverTitle"
            value={content.coverTitle}
            editable={editable}
            onEditField={onEditField}
            style={{
              fontFamily: `"${tokens.fonts.heading}", sans-serif`,
              fontSize: '58px',
              fontWeight: 700,
              lineHeight: 0.92,
              letterSpacing: '-0.025em',
              color: tokens.colors.ink,
            }}
            className="uppercase tracking-tight"
          />

          {/* Thin subtitle bar: issue | divider | theme */}
          <div
            style={{
              borderTop: `2px solid ${tokens.colors.ink}`,
              borderBottom: `1px solid ${tokens.colors.ink}`,
              color: tokens.colors.ink,
            }}
            className="mt-2 py-1.5 flex items-center gap-3 text-[9.5px] font-semibold tracking-[0.14em] uppercase"
          >
            <span>{content.issueOrRef}</span>
            <span style={{ color: tokens.colors.accent }}>|</span>
            <span className="truncate">{content.coverSubtitle}</span>
            <span className="ml-auto" style={{ color: tokens.colors.muted }}>
              {content.dateLabel}
            </span>
          </div>
        </div>

        {/* Four uneven columns mixing subheads, short text & geometric artwork */}
        <div className="grid grid-cols-[1.15fr_0.9fr_1.25fr_0.8fr] gap-3.5 items-start flex-1 pt-5">
          {/* Col 1: Stacked uppercase subhead + narrow text */}
          <div className="flex flex-col gap-3">
            <div
              style={{ color: tokens.colors.accent }}
              className="text-[11px] font-bold uppercase tracking-[0.08em] leading-tight"
            >
              I. SPATIAL
              <br />
              CADENCE
            </div>
            <p className="text-[9.5px] leading-[1.45]" style={{ color: tokens.colors.ink }}>
              {content.paragraphs[0]}
            </p>
            <div className="pt-2 border-t" style={{ borderColor: tokens.colors.muted }}>
              <div className="text-[8.5px] font-bold uppercase tracking-wider" style={{ color: tokens.colors.muted }}>
                INDEX A1
              </div>
              <div className="text-[9.5px] mt-1 font-medium">{content.authorOrSender}</div>
            </div>
          </div>

          {/* Col 2: Outlined + crossing lines geometry block */}
          <div className="flex flex-col gap-3 pt-4">
            <EditorialGeometryBlock variant="cross" />
            <div className="text-[10px] font-bold uppercase leading-tight" style={{ color: tokens.colors.ink }}>
              II. FORM
              <br />
              NOTES
            </div>
            <p className="text-[8.8px] leading-[1.42]" style={{ color: tokens.colors.muted }}>
              {content.bullets[0]}
            </p>
          </div>

          {/* Col 3: Tall overlapping circles/lilac composition + pull fragment */}
          <div className="flex flex-col gap-3">
            <div
              style={{ backgroundColor: '#ECEAE3' }}
              className="p-2 border border-[#2B2D42]"
            >
              <EditorialGeometryBlock variant="circles" />
            </div>
            <p
              style={{ color: tokens.colors.accent, borderLeft: `3px solid ${tokens.colors.accent}` }}
              className="pl-2.5 text-[10.5px] font-semibold leading-snug"
            >
              {content.pullQuote}
            </p>
          </div>

          {/* Col 4: Narrowest rail — stacked subheads + solid squares block */}
          <div className="flex flex-col gap-3">
            <div
              style={{ backgroundColor: tokens.colors.ink, color: '#F5F5F0' }}
              className="p-2 text-[9px] font-bold uppercase tracking-wider leading-tight"
            >
              VOL. 04
              <br />
              PRINT LAB
            </div>
            <EditorialGeometryBlock variant="squares" />
            <div className="text-[8.5px] uppercase tracking-wider leading-relaxed" style={{ color: tokens.colors.ink }}>
              {content.metadataRows.map(([k, v]) => (
                <div key={k} className="py-1 border-b border-[#8D99AE]/40">
                  <div style={{ color: tokens.colors.muted }}>{k}</div>
                  <div className="font-semibold">{v}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom hairline footer left-aligned (nothing centered!) */}
        <div
          style={{ borderTop: `1px solid ${tokens.colors.ink}`, color: tokens.colors.ink }}
          className="pt-2 flex items-center justify-between text-[8.5px] uppercase tracking-[0.12em]"
        >
          <span>{content.authorOrSender}</span>
          <span>COVER PLATE · A4 210×297MM</span>
        </div>
      </div>
    </PageFrame>
  );
}
