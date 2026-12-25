/** Three way merge of a conflicted file, and the editable result built from it. Every line keeps
 * its own terminator, so line endings and a missing final newline survive exactly. */

export type Pick = "ours" | "theirs" | "both" | "neither" | "base";

/** A changed line range between the base and one side, zero based. */
export interface LineChange {
  base_start: number;
  base_len: number;
  side_start: number;
  side_len: number;
}

export interface MergeSources {
  base: string;
  ours: string;
  theirs: string;
  ours_changes: LineChange[];
  theirs_changes: LineChange[];
}

/** "same" means both sides made the identical change, which needs no decision. */
export type RegionKind = "stable" | "ours" | "theirs" | "same" | "conflict";

export interface Region {
  kind: RegionKind;
  base: string[];
  ours: string[];
  theirs: string[];
}

export type Eol = "\n" | "\r\n";

/** Splits after every `\n` (git's idea of a line). Joining the result gives the text back. */
export function splitLines(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

export function detectEol(...texts: string[]): Eol {
  const text = texts.find((t) => t.includes("\n")) ?? "";
  const all = text.split("\n").length - 1;
  const crlf = text.split("\r\n").length - 1;
  return crlf * 2 > all ? "\r\n" : "\n";
}

type Side = "ours" | "theirs";

interface SideChange extends LineChange {
  side: Side;
}

interface Cluster {
  start: number;
  end: number;
  changes: SideChange[];
}

/** Groups changes whose base ranges overlap or touch, which is what git treats as conflicting. */
function clusterChanges(sources: MergeSources): Cluster[] {
  const changes: SideChange[] = [
    ...sources.ours_changes.map((c) => ({ ...c, side: "ours" as const })),
    ...sources.theirs_changes.map((c) => ({ ...c, side: "theirs" as const })),
  ].sort((a, b) => a.base_start - b.base_start || a.base_len - b.base_len);

  const clusters: Cluster[] = [];
  for (const change of changes) {
    const end = change.base_start + change.base_len;
    const last = clusters.at(-1);
    if (last && change.base_start <= last.end) {
      last.end = Math.max(last.end, end);
      last.changes.push(change);
    } else {
      clusters.push({ start: change.base_start, end, changes: [change] });
    }
  }
  return clusters;
}

/** What one side holds in place of the cluster's base range. */
function sideLines(base: string[], side: string[], cluster: Cluster, which: Side): string[] {
  const out: string[] = [];
  let cursor = cluster.start;
  for (const change of cluster.changes.filter((c) => c.side === which)) {
    out.push(...base.slice(cursor, change.base_start));
    out.push(...side.slice(change.side_start, change.side_start + change.side_len));
    cursor = change.base_start + change.base_len;
  }
  out.push(...base.slice(cursor, cluster.end));
  return out;
}

function classify(cluster: Cluster, ours: string[], theirs: string[]): RegionKind {
  const sides = new Set(cluster.changes.map((c) => c.side));
  if (sides.size === 1) return cluster.changes[0].side;
  return ours.join("") === theirs.join("") ? "same" : "conflict";
}

function stable(lines: string[]): Region {
  return { kind: "stable", base: lines, ours: lines, theirs: lines };
}

export function buildRegions(sources: MergeSources): Region[] {
  const base = splitLines(sources.base);
  const ours = splitLines(sources.ours);
  const theirs = splitLines(sources.theirs);

  const regions: Region[] = [];
  let cursor = 0;
  for (const cluster of clusterChanges(sources)) {
    if (cluster.start > cursor) regions.push(stable(base.slice(cursor, cluster.start)));
    const region = {
      base: base.slice(cluster.start, cluster.end),
      ours: sideLines(base, ours, cluster, "ours"),
      theirs: sideLines(base, theirs, cluster, "theirs"),
    };
    regions.push({ ...region, kind: classify(cluster, region.ours, region.theirs) });
    cursor = cluster.end;
  }
  if (cursor < base.length) regions.push(stable(base.slice(cursor)));
  return regions;
}

/** One conflict's place in the result text, with what it can be replaced by. */
export interface ResultBlock {
  /** Character offsets into `MergeResult.text`. */
  start: number;
  end: number;
  ours: string;
  theirs: string;
  base: string;
  eol: Eol;
  /** `null` while unresolved. */
  resolution: Pick | "manual" | null;
}

export interface MergeResult {
  text: string;
  blocks: ResultBlock[];
}

/** Puts a line break after `text` if it lacks one and something is going to follow. */
function terminated(text: string, eol: Eol): string {
  return text === "" || text.endsWith("\n") ? text : text + eol;
}

export function pickText(block: ResultBlock, pick: Pick): string {
  const options: Record<Pick, () => string> = {
    ours: () => block.ours,
    theirs: () => block.theirs,
    base: () => block.base,
    neither: () => "",
    both: () => (block.theirs ? terminated(block.ours, block.eol) + block.theirs : block.ours),
  };
  return options[pick]();
}

function markerText(ours: string, theirs: string, eol: Eol): string {
  return `<<<<<<< ours${eol}${terminated(ours, eol)}=======${eol}${terminated(theirs, eol)}>>>>>>> theirs${eol}`;
}

/** The merge with every unambiguous change applied and conflict markers for the rest. */
export function initialResult(sources: MergeSources): MergeResult {
  const eol = detectEol(sources.ours, sources.theirs, sources.base);
  let text = "";
  const blocks: ResultBlock[] = [];
  const append: Record<RegionKind, (region: Region) => void> = {
    stable: (r) => (text += r.base.join("")),
    ours: (r) => (text += r.ours.join("")),
    theirs: (r) => (text += r.theirs.join("")),
    same: (r) => (text += r.ours.join("")),
    conflict: (r) => {
      const ours = r.ours.join("");
      const theirs = r.theirs.join("");
      const start = text.length;
      text += markerText(ours, theirs, eol);
      blocks.push({
        start,
        end: text.length,
        ours,
        theirs,
        base: r.base.join(""),
        eol,
        resolution: null,
      });
    },
  };
  for (const region of buildRegions(sources)) append[region.kind](region);
  return { text, blocks };
}

const MARKER_LINE = /^(<{7}|>{7})(?=[ \r\n]|$)/m;

export function hasConflictMarkers(text: string): boolean {
  return MARKER_LINE.test(text);
}

/** Rebuilds conflict blocks from a file that already holds git's conflict markers. */
export function parseConflictMarkers(text: string): MergeResult {
  const eol = detectEol(text);
  const blocks: ResultBlock[] = [];
  let offset = 0;
  let open: { start: number; part: "ours" | "base" | "theirs" } | null = null;
  let parts = { ours: "", base: "", theirs: "" };
  for (const line of splitLines(text)) {
    const bare = line.replace(/\r?\n$/, "");
    if (/^<{7}( |$)/.test(bare)) {
      open = { start: offset, part: "ours" };
      parts = { ours: "", base: "", theirs: "" };
    } else if (open && /^\|{7}( |$)/.test(bare)) {
      open.part = "base";
    } else if (open && bare === "=======") {
      open.part = "theirs";
    } else if (open && /^>{7}( |$)/.test(bare)) {
      blocks.push({
        start: open.start,
        end: offset + line.length,
        ...parts,
        eol,
        resolution: null,
      });
      open = null;
    } else if (open) {
      parts[open.part] += line;
    }
    offset += line.length;
  }
  return { text, blocks };
}

/** Replaces `[start, end)` of the result with `insert`, moving every block along. A block the
 * edit touches counts as resolved by hand once no marker is left in it. */
export function editResult(
  result: MergeResult,
  start: number,
  end: number,
  insert: string,
): MergeResult {
  const text = result.text.slice(0, start) + insert + result.text.slice(end);
  const delta = insert.length - (end - start);
  const insertEnd = start + insert.length;
  // Only the first block an edit reaches into keeps the inserted text.
  const owner = result.blocks.findIndex((b) => start < b.end && end > b.start);
  const blocks = result.blocks.map((block, index) => {
    if (start >= block.end) return block;
    if (end <= block.start) return { ...block, start: block.start + delta, end: block.end + delta };
    const startsBefore = start < block.start;
    const next = {
      ...block,
      start: startsBefore ? (index === owner ? start : insertEnd) : block.start,
      end: end > block.end ? insertEnd : block.end + delta,
    };
    next.end = Math.max(next.start, next.end);
    return {
      ...next,
      resolution: hasConflictMarkers(text.slice(next.start, next.end)) ? null : ("manual" as const),
    };
  });
  return { text, blocks };
}

export function applyPick(result: MergeResult, index: number, pick: Pick): MergeResult {
  const block = result.blocks[index];
  const insert = pickText(block, pick);
  const delta = insert.length - (block.end - block.start);
  return {
    text: result.text.slice(0, block.start) + insert + result.text.slice(block.end),
    blocks: result.blocks.map((other, i) => {
      if (i === index) return { ...block, end: block.start + insert.length, resolution: pick };
      if (i < index) return other;
      return { ...other, start: other.start + delta, end: other.end + delta };
    }),
  };
}

export function unresolvedCount(result: MergeResult): number {
  return result.blocks.filter((b) => b.resolution === null).length;
}

/** How a textarea shows text: it only knows `\n`. */
export function toDisplayText(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/** The offset in `text` that corresponds to `offset` in its display form. */
export function fromDisplayOffset(text: string, offset: number): number {
  let real = 0;
  for (let shown = 0; shown < offset && real < text.length; shown++) {
    real += text[real] === "\r" && text[real + 1] === "\n" ? 2 : 1;
  }
  return real;
}

export function toDisplayOffset(text: string, offset: number): number {
  return toDisplayText(text.slice(0, offset)).length;
}

export interface TextEdit {
  start: number;
  end: number;
  insert: string;
}

/** Turns a textarea's new value into one edit of the real text, so that every line ending outside
 * the edited range stays byte for byte what it was. */
export function editFromDisplay(text: string, next: string, eol: Eol): TextEdit | null {
  const prev = toDisplayText(text);
  if (prev === next) return null;
  const limit = Math.min(prev.length, next.length);
  let head = 0;
  while (head < limit && prev[head] === next[head]) head++;
  let tail = 0;
  while (tail < limit - head && prev[prev.length - 1 - tail] === next[next.length - 1 - tail]) {
    tail++;
  }
  return {
    start: fromDisplayOffset(text, head),
    end: fromDisplayOffset(text, prev.length - tail),
    insert: next.slice(head, next.length - tail).replace(/\n/g, eol),
  };
}
