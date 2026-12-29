import type { AudienceFormattingProfile, AudienceProfile, AudienceType } from '../../types/docupolish';

export const AUDIENCE_CATEGORIES: Array<{
  key: AudienceType;
  title: string;
  shortDesc: string;
}> = [
  {
    key: 'school',
    title: 'School',
    shortDesc: 'Classes 1–10 with clear readability and age-appropriate diagrams.',
  },
  {
    key: 'senior_secondary',
    title: 'Senior Secondary',
    shortDesc: 'Classes 11–12 organized by academic stream and structured visuals.',
  },
  {
    key: 'college',
    title: 'College / University',
    shortDesc: 'Technical depth, architecture diagrams, concept maps, and data tables.',
  },
  {
    key: 'professional',
    title: 'Professional / General',
    shortDesc: 'Executive reports, proposals, technical specs, or general readers.',
  },
];

export const SCHOOL_CLASSES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export const SENIOR_SECONDARY_CLASSES = [11, 12] as const;

export const SENIOR_SECONDARY_STREAMS = [
  'Science PCM',
  'Science PCB',
  'Commerce',
  'Arts / Humanities',
  'Other / Vocational',
] as const;

export const COLLEGE_FIELDS = [
  'Computer Science / IT',
  'Engineering',
  'Medical / Biology',
  'Physics',
  'Chemistry',
  'Mathematics',
  'Commerce',
  'Business / Management',
  'Law',
  'History',
  'Humanities',
  'Social Sciences',
  'Education',
  'Other / Custom',
] as const;

export const PROFESSIONAL_DOC_TYPES = [
  'Business Reports',
  'Research Reports',
  'Technical Documentation',
  'Professional Proposals',
  'General Readers',
] as const;

export const DEFAULT_AUDIENCE_PROFILE: AudienceProfile = {
  audience_type: 'professional',
  class_level: null,
  stream: '',
  academic_field: '',
  custom_field: '',
  professional_document_type: 'General Readers',
  simplify_explanations: false,
};

export function resolveAudienceTierKey(profile: AudienceProfile): string {
  if (profile.audience_type === 'school') {
    const cls = profile.class_level ?? 6;
    if (cls <= 2) return 'class_1_2';
    if (cls <= 5) return 'class_3_5';
    if (cls <= 8) return 'class_6_8';
    return 'class_9_10';
  }
  if (profile.audience_type === 'senior_secondary') return 'class_11_12';
  if (profile.audience_type === 'college') return 'college';
  return 'professional';
}

export function getAudienceFormattingProfile(profile: AudienceProfile): AudienceFormattingProfile {
  const tier = resolveAudienceTierKey(profile);
  const presets: Record<string, AudienceFormattingProfile> = {
    class_1_2: {
      body_font_size: 16,
      heading_scale: 1.4,
      line_height: 1.65,
      paragraph_spacing: 'relaxed',
      section_spacing: 'relaxed',
      visual_density: 'rich',
      text_density: 'short_paragraphs',
      complexity_level: 'very_simple',
      recommended_visual_types: ['image_placement', 'callout', 'diagram', 'visual_summary'],
      summary: 'Large readable text, short paragraphs, rich illustrations, and very simple diagrams.',
    },
    class_3_5: {
      body_font_size: 15,
      heading_scale: 1.35,
      line_height: 1.6,
      paragraph_spacing: 'relaxed',
      section_spacing: 'relaxed',
      visual_density: 'rich',
      text_density: 'short_structured',
      complexity_level: 'simple',
      recommended_visual_types: ['image_placement', 'diagram', 'callout', 'flowchart', 'visual_summary'],
      summary: 'Large readable type, high visual density, simple labelled diagrams, and short explanations.',
    },
    class_6_8: {
      body_font_size: 14,
      heading_scale: 1.25,
      line_height: 1.55,
      paragraph_spacing: 'balanced',
      section_spacing: 'balanced',
      visual_density: 'balanced',
      text_density: 'balanced',
      complexity_level: 'medium',
      recommended_visual_types: ['diagram', 'flowchart', 'table', 'image_placement', 'chart'],
      summary: 'Balanced images and text, medium-complexity diagrams, flowcharts, and comparison tables.',
    },
    class_9_10: {
      body_font_size: 14,
      heading_scale: 1.25,
      line_height: 1.5,
      paragraph_spacing: 'balanced',
      section_spacing: 'balanced',
      visual_density: 'balanced',
      text_density: 'structured',
      complexity_level: 'structured',
      recommended_visual_types: ['chart', 'table', 'diagram', 'flowchart', 'timeline'],
      summary: 'Structured explanations, balanced visual density, detailed diagrams, tables, and data charts.',
    },
    class_11_12: {
      body_font_size: 14,
      heading_scale: 1.2,
      line_height: 1.48,
      paragraph_spacing: 'balanced',
      section_spacing: 'balanced',
      visual_density: 'balanced',
      text_density: 'detailed',
      complexity_level: 'academic',
      recommended_visual_types: ['diagram', 'flowchart', 'table', 'chart', 'callout'],
      summary: 'Detailed academic content, fewer decorative images, subject diagrams, and technical tables.',
    },
    college: {
      body_font_size: 13,
      heading_scale: 1.2,
      line_height: 1.45,
      paragraph_spacing: 'tight',
      section_spacing: 'balanced',
      visual_density: 'light',
      text_density: 'technical',
      complexity_level: 'technical',
      recommended_visual_types: ['diagram', 'flowchart', 'chart', 'table', 'timeline'],
      summary: 'Lower decorative density, detailed technical prose, architecture diagrams, concept maps, and tables.',
    },
    professional: {
      body_font_size: 14,
      heading_scale: 1.25,
      line_height: 1.5,
      paragraph_spacing: 'balanced',
      section_spacing: 'balanced',
      visual_density: 'balanced',
      text_density: 'executive',
      complexity_level: 'professional',
      recommended_visual_types: ['chart', 'table', 'flowchart', 'callout', 'timeline'],
      summary: 'Clean executive report formatting with balanced text and business-oriented charts/tables.',
    },
  };
  return presets[tier] || presets.professional;
}

export function formatAudienceLabel(profile?: AudienceProfile | null): string {
  if (!profile) return 'General Readers';
  if (profile.audience_type === 'school') {
    return `School · Class ${profile.class_level ?? 6}`;
  }
  if (profile.audience_type === 'senior_secondary') {
    return `Senior Secondary · Class ${profile.class_level ?? 11} (${profile.stream || 'Science PCM'})`;
  }
  if (profile.audience_type === 'college') {
    const fld =
      profile.academic_field === 'Other / Custom' && profile.custom_field?.trim()
        ? profile.custom_field.trim()
        : profile.academic_field || 'Computer Science / IT';
    return `College / University · ${fld}`;
  }
  const docType = profile.professional_document_type || 'General Readers';
  return docType === 'General Readers' ? 'General Readers' : `Professional · ${docType}`;
}
