import { create } from "zustand";

export interface RawDraft {
  /** The file's text when editing started, to notice changes made elsewhere. */
  base: string;
  text: string;
}

interface GitignoreState {
  raw: boolean;
  /** Unsaved raw edits per repository, so switching tabs does not lose them. */
  drafts: Record<string, RawDraft>;
  setRaw: (raw: boolean) => void;
  setDraft: (repoPath: string, draft: RawDraft | null) => void;
}

export const useGitignoreStore = create<GitignoreState>((set) => ({
  raw: false,
  drafts: {},
  setRaw: (raw) => set({ raw }),
  setDraft: (repoPath, draft) =>
    set((s) => {
      const drafts = { ...s.drafts };
      if (draft) drafts[repoPath] = draft;
      else delete drafts[repoPath];
      return { drafts };
    }),
}));
