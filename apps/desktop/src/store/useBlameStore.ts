import { create } from "zustand";

export interface BlameTarget {
  repoPath: string;
  path: string;
  /** `null` blames the working tree file. */
  rev: string | null;
}

interface BlameState {
  target: BlameTarget | null;
  open: (repoPath: string, path: string, rev: string | null) => void;
  close: () => void;
}

export const useBlameStore = create<BlameState>((set) => ({
  target: null,
  open: (repoPath, path, rev) => set({ target: { repoPath, path, rev } }),
  close: () => set({ target: null }),
}));
