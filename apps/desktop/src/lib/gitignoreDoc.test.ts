import { describe, expect, test } from "bun:test";
import {
  addRule,
  appendBlock,
  deleteLine,
  isValidPattern,
  moveRule,
  parseGroups,
  toggleRule,
  updateComment,
  updateRule,
} from "./gitignoreDoc";

const text = "# Build\r\n/out\r\n#*.tmp\r\n\r\n# Logs\r\n*.log\r\n!keep.log";

describe("parseGroups", () => {
  test("reads groups, negations and disabled rules", () => {
    const [build, logs] = parseGroups(text);
    expect(build.comments).toEqual([{ line: 0, text: "Build" }]);
    expect(build.rules).toEqual([
      { line: 1, pattern: "/out", negated: false, enabled: true },
      { line: 2, pattern: "*.tmp", negated: false, enabled: false },
    ]);
    expect(logs.rules[1]).toEqual({ line: 6, pattern: "keep.log", negated: true, enabled: true });
  });

  test("handles empty and comment only files", () => {
    expect(parseGroups("")).toEqual([]);
    expect(parseGroups("# only\n")[0].rules).toEqual([]);
  });
});

describe("edits", () => {
  test("keep every other byte", () => {
    expect(updateRule(text, 1, { pattern: "/dist", negated: false })).toBe(
      text.replace("/out", "/dist"),
    );
    expect(updateComment(text, 4, "Log files")).toBe(text.replace("# Logs", "# Log files"));
    expect(deleteLine(text, 1)).toBe(text.replace("/out\r\n", ""));
  });

  test("disable and enable a rule reversibly", () => {
    const off = toggleRule(text, 5);
    expect(off).toBe(text.replace("\r\n*.log", "\r\n#*.log"));
    expect(toggleRule(off, 5)).toBe(text);
    expect(parseGroups(toggleRule("my file\n", 0))[0].rules[0].enabled).toBe(false);
  });

  test("append with the file's line ending, keeping a missing final newline", () => {
    expect(addRule(text, { pattern: "x", negated: true })).toBe(`${text}\r\n!x`);
    expect(addRule("a\n", { pattern: "b", negated: false })).toBe("a\nb\n");
    expect(addRule("", { pattern: "#b", negated: false })).toBe("\\#b\n");
    expect(addRule("a\n", { pattern: "b", negated: false }, "why")).toBe("a\n\n# why\nb\n");
    expect(appendBlock("a", "# T\nb\n")).toBe("a\n\n# T\nb\n");
  });

  test("move a rule past its neighbour, across groups", () => {
    expect(moveRule("a\r\nb\nc", 2, -1)).toBe("a\r\nc\nb");
    expect(moveRule("# A\na\n\n# B\nb\n", 4, -1)).toBe("# A\nb\na\n\n# B\n");
    expect(moveRule("a\nb\n", 0, -1)).toBe("a\nb\n");
    expect(moveRule("a\nb\n", 0, 1)).toBe("b\na\n");
  });

  test("reject empty patterns", () => {
    expect(isValidPattern("!")).toBe(false);
    expect(isValidPattern("  ")).toBe(false);
    expect(isValidPattern("a")).toBe(true);
  });
});
