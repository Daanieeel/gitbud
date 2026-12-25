import { describe, expect, it } from "bun:test";
import { brokenReasonOf, isBrokenTokenError } from "./githubAuth";

const revoked =
  "GitHub sign-in for octocat is no longer valid (GitHub rejected its token), please sign in again.";
const missing =
  "GitHub sign-in for octocat is no longer available (its token is missing from the system keychain), please sign in again.";

describe("broken token errors", () => {
  it("recognizes a revoked and a missing token", () => {
    expect(isBrokenTokenError(revoked)).toBe(true);
    expect(isBrokenTokenError(missing)).toBe(true);
    expect(brokenReasonOf(revoked)).toBe("revoked");
    expect(brokenReasonOf(missing)).toBe("missing");
  });

  it("ignores other API errors", () => {
    expect(isBrokenTokenError("GitHub API error 403 Forbidden: {}")).toBe(false);
  });
});
