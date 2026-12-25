/** Layout of the merge editor: the three versions aligned row by row, and the mapping between
 * those rows and the lines of the result. */

import type { MergeResult, Region, RegionKind } from "./merge3";

export type Version = "ours" | "base" | "theirs";

export interface PaneLine {
  number: number;
  text: string;
}

export interface PaneRow {
  kind: RegionKind;
  /** Which conflict the row belongs to, counted from zero. */
  conflict: number | null;
  lines: Record<Version, PaneLine | null>;
}

export interface PaneLayout {
  rows: PaneRow[];
  /** The first row of each conflict. */
  conflictRows: number[];
  /** Length of the longest line, which sets how far every pane can scroll sideways. */
  columns: number;
}

const TAB_WIDTH = 4;

export function visibleLength(line: string): number {
  return line.replace(/\r?\n$/, "").replace(/\t/g, " ".repeat(TAB_WIDTH)).length;
}

/** Every region takes as many rows as its longest shown version, so the panes stay aligned. */
export function layoutPanes(regions: Region[], versions: Version[]): PaneLayout {
  const rows: PaneRow[] = [];
  const conflictRows: number[] = [];
  const next = { ours: 1, base: 1, theirs: 1 } satisfies Record<Version, number>;
  let columns = 0;

  for (const region of regions) {
    const conflict = region.kind === "conflict" ? conflictRows.length : null;
    // A conflict where every shown version is empty still needs a row to be found.
    const height = Math.max(conflict === null ? 0 : 1, ...versions.map((v) => region[v].length));
    if (conflict !== null) conflictRows.push(rows.length);
    for (let i = 0; i < height; i++) {
      const line = (version: Version): PaneLine | null => {
        const text = region[version][i];
        if (text === undefined) return null;
        columns = Math.max(columns, visibleLength(text));
        return { number: next[version] + i, text: text.replace(/\r?\n$/, "") };
      };
      rows.push({
        kind: region.kind,
        conflict,
        lines: { ours: line("ours"), base: line("base"), theirs: line("theirs") },
      });
    }
    for (const version of ["ours", "base", "theirs"] as const) {
      next[version] += region[version].length;
    }
  }
  return { rows, conflictRows, columns };
}

/** A matching point: pane row and result line. */
export type Anchor = [row: number, line: number];

export function lineOfOffset(text: string, offset: number): number {
  let line = 0;
  for (let i = text.indexOf("\n"); i !== -1 && i < offset; i = text.indexOf("\n", i + 1)) line++;
  return line;
}

export function scrollAnchors(layout: PaneLayout, result: MergeResult): Anchor[] {
  const end: Anchor = [layout.rows.length, lineOfOffset(result.text, result.text.length)];
  // A result rebuilt from the file on disk may not have the same conflicts.
  const matching = result.blocks.length === layout.conflictRows.length;
  const conflicts: Anchor[] = matching
    ? result.blocks.map((b, i) => [layout.conflictRows[i], lineOfOffset(result.text, b.start)])
    : [];
  return [[0, 0], ...conflicts, end];
}

/** Interpolates between the anchors, from rows to result lines (`from` 0) or back (`from` 1). */
export function mapScroll(anchors: Anchor[], position: number, from: 0 | 1): number {
  const to = from === 0 ? 1 : 0;
  const after = anchors.findIndex((a) => a[from] > position);
  if (after === -1) return anchors.at(-1)?.[to] ?? 0;
  if (after === 0) return anchors[0][to];
  const low = anchors[after - 1];
  const high = anchors[after];
  const share = (position - low[from]) / (high[from] - low[from]);
  return low[to] + share * (high[to] - low[to]);
}
