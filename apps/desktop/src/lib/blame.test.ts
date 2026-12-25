import { describe, expect, test } from "bun:test";
import { ageBuckets, blockStarts, findLines, isUncommitted, lineIndex } from "./blame";
import type { Blame, BlameLine } from "./types";

const ZERO = "0".repeat(40);

function line(oid: string, text = ""): BlameLine {
  return { line_no: 1, orig_line_no: 1, oid, text, previous: null };
}

function blame(times: Record<string, number>): Blame {
  return {
    binary: false,
    lines: [],
    commits: Object.fromEntries(
      Object.entries(times).map(([oid, timestamp]) => [
        oid,
        { author_name: "", author_email: "", summary: "", timestamp },
      ]),
    ),
  };
}

describe("blame helpers", () => {
  test("groups consecutive lines of one commit", () => {
    expect(blockStarts([line("a"), line("a"), line("b"), line("a")])).toEqual([0, 0, 2, 3]);
    expect(blockStarts([])).toEqual([]);
  });

  test("buckets commits by age, ignoring uncommitted lines", () => {
    expect(ageBuckets(blame({ a: 0, b: 50, c: 100, [ZERO]: 0 }))).toEqual({ a: 0, b: 2, c: 4 });
    expect(ageBuckets(blame({ a: 7 }))).toEqual({ a: 4 });
    expect(ageBuckets(blame({}))).toEqual({});
    expect(isUncommitted(ZERO)).toBe(true);
  });

  test("searches the code ignoring case", () => {
    expect(findLines([line("a", "Foo"), line("a", "bar"), line("a", "food")], "foo")).toEqual([
      0, 2,
    ]);
    expect(findLines([line("a", "x")], "")).toEqual([]);
  });

  test("clamps a typed line number", () => {
    expect(lineIndex("3", 10)).toBe(2);
    expect(lineIndex("99", 10)).toBe(9);
    expect(lineIndex("0", 10)).toBe(0);
    expect(lineIndex("x", 10)).toBeNull();
    expect(lineIndex("1", 0)).toBeNull();
  });
});
