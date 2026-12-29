import { create } from 'zustand';
import type { AutosaveState, DocumentContent } from '../types/docupolish';

interface HistorySnapshot {
  content: DocumentContent;
  label: string;
}

interface EditorStoreState {
  selectedBlockId: string | null;
  highlightedSourceBlockId: string | null;
  autosaveState: AutosaveState;
  autosaveError: string | null;
  lastSavedAt: string | null;
  undoStack: HistorySnapshot[];
  redoStack: HistorySnapshot[];
  selectBlock: (id: string | null) => void;
  highlightSourceBlock: (id: string | null) => void;
  setAutosaveState: (state: AutosaveState, error?: string | null, savedAt?: string | null) => void;
  pushUndo: (content: DocumentContent, label: string) => void;
  popUndo: (current: DocumentContent) => HistorySnapshot | null;
  popRedo: (current: DocumentContent) => HistorySnapshot | null;
  resetHistory: () => void;
}

export const useEditorStore = create<EditorStoreState>((set, get) => ({
  selectedBlockId: null,
  highlightedSourceBlockId: null,
  autosaveState: 'saved',
  autosaveError: null,
  lastSavedAt: null,
  undoStack: [],
  redoStack: [],
  selectBlock: (id) => set({ selectedBlockId: id }),
  highlightSourceBlock: (id) => set({ highlightedSourceBlockId: id }),
  setAutosaveState: (autosaveState, autosaveError = null, savedAt) =>
    set((s) => ({
      autosaveState,
      autosaveError,
      lastSavedAt:
        savedAt !== undefined
          ? savedAt
          : autosaveState === 'saved'
            ? s.lastSavedAt || new Date().toISOString()
            : s.lastSavedAt,
    })),
  pushUndo: (content, label) =>
    set((s) => ({
      undoStack: [...s.undoStack.slice(-29), { content: structuredClone(content), label }],
      redoStack: [],
    })),
  popUndo: (current) => {
    const { undoStack } = get();
    if (undoStack.length === 0) return null;
    const prev = undoStack[undoStack.length - 1];
    set((s) => ({
      undoStack: s.undoStack.slice(0, -1),
      redoStack: [...s.redoStack, { content: structuredClone(current), label: prev.label }],
    }));
    return prev;
  },
  popRedo: (current) => {
    const { redoStack } = get();
    if (redoStack.length === 0) return null;
    const next = redoStack[redoStack.length - 1];
    set((s) => ({
      redoStack: s.redoStack.slice(0, -1),
      undoStack: [...s.undoStack, { content: structuredClone(current), label: next.label }],
    }));
    return next;
  },
  resetHistory: () =>
    set({ undoStack: [], redoStack: [], selectedBlockId: null, lastSavedAt: null, autosaveError: null }),
}));
