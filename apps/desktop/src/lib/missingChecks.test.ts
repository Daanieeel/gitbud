import { describe, expect, it } from "bun:test";
import { missingChecksWarning } from "./missingChecks";

const base = { checkRuns: [], settled: true, conflicts: "clean" as const, workflows: ["ci.yml"] };

describe("missingChecksWarning", () => {
  it("warns when workflows exist but nothing was reported", () => {
    expect(missingChecksWarning(base)).toContain("ci.yml");
  });

  it("stays quiet while anything is still loading", () => {
    expect(missingChecksWarning({ ...base, settled: false })).toBeNull();
    expect(missingChecksWarning({ ...base, checkRuns: null })).toBeNull();
    expect(missingChecksWarning({ ...base, workflows: undefined })).toBeNull();
  });

  it("stays quiet without workflows", () => {
    expect(missingChecksWarning({ ...base, workflows: [] })).toBeNull();
  });

  it("stays quiet when a conflict explains it, or might", () => {
    expect(missingChecksWarning({ ...base, conflicts: "conflicted" })).toBeNull();
    expect(missingChecksWarning({ ...base, conflicts: "unknown" })).toBeNull();
  });

  it("stays quiet once any check is reported", () => {
    const run = {
      name: "ci",
      status: "queued",
      conclusion: null,
      html_url: "",
      started_at: null,
      completed_at: null,
    };
    expect(missingChecksWarning({ ...base, checkRuns: [run] })).toBeNull();
  });
});
