import { describe, expect, it } from "bun:test";
import { pollDelay, type PollConditions } from "./pollInterval";

const calm: PollConditions = { now: 1000, pausedUntil: null, lowUntil: null };

describe("pollDelay", () => {
  it("keeps the base interval when nothing is wrong", () => {
    expect(pollDelay(10_000, calm)).toBe(10_000);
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
