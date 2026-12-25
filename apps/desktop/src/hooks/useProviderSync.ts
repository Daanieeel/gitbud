import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/tauri";
import { useNetworkStore } from "@/store/useNetworkStore";
import { invalidateLocalRepoAfterSync, useRepoSyncing } from "@/hooks/queries/useGitSync";
import { pollDelay } from "@/lib/pollInterval";
import { currentPollConditions } from "@/hooks/useBackgroundPoll";
import { refreshOpenPulls } from "@/hooks/refreshOpenPulls";
import { useGitHubStore } from "@/store/useGitHubStore";
import { useRateLimitStore } from "@/store/useRateLimitStore";

// The open-PR change check is one cheap GraphQL query (see `fingerprint.rs`), so poll it fast right after opening the app or
// switching repos (when "did anything change" is most likely to matter and most worth
// answering quickly), then back off in two steps as that stops being freshly true.
// Tiers checked in order — the first one whose `maxElapsedMs` the elapsed time is still under
// wins. The last tier's `maxElapsedMs` is Infinity so there's always a match.
const POLL_TIERS: { maxElapsedMs: number; intervalMs: number }[] = [
  { maxElapsedMs: 3 * 60_000, intervalMs: 5_000 },
  { maxElapsedMs: 30 * 60_000, intervalMs: 30_000 },
  { maxElapsedMs: Infinity, intervalMs: 60_000 },
];
// git fetch is a real network git operation (ref advertisement + object transfer), materially
// pricier than that query, so it is kept on its own slower, constant cadence rather than riding
// the burst/steady schedule above.
const FETCH_INTERVAL_MS = 90_000;

function isWindowVisible() {
  // Tauri's webview always has `document` — no SSR/non-browser context to guard against here.
  return document.visibilityState === "visible";
}

/**
 * Keeps the app feeling up to date with the remote — collaboration is the whole point of a git
 * client, but everything else in this app is deliberately local-first (instant, offline-capable
 * reads straight off the local .git). This is the one place that reaches out on a timer to catch
 * what local-first can't see: what a teammate pushed.
 *
 * Two things, both paused while the window isn't visible (minimized/backgrounded/another tab
 * costs nothing) and refreshed once immediately on becoming visible again:
 *  - a silent `git fetch` for the selected repo, updating remote-tracking refs so ahead/behind
 *    counts and the remote branch list reflect what's actually on origin — never touches the
 *    working tree or local branches, so it's safe to run without the user asking. Runs on its
 *    own constant, slow interval — see FETCH_INTERVAL_MS above for why.
 *  - a change check over all open PRs, refetching only what changed, so a new PR, commit,
 *    comment or CI result shows up without needing to leave and reopen the PR tab
 * This shares a three-tier schedule (see constants above — 5s for the first 3 minutes, 30s for
 * the next 30, 60s after that), reset whenever this repo/login is (re)selected — not on every
 * window refocus, so alt-tabbing back and forth doesn't perpetually re-arm the fast interval. A
 * plain refocus still gets one immediate refresh of both (via the visibilitychange listener
 * below), just not a sustained fast window.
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
    const burstStartedAt = Date.now();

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
      if (cancelled || !login || !isWindowVisible()) return;
      if ((useRateLimitStore.getState().pausedUntil ?? 0) > Date.now()) return;
      if (useGitHubStore.getState().brokenLogin === login) return;
      if (useNetworkStore.getState().shouldSkip()) return;
      await refreshOpenPulls(queryClient, repoPath, login, background);
    };

    // Self-rescheduling rather than setInterval, since the delay itself changes (fast → steady)
    // partway through — a fixed setInterval can't do that without being torn down and recreated.
    // The burst clock runs in real wall-time from when this repo/login was selected, regardless
    // of visibility — the simplification being that a repo left backgrounded for the whole burst
    // window and only looked at afterward gets the steady (slower) cadence from then on rather
    // than a fresh burst, on the logic that the one immediate refresh below already caught it up.
    let cheapTimer: ReturnType<typeof setTimeout>;
    const scheduleCheapCheck = () => {
      const elapsed = Date.now() - burstStartedAt;
      const base = POLL_TIERS.find((tier) => elapsed < tier.maxElapsedMs)!.intervalMs;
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
    const fetchTimer = setInterval(() => void fetchRemote(), FETCH_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (!isWindowVisible()) return;
      void fetchRemote();
      void runCheapCheck();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelled = true;
      clearTimeout(cheapTimer);
      clearInterval(fetchTimer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [repoPath, login, queryClient]);
}
