import { describe, expect, test } from "bun:test";
import {
  applyPick,
  buildRegions,
  detectEol,
  editFromDisplay,
  editResult,
  fromDisplayOffset,
  hasConflictMarkers,
  initialResult,
  parseConflictMarkers,
  splitLines,
  toDisplayText,
  unresolvedCount,
  type LineChange,
  type MergeResult,
  type MergeSources,
} from "./merge3";

function change(base_start: number, base_len: number, side_start: number, side_len: number) {
  return { base_start, base_len, side_start, side_len } satisfies LineChange;
}

function sources(
  base: string,
  ours: string,
  theirs: string,
  ours_changes: LineChange[],
  theirs_changes: LineChange[],
): MergeSources {
  return { base, ours, theirs, ours_changes, theirs_changes };
}

/** `a b c` with line `b` changed differently by each side. */
const middle = sources(
  "a\nb\nc\n",
  "a\nO\nc\n",
  "a\nT\nc\n",
  [change(1, 1, 1, 1)],
  [change(1, 1, 1, 1)],
);

const markers = "<<<<<<< ours\nO\n=======\nT\n>>>>>>> theirs\n";

describe("splitLines", () => {
  test("keeps every terminator", () => {
    expect(splitLines("a\r\n\nb")).toEqual(["a\r\n", "\n", "b"]);
    expect(splitLines("")).toEqual([]);
  });
});

describe("detectEol", () => {
  test("takes the majority and defaults to LF", () => {
    expect(detectEol("a\r\nb\r\nc\n")).toBe("\r\n");
    expect(detectEol("a\nb\nc\r\n")).toBe("\n");
    expect(detectEol("", "no newline")).toBe("\n");
    expect(detectEol("", "a\r\n")).toBe("\r\n");
  });
});

describe("buildRegions", () => {
  test("classifies one sided, identical and conflicting changes", () => {
    const merged = sources(
      "1\n2\n3\n4\n5\n6\n7\n",
      "A\n2\n3\nS\n5\n6\nO\n",
      "1\n2\n3\nS\n5\n6\nT\n",
      [change(0, 1, 0, 1), change(3, 1, 3, 1), change(6, 1, 6, 1)],
      [change(3, 1, 3, 1), change(6, 1, 6, 1)],
    );
    expect(buildRegions(merged).map((r) => r.kind)).toEqual([
      "ours",
      "stable",
      "same",
      "stable",
      "conflict",
    ]);
  });

  test("treats touching changes as one conflict and keeps the unchanged lines of each side", () => {
    const merged = sources(
      "a\nb\nc\nd\n",
      "a\nB\nc\nd\n",
      "a\nb\nC\nd\n",
      [change(1, 1, 1, 1)],
      [change(2, 1, 2, 1)],
    );
    const region = buildRegions(merged).find((r) => r.kind === "conflict")!;
    expect(region.ours).toEqual(["B\n", "c\n"]);
    expect(region.theirs).toEqual(["b\n", "C\n"]);
  });

  // Two changes of one side inside a single larger change of the other used to lose the first.
  test("keeps every change of a side that spans several of them", () => {
    const merged = sources(
      "1\n2\n3\n4\n5\n",
      "A\n2\n3\n4\nE\n",
      "x\n",
      [change(0, 1, 0, 1), change(4, 1, 4, 1)],
      [change(0, 5, 0, 1)],
    );
    const [region] = buildRegions(merged);
    expect(region.ours).toEqual(["A\n", "2\n", "3\n", "4\n", "E\n"]);
    expect(region.theirs).toEqual(["x\n"]);
  });

  test("handles empty input", () => {
    expect(buildRegions(sources("", "", "", [], []))).toEqual([]);
    expect(initialResult(sources("", "", "", [], []))).toEqual({ text: "", blocks: [] });
  });

  test("handles a missing base (both sides added the file)", () => {
    const merged = sources("", "o\n", "t\n", [change(0, 0, 0, 1)], [change(0, 0, 0, 1)]);
    const result = initialResult(merged);
    expect(result.blocks).toHaveLength(1);
    expect(applyPick(result, 0, "both").text).toBe("o\nt\n");
    expect(applyPick(result, 0, "base").text).toBe("");
  });

  test("handles conflicts at the start and the end of the file", () => {
    const merged = sources(
      "a\nm\nz\n",
      "A\nm\nZ\n",
      "1\nm\n9\n",
      [change(0, 1, 0, 1), change(2, 1, 2, 1)],
      [change(0, 1, 0, 1), change(2, 1, 2, 1)],
    );
    let result = initialResult(merged);
    expect(result.blocks).toHaveLength(2);
    result = applyPick(applyPick(result, 0, "ours"), 1, "theirs");
    expect(result.text).toBe("A\nm\n9\n");
    expect(unresolvedCount(result)).toBe(0);
  });
});

