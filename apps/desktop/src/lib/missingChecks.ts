import type { ConflictState } from "./mergeReadiness";
import type { CheckRun } from "./types";

interface MissingChecksInput {
  checkRuns: CheckRun[] | null;
  /** Whether the check runs have been fetched live since the dialog opened. */
  settled: boolean;
  conflicts: ConflictState;
  /** File names of the workflows expected to report on this PR, `undefined` while unknown. */
  workflows: string[] | undefined;
}

/** Why an empty check list is suspicious, or `null` when it isn't (or can't be said yet). A
 * conflict, or one GitHub is still looking for, already explains missing checks. */
export function missingChecksWarning({
  checkRuns,
  settled,
  conflicts,
  workflows,
}: MissingChecksInput): string | null {
  if (!settled || conflicts !== "clean") return null;
  if (checkRuns === null || checkRuns.length > 0 || !workflows?.length) return null;
  return `GitHub has reported no checks for this commit, although ${workflows.join(", ")} should run for this pull request. It may still be starting, be waiting for approval, be disabled or be skipped by a path filter. You can still merge.`;
}
