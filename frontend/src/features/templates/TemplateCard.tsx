import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Bookmark, Eye, MoreHorizontal, Sparkles } from 'lucide-react';
import { Button } from '../../components/common/StitchPrimitives';
import { TemplateThumbnail } from './TemplateThumbnail';
import type { TemplateItem } from './templateTypes';

const CATEGORY_LABELS: Record<string, string> = {
  modern: 'Modern',
  design: 'Design',
  minimal: 'Minimal',
  professional: 'Professional',
  academic: 'Academic',
  resume_cv: 'Resume & CV',
  letters_correspondence: 'Letters & Correspondence',
  finance_billing: 'Finance & Billing',
  legal_agreements: 'Legal & Agreements',
  marketing_sales: 'Marketing & Sales',
  technical_developer: 'Technical & Developer',
  education_teaching: 'Education & Teaching',
  certificates_events: 'Certificates & Events',
  government_applications: 'Government & Applications',
};

export function TemplateCard({
  template,
  flat = false,
  onPreview,
  onUseTemplate,
  onToggleFavorite,
  onDuplicate,
  onExportJson,
  onEditCustom,
  onRenameCustom,
  onDeleteCustom,
}: {
  template: TemplateItem;
  flat?: boolean;
  onPreview: () => void;
  onUseTemplate: () => void;
  onToggleFavorite: () => void;
  onDuplicate: () => void;
  onExportJson?: () => void;
  onEditCustom?: () => void;
  onRenameCustom?: () => void;
  onDeleteCustom?: () => void;
}) {
  const cfg = template.config_json;
  const categoryLabel = CATEGORY_LABELS[template.category] || template.category;

  return (
    <article
      aria-label={`${template.name} template`}
      className={`group rounded-xl overflow-hidden flex flex-col justify-between transition-all duration-200 ${
        flat
          ? 'bg-light-surface-container-lowest border border-light-outline-variant/80'
          : 'bg-light-surface-container-lowest border border-light-outline-variant/90 shadow-[0_1px_2px_rgba(27,27,36,0.04)] hover:shadow-[0_12px_28px_-12px_rgba(27,27,36,0.16)] hover:border-light-primary/40'
      }`}
    >
      {/* A4 Page Studio Stage + Hover/Touch Overlay Actions */}
      <div className="relative overflow-hidden">
        <TemplateThumbnail
          config={cfg}
          name={template.name}
          slug={template.slug}
          flat={flat}
        />

        {template.recommendation?.is_recommended && (
          <span
            title={template.recommendation.reason}
            className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-light-primary/95 text-light-on-primary px-2.5 py-0.5 font-label text-[10.5px] font-medium shadow-sm"
          >
            <Sparkles className="w-3 h-3" aria-hidden="true" />
            <span>Recommended</span>
          </span>
        )}

        {/* Bookmark + Hover/Focus Action Strip (always visible on touch devices) */}
        <button
          type="button"
          aria-label={
            template.is_favorite
              ? `Remove ${template.name} from favorites`
              : `Favorite ${template.name}`
          }
          aria-pressed={template.is_favorite}
          onClick={onToggleFavorite}
          className={`absolute top-3 right-3 w-8 h-8 inline-flex items-center justify-center rounded-full border backdrop-blur-sm transition-all ${
            template.is_favorite
              ? 'bg-light-primary text-light-on-primary border-light-primary opacity-100'
              : 'bg-white/95 text-light-on-surface-variant border-[#D4D7DF] opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 hover:text-light-primary'
          }`}
        >
          <Bookmark
            className={`w-3.5 h-3.5 ${template.is_favorite ? 'fill-current' : ''}`}
            aria-hidden="true"
          />
        </button>

        <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/35 via-black/10 to-transparent flex items-center justify-center gap-2 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity duration-150">
          <Button
            size="sm"
            variant="secondary"
            onClick={onPreview}
            className="bg-white/95 hover:bg-white shadow-sm"
          >
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Preview</span>
          </Button>
          <Button size="sm" variant="primary" onClick={onUseTemplate} className="shadow-sm">
            Use Template
          </Button>
        </div>
      </div>

      {/* Clean Name & Category Below */}
      <div className="px-4 py-3 flex items-center justify-between gap-2 bg-light-surface-container-lowest">
        <div className="min-w-0">
          <h3 className="font-title text-[14.5px] font-semibold text-light-on-surface truncate">
            {template.name}
          </h3>
          <div className="font-body text-[12px] text-light-on-surface-variant flex items-center gap-1.5">
            <span>{categoryLabel}</span>
            {template.version && template.version !== '1.0' && (
              <span className="text-[10.5px] opacity-70">· v{template.version}</span>
            )}
          </div>
        </div>

        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              aria-label={`More options for ${template.name}`}
              className="w-7 h-7 inline-flex items-center justify-center rounded border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container-low shrink-0"
            >
              <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={4}
              className="z-50 min-w-[180px] rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-1 shadow-lg font-body text-body-sm text-light-on-surface"
            >
              <DropdownMenu.Item
                onSelect={onPreview}
                className="px-2.5 py-1.5 rounded cursor-pointer hover:bg-light-surface-container-low outline-none"
              >
                Preview Pages
              </DropdownMenu.Item>
              <DropdownMenu.Item
                onSelect={onDuplicate}
                className="px-2.5 py-1.5 rounded cursor-pointer hover:bg-light-surface-container-low outline-none"
              >
                {template.is_builtin ? 'Save Copy to My Templates' : 'Duplicate'}
              </DropdownMenu.Item>
              {onExportJson && (
                <DropdownMenu.Item
                  onSelect={onExportJson}
                  className="px-2.5 py-1.5 rounded cursor-pointer hover:bg-light-surface-container-low outline-none"
                >
                  Export JSON
                </DropdownMenu.Item>
              )}
              {template.is_owner && onEditCustom && (
                <DropdownMenu.Item
                  onSelect={onEditCustom}
                  className="px-2.5 py-1.5 rounded cursor-pointer hover:bg-light-surface-container-low outline-none"
                >
                  Customize Design
                </DropdownMenu.Item>
              )}
              {template.is_owner && onRenameCustom && (
                <DropdownMenu.Item
                  onSelect={onRenameCustom}
                  className="px-2.5 py-1.5 rounded cursor-pointer hover:bg-light-surface-container-low outline-none"
                >
                  Rename
                </DropdownMenu.Item>
              )}
              {template.is_owner && onDeleteCustom && (
                <DropdownMenu.Item
                  onSelect={onDeleteCustom}
                  className="px-2.5 py-1.5 rounded cursor-pointer text-light-error hover:bg-light-error-container outline-none"
                >
                  Delete
                </DropdownMenu.Item>
              )}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
    </article>
  );
}
