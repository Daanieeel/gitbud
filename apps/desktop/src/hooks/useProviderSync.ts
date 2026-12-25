import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/tauri";
import { useNetworkStore } from "@/store/useNetworkStore";
import { invalidateLocalRepoAfterSync, useRepoSyncing } from "@/hooks/queries/useGitSync";
import { isWatching, onReturn } from "@/lib/interaction";
import { openPullsPollMs, pollDelay, REFRESH_FLOOR_MS } from "@/lib/pollInterval";
import { throttle } from "@/lib/throttle";
import { currentPollConditions } from "@/hooks/useBackgroundPoll";
import { refreshOpenPulls } from "@/hooks/refreshOpenPulls";
import { useGitHubStore } from "@/store/useGitHubStore";
import { fingerprintKey, usePrFingerprintStore } from "@/store/usePrFingerprintStore";
import { useRateLimitStore } from "@/store/useRateLimitStore";

// git fetch is a real network git operation (ref advertisement + object transfer), materially
// pricier than the change check over the open PRs, so it keeps its own constant cadence.
const FETCH_INTERVAL_MS = 90_000;

/**
 * Keeps the app feeling up to date with the remote — collaboration is the whole point of a git
 * client, but everything else in this app is deliberately local-first (instant, offline-capable
 * reads straight off the local .git). This is the one place that reaches out on a timer to catch
 * what local-first can't see: what a teammate pushed.
 *
 * Two things, both paused while the window isn't visible or nobody has touched it for a while,
 * and refreshed at once when the user is back:
 *  - a silent `git fetch` for the selected repo, updating remote-tracking refs so ahead/behind
 *    counts and the remote branch list reflect what's actually on origin (never touches the
 *    working tree or local branches, so it's safe to run without the user asking)
 *  - a change check over all open PRs, refetching only what changed, so a new PR, commit,
 *    comment or CI result shows up without needing to leave and reopen the PR tab. It runs every
 *    minute, or every 5 once no open PR has moved for a while (see `openPullsPollMs`). The PR
 *    that is open doesn't wait for it: see `usePullRequestEvents`
 *
 * Skips its own fetch step entirely while a manual sync (the toolbar's fetch/pull/push/sync
 * button) is already running for this repo, so it never races or duplicates that work.
 */
export function useProviderSync(repoPath: string | null, login: string | null) {
  const queryClient = useQueryClient();
  const manualSyncInFlight = useRepoSyncing(repoPath);
  // Interval/visibility setup only needs to happen once per (repoPath, login) — reading this
  // through a ref means a manual sync starting/finishing doesn't tear down and recreate the
  // timers.
  const manualSyncRef = useRef(manualSyncInFlight);
  manualSyncRef.current = manualSyncInFlight;

  useEffect(() => {
    if (!repoPath) return;
    let cancelled = false;

    const fetchRemote = async () => {
      if (manualSyncRef.current) return;
      try {
        const hasRemote = await api.hasOriginRemote(repoPath).catch(() => false);
        if (!hasRemote) return;
        await api.gitFetch(repoPath);
        if (cancelled) return;
        useNetworkStore.getState().noteSuccess();
        // Local git state only: PR data is refreshed by the fingerprint check, per change.
        invalidateLocalRepoAfterSync(queryClient, repoPath);
      } catch (err) {
        if (!cancelled) useNetworkStore.getState().noteError(String(err));
      }
    };

    const runCheapCheck = async (background = true) => {
      if (cancelled || !login || !isWatching()) return;
      if ((useRateLimitStore.getState().pausedUntil ?? 0) > Date.now()) return;
      if (useGitHubStore.getState().brokenLogin === login) return;
      if (useNetworkStore.getState().shouldSkip()) return;
      await refreshOpenPulls(queryClient, repoPath, login, background);
    };

    // Self-rescheduling rather than setInterval, since the delay changes with what is known.
    let cheapTimer: ReturnType<typeof setTimeout>;
    const scheduleCheapCheck = () => {
      const known = usePrFingerprintStore.getState().byRepo[fingerprintKey(repoPath, login ?? "")];
      const base = openPullsPollMs(known, Date.now());
      const delay = pollDelay(base, currentPollConditions());
      cheapTimer = setTimeout(() => {
        void runCheapCheck().finally(() => {
          if (!cancelled) scheduleCheapCheck();
        });
      }, delay);
    };

    // Selecting a repo is the user's doing; the timer's checks are background ones.
    void runCheapCheck(false);
    scheduleCheapCheck();
    void fetchRemote();
    const fetchTimer = setInterval(() => {
      if (isWatching()) void fetchRemote();
    }, FETCH_INTERVAL_MS);

    // Focus and visibility usually change together, and some people switch windows a lot.
    const catchUp = throttle(() => {
      void fetchRemote();
      void runCheapCheck();
    }, REFRESH_FLOOR_MS);
    const stopWatching = onReturn(catchUp.call);

    return () => {
      cancelled = true;
      clearTimeout(cheapTimer);
      clearInterval(fetchTimer);
      catchUp.cancel();
      stopWatching();
    };
  }, [repoPath, login, queryClient]);
}
