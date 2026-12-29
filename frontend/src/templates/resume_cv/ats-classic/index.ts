import type { TemplateLayoutModule } from '../../shared/types';
import { AtsClassicCover } from './Cover';
import { AtsClassicInnerPage } from './InnerPage';
import { ATS_CLASSIC_SAMPLE } from './sample';
import { ATS_CLASSIC_TOKENS } from './tokens';

export const AtsClassicModule: TemplateLayoutModule = {
  id: 'ats-classic',
  slug: 'ats-classic',
  version: '2.0.0',
  name: 'ATS Classic',
  category: 'resume_cv',
  tokens: ATS_CLASSIC_TOKENS,
  sample: ATS_CLASSIC_SAMPLE,
  Cover: AtsClassicCover,
  InnerPage: AtsClassicInnerPage,
};
