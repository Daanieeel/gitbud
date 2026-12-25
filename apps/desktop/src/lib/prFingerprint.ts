import type { PrFingerprint, PrFingerprints } from "@/lib/types";

/** What of one PR has to be refetched. */
export interface PrChange {
  number: number;
  headSha: string;
  /** Mergeability, reviewers, labels and the like. */
  meta: boolean;
  /** Comments, reviews, threads, timeline. */
  conversation: boolean;
  /** Changed files and review comments. */
  files: boolean;
  /** Check runs and statuses of the head commit. */
  ci: boolean;
}

export interface FingerprintDiff {
  /** The list of open PRs (or one of its rows) changed. */
  listChanged: boolean;
  changes: PrChange[];
}

function compare(before: PrFingerprint, after: PrFingerprint): PrChange {
  const differs = (...keys: (keyof PrFingerprint)[]) =>
    keys.some((key) => before[key] !== after[key]);
  const commits = differs("head_sha", "base_sha");
  const conversation = differs(
    "updated_at",
    "comment_count",
    "review_count",
    "thread_count",
    "review_decision",
  );
  return {
    number: after.number,
    headSha: after.head_sha,
    meta: commits || differs("updated_at", "mergeable", "review_decision", "draft"),
    conversation,
    files: commits || conversation,
    ci: differs("head_sha", "ci_state", "ci_count"),
  };
}

const isChanged = (c: PrChange) => c.meta || c.conversation || c.files || c.ci;

export function diffFingerprints(before: PrFingerprints, after: PrFingerprints): FingerprintDiff {
  const previous = new Map(before.prs.map((pr) => [pr.number, pr]));
  const current = new Set(after.prs.map((pr) => pr.number));
  const added = after.prs.some((pr) => !previous.has(pr.number));
  // Merged or closed since last time. Meaningless if the result was cut off.
  const gone = after.complete ? before.prs.filter((pr) => !current.has(pr.number)) : [];

  const changes = after.prs.flatMap((pr) => {
    const old = previous.get(pr.number);
    if (!old) return [];
    const change = compare(old, pr);
    return isChanged(change) ? [change] : [];
  });
  const closed = gone.map((pr) => ({
    number: pr.number,
    headSha: pr.head_sha,
    meta: true,
    conversation: true,
    files: false,
    ci: false,
  }));
  return {
    // A CI result alone doesn't change the list: its badge reads the fingerprint itself.
    listChanged: added || gone.length > 0 || changes.some((c) => c.meta),
    changes: [...changes, ...closed],
  };
}

export type CiSummary = "passing" | "failing" | "pending" | "none";

const ROLLUP_SUMMARY = new Map<string, CiSummary>([
  ["SUCCESS", "passing"],
  ["FAILURE", "failing"],
  ["ERROR", "failing"],
  ["PENDING", "pending"],
  ["EXPECTED", "pending"],
]);

export function ciSummary(state: string | null): CiSummary {
  return ROLLUP_SUMMARY.get(state ?? "") ?? "none";
}
