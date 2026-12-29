import { create } from 'zustand';
import type { AIReviewStartOptions } from '../components/ai/AIReviewPanel';

interface AIReviewStoreState {
  selectedReviewIdByDoc: Record<string, string>;
  pendingAutoStartDocId: string | null;
  savingDocId: string | null;
  startingDocId: string | null;
  errorByDoc: Record<string, string | null>;
  consentModalDocId: string | null;
  pendingOptsByDoc: Record<string, AIReviewStartOptions | null>;

  setSelectedReviewId: (docId: string, reviewId: string) => void;
  requestAutoStartFromNavigation: (docId: string) => void;
  clearPendingAutoStart: (docId: string) => void;
  setSavingDocId: (docId: string | null) => void;
  setStartingDocId: (docId: string | null) => void;
  setError: (docId: string, error: string | null) => void;
  openConsentModal: (docId: string, opts: AIReviewStartOptions) => void;
  closeConsentModal: () => void;
}

export const useAIReviewStore = create<AIReviewStoreState>((set) => ({
  selectedReviewIdByDoc: {},
  pendingAutoStartDocId: null,
  savingDocId: null,
  startingDocId: null,
  errorByDoc: {},
  consentModalDocId: null,
  pendingOptsByDoc: {},

  setSelectedReviewId: (docId, reviewId) =>
    set((s) => ({
      selectedReviewIdByDoc: { ...s.selectedReviewIdByDoc, [docId]: reviewId },
    })),

  requestAutoStartFromNavigation: (docId) =>
    set({ pendingAutoStartDocId: docId }),

  clearPendingAutoStart: (docId) =>
    set((s) => ({
      pendingAutoStartDocId: s.pendingAutoStartDocId === docId ? null : s.pendingAutoStartDocId,
    })),

  setSavingDocId: (docId) => set({ savingDocId: docId }),

  setStartingDocId: (docId) => set({ startingDocId: docId }),

  setError: (docId, error) =>
    set((s) => ({
      errorByDoc: { ...s.errorByDoc, [docId]: error },
    })),

  openConsentModal: (docId, opts) =>
    set((s) => ({
      consentModalDocId: docId,
      pendingOptsByDoc: { ...s.pendingOptsByDoc, [docId]: opts },
    })),

  closeConsentModal: () => set({ consentModalDocId: null }),
}));
