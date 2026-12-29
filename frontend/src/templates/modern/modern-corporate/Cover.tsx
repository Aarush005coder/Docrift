import { PageFrame } from '../../shared/PageFrame';
import { ArchitectureElevationSvg } from '../../shared/Shapes';
import { ImageSlot, TextSlot } from '../../shared/Slots';
import type { TemplateRenderProps } from '../../shared/types';

export function ModernCorporateCover({
  tokens,
  content,
  isThumbnail = false,
  editable,
  onEditField,
}: TemplateRenderProps) {
  const pad = isThumbnail ? 28 : 48;
  const titleLines = content.coverTitle.split('\n');

  return (
    <PageFrame tokens={tokens} isThumbnail={isThumbnail}>
      <div
        style={{ padding: `${pad}px` }}
        className="w-full h-full flex flex-col justify-between box-border"
      >
        {/* Top bar: Tiny 7pt address left, light 24pt two-line title right */}
        <div className="flex items-start justify-between gap-8">
          <div
            style={{
              color: tokens.colors.muted,
              fontSize: '9.5px',
              lineHeight: 1.5,
              letterSpacing: '0.06em',
            }}
            className="uppercase shrink-0 pt-1"
          >
            {content.addressLines.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>

          <div className="text-right max-w-[330px]">
            <TextSlot
              field="coverTitle"
              value={titleLines[0] || content.coverTitle}
              editable={editable}
              onEditField={onEditField}
              style={{
                fontFamily: `"${tokens.fonts.heading}", sans-serif`,
                fontSize: '30px',
                fontWeight: 300,
                lineHeight: 1.15,
                color: tokens.colors.ink,
                letterSpacing: '-0.02em',
              }}
            />
            {titleLines[1] && (
              <div
                style={{
                  fontFamily: `"${tokens.fonts.heading}", sans-serif`,
                  fontSize: '30px',
                  fontWeight: 300,
                  lineHeight: 1.15,
                  color: tokens.colors.ink,
                  letterSpacing: '-0.02em',
                }}
              >
                {titleLines[1]}
              </div>
            )}
          </div>
        </div>

        {/* Vast intentional empty space (Architecture Report signature) */}
        <div className="flex-1" />

        {/* Middle-to-lower: Left-aligned Prepared For + tiny metadata table, zero boxes */}
        <div className="flex flex-col gap-5 mb-6">
          <div style={{ fontSize: '11px', lineHeight: 1.55 }}>
            <div style={{ color: tokens.colors.muted, fontSize: '9.5px' }} className="uppercase tracking-wider mb-1">
              {content.recipientLines[0] || 'Prepared for'}
            </div>
            <div className="font-medium">{content.recipientLines[1]}</div>
            <div style={{ color: tokens.colors.muted }}>{content.recipientLines[2]}</div>
          </div>

          <table className="w-[290px] border-collapse" style={{ fontSize: '10px' }}>
            <tbody>
              {content.metadataRows.map(([label, val]) => (
                <tr key={label} style={{ borderTop: `1px solid ${tokens.colors.rule}` }}>
                  <td style={{ color: tokens.colors.muted }} className="py-1.5 pr-4 w-[95px]">
                    {label}
                  </td>
                  <td className="py-1.5 font-normal">{val}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Lower 40%: Large architectural visual filling content width */}
        <ImageSlot className="w-full h-[310px]">
          <ArchitectureElevationSvg
            ink={tokens.colors.ink}
            muted={tokens.colors.muted}
            surface={tokens.colors.surface}
          />
        </ImageSlot>
      </div>
    </PageFrame>
  );
}
