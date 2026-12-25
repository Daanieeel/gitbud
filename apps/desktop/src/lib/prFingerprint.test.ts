import { describe, expect, it } from "bun:test";
import { ciSummary, diffFingerprints } from "./prFingerprint";
import type { PrFingerprint, PrFingerprints } from "@/lib/types";

const pr = (number: number, overrides: Partial<PrFingerprint> = {}): PrFingerprint => ({
  number,
  updated_at: "t1",
  head_sha: "h1",
  base_sha: "b1",
  draft: false,
  mergeable: "MERGEABLE",
  review_decision: null,
  ci_state: "PENDING",
  ci_count: 1,
  comment_count: 0,
  review_count: 0,
  thread_count: 0,
  ...overrides,
});

const all = (...prs: PrFingerprint[]): PrFingerprints => ({ prs, complete: true });

describe("diffFingerprints", () => {
  it("reports nothing when nothing changed", () => {
    expect(diffFingerprints(all(pr(1)), all(pr(1)))).toEqual({ listChanged: false, changes: [] });
  });

  it("refetches only CI when CI finishes without updatedAt changing", () => {
    const diff = diffFingerprints(all(pr(1), pr(2)), all(pr(1, { ci_state: "SUCCESS" }), pr(2)));
    expect(diff.listChanged).toBe(false);
    expect(diff.changes).toEqual([
      { number: 1, headSha: "h1", meta: false, conversation: false, files: false, ci: true },
    ]);
  });

  it("notices a new comment", () => {
    const [change] = diffFingerprints(all(pr(1)), all(pr(1, { comment_count: 1 }))).changes;
    expect(change.conversation).toBe(true);
    expect(change.ci).toBe(false);
  });

  it("flags the list for new and closed PRs", () => {
    expect(diffFingerprints(all(pr(1)), all(pr(1), pr(2))).listChanged).toBe(true);
    const closed = diffFingerprints(all(pr(1), pr(2)), all(pr(1)));
    expect(closed.listChanged).toBe(true);
    expect(closed.changes.map((c) => c.number)).toEqual([2]);
  });

  it("ignores missing PRs in a cut off result", () => {
    const cut: PrFingerprints = { prs: [pr(1)], complete: false };
    expect(diffFingerprints(all(pr(1), pr(2)), cut).listChanged).toBe(false);
  });
});

describe("ciSummary", () => {
  it("maps GitHub's rollup states", () => {
    expect(ciSummary("SUCCESS")).toBe("passing");
    expect(ciSummary("ERROR")).toBe("failing");
    expect(ciSummary("EXPECTED")).toBe("pending");
    expect(ciSummary(null)).toBe("none");
  });
});
