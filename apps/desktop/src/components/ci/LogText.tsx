import type { CSSProperties } from "react";
import { cn } from "@gitbud/ui/utils";
import { parseAnsi, type AnsiStyle } from "@/lib/ansi";

/** The 16 terminal colors on theme tokens, so they stay readable in light and dark. */
const PALETTE = [
  "var(--muted-foreground)",
  "var(--destructive)",
  "var(--accent-green)",
  "var(--accent-yellow)",
  "var(--accent-blue)",
  "var(--accent-purple)",
  "color-mix(in oklab, var(--accent-blue) 55%, var(--accent-green))",
  "var(--foreground)",
];

function cssColor(color: number | string | undefined): string | undefined {
  if (color === undefined) return undefined;
  // A literal CSS color is no number, so it finds no palette entry and is used as it is.
  return PALETTE[Number(color) % 8] ?? String(color);
}

function css(style: AnsiStyle): CSSProperties | undefined {
  if (Object.keys(style).length === 0) return undefined;
  const bg = cssColor(style.bg);
  return {
    color: cssColor(style.fg),
    // A tint keeps the text readable whichever foreground is on top.
    backgroundColor: bg && `color-mix(in oklab, ${bg} 25%, transparent)`,
    fontWeight: style.bold ? 600 : undefined,
    opacity: style.dim ? 0.7 : undefined,
    fontStyle: style.italic ? "italic" : undefined,
    textDecoration: style.underline ? "underline" : undefined,
  };
}

/** Cuts `text` at the occurrences of `needle` (lower case), flagging the matching parts. */
function splitMatches(text: string, needle: string): { text: string; match: boolean }[] {
  if (!needle) return [{ text, match: false }];
  const parts: { text: string; match: boolean }[] = [];
  const lower = text.toLowerCase();
  let from = 0;
  for (let at = lower.indexOf(needle); at !== -1; at = lower.indexOf(needle, from)) {
    parts.push({ text: text.slice(from, at), match: false });
    parts.push({ text: text.slice(at, at + needle.length), match: true });
    from = at + needle.length;
  }
  parts.push({ text: text.slice(from), match: false });
  return parts.filter((p) => p.text);
}

export function LogText({
  raw,
  ansiStart,
  query,
  current,
}: {
  raw: string;
  ansiStart: AnsiStyle;
  query: string;
  /** Whether this line holds the selected search match. */
  current: boolean;
}) {
  const needle = query.toLowerCase();
  return parseAnsi(raw, ansiStart).spans.map((span, i) => (
    <span key={i} style={css(span.style)}>
      {splitMatches(span.text, needle).map((part, j) =>
        part.match ? (
          <mark
            key={j}
            className={cn("rounded-xs bg-caution/30 text-inherit", current && "bg-caution/70")}
          >
            {part.text}
          </mark>
        ) : (
          part.text
        ),
      )}
    </span>
  ));
}
