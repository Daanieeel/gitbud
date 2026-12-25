import { describe, expect, it } from "bun:test";
import { isRateLimitError, isSkippedRequest, retryUnlessRateLimited } from "./rateLimit";

describe("rate limit errors", () => {
  it("tells a skipped poll from a user-facing limit", () => {
    expect(isSkippedRequest("Skipped background GitHub request: rate limit pause.")).toBe(true);
    expect(isSkippedRequest("GitHub rate limit reached. Try again in 1 minute.")).toBe(false);
    expect(isRateLimitError("GitHub rate limit reached. Try again in 1 minute.")).toBe(true);
  });

  it("retries other errors once and rate limits never", () => {
    expect(retryUnlessRateLimited(0, new Error("boom"))).toBe(true);
    expect(retryUnlessRateLimited(1, new Error("boom"))).toBe(false);
    expect(retryUnlessRateLimited(0, new Error("GitHub rate limit reached."))).toBe(false);
  });
});
