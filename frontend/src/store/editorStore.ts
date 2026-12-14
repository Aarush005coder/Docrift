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
  undoStack: HistorySnapshot[];
  redoStack: HistorySnapshot[];
  selectBlock: (id: string | null) => void;
  highlightSourceBlock: (id: string | null) => void;
  setAutosaveState: (state: AutosaveState, error?: string | null) => void;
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
  undoStack: [],
  redoStack: [],
  selectBlock: (id) => set({ selectedBlockId: id }),
  highlightSourceBlock: (id) => set({ highlightedSourceBlockId: id }),
  setAutosaveState: (autosaveState, autosaveError = null) =>
    set({ autosaveState, autosaveError }),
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
  resetHistory: () => set({ undoStack: [], redoStack: [], selectedBlockId: null }),
}));
