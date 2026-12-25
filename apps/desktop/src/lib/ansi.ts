/** SGR ("color") state of a terminal line. Colors are a palette index (0 to 15) so the view can
 * map them onto theme tokens, or a literal CSS color for 256-color and truecolor sequences. */
export interface AnsiStyle {
  fg?: number | string;
  bg?: number | string;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
}

export interface AnsiSpan {
  text: string;
  style: AnsiStyle;
}

// Matching the escape byte is the whole point here.
// oxlint-disable no-control-regex
/** CSI sequences (SGR among them), OSC sequences and lone two-byte escapes. */
const ESCAPE = /\x1b(?:\[([0-9;?]*)[ -/]*([@-~])|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-_])/g;
// oxlint-enable no-control-regex

export function stripAnsi(text: string): string {
  return text.replace(ESCAPE, "");
}

const CUBE = [0, 95, 135, 175, 215, 255];

/** The xterm 256-color palette: 16 named colors, a 6x6x6 cube and a grayscale ramp. */
function color256(index: number): number | string {
  if (index < 16) return index;
  if (index >= 232) {
    const level = 8 + (index - 232) * 10;
    return `rgb(${level}, ${level}, ${level})`;
  }
  const n = index - 16;
  return `rgb(${CUBE[Math.floor(n / 36)]}, ${CUBE[Math.floor(n / 6) % 6]}, ${CUBE[n % 6]})`;
}

const FLAGS = new Map<number, Partial<AnsiStyle>>([
  [1, { bold: true }],
  [2, { dim: true }],
  [3, { italic: true }],
  [4, { underline: true }],
  [22, { bold: false, dim: false }],
  [23, { italic: false }],
  [24, { underline: false }],
  [39, { fg: undefined }],
  [49, { bg: undefined }],
]);

/** First code of each 8-color block, the field it sets and the palette index it starts at. */
const BLOCKS = [
  { base: 30, key: "fg", offset: 0 },
  { base: 40, key: "bg", offset: 0 },
  { base: 90, key: "fg", offset: 8 },
  { base: 100, key: "bg", offset: 8 },
] as const;

/** Reads the color following a 38 or 48 code, keyed by its mode, and how many parameters it
 * used up. */
const EXTENDED = new Map([
  [5, ([index = 0]: number[]) => ({ color: color256(index), used: 2 })],
  [2, ([r = 0, g = 0, b = 0]: number[]) => ({ color: `rgb(${r}, ${g}, ${b})`, used: 4 })],
]);

function applySgr(style: AnsiStyle, params: string): AnsiStyle {
  const codes = params.split(";").map((p) => Number(p || "0"));
  let next = { ...style };
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i];
    if (code === 0) {
      next = {};
      continue;
    }
    const block = BLOCKS.find((b) => code >= b.base && code < b.base + 8);
    if (block) {
      next[block.key] = block.offset + code - block.base;
      continue;
    }
    if (code === 38 || code === 48) {
      const extended = EXTENDED.get(codes[i + 1])?.(codes.slice(i + 2));
      if (extended) {
        next[code === 38 ? "fg" : "bg"] = extended.color;
        i += extended.used;
      }
      continue;
    }
    next = { ...next, ...FLAGS.get(code) };
  }
  return next;
}

interface ParsedAnsi {
  spans: AnsiSpan[];
  end: AnsiStyle;
}

/** Splits a line into styled spans. `start` is the state left over from previous lines, `end`
 * is what to pass to the next one. */
export function parseAnsi(text: string, start: AnsiStyle = {}): ParsedAnsi {
  const spans: AnsiSpan[] = [];
  let style = start;
  let last = 0;
  const push = (until: number) => {
    if (until > last) spans.push({ text: text.slice(last, until), style });
  };
  for (const match of text.matchAll(ESCAPE)) {
    push(match.index);
    last = match.index + match[0].length;
    if (match[2] === "m") style = applySgr(style, match[1]);
  }
  push(text.length);
  return { spans, end: style };
}
