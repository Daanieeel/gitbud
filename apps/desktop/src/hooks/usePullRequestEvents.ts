import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { api } from "@/lib/tauri";
import { queryKeys } from "@/lib/queryKeys";
import { REFRESH_FLOOR_MS } from "@/lib/pollInterval";
import { refetchInBackground } from "@/lib/pollPriority";
import { throttle } from "@/lib/throttle";
import { refreshOpenPulls } from "@/hooks/refreshOpenPulls";

/** Lets GitHub report changes to the open PR (see `pr_events.rs`) and refetches what changed.
 * Where GitHub doesn't offer that, no event ever arrives and slow polling does the job alone. */
export function usePullRequestEvents(
  repoPath: string,
  login: string,
  number: number,
  headSha: string,
  enabled: boolean,
) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return;
    void api.githubWatchPullRequest(repoPath, login, number).catch(() => {});
    return () => void api.githubUnwatchPullRequest().catch(() => {});
  }, [repoPath, login, number, enabled]);

  useEffect(() => {
    if (!enabled) return;
    const refresh = throttle(() => {
      void refreshOpenPulls(queryClient, repoPath, login, true);
      // A finished check suite doesn't always change the PR's overall CI result.
      void refetchInBackground(queryClient, queryKeys.checkRuns(repoPath, login, headSha));
    }, REFRESH_FLOOR_MS);
    const listening = listen<{ repo_path: string; number: number }>(
      "github-pr-changed",
      ({ payload }) => {
        if (payload.repo_path === repoPath && payload.number === number) refresh.call();
      },
    );
    return () => {
      refresh.cancel();
      void listening.then((stop) => stop()).catch(() => {});
    };
  }, [queryClient, repoPath, login, number, headSha, enabled]);
}
