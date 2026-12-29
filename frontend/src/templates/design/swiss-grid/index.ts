import type { TemplateLayoutModule } from '../../shared/types';
import { SwissGridCover } from './Cover';
import { SwissGridInnerPage } from './InnerPage';
import { SWISS_GRID_SAMPLE } from './sample';
import { SWISS_GRID_TOKENS } from './tokens';

export const SwissGridModule: TemplateLayoutModule = {
  id: 'swiss-grid',
  slug: 'swiss-grid',
  version: '2.0.0',
  name: 'Swiss Grid',
  category: 'design',
  tokens: SWISS_GRID_TOKENS,
  sample: SWISS_GRID_SAMPLE,
  Cover: SwissGridCover,
  InnerPage: SwissGridInnerPage,
};
