import { describe, expect, it } from "bun:test";
import {
  checkRunsPollMs,
  openPullsPollMs,
  pollDelay,
  prMetaPollMs,
  type PollConditions,
} from "./pollInterval";
import type { CheckRun, PrFingerprints } from "@/lib/types";

const calm: PollConditions = {
  now: 1000,
  focused: true,
  offline: false,
  pausedUntil: null,
  lowUntil: null,
};

const run = (status: string): CheckRun => ({
  name: status,
  status,
  conclusion: null,
  html_url: "",
  started_at: null,
  completed_at: null,
});

describe("checkRunsPollMs", () => {
  it("polls fast while a run is queued or in progress", () => {
    expect(checkRunsPollMs([run("completed"), run("queued")], 10_000)).toBe(10_000);
    expect(checkRunsPollMs([run("in_progress")], 10_000)).toBe(10_000);
  });

  it("slows to 60s once CI is finished or there is none", () => {
    expect(checkRunsPollMs([run("completed")], 10_000)).toBe(60_000);
    expect(checkRunsPollMs([], 10_000)).toBe(60_000);
    expect(checkRunsPollMs(undefined, 10_000)).toBe(60_000);
  });
});

describe("prMetaPollMs", () => {
  it("polls fast only while mergeability is being computed", () => {
    expect(prMetaPollMs({ state: "open", mergeable: null }, 45_000)).toBe(10_000);
    expect(prMetaPollMs({ state: "open", mergeable: true }, 45_000)).toBe(60_000);
  });
});

describe("openPullsPollMs", () => {
  const now = Date.parse("2026-01-01T12:00:00Z");
  const known = (updated_at: string, ci_state: string | null): PrFingerprints => ({
    complete: true,
    prs: [
      {
        number: 1,
        updated_at,
        ci_state,
        head_sha: "a",
        base_sha: "b",
        draft: false,
        mergeable: "MERGEABLE",
        review_decision: null,
        ci_count: 0,
        comment_count: 0,
        review_count: 0,
        thread_count: 0,
      },
    ],
  });

  it("checks every minute while a PR is active or nothing is known yet", () => {
    expect(openPullsPollMs(undefined, now)).toBe(60_000);
    expect(openPullsPollMs(known("2026-01-01T11:45:00Z", "SUCCESS"), now)).toBe(60_000);
    expect(openPullsPollMs(known("2025-12-01T00:00:00Z", "PENDING"), now)).toBe(60_000);
  });

  it("checks every 5 minutes once every PR is quiet", () => {
    expect(openPullsPollMs(known("2026-01-01T11:00:00Z", "SUCCESS"), now)).toBe(300_000);
    expect(openPullsPollMs({ complete: true, prs: [] }, now)).toBe(300_000);
  });
});

describe("pollDelay", () => {
  it("keeps the base interval when nothing is wrong", () => {
    expect(pollDelay(10_000, calm)).toBe(10_000);
  });

  it("backs off when unfocused or offline, without stacking", () => {
    expect(pollDelay(10_000, { ...calm, focused: false })).toBe(30_000);
    expect(pollDelay(10_000, { ...calm, focused: false, offline: true })).toBe(60_000);
  });

  it("backs off while the quota is low, until it resets", () => {
    expect(pollDelay(10_000, { ...calm, lowUntil: 5000 })).toBe(30_000);
    expect(pollDelay(10_000, { ...calm, lowUntil: 500 })).toBe(10_000);
  });

  it("waits out a pause", () => {
    expect(pollDelay(10_000, { ...calm, pausedUntil: 61_000 })).toBe(60_000);
    expect(pollDelay(10_000, { ...calm, pausedUntil: 500 })).toBe(10_000);
  });
});
