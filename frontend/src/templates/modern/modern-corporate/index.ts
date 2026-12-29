import type { TemplateLayoutModule } from '../../shared/types';
import { ModernCorporateCover } from './Cover';
import { ModernCorporateInnerPage } from './InnerPage';
import { MODERN_CORPORATE_SAMPLE } from './sample';
import { MODERN_CORPORATE_TOKENS } from './tokens';

export const ModernCorporateModule: TemplateLayoutModule = {
  id: 'modern-corporate',
  slug: 'modern-corporate',
  version: '2.0.0',
  name: 'Modern Corporate',
  category: 'modern',
  tokens: MODERN_CORPORATE_TOKENS,
  sample: MODERN_CORPORATE_SAMPLE,
  Cover: ModernCorporateCover,
  InnerPage: ModernCorporateInnerPage,
};
