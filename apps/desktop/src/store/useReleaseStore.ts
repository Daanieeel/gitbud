import { create } from "zustand";

/** Which release the Releases tab has open. */
interface ReleaseState {
  selectedId: string | null;
  select: (id: string) => void;
}

export const useReleaseStore = create<ReleaseState>((set) => ({
  selectedId: null,
  select: (selectedId) => set({ selectedId }),
}));
