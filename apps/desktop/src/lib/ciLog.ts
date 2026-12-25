import { parseAnsi, stripAnsi, type AnsiStyle } from "./ansi";
import type { CiStep } from "./types";

export type LogLevel = "error" | "warning" | "notice" | "debug" | "command";

export interface LogLine {
  /** Index into the steps array the line belongs to. */
  step: number;
  /** The text without timestamp and `##[...]` marker, ANSI sequences included. */
  raw: string;
  /** `raw` without ANSI sequences, for search and copy. */
  text: string;
  /** Color state carried over from earlier lines. */
  ansiStart: AnsiStyle;
  level: LogLevel | null;
  /** Index of the line heading the group this line is folded into. */
  parent: number | null;
  isGroup: boolean;
}

const TIMESTAMP = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d+)?Z ?/;
const MARKER =
  /^(?:##\[(group|endgroup|error|warning|notice|debug|command|section)\]|\[(command)\])/;
/** Lines the runner prints as the first thing of a step. */
const STEP_START = /^(?:##\[group\]Run |Post job cleanup\.|Cleaning up orphan processes)/;

const LEVELS = new Map<string, LogLevel>([
  ["error", "error"],
  ["warning", "warning"],
  ["notice", "notice"],
  ["debug", "debug"],
  ["command", "command"],
]);

/** The job log is one stream for all steps. The API gives each step's start and end with second
 * precision, so lines are handed to steps by timestamp, and the runner's step start lines
 * settle the cases where two steps share a second. */
function stepCursor(steps: CiStep[]) {
  const ran = steps
    .map((step, index) => ({
      index,
      name: step.name,
      start: step.started_at ? Date.parse(step.started_at) / 1000 : null,
      end: step.completed_at ? Date.parse(step.completed_at) / 1000 : null,
      skipped: step.conclusion === "skipped",
    }))
    .filter((s) => s.start !== null && !s.skipped);
  let at = 0;

  return (second: number | null, line: string): number => {
    if (second !== null) {
      const started = (i: number) => i < ran.length && second >= ran[i].start!;
      while (started(at + 1) && second > (ran[at].end ?? Infinity)) at++;
      if (STEP_START.test(line) && started(at + 1)) {
        const title = line.replace("##[group]", "");
        let named = at + 1;
        while (started(named) && ran[named].name !== title) named++;
        at = started(named) ? named : at + 1;
      }
    }
    return ran[at]?.index ?? 0;
  };
}

export function parseJobLog(log: string, steps: CiStep[]): LogLine[] {
  const lines: LogLine[] = [];
  const nextStep = stepCursor(steps);
  const groups: number[] = [];
  let ansi: AnsiStyle = {};
  let step = 0;
  let second: number | null = null;

  const rows = log.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (rows.at(-1) === "") rows.pop();
  for (const row of rows) {
    const stamp = TIMESTAMP.exec(row);
    if (stamp) second = Date.parse(`${stamp[1]}Z`) / 1000;
    const body = stamp ? row.slice(stamp[0].length) : row;
    const previous = step;
    step = nextStep(second, body);
    // A group never spans steps, an unterminated one ends with its step.
    if (step !== previous) groups.length = 0;

    const marker = MARKER.exec(body);
    const kind = marker?.[1] ?? marker?.[2];
    if (kind === "endgroup") {
      groups.pop();
      continue;
    }
    const raw = marker ? body.slice(marker[0].length) : body;
    const text = stripAnsi(raw);
    lines.push({
      step,
      raw,
      text,
      ansiStart: ansi,
      level: LEVELS.get(kind ?? "") ?? null,
      parent: groups.at(-1) ?? null,
      isGroup: kind === "group",
    });
    if (raw !== text) ansi = parseAnsi(raw, ansi).end;
    if (kind === "group") groups.push(lines.length - 1);
  }
  return lines;
}

export type LogRow =
  | { kind: "step"; step: number }
  | { kind: "line"; line: number; depth: number; number: number }
  | { kind: "empty"; step: number };

/** Indices of each step's lines. */
export function linesByStep(lines: LogLine[], stepCount: number): number[][] {
  const result: number[][] = Array.from({ length: stepCount }, () => []);
  lines.forEach((line, i) => result[line.step]?.push(i));
  return result;
}

/** The flat list the virtualizer renders: every step, and under an open one its lines, with
 * the contents of closed groups left out. */
export function buildLogRows(
  lines: LogLine[],
  byStep: number[][],
  openSteps: ReadonlySet<number>,
  openGroups: ReadonlySet<number>,
): LogRow[] {
  const rows: LogRow[] = [];
  byStep.forEach((indices, step) => {
    rows.push({ kind: "step", step });
    if (!openSteps.has(step)) return;
    if (indices.length === 0) rows.push({ kind: "empty", step });
    indices.forEach((index, position) => {
      let depth = 0;
      for (let p = lines[index].parent; p !== null; p = lines[p].parent) {
        if (!openGroups.has(p)) return;
        depth++;
      }
      rows.push({ kind: "line", line: index, depth, number: position + 1 });
    });
  });
  return rows;
}

/** The groups that have to be open for a line to show. */
export function groupAncestors(lines: LogLine[], index: number): number[] {
  const result: number[] = [];
  for (let p = lines[index].parent; p !== null; p = lines[p].parent) result.push(p);
  return result;
}

const FAILED = new Set(["failure", "timed_out", "startup_failure"]);

export function isFailed(conclusion: string | null): boolean {
  return conclusion !== null && FAILED.has(conclusion);
}

interface OpenSections {
  steps: Set<number>;
  groups: Set<number>;
}

/** What to show open at first: the first failing step, and within it any group hiding an
 * error. */
export function initialOpen(lines: LogLine[], steps: CiStep[]): OpenSections {
  const failing = steps.findIndex((s) => isFailed(s.conclusion));
  const groups = new Set<number>();
  lines.forEach((line, i) => {
    if (line.step === failing && line.level === "error") {
      for (const group of groupAncestors(lines, i)) groups.add(group);
    }
  });
  return { steps: new Set(failing === -1 ? [] : [failing]), groups };
}

/** Indices of the lines containing `query`, ignoring case. */
export function searchLog(lines: LogLine[], query: string): number[] {
  if (!query) return [];
  const needle = query.toLowerCase();
  const matches: number[] = [];
  lines.forEach((line, i) => {
    if (line.text.toLowerCase().includes(needle)) matches.push(i);
  });
  return matches;
}
