import { CheckCircle2, Circle } from 'lucide-react';
import type { AudienceProfile, AudienceType } from '../../types/docupolish';
import { Badge } from '../common/StitchPrimitives';
import {
  AUDIENCE_CATEGORIES,
  COLLEGE_FIELDS,
  formatAudienceLabel,
  getAudienceFormattingProfile,
  PROFESSIONAL_DOC_TYPES,
  SCHOOL_CLASSES,
  SENIOR_SECONDARY_CLASSES,
  SENIOR_SECONDARY_STREAMS,
} from '../../features/audience/audienceCatalog';

interface AudienceSelectorProps {
  value: AudienceProfile;
  onChange: (next: AudienceProfile) => void;
  compact?: boolean;
}

export function AudienceSelector({ value, onChange, compact = false }: AudienceSelectorProps) {
  const formatting = getAudienceFormattingProfile(value);
  const selectedLabel = formatAudienceLabel(value);

  const selectCategory = (cat: AudienceType) => {
    if (cat === 'school') {
      onChange({
        audience_type: 'school',
        class_level: value.audience_type === 'school' && value.class_level ? value.class_level : 6,
        stream: '',
        academic_field: '',
        custom_field: '',
        professional_document_type: '',
        simplify_explanations: value.simplify_explanations,
      });
    } else if (cat === 'senior_secondary') {
      onChange({
        audience_type: 'senior_secondary',
        class_level: value.class_level === 12 ? 12 : 11,
        stream: value.stream || 'Science PCM',
        academic_field: '',
        custom_field: '',
        professional_document_type: '',
        simplify_explanations: value.simplify_explanations,
      });
    } else if (cat === 'college') {
      onChange({
        audience_type: 'college',
        class_level: null,
        stream: '',
        academic_field: value.academic_field || 'Computer Science / IT',
        custom_field: value.custom_field || '',
        professional_document_type: '',
        simplify_explanations: value.simplify_explanations,
      });
    } else {
      onChange({
        audience_type: 'professional',
        class_level: null,
        stream: '',
        academic_field: '',
        custom_field: '',
        professional_document_type: value.professional_document_type || 'General Readers',
        simplify_explanations: value.simplify_explanations,
      });
    }
  };

  return (
    <div className="flex flex-col gap-gutter-md">
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex flex-col gap-gutter-xs">
          <span className="font-title text-title-sm text-light-on-surface">
            Who is this document for?
          </span>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Docrift tailors typography, visual density, and diagram complexity for your readers
            without altering original facts.
          </p>
        </div>
        <Badge variant="status">{selectedLabel}</Badge>
      </div>

      {/* Step 1: Four Main Categories */}
      <div
        className={`grid gap-gutter-sm ${
          compact ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
        }`}
      >
        {AUDIENCE_CATEGORIES.map((cat) => {
          const active = value.audience_type === cat.key;
          return (
            <button
              key={cat.key}
              type="button"
              aria-pressed={active}
              onClick={() => selectCategory(cat.key)}
              className={`text-left rounded-md p-gutter-md flex flex-col gap-gutter-xs transition-colors duration-state-change ${
                active
                  ? 'bg-light-surface-container-low border-2 border-light-primary'
                  : 'bg-light-surface-container-lowest border border-light-outline-variant hover:border-light-primary'
              }`}
            >
              <div className="flex items-center justify-between gap-gutter-xs">
                <span className="font-title text-title-sm text-light-on-surface">{cat.title}</span>
                {active ? (
                  <CheckCircle2 className="w-[18px] h-[18px] text-light-primary shrink-0" aria-hidden="true" />
                ) : (
                  <Circle className="w-[18px] h-[18px] text-light-on-surface-variant shrink-0" aria-hidden="true" />
                )}
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant">{cat.shortDesc}</p>
            </button>
          );
        })}
      </div>

      {/* Step 2: Progressive Disclosure for Selected Category Only */}
      {value.audience_type === 'school' && (
        <div className="rounded-md bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between gap-gutter-sm flex-wrap">
            <span className="font-label text-label-md text-light-on-surface">
              Select School Class (Class 1 – Class 10)
            </span>
            <span className="font-body text-body-sm text-light-primary tabular-nums">
              Selected: Class {value.class_level ?? 6}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-gutter-xs">
            {SCHOOL_CLASSES.map((cls) => {
              const chosen = value.class_level === cls;
              return (
                <button
                  key={cls}
                  type="button"
                  aria-pressed={chosen}
                  onClick={() => onChange({ ...value, class_level: cls })}
                  className={`px-gutter-sm py-gutter-xs rounded font-label text-label-md border transition-colors ${
                    chosen
                      ? 'bg-light-primary text-light-on-primary border-light-primary'
                      : 'bg-light-surface-container-lowest text-light-on-surface border-light-outline-variant hover:border-light-primary'
                  }`}
                >
                  Class {cls}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {value.audience_type === 'senior_secondary' && (
        <div className="rounded-md bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-md">
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface">
              Select Senior Secondary Class
            </span>
            <div className="flex flex-wrap gap-gutter-xs">
              {SENIOR_SECONDARY_CLASSES.map((cls) => {
                const chosen = value.class_level === cls;
                return (
                  <button
                    key={cls}
                    type="button"
                    aria-pressed={chosen}
                    onClick={() => onChange({ ...value, class_level: cls })}
                    className={`px-gutter-md py-gutter-xs rounded font-label text-label-md border transition-colors ${
                      chosen
                        ? 'bg-light-primary text-light-on-primary border-light-primary'
                        : 'bg-light-surface-container-lowest text-light-on-surface border-light-outline-variant hover:border-light-primary'
                    }`}
                  >
                    Class {cls}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex flex-col gap-gutter-xs font-label text-label-md text-light-on-surface">
            Select Academic Stream
            <select
              aria-label="Senior Secondary Stream"
              value={value.stream || 'Science PCM'}
              onChange={(e) => onChange({ ...value, stream: e.target.value })}
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-gutter-xs font-body text-body-sm text-light-on-surface"
            >
              {SENIOR_SECONDARY_STREAMS.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {value.audience_type === 'college' && (
        <div className="rounded-md bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
          <label className="flex flex-col gap-gutter-xs font-label text-label-md text-light-on-surface">
            Select College / University Field
            <select
              aria-label="College Academic Field"
              value={value.academic_field || 'Computer Science / IT'}
              onChange={(e) => onChange({ ...value, academic_field: e.target.value })}
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-gutter-xs font-body text-body-sm text-light-on-surface"
            >
              {COLLEGE_FIELDS.map((field) => (
                <option key={field} value={field}>
                  {field}
                </option>
              ))}
            </select>
          </label>
          {value.academic_field === 'Other / Custom' && (
            <input
              type="text"
              aria-label="Custom academic field"
              placeholder="Specify department or discipline..."
              value={value.custom_field || ''}
              onChange={(e) => onChange({ ...value, custom_field: e.target.value })}
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-gutter-xs font-body text-body-sm text-light-on-surface"
            />
          )}
        </div>
      )}

      {value.audience_type === 'professional' && (
        <div className="rounded-md bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md text-light-on-surface">
            Select Professional or General Document Type
          </span>
          <div className="flex flex-wrap gap-gutter-xs">
            {PROFESSIONAL_DOC_TYPES.map((dt) => {
              const chosen = (value.professional_document_type || 'General Readers') === dt;
              return (
                <button
                  key={dt}
                  type="button"
                  aria-pressed={chosen}
                  onClick={() => onChange({ ...value, professional_document_type: dt })}
                  className={`px-gutter-sm py-gutter-xs rounded font-label text-label-md border transition-colors ${
                    chosen
                      ? 'bg-light-primary text-light-on-primary border-light-primary'
                      : 'bg-light-surface-container-lowest text-light-on-surface border-light-outline-variant hover:border-light-primary'
                  }`}
                >
                  {dt}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Presentation Guideline Summary & Optional Simplification Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm rounded border border-light-outline-variant bg-light-surface px-gutter-md py-gutter-sm">
        <span className="font-body text-body-sm text-light-on-surface-variant">
          <strong className="text-light-on-surface">Profile layout:</strong> {formatting.summary}
        </span>
        <label className="inline-flex items-center gap-gutter-xs font-body text-body-sm text-light-on-surface shrink-0 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(value.simplify_explanations)}
            onChange={(e) => onChange({ ...value, simplify_explanations: e.target.checked })}
          />
          <span>Optional clarity notes</span>
        </label>
      </div>
    </div>
  );
}
