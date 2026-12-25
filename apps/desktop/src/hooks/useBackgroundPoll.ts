import { useEffect, useRef } from "react";
import { useQueryClient, type QueryKey, hashKey } from "@tanstack/react-query";
import { isWatching, onReturn } from "@/lib/interaction";
import { pollDelay, REFRESH_FLOOR_MS, type PollConditions } from "@/lib/pollInterval";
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
 * the window is hidden, nobody has touched it for a while, or during a rate limit pause. Several components polling the same query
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

    const tick = async (minAgeMs: number) => {
      if (running) return;
      running = true;
      clearTimeout(timer);
      const conditions = currentPollConditions();
      const state = queryClient.getQueryState(keyRef.current);
      const fetchedAt = Math.max(state?.dataUpdatedAt ?? 0, state?.errorUpdatedAt ?? 0);
      const paused = (conditions.pausedUntil ?? 0) > conditions.now;
      const due = conditions.now - fetchedAt > minAgeMs;
      if (!paused && due && isWatching()) {
        await refetchInBackground(queryClient, keyRef.current);
      }
      running = false;
      if (!cancelled) schedule();
    };
    const schedule = () => {
      const delay = pollDelay(baseMs, currentPollConditions());
      timer = setTimeout(() => void tick(delay / 2), delay);
    };
    // Coming back to the window catches up right away instead of waiting out a slow timer.
    const stopWatching = onReturn(() => void tick(REFRESH_FLOOR_MS));
    schedule();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      stopWatching();
    };
  }, [hash, baseMs, queryClient]);
}
