import type { Blame, BlameLine } from "./types";

export function isUncommitted(oid: string): boolean {
  return /^0+$/.test(oid);
}

/** A block is a run of lines from the same commit. Returns for each line where its block starts. */
export function blockStarts(lines: BlameLine[]): number[] {
  const starts: number[] = [];
  lines.forEach((line, i) => {
    starts.push(i > 0 && lines[i - 1].oid === line.oid ? starts[i - 1] : i);
  });
  return starts;
}

export const AGE_STEPS = 5;

/** From 0, the oldest commit in the file, to `AGE_STEPS - 1`, the newest. */
export function ageBuckets(blame: Blame): Record<string, number> {
  const committed = Object.entries(blame.commits).filter(([oid]) => !isUncommitted(oid));
  const times = committed.map(([, c]) => c.timestamp);
  const oldest = Math.min(...times);
  const span = Math.max(...times) - oldest;
  return Object.fromEntries(
    committed.map(([oid, c]) => [
      oid,
      span === 0
        ? AGE_STEPS - 1
        : Math.min(AGE_STEPS - 1, Math.floor(((c.timestamp - oldest) / span) * AGE_STEPS)),
    ]),
  );
}

/** Indices of the lines containing `query`, ignoring case. */
export function findLines(lines: BlameLine[], query: string): number[] {
  const needle = query.toLowerCase();
  if (!needle) return [];
  return lines.flatMap((line, i) => (line.text.toLowerCase().includes(needle) ? [i] : []));
}

/** The index of the line a typed line number means, kept inside the file. */
export function lineIndex(input: string, count: number): number | null {
  const number = Number.parseInt(input, 10);
  if (Number.isNaN(number) || count === 0) return null;
  return Math.min(Math.max(number, 1), count) - 1;
}
