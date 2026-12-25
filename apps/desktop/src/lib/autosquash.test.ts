import { describe, expect, test } from "bun:test";
import { applyAutosquash, type RebaseAction } from "./autosquash";

function rows(...summaries: string[]) {
  // SAFETY: widens the literal "pick" so results can be compared with any action.
  return summaries.map((summary, i) => ({
    commit: { oid: String(i), summary },
    action: "pick" as RebaseAction,
  }));
}

function plan(...summaries: string[]) {
  return applyAutosquash(rows(...summaries)).map((r) => `${r.action} ${r.commit.summary}`);
}

describe("applyAutosquash", () => {
  test("handles an empty list", () => {
    expect(applyAutosquash([])).toEqual([]);
  });

  test("moves fixups and squashes behind their target, keeping their order", () => {
    expect(plan("add a", "add b", "fixup! add a", "squash! add a")).toEqual([
      "pick add a",
      "fixup fixup! add a",
      "squash squash! add a",
      "pick add b",
    ]);
  });

  test("leaves a fixup without a target in place", () => {
    expect(plan("add b", "fixup! missing")).toEqual(["pick add b", "pick fixup! missing"]);
  });

  test("does not look for a target later in the list", () => {
    expect(plan("fixup! add a", "add a")).toEqual(["pick fixup! add a", "pick add a"]);
  });

  test("prefers the oldest of two equal summaries", () => {
    expect(plan("wip", "wip", "fixup! wip").slice(0, 2)).toEqual(["pick wip", "fixup fixup! wip"]);
  });

  test("resolves a fixup of a fixup to the original commit", () => {
    expect(plan("add a", "add b", "fixup! fixup! add a")).toEqual([
      "pick add a",
      "fixup fixup! fixup! add a",
      "pick add b",
    ]);
  });

  test("matches a shortened summary, after exact ones", () => {
    expect(plan("add parser tests", "add parser", "fixup! add parser", "fixup! add par")).toEqual([
      "pick add parser tests",
      "fixup fixup! add par",
      "pick add parser",
      "fixup fixup! add parser",
    ]);
  });
});