describe("results", () => {
  test("start with markers and count the unresolved conflicts", () => {
    const result = initialResult(middle);
    expect(result.text).toBe(`a\n${markers}c\n`);
    expect(unresolvedCount(result)).toBe(1);
    expect(hasConflictMarkers(result.text)).toBe(true);
  });

  test("each pick replaces the block and can be changed again", () => {
    const start = initialResult(middle);
    const picked = (pick: Parameters<typeof applyPick>[2], from: MergeResult = start) =>
      applyPick(from, 0, pick);
    expect(picked("ours").text).toBe("a\nO\nc\n");
    expect(picked("theirs").text).toBe("a\nT\nc\n");
    expect(picked("both").text).toBe("a\nO\nT\nc\n");
    expect(picked("neither").text).toBe("a\nc\n");
    expect(picked("base").text).toBe("a\nb\nc\n");
    expect(picked("theirs", picked("neither")).text).toBe("a\nT\nc\n");
  });

  test("preserves CRLF", () => {
    const merged = sources(
      "a\r\nb\r\nc\r\n",
      "a\r\nO\r\nc\r\n",
      "a\r\nT\r\nc\r\n",
      [change(1, 1, 1, 1)],
      [change(1, 1, 1, 1)],
    );
    expect(initialResult(merged).text).toContain("<<<<<<< ours\r\nO\r\n=======\r\n");
    expect(applyPick(initialResult(merged), 0, "both").text).toBe("a\r\nO\r\nT\r\nc\r\n");
  });

  test("preserves a missing final newline", () => {
    const merged = sources("a\nb", "a\nO", "a\nT", [change(1, 1, 1, 1)], [change(1, 1, 1, 1)]);
    expect(applyPick(initialResult(merged), 0, "ours").text).toBe("a\nO");
    expect(applyPick(initialResult(merged), 0, "both").text).toBe("a\nO\nT");
  });

  test("takes a one sided change of the final newline", () => {
    const merged = sources("a\nb\n", "a\nb", "a\nb\n", [change(1, 1, 1, 1)], []);
    expect(initialResult(merged).text).toBe("a\nb");
  });
});

describe("editing the result", () => {
  const start = initialResult(middle);
  const [block] = start.blocks;

  test("moves blocks that come after the edit and leaves them unresolved", () => {
    const edited = editResult(start, 0, 0, "new\n");
    expect(edited.text.slice(edited.blocks[0].start, edited.blocks[0].end)).toBe(markers);
    expect(unresolvedCount(edited)).toBe(1);
  });

  test("ignores edits after a block", () => {
    const edited = editResult(start, start.text.length, start.text.length, "d\n");
    expect(edited.blocks[0]).toEqual(block);
  });

  test("resolves a block once its markers are gone", () => {
    const edited = editResult(start, block.start, block.end, "mine\n");
    expect(edited.blocks[0].resolution).toBe("manual");
    expect(edited.text).toBe("a\nmine\nc\n");
    expect(applyPick(edited, 0, "ours").text).toBe("a\nO\nc\n");
  });

  test("keeps a block unresolved while a marker remains", () => {
    const at = start.text.indexOf("O");
    expect(unresolvedCount(editResult(start, at, at + 1, "X"))).toBe(1);
  });

  test("handles an edit reaching across two blocks", () => {
    const two = parseConflictMarkers(`${markers}mid\n${markers}end\n`);
    const [first, second] = two.blocks;
    const edited = editResult(two, first.start + 4, second.start + 4, "-");
    const [a, b] = edited.blocks;
    expect(a.end).toBeLessThanOrEqual(b.start);
    expect(edited.text.slice(b.start, b.end)).toBe(two.text.slice(second.start + 4, second.end));
  });
});

describe("parseConflictMarkers", () => {
  test("reads git's markers including a diff3 base", () => {
    const text = "x\r\n<<<<<<< HEAD\r\no\r\n||||||| base\r\nb\r\n=======\r\nt\r\n>>>>>>> b\r\ny";
    const result = parseConflictMarkers(text);
    expect(result.blocks).toHaveLength(1);
    expect(applyPick(result, 0, "base").text).toBe("x\r\nb\r\ny");
    expect(applyPick(result, 0, "theirs").text).toBe("x\r\nt\r\ny");
  });

  test("ignores an unterminated marker", () => {
    expect(parseConflictMarkers("<<<<<<< HEAD\no\n").blocks).toEqual([]);
  });

  test("does not take a heading underline for a conflict", () => {
    expect(hasConflictMarkers("Title\n=======\n")).toBe(false);
  });
});

describe("textarea mapping", () => {
  const text = "a\r\nb\nc\r\n";

  test("shows only LF", () => {
    expect(toDisplayText(text)).toBe("a\nb\nc\n");
    expect(fromDisplayOffset(text, 2)).toBe(3);
  });

  test("changes only the edited range, keeping mixed line endings", () => {
    const edit = editFromDisplay(text, "a\nB!\nc\n", "\r\n")!;
    expect(editResult({ text, blocks: [] }, edit.start, edit.end, edit.insert).text).toBe(
      "a\r\nB!\nc\r\n",
    );
  });

  test("writes new line breaks with the file's ending", () => {
    const edit = editFromDisplay("a\r\n", "a\nb\n", "\r\n")!;
    expect("a\r\n".slice(0, edit.start) + edit.insert).toBe("a\r\nb\r\n");
  });

  test("reports no edit for an unchanged value", () => {
    expect(editFromDisplay(text, "a\nb\nc\n", "\n")).toBeNull();
  });
});
