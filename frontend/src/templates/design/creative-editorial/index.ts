import type { TemplateLayoutModule } from '../../shared/types';
import { CreativeEditorialCover } from './Cover';
import { CreativeEditorialInnerPage } from './InnerPage';
import { CREATIVE_EDITORIAL_SAMPLE } from './sample';
import { CREATIVE_EDITORIAL_TOKENS } from './tokens';

export const CreativeEditorialModule: TemplateLayoutModule = {
  id: 'creative-editorial',
  slug: 'creative-editorial',
  version: '2.0.0',
  name: 'Creative Editorial',
  category: 'design',
  tokens: CREATIVE_EDITORIAL_TOKENS,
  sample: CREATIVE_EDITORIAL_SAMPLE,
  Cover: CreativeEditorialCover,
  InnerPage: CreativeEditorialInnerPage,
};
