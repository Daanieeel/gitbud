/** What the app currently knows that should slow polling down. */
export interface PollConditions {
  now: number;
  /** End of a GitHub rate limit pause (Unix ms), or null. */
  pausedUntil: number | null;
  /** Until when the remaining quota is inside the reserve (Unix ms), or null. */
  lowUntil: number | null;
}

const LOW_QUOTA_FACTOR = 3;

/** The delay until the next background poll that would normally run every `baseMs`. */
export function pollDelay(baseMs: number, conditions: PollConditions): number {
  const { now, pausedUntil, lowUntil } = conditions;
  const factor = lowUntil !== null && lowUntil > now ? LOW_QUOTA_FACTOR : 1;
  const pause = pausedUntil !== null ? pausedUntil - now : 0;
  return Math.max(baseMs * factor, pause);
}
