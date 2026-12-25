import { describe, expect, test } from "bun:test";
import { layoutPanes, lineOfOffset, mapScroll, scrollAnchors, type Anchor } from "./conflictRows";
import { initialResult, buildRegions, type MergeSources } from "./merge3";

const sources: MergeSources = {
  base: "a\nb\nc\n",
  ours: "a\nb1\nb2\nc\n",
  theirs: "a\n\tt\nc\n",
  ours_changes: [{ base_start: 1, base_len: 1, side_start: 1, side_len: 2 }],
  theirs_changes: [{ base_start: 1, base_len: 1, side_start: 1, side_len: 1 }],
};

describe("layoutPanes", () => {
  const layout = layoutPanes(buildRegions(sources), ["ours", "base", "theirs"]);

  test("aligns the versions and numbers each on its own", () => {
    expect(layout.rows).toHaveLength(4);
    expect(layout.conflictRows).toEqual([1]);
    expect(layout.rows[2].lines.theirs).toBeNull();
    expect(layout.rows[3].lines.ours).toEqual({ number: 4, text: "c" });
    expect(layout.rows[3].lines.theirs).toEqual({ number: 3, text: "c" });
  });

  test("measures the widest line with tabs expanded", () => {
    expect(layout.columns).toBe(5);
  });

  test("handles no regions", () => {
    expect(layoutPanes([], ["ours"])).toEqual({ rows: [], conflictRows: [], columns: 0 });
  });
});

describe("scroll mapping", () => {
  const anchors: Anchor[] = [
    [0, 0],
    [10, 20],
    [30, 30],
  ];

  test("interpolates in both directions and clamps", () => {
    expect(mapScroll(anchors, 5, 0)).toBe(10);
    expect(mapScroll(anchors, 25, 1)).toBe(20);
    expect(mapScroll(anchors, 99, 0)).toBe(30);
    expect(mapScroll(anchors, -1, 0)).toBe(0);
  });

  test("anchors conflicts to their line in the result", () => {
    const layout = layoutPanes(buildRegions(sources), ["ours", "theirs"]);
    expect(scrollAnchors(layout, initialResult(sources))).toEqual([
      [0, 0],
      [1, 1],
      [4, 8],
    ]);
    expect(lineOfOffset("a\nb\n", 2)).toBe(1);
  });
});
