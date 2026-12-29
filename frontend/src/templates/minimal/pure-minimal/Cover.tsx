import { PageFrame } from '../../shared/PageFrame';
import { TextSlot } from '../../shared/Slots';
import type { TemplateRenderProps } from '../../shared/types';

export function PureMinimalCover({
  tokens,
  content,
  isThumbnail = false,
  editable,
  onEditField,
}: TemplateRenderProps) {
  // Exact spec: "only a small title top-left and date bottom-left. Inter."
  return (
    <PageFrame tokens={tokens} isThumbnail={isThumbnail}>
      <div className="w-full h-full p-[62px] flex flex-col justify-between box-border">
        <TextSlot
          field="coverTitle"
          value={content.coverTitle}
          editable={editable}
          onEditField={onEditField}
          style={{
            fontFamily: `"${tokens.fonts.heading}", sans-serif`,
            fontSize: '18px',
            fontWeight: 400,
            color: tokens.colors.ink,
            letterSpacing: '-0.01em',
          }}
        />

        <div className="flex-1" />

        <TextSlot
          field="dateLabel"
          value={content.dateLabel}
          editable={editable}
          onEditField={onEditField}
          style={{
            fontSize: '11.5px',
            color: tokens.colors.muted,
          }}
        />
      </div>
    </PageFrame>
  );
}
