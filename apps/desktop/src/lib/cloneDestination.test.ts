import { describe, expect, it } from "bun:test";
import { cloneDestination } from "./cloneDestination";

describe("cloneDestination", () => {
  it("keeps the old folder name", () => {
    expect(cloneDestination("/Users/a/code", "/Volumes/usb/gitbud")).toBe("/Users/a/code/gitbud");
  });

  it("uses the separator of the chosen parent", () => {
    expect(cloneDestination("D:\\code\\", "C:\\old\\gitbud")).toBe("D:\\code\\gitbud");
  });
});
