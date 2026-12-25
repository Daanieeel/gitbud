import { describe, expect, it } from "bun:test";
import { nextPollInterval } from "./deviceFlow";

describe("nextPollInterval", () => {
  it("keeps the interval while authorization is pending", () => {
    expect(nextPollInterval(5, null)).toBe(5);
  });

  it("waits at least 5 seconds longer after slow_down", () => {
    expect(nextPollInterval(5, 0)).toBe(10);
    expect(nextPollInterval(10, 5)).toBe(15);
  });

  it("uses GitHub's interval when it is longer", () => {
    expect(nextPollInterval(5, 30)).toBe(30);
  });
});
