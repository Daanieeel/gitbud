import { describe, expect, test } from "bun:test";
import { parseAnsi, stripAnsi } from "./ansi";
import {
  buildLogRows,
  initialOpen,
  linesByStep,
  parseJobLog,
  searchLog,
  type LogRow,
} from "./ciLog";
import { formatDuration } from "./duration";
import type { CiStep } from "./types";

const at = (second: number) => `2026-01-01T00:00:${String(second).padStart(2, "0")}Z`;
const stamp = (second: number, text: string) => `${at(second).replace("Z", ".1234567Z")} ${text}`;

const step = (name: string, start: number, end: number, conclusion = "success"): CiStep => ({
  number: 1,
  name,
  status: "completed",
  conclusion,
  started_at: at(start),
  completed_at: at(end),
});

const steps = [
  step("Set up job", 0, 1),
  step("Run actions/checkout@v4", 1, 3),
  step("Run tests", 3, 9, "failure"),
  step("Deploy", 9, 9, "skipped"),
  step("Complete job", 9, 9),
];

const log = [
  `\uFEFF${stamp(0, "Current runner version")}`,
  stamp(1, "##[group]Run actions/checkout@v4"),
  stamp(1, "  with: nothing"),
  stamp(1, "##[endgroup]"),
  stamp(3, "Checked out"),
  stamp(3, "##[group]Run tests"),
  stamp(3, "bun test"),
  stamp(3, "##[error]inside group"),
  stamp(3, "##[endgroup]"),
  stamp(5, "\x1b[31mred"),
  "continuation without timestamp \x1b[0m",
  stamp(9, "##[warning]careful"),
  stamp(9, "Cleaning up orphan processes"),
  "",
].join("\n");

describe("parseJobLog", () => {
  const lines = parseJobLog(log, steps);
  const stepOf = (text: string) => lines.find((l) => l.text === text)?.step;

  test("hands lines to steps by time and step start lines", () => {
    expect(stepOf("Current runner version")).toBe(0);
    expect(stepOf("  with: nothing")).toBe(1);
    expect(stepOf("Checked out")).toBe(1);
    expect(stepOf("bun test")).toBe(2);
    expect(stepOf("careful")).toBe(2);
    expect(stepOf("Cleaning up orphan processes")).toBe(4);
  });

  test("reads markers, groups and drops endgroup lines", () => {
    expect(lines.some((l) => l.text.includes("endgroup"))).toBe(false);
    const inside = lines.find((l) => l.text === "inside group")!;
    expect(inside.level).toBe("error");
    expect(lines[inside.parent!].text).toBe("Run tests");
    expect(lines.find((l) => l.text === "careful")?.level).toBe("warning");
  });

  test("carries color across lines", () => {
    const next = lines.find((l) => l.text.startsWith("continuation"))!;
    expect(next.ansiStart.fg).toBe(1);
  });

  test("opens the first failing step and the group with its error", () => {
    const open = initialOpen(lines, steps);
    expect([...open.steps]).toEqual([2]);
    const rows = buildLogRows(lines, linesByStep(lines, steps.length), open.steps, open.groups);
    const shown = rows.flatMap((r: LogRow) => (r.kind === "line" ? [lines[r.line].text] : []));
    expect(shown).toContain("inside group");
    expect(shown).not.toContain("Current runner version");
    expect(rows.filter((r) => r.kind === "step")).toHaveLength(steps.length);
  });

  test("folds closed groups", () => {
    const rows = buildLogRows(lines, linesByStep(lines, steps.length), new Set([1]), new Set());
    const shown = rows.flatMap((r) => (r.kind === "line" ? [lines[r.line].text] : []));
    expect(shown).toEqual(["Run actions/checkout@v4", "Checked out"]);
  });

  test("searches without color codes, ignoring case", () => {
    expect(searchLog(lines, "RED").map((i) => lines[i].text)).toEqual(["red"]);
    expect(searchLog(lines, "")).toEqual([]);
  });
});

describe("parseAnsi", () => {
  test("handles named, 256 and truecolor sequences", () => {
    const { spans, end } = parseAnsi("a\x1b[1;32mb\x1b[0m\x1b[38;5;196mc\x1b[48;2;1;2;3md");
    expect(spans.map((s) => s.text)).toEqual(["a", "b", "c", "d"]);
    expect(spans[1].style).toEqual({ bold: true, fg: 2 });
    expect(spans[2].style.fg).toBe("rgb(255, 0, 0)");
    expect(end.bg).toBe("rgb(1, 2, 3)");
  });

  test("removes other escape sequences", () => {
    expect(stripAnsi("\x1b[2Kx\x1b]0;title\x07y")).toBe("xy");
  });
});

describe("formatDuration", () => {
  test("picks two units", () => {
    expect(formatDuration(at(0), at(7))).toBe("7s");
    expect(formatDuration(at(0), "2026-01-01T00:02:05Z")).toBe("2m 5s");
    expect(formatDuration(at(0), "2026-01-01T01:04:00Z")).toBe("1h 4m");
    expect(formatDuration(null, null)).toBeNull();
  });
});
