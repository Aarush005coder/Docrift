import type { TemplateTokens } from '../../shared/types';

export const MODERN_CORPORATE_TOKENS: TemplateTokens = {
  layoutId: 'modern-corporate',
  version: '2.0.0',
  orientation: 'portrait',
  marginsMm: [18, 18, 16, 18],
  fonts: {
    heading: 'Liberation Sans',
    body: 'Carlito',
    mono: 'Liberation Mono',
  },
  colors: {
    paper: '#F9F8F5',
    ink: '#1C1E24',
    muted: '#6B6E76',
    accent: '#1C1E24',
    surface: '#EFECE6',
    rule: '#D4D0C7',
  },
  typeScalePt: {
    coverTitle: 24,
    h1: 16,
    h2: 12.5,
    body: 10,
    meta: 7,
  },
};
