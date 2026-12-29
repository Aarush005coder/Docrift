import { useState } from 'react';
import { ArrowDown, ArrowUp, Copy, GitCommitHorizontal, Trash2 } from 'lucide-react';
import type { TimelineEventItem } from '../../types/docupolish';
import { Button } from '../common/StitchPrimitives';

interface TimelineEditorProps {
  title: string;
  events: TimelineEventItem[];
  editing: boolean;
  onChangeEvents: (nextEvents: TimelineEventItem[]) => void;
}

export function TimelineEditor({
  title,
  events,
  editing,
  onChangeEvents,
}: TimelineEditorProps) {
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  const normalized: TimelineEventItem[] = events.map((ev, i) => ({
    id: ev.id || `ev-${i + 1}`,
    period: ev.period || ev.date || `Phase ${i + 1}`,
    title: ev.title || ev.label || 'Milestone',
    description: ev.description || '',
  }));

  const updateEvent = (idx: number, patch: Partial<TimelineEventItem>) => {
    const next = normalized.map((item, i) => (i === idx ? { ...item, ...patch } : item));
    onChangeEvents(next);
  };

  const addEvent = () => {
    const newItem: TimelineEventItem = {
      id: `ev-${crypto.randomUUID().slice(0, 8)}`,
      period: `Phase ${normalized.length + 1}`,
      title: 'New Milestone',
      description: '',
    };
    onChangeEvents([...normalized, newItem]);
  };

  const duplicateEvent = (idx: number) => {
    const src = normalized[idx];
    if (!src) return;
    const copy: TimelineEventItem = {
      id: `ev-${crypto.randomUUID().slice(0, 8)}`,
      period: src.period,
      title: `${src.title} (Copy)`,
      description: src.description || '',
    };
    const next = [...normalized.slice(0, idx + 1), copy, ...normalized.slice(idx + 1)];
    onChangeEvents(next);
  };

  const removeEvent = (idx: number) => {
    if (normalized.length <= 1) return;
    setConfirmRemoveId(null);
    onChangeEvents(normalized.filter((_, i) => i !== idx));
  };

  const moveEvent = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= normalized.length) return;
    const next = [...normalized];
    const [picked] = next.splice(idx, 1);
    next.splice(target, 0, picked);
    onChangeEvents(next);
  };

  return (
    <div
      className="border border-light-outline-variant rounded-md p-gutter-md bg-light-surface flex flex-col gap-gutter-md"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-gutter-sm flex-wrap">
        <div className="flex items-center gap-gutter-xs">
          <GitCommitHorizontal className="w-[18px] h-[18px] text-light-primary" aria-hidden="true" />
          <span className="font-title text-title-sm text-light-on-surface">{title}</span>
        </div>
        <Button size="sm" variant="secondary" onClick={addEvent}>
          + Add Event
        </Button>
      </div>

      {/* Chronological Visual Track */}
      <ol className="relative flex flex-col gap-gutter-sm pl-gutter-md border-l-2 border-light-primary/40 ml-gutter-xs">
        {normalized.map((ev, idx) => (
          <li
            key={ev.id}
            className="relative rounded border border-light-outline-variant bg-light-surface-container-lowest p-gutter-sm flex flex-col gap-gutter-xs"
          >
            <span
              className="absolute -left-[22px] top-3 w-[10px] h-[10px] rounded-full bg-light-primary border-2 border-light-surface"
              aria-hidden="true"
            />
            <div className="flex items-start justify-between gap-gutter-xs flex-wrap">
              <div className="flex items-center gap-gutter-xs flex-wrap">
                <span className="px-gutter-sm py-[2px] rounded-full bg-light-surface-container-low border border-light-outline-variant font-label text-label-md text-light-primary tabular-nums">
                  {ev.period}
                </span>
                <span className="font-title text-title-sm text-light-on-surface">{ev.title}</span>
              </div>

              <div className="flex items-center gap-[2px]">
                <button
                  type="button"
                  aria-label={`Move event ${idx + 1} up`}
                  disabled={idx === 0}
                  onClick={() => moveEvent(idx, -1)}
                  className="p-1 rounded hover:bg-light-surface-container-low disabled:opacity-30 text-light-on-surface-variant"
                >
                  <ArrowUp className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={`Move event ${idx + 1} down`}
                  disabled={idx === normalized.length - 1}
                  onClick={() => moveEvent(idx, 1)}
                  className="p-1 rounded hover:bg-light-surface-container-low disabled:opacity-30 text-light-on-surface-variant"
                >
                  <ArrowDown className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={`Duplicate event ${idx + 1}`}
                  onClick={() => duplicateEvent(idx)}
                  className="p-1 rounded hover:bg-light-surface-container-low text-light-on-surface-variant"
                >
                  <Copy className="w-4 h-4" aria-hidden="true" />
                </button>
                {confirmRemoveId === ev.id ? (
                  <button
                    type="button"
                    aria-label={`Confirm remove event ${idx + 1}`}
                    onClick={() => removeEvent(idx)}
                    className="px-2 py-0.5 rounded bg-error text-on-error font-label text-[11px]"
                  >
                    Confirm
                  </button>
                ) : (
                  <button
                    type="button"
                    aria-label={`Remove event ${idx + 1}`}
                    disabled={normalized.length <= 1}
                    onClick={() => setConfirmRemoveId(ev.id)}
                    className="p-1 rounded hover:bg-error-container text-error disabled:opacity-30"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {ev.description && !editing && (
              <p className="font-body text-body-sm text-light-on-surface-variant">{ev.description}</p>
            )}

            {editing && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-xs pt-gutter-xs border-t border-light-outline-variant/60">
                <input
                  aria-label={`Event ${idx + 1} period`}
                  placeholder="Date / Period"
                  value={ev.period}
                  onChange={(e) => updateEvent(idx, { period: e.target.value })}
                  className="rounded border border-light-outline-variant px-gutter-xs py-gutter-xs font-body text-body-sm bg-light-surface"
                />
                <input
                  aria-label={`Event ${idx + 1} title`}
                  placeholder="Milestone title"
                  value={ev.title}
                  onChange={(e) => updateEvent(idx, { title: e.target.value })}
                  className="rounded border border-light-outline-variant px-gutter-xs py-gutter-xs font-body text-body-sm bg-light-surface"
                />
                <input
                  aria-label={`Event ${idx + 1} description`}
                  placeholder="Optional description"
                  value={ev.description || ''}
                  onChange={(e) => updateEvent(idx, { description: e.target.value })}
                  className="rounded border border-light-outline-variant px-gutter-xs py-gutter-xs font-body text-body-sm bg-light-surface"
                />
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
