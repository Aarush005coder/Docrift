import { SwissGridModule } from './design/swiss-grid';
import { CreativeEditorialModule } from './design/creative-editorial';
import { PureMinimalModule } from './minimal/pure-minimal';
import { ModernCorporateModule } from './modern/modern-corporate';
import { AtsClassicModule } from './resume_cv/ats-classic';
import type { TemplateLayoutModule } from './shared/types';

export const TEMPLATE_LAYOUT_REGISTRY: Record<string, TemplateLayoutModule> = {
  'modern-corporate': ModernCorporateModule,
  'creative-editorial': CreativeEditorialModule,
  'swiss-grid': SwissGridModule,
  'pure-minimal': PureMinimalModule,
  'ats-classic': AtsClassicModule,
};

export function getTemplateLayoutModule(slug?: string): TemplateLayoutModule | undefined {
  if (!slug) return undefined;
  return TEMPLATE_LAYOUT_REGISTRY[slug];
}

export const PILOT_TEMPLATE_SLUGS = [
  'modern-corporate',
  'creative-editorial',
  'swiss-grid',
  'pure-minimal',
  'ats-classic',
] as const;
