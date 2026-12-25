import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { refetchInBackground } from "@/lib/pollPriority";
import type { FingerprintDiff, PrChange } from "@/lib/prFingerprint";

/** The queries that show what changed about one PR. */
function staleKeys(repoPath: string, login: string, change: PrChange): QueryKey[] {
  const { number, headSha } = change;
  const byPart: [boolean, QueryKey[]][] = [
    [change.meta, [queryKeys.prMeta(repoPath, login, number)]],
    [
      change.conversation,
      [
        queryKeys.prReviews(repoPath, login, number),
        queryKeys.prIssueComments(repoPath, login, number),
        queryKeys.prTimelineEvents(repoPath, login, number),
        queryKeys.reviewThreads(repoPath, login, number),
      ],
    ],
    [change.files, [queryKeys.prDetail(repoPath, login, number)]],
    [change.ci, [queryKeys.checkRuns(repoPath, login, headSha)]],
  ];
  return byPart.flatMap(([stale, keys]) => (stale ? keys : []));
}

/** Refetches what is on screen and marks the rest stale, for only the PRs that changed. */
export function applyPrChanges(
  queryClient: QueryClient,
  repoPath: string,
  login: string,
  diff: FingerprintDiff,
): void {
  if (diff.listChanged) {
    const queryKey = queryKeys.prList(repoPath, login, "open");
    void queryClient.invalidateQueries({
      queryKey: ["pr-list", repoPath, login],
      refetchType: "none",
    });
    void refetchInBackground(queryClient, queryKey, true);
  }
  for (const key of diff.changes.flatMap((change) => staleKeys(repoPath, login, change))) {
    void queryClient.invalidateQueries({ queryKey: key, exact: true, refetchType: "none" });
    void refetchInBackground(queryClient, key, true);
  }
}
