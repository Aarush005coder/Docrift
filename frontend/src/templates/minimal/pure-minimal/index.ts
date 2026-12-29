import type { TemplateLayoutModule } from '../../shared/types';
import { PureMinimalCover } from './Cover';
import { PureMinimalInnerPage } from './InnerPage';
import { PURE_MINIMAL_SAMPLE } from './sample';
import { PURE_MINIMAL_TOKENS } from './tokens';

export const PureMinimalModule: TemplateLayoutModule = {
  id: 'pure-minimal',
  slug: 'pure-minimal',
  version: '2.0.0',
  name: 'Pure Minimal',
  category: 'minimal',
  tokens: PURE_MINIMAL_TOKENS,
  sample: PURE_MINIMAL_SAMPLE,
  Cover: PureMinimalCover,
  InnerPage: PureMinimalInnerPage,
};
