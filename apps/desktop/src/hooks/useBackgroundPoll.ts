import { useEffect, useRef } from "react";
import { useQueryClient, type QueryKey, hashKey } from "@tanstack/react-query";
import { pollDelay } from "@/lib/pollInterval";
import { refetchInBackground } from "@/lib/pollPriority";
import { useRateLimitStore } from "@/store/useRateLimitStore";

/** Polls a mounted query every `baseMs` as a background request (null: don't poll), backing off
 * with the GitHub rate limit. Nothing is sent while the window is hidden. Several components
 * polling the same query share it: data fetched recently enough is not fetched again. */
export function useBackgroundPoll(queryKey: QueryKey, baseMs: number | null) {
  const queryClient = useQueryClient();
  const keyRef = useRef(queryKey);
  keyRef.current = queryKey;
  const hash = hashKey(queryKey);

  useEffect(() => {
    if (baseMs === null) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const delay = () => {
      const { pausedUntil, lowUntil } = useRateLimitStore.getState();
      return pollDelay(baseMs, { now: Date.now(), pausedUntil, lowUntil });
    };

    const tick = async () => {
      const wait = delay();
      const state = queryClient.getQueryState(keyRef.current);
      const fetchedAt = Math.max(state?.dataUpdatedAt ?? 0, state?.errorUpdatedAt ?? 0);
      const paused = (useRateLimitStore.getState().pausedUntil ?? 0) > Date.now();
      if (!paused && document.visibilityState === "visible" && Date.now() - fetchedAt > wait / 2) {
        await refetchInBackground(queryClient, keyRef.current);
      }
      if (!cancelled) schedule();
    };
    const schedule = () => {
      timer = setTimeout(() => void tick(), delay());
    };
    schedule();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [hash, baseMs, queryClient]);
}
