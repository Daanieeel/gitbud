import { create } from "zustand";
import type { MergeResult } from "@/lib/merge3";

export interface ConflictDraft {
  /** Identifies the three stages the draft was built from. */
  source: string;
  /** The text the draft started as, to tell whether anything was done. */
  initialText: string;
  result: MergeResult;
  past: MergeResult[];
  future: MergeResult[];
  /** When the last change was made, to fold a burst of typing into one undo step. */
  changedAt: number;
}

interface ConflictState {
  /** Unsaved resolutions, shared by the inline panel and the editor, so neither loses work. */
  drafts: Record<string, ConflictDraft>;
  /** The file open in the merge editor. */
  editor: { repoPath: string; path: string } | null;
  openEditor: (repoPath: string, path: string) => void;
  closeEditor: () => void;
  setDraft: (key: string, draft: ConflictDraft) => void;
  clearDraft: (key: string) => void;
}

export function draftKey(repoPath: string, path: string): string {
  return `${repoPath}\0${path}`;
}

export function isDraftDirty(draft: ConflictDraft): boolean {
  return draft.result.text !== draft.initialText;
}

export const useConflictStore = create<ConflictState>((set) => ({
  drafts: {},
  editor: null,
  openEditor: (repoPath, path) => set({ editor: { repoPath, path } }),
  closeEditor: () => set({ editor: null }),
  setDraft: (key, draft) => set((s) => ({ drafts: { ...s.drafts, [key]: draft } })),
  clearDraft: (key) =>
    set((s) => {
      const drafts = { ...s.drafts };
      delete drafts[key];
      return { drafts };
    }),
}));
