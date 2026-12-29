import { getTemplateLayoutModule } from '../../templates/registry';
import { TemplateSheetRenderer } from './TemplateSheetRenderer';
import type { TemplateConfig } from './templateTypes';

/**
 * Renders the true-proportion A4 Cover thumbnail on a soft grey surface
 * with subtle diagonal light and realistic CSS-only shadow.
 */
export function TemplateThumbnail({
  config,
  name,
  slug,
  flat = false,
}: {
  config: TemplateConfig;
  name: string;
  slug?: string;
  flat?: boolean;
}) {
  const layoutModule = getTemplateLayoutModule(slug || config.slug || config.id);
  const isLandscape =
    (layoutModule?.tokens.orientation || config.page?.orientation || config.orientation) ===
    'landscape';

  const fullW = isLandscape ? 842 : 595;
  const fullH = isLandscape ? 595 : 842;
  const thumbW = isLandscape ? 216 : 154;
  const thumbH = isLandscape ? 153 : 218;
  const thumbScale = thumbW / fullW;

  const paperShadow = flat
    ? '0 0 0 1px rgba(15, 23, 42, 0.08)'
    : '0 2px 4px rgba(15, 23, 42, 0.06), 0 12px 24px -6px rgba(15, 23, 42, 0.16), 0 24px 40px -14px rgba(15, 23, 42, 0.11)';

  return (
    <div
      className="relative w-full h-full flex items-center justify-center py-6 px-4 select-none"
      style={{
        background: flat
          ? '#F3F4F6'
          : 'linear-gradient(135deg, #ECEEF2 0%, #E6E9EF 48%, #DCE0E7 100%)',
      }}
      aria-label={`${name} template thumbnail (${isLandscape ? 'A4 Landscape 297×210mm' : 'A4 Portrait 210×297mm'})`}
    >
      <div
        data-testid="template-a4-preview"
        data-page-aspect={isLandscape ? '297/210' : '210/297'}
        data-orientation={isLandscape ? 'landscape' : 'portrait'}
        data-has-bespoke={layoutModule ? 'true' : 'false'}
        style={{
          width: `${thumbW}px`,
          height: `${thumbH}px`,
          boxShadow: paperShadow,
        }}
        className="relative overflow-hidden bg-white rounded-[2px] shrink-0"
      >
        <div
          style={{
            width: `${fullW}px`,
            height: `${fullH}px`,
            transform: `scale(${thumbScale})`,
            transformOrigin: 'top left',
            pointerEvents: 'none',
          }}
        >
          {layoutModule ? (
            <layoutModule.Cover
              tokens={layoutModule.tokens}
              content={layoutModule.sample}
              pageKind="cover"
              pageNumber={1}
              totalPages={3}
              isThumbnail
            />
          ) : (
            <TemplateSheetRenderer
              config={{ ...config, name }}
              baseWidthPx={fullW}
              baseHeightPx={fullH}
              pageNumber={1}
              totalPages={2}
              compact
            />
          )}
        </div>
      </div>

      {isLandscape && (
        <span className="absolute bottom-2 left-2.5 px-1.5 py-0.5 rounded bg-white/95 border border-[#D4D7DF] text-[9.5px] font-medium text-[#374151]">
          A4 Landscape
        </span>
      )}
    </div>
  );
}
