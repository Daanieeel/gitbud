import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";

interface RateLimitState {
  /** End of a rate limit pause (Unix ms): no background request is sent before it. */
  pausedUntil: number | null;
  /** Until when the remaining quota is reserved for what the user does (Unix ms). */
  lowUntil: number | null;
}

export const useRateLimitStore = create<RateLimitState>(() => ({
  pausedUntil: null,
  lowUntil: null,
}));

let listening = false;

/** Mirrors the Rust client's `github-rate-limit` event into the store. */
export function listenForRateLimit() {
  if (listening) return;
  listening = true;
  void listen<{ paused_until: number | null; low_until: number | null }>(
    "github-rate-limit",
    (event) => {
      useRateLimitStore.setState({
        pausedUntil: event.payload.paused_until,
        lowUntil: event.payload.low_until,
      });
    },
  ).catch(() => {
    listening = false;
  });
}
