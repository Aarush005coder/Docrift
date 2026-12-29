import type { TemplateTokens } from '../../shared/types';

export const PURE_MINIMAL_TOKENS: TemplateTokens = {
  layoutId: 'pure-minimal',
  version: '2.0.0',
  orientation: 'portrait',
  marginsMm: [34, 34, 34, 34],
  fonts: {
    heading: 'Noto Sans',
    body: 'Noto Sans',
    mono: 'Liberation Mono',
  },
  colors: {
    paper: '#FFFFFF',
    ink: '#18181B',
    muted: '#71717A',
    accent: '#18181B',
    surface: '#FAFAFA',
    rule: '#E4E4E7',
  },
  typeScalePt: {
    coverTitle: 14,
    h1: 15,
    h2: 11.5,
    body: 10,
    meta: 9,
  },
};
