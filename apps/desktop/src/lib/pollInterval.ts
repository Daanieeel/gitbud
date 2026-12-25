import type { CheckRun, PrFingerprints, PullRequest } from "@/lib/types";

// Polling is only the safety net: GitHub reports changes to the open PR itself where it can (see
// `usePullRequestEvents`), and coming back to the window refreshes at once. So the intervals are
// slow. Each hook takes the caller's interval (45s for the open PR) and never goes below these.
const IDLE_CHECKS_POLL_MS = 60_000;
export const CONVERSATION_POLL_MS = 60_000;
export const TIMELINE_POLL_MS = 60_000;
const META_POLL_MS = 60_000;
/** GitHub works out within seconds whether a PR can be merged. */
const MERGEABLE_POLL_MS = 10_000;

/** Nothing refreshes more often than this, however often the user switches windows or GitHub
 * reports a change. */
export const REFRESH_FLOOR_MS = 10_000;

const OPEN_PULLS_POLL_MS = 60_000;
const QUIET_PULLS_POLL_MS = 5 * 60_000;
const QUIET_AFTER_MS = 30 * 60_000;

/** The change check over all open PRs: rare once none of them has moved for a while. */
export function openPullsPollMs(known: PrFingerprints | undefined, now: number): number {
  const active = known?.prs.some(
    (pr) => pr.ci_state === "PENDING" || now - Date.parse(pr.updated_at) < QUIET_AFTER_MS,
  );
  return active === false ? QUIET_PULLS_POLL_MS : OPEN_PULLS_POLL_MS;
}

/** Check runs: faster only while something is queued or running. */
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
  return computing ? MERGEABLE_POLL_MS : Math.max(baseMs, META_POLL_MS);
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
