import type { ComponentType } from 'react';

export type TemplatePageKind = 'cover' | 'text' | 'visual';

export interface TemplateTokens {
  layoutId: string;
  version: string;
  orientation: 'portrait' | 'landscape';
  marginsMm: [number, number, number, number]; // top, right, bottom, left
  fonts: {
    heading: string;
    body: string;
    mono: string;
  };
  colors: {
    paper: string;
    ink: string;
    muted: string;
    accent: string;
    surface: string;
    rule: string;
  };
  typeScalePt: {
    coverTitle: number;
    h1: number;
    h2: number;
    body: number;
    meta: number;
  };
}

export interface TemplateSampleContent {
  coverTitle: string;
  coverSubtitle: string;
  issueOrRef: string;
  authorOrSender: string;
  addressLines: string[];
  recipientLines: string[];
  dateLabel: string;
  metadataRows: Array<[string, string]>;
  sectionOneTitle: string;
  sectionOneNumber: string;
  paragraphs: string[];
  bullets: string[];
  pullQuote: string;
  tableTitle: string;
  tableHeaders: string[];
  tableRows: string[][];
  figureCaption: string;
}

export interface TemplateRenderProps {
  tokens: TemplateTokens;
  content: TemplateSampleContent;
  pageKind?: TemplatePageKind;
  pageNumber?: number;
  totalPages?: number;
  isThumbnail?: boolean;
  editable?: boolean;
  onEditField?: (field: keyof TemplateSampleContent, value: string) => void;
}

export interface TemplateLayoutModule {
  id: string;
  slug: string;
  version: string;
  name: string;
  category: string;
  tokens: TemplateTokens;
  sample: TemplateSampleContent;
  Cover: ComponentType<TemplateRenderProps>;
  InnerPage: ComponentType<TemplateRenderProps>;
}
