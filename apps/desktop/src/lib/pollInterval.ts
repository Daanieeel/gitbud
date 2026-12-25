import type { CheckRun, PullRequest } from "@/lib/types";

/** The least time between two polls of each kind of PR data. Each hook takes the caller's
 * interval (10s for the open PR) and never goes below these. */
export const IDLE_CHECKS_POLL_MS = 60_000;
export const CONVERSATION_POLL_MS = 30_000;
export const TIMELINE_POLL_MS = 60_000;
const META_POLL_MS = 30_000;

/** Check runs: fast only while something is queued or running. */
export function checkRunsPollMs(runs: CheckRun[] | undefined, baseMs: number): number {
  const running = runs?.some((run) => run.status !== "completed") ?? false;
  return running ? baseMs : Math.max(baseMs, IDLE_CHECKS_POLL_MS);
}

/** PR details: fast only while GitHub is still computing whether it can be merged. */
export function prMetaPollMs(
  pr: Pick<PullRequest, "state" | "mergeable"> | undefined,
  baseMs: number,
): number {
  const computing = pr?.state === "open" && pr.mergeable === null;
  return computing ? baseMs : Math.max(baseMs, META_POLL_MS);
}

/** What the app currently knows that should slow polling down. */
export interface PollConditions {
  now: number;
  focused: boolean;
  /** The network store saw connection errors. */
  offline: boolean;
  /** End of a GitHub rate limit pause (Unix ms), or null. */
  pausedUntil: number | null;
  /** Until when the remaining quota is inside the reserve (Unix ms), or null. */
  lowUntil: number | null;
}

const UNFOCUSED_FACTOR = 3;
const LOW_QUOTA_FACTOR = 3;
const OFFLINE_FACTOR = 6;

/** The delay until the next background poll that would normally run every `baseMs`. */
export function pollDelay(baseMs: number, conditions: PollConditions): number {
  const { now, focused, offline, pausedUntil, lowUntil } = conditions;
  const factor = Math.max(
    1,
    focused ? 1 : UNFOCUSED_FACTOR,
    offline ? OFFLINE_FACTOR : 1,
    lowUntil !== null && lowUntil > now ? LOW_QUOTA_FACTOR : 1,
  );
  const pause = pausedUntil !== null ? pausedUntil - now : 0;
  return Math.max(baseMs * factor, pause);
}
