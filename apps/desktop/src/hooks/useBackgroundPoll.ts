import { useEffect, useRef } from "react";
import { useQueryClient, type QueryKey, hashKey } from "@tanstack/react-query";
import { pollDelay, type PollConditions } from "@/lib/pollInterval";
import { refetchInBackground } from "@/lib/pollPriority";
import { useNetworkStore } from "@/store/useNetworkStore";
import { useRateLimitStore } from "@/store/useRateLimitStore";

export function currentPollConditions(): PollConditions {
  const { pausedUntil, lowUntil } = useRateLimitStore.getState();
  return {
    now: Date.now(),
    focused: document.hasFocus(),
    offline: useNetworkStore.getState().offline,
    pausedUntil,
    lowUntil,
  };
}

/** Polls a mounted query every `baseMs` as a background request (null: don't poll), slower when
 * the window is unfocused, the network fails or the GitHub quota runs low. Nothing is sent while
 * the window is hidden or during a rate limit pause. Several components polling the same query
 * share it: data fetched recently enough is not fetched again. */
export function useBackgroundPoll(queryKey: QueryKey, baseMs: number | null) {
  const queryClient = useQueryClient();
  const keyRef = useRef(queryKey);
  keyRef.current = queryKey;
  const hash = hashKey(queryKey);

  useEffect(() => {
    if (baseMs === null) return;
    let cancelled = false;
    let running = false;
    let timer: ReturnType<typeof setTimeout>;

    const tick = async () => {
      if (running) return;
      running = true;
      clearTimeout(timer);
      const conditions = currentPollConditions();
      const state = queryClient.getQueryState(keyRef.current);
      const fetchedAt = Math.max(state?.dataUpdatedAt ?? 0, state?.errorUpdatedAt ?? 0);
      const paused = (conditions.pausedUntil ?? 0) > conditions.now;
      const due = conditions.now - fetchedAt > pollDelay(baseMs, conditions) / 2;
      if (!paused && due && document.visibilityState === "visible") {
        await refetchInBackground(queryClient, keyRef.current);
      }
      running = false;
      if (!cancelled) schedule();
    };
    const schedule = () => {
      timer = setTimeout(() => void tick(), pollDelay(baseMs, currentPollConditions()));
    };
    // Coming back to the window catches up right away instead of waiting out a slow timer.
    const onFocus = () => void tick();
    window.addEventListener("focus", onFocus);
    schedule();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [hash, baseMs, queryClient]);
}
