import type { TemplateTokens } from '../../shared/types';

export const SWISS_GRID_TOKENS: TemplateTokens = {
  layoutId: 'swiss-grid',
  version: '2.0.0',
  orientation: 'portrait',
  marginsMm: [14, 14, 14, 14],
  fonts: {
    heading: 'Noto Sans',
    body: 'Liberation Sans',
    mono: 'Liberation Mono',
  },
  colors: {
    paper: '#FFFFFF',
    ink: '#111111',
    muted: '#5A5E66',
    accent: '#D62828',
    surface: '#F4F4F4',
    rule: '#111111',
  },
  typeScalePt: {
    coverTitle: 44,
    h1: 20,
    h2: 12,
    body: 9.5,
    meta: 8,
  },
};
