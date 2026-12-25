/** GitHub's device flow: every `slow_down` answer requires waiting at least 5 seconds longer. */
const SLOW_DOWN_STEP_SECS = 5;

/** The delay before the next token poll, in seconds. `requested` is null unless GitHub answered
 * `slow_down`; then it is the interval GitHub named, or 0 when it named none. */
export function nextPollInterval(current: number, requested: number | null): number {
  if (requested === null) return current;
  return Math.max(current + SLOW_DOWN_STEP_SECS, requested);
}
