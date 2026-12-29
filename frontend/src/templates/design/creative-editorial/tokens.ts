import type { TemplateTokens } from '../../shared/types';

export const CREATIVE_EDITORIAL_TOKENS: TemplateTokens = {
  layoutId: 'creative-editorial',
  version: '2.0.0',
  orientation: 'portrait',
  marginsMm: [14, 14, 16, 14],
  fonts: {
    heading: 'DejaVu Sans Condensed',
    body: 'Liberation Sans',
    mono: 'Liberation Mono',
  },
  colors: {
    paper: '#F5F5F0',
    ink: '#2B2D42',
    muted: '#8D99AE',
    accent: '#6355A4',
    surface: '#CDB4DB',
    rule: '#2B2D42',
  },
  typeScalePt: {
    coverTitle: 48,
    h1: 22,
    h2: 12,
    body: 9.5,
    meta: 8,
  },
};
