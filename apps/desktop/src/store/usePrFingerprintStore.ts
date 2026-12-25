import { create } from "zustand";
import type { PrFingerprints } from "@/lib/types";

interface FingerprintState {
  /** The last fingerprint of each repo and account. */
  byRepo: Record<string, PrFingerprints>;
  /** Repos whose fingerprint query fails, so rows fetch their own check runs instead. */
  failed: Record<string, boolean>;
}

export const usePrFingerprintStore = create<FingerprintState>(() => ({ byRepo: {}, failed: {} }));

export function fingerprintKey(repoPath: string, login: string): string {
  return `${repoPath}\n${login}`;
}
