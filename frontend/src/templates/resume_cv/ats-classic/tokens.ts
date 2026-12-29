import type { TemplateTokens } from '../../shared/types';

export const ATS_CLASSIC_TOKENS: TemplateTokens = {
  layoutId: 'ats-classic',
  version: '2.0.0',
  orientation: 'portrait',
  marginsMm: [16, 18, 16, 18],
  fonts: {
    heading: 'Liberation Sans',
    body: 'Liberation Sans',
    mono: 'Liberation Mono',
  },
  colors: {
    paper: '#FFFFFF',
    ink: '#111827',
    muted: '#4B5563',
    accent: '#111827',
    surface: '#F9FAFB',
    rule: '#111827',
  },
  typeScalePt: {
    coverTitle: 18,
    h1: 11,
    h2: 10.5,
    body: 10,
    meta: 9.5,
  },
};
