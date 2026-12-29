import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  Minus,
  Plus,
  SlidersHorizontal,
  Underline,
} from 'lucide-react';
import type { SelectionFormattingState } from '../../features/formatting/formattingCatalog';
import type { TextAlignment } from '../../types/docupolish';

interface RichSelectionToolbarProps {
  visible: boolean;
  coords: { top: number; left: number; bottom: number } | null;
  state: SelectionFormattingState;
  onToggleBold: () => void;
  onToggleItalic: () => void;
  onToggleUnderline: () => void;
  onStepFontSize: (delta: number) => void;
  onChangeColor: (hex: string) => void;
  onSetAlign: (align: TextAlignment) => void;
  onOpenMoreFormatting: () => void;
}

export function RichSelectionToolbar({
  visible,
  coords,
  state,
  onToggleBold,
  onToggleItalic,
  onToggleUnderline,
  onStepFontSize,
  onChangeColor,
  onSetAlign,
  onOpenMoreFormatting,
}: RichSelectionToolbarProps) {
  if (!visible || !coords) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const clampedLeft = Math.max(180, Math.min(vw - 260, coords.left));
  const showBelow = coords.top < 118;
  const topPx = showBelow ? coords.bottom + 10 : coords.top - 50;

  return (
    <div
      role="toolbar"
      aria-label="Selected text formatting toolbar"
      style={{
        position: 'fixed',
        top: `${topPx}px`,
        left: `${clampedLeft}px`,
        transform: 'translateX(-50%)',
        zIndex: 50,
      }}
      onMouseDown={(e) => {
        if (!(e.target instanceof HTMLInputElement)) {
          e.preventDefault();
        }
      }}
      className="flex items-center gap-1 rounded-md border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 shadow-lg text-light-on-surface"
    >
      <button
        type="button"
        title="Bold"
        aria-label="Selection Bold"
        aria-pressed={state.bold}
        onClick={onToggleBold}
        className={`p-1.5 rounded text-label-md transition-colors ${
          state.bold
            ? 'bg-light-primary text-light-on-primary'
            : 'hover:bg-light-surface-container-low text-light-on-surface'
        }`}
      >
        <Bold className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        title="Italic"
        aria-label="Selection Italic"
        aria-pressed={state.italic}
        onClick={onToggleItalic}
        className={`p-1.5 rounded text-label-md transition-colors ${
          state.italic
            ? 'bg-light-primary text-light-on-primary'
            : 'hover:bg-light-surface-container-low text-light-on-surface'
        }`}
      >
        <Italic className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        title="Underline"
        aria-label="Selection Underline"
        aria-pressed={state.underline}
        onClick={onToggleUnderline}
        className={`p-1.5 rounded text-label-md transition-colors ${
          state.underline
            ? 'bg-light-primary text-light-on-primary'
            : 'hover:bg-light-surface-container-low text-light-on-surface'
        }`}
      >
        <Underline className="w-3.5 h-3.5" aria-hidden="true" />
      </button>

      <span className="h-4 w-px bg-light-outline-variant mx-0.5" aria-hidden="true" />

      <button
        type="button"
        title="Decrease font size"
        aria-label="Selection decrease font size"
        onClick={() => onStepFontSize(-1)}
        className="p-1 rounded hover:bg-light-surface-container-low text-light-on-surface"
      >
        <Minus className="w-3 h-3" aria-hidden="true" />
      </button>
      <span className="px-1 font-label text-label-sm tabular-nums text-light-on-surface">
        {state.fontSizePt}pt
      </span>
      <button
        type="button"
        title="Increase font size"
        aria-label="Selection increase font size"
        onClick={() => onStepFontSize(1)}
        className="p-1 rounded hover:bg-light-surface-container-low text-light-on-surface"
      >
        <Plus className="w-3 h-3" aria-hidden="true" />
      </button>

      <span className="h-4 w-px bg-light-outline-variant mx-0.5" aria-hidden="true" />

      <label
        title="Text color"
        className="inline-flex items-center px-1 py-0.5 rounded hover:bg-light-surface-container-low cursor-pointer"
      >
        <span className="font-label text-label-md underline" style={{ color: state.color }}>
          A
        </span>
        <input
          type="color"
          aria-label="Selection text color"
          value={state.color.startsWith('#') ? state.color : '#1B1B24'}
          onChange={(e) => onChangeColor(e.target.value)}
          className="sr-only"
        />
      </label>

      <span className="h-4 w-px bg-light-outline-variant mx-0.5" aria-hidden="true" />

      {(
        [
          ['left', AlignLeft, 'Align Left'],
          ['center', AlignCenter, 'Align Center'],
          ['right', AlignRight, 'Align Right'],
          ['justify', AlignJustify, 'Justify'],
        ] as const
      ).map(([alignKey, Icon, lbl]) => (
        <button
          key={alignKey}
          type="button"
          title={lbl}
          aria-label={`Selection ${lbl}`}
          aria-pressed={state.textAlign === alignKey}
          onClick={() => onSetAlign(alignKey)}
          className={`p-1.5 rounded transition-colors ${
            state.textAlign === alignKey
              ? 'bg-light-surface-container text-light-primary'
              : 'hover:bg-light-surface-container-low text-light-on-surface-variant'
          }`}
        >
          <Icon className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      ))}

      <span className="h-4 w-px bg-light-outline-variant mx-0.5" aria-hidden="true" />

      <button
        type="button"
        title="Open more formatting options"
        aria-label="More formatting"
        onClick={onOpenMoreFormatting}
        className="inline-flex items-center gap-1 px-2 py-1 rounded text-label-md font-label text-light-primary hover:bg-light-surface-container-low"
      >
        <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">More</span>
      </button>
    </div>
  );
}
