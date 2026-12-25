import type { QueryClient } from "@tanstack/react-query";
import { api } from "@/lib/tauri";
import { queryKeys } from "@/lib/queryKeys";
import { applyPrChanges } from "@/lib/applyPrChanges";
import { diffFingerprints } from "@/lib/prFingerprint";
import { refetchInBackground } from "@/lib/pollPriority";
import { isRateLimitError } from "@/lib/rateLimit";
import { useNetworkStore } from "@/store/useNetworkStore";
import { fingerprintKey, usePrFingerprintStore } from "@/store/usePrFingerprintStore";

function refetchList(queryClient: QueryClient, repoPath: string, login: string) {
  const queryKey = queryKeys.prList(repoPath, login, "open");
  void queryClient.invalidateQueries({ queryKey, refetchType: "none" });
  void refetchInBackground(queryClient, queryKey);
}

/** One "did anything change" request for all open PRs, then refetches only what did. Repos
 * whose origin isn't recognized as GitHub (provider gating disabled) refresh the list instead. */
export async function refreshOpenPulls(
  queryClient: QueryClient,
  repoPath: string,
  login: string,
  background: boolean,
): Promise<void> {
  const remote = await api.githubRemoteOwnerRepo(repoPath).catch(() => null);
  if (!remote) {
    refetchList(queryClient, repoPath, login);
    return;
  }
  const key = fingerprintKey(repoPath, login);
  try {
    const next = await api.githubPrFingerprints(repoPath, login, background);
    const { byRepo, failed } = usePrFingerprintStore.getState();
    const previous = byRepo[key];
    usePrFingerprintStore.setState({
      byRepo: { ...byRepo, [key]: next },
      failed: { ...failed, [key]: false },
    });
    useNetworkStore.getState().noteSuccess();
    if (previous) {
      applyPrChanges(queryClient, repoPath, login, diffFingerprints(previous, next));
      return;
    }
    // Nothing to compare with yet: the list may be older than this fingerprint.
    refetchList(queryClient, repoPath, login);
  } catch (err) {
    const message = String(err);
    // Falling back to per-PR requests during a rate limit would only make it worse.
    if (isRateLimitError(message)) return;
    useNetworkStore.getState().noteError(message);
    usePrFingerprintStore.setState((s) => ({ failed: { ...s.failed, [key]: true } }));
    refetchList(queryClient, repoPath, login);
  }
}
