import { forwardRef, useEffect, useImperativeHandle, useRef, type UIEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { highlightLine } from "@gitbud/ui/highlight";
import { cn } from "@gitbud/ui/utils";
import type { PaneLayout, PaneRow, Version } from "@/lib/conflictRows";

export const ROW_HEIGHT = 20;

const TITLES = { ours: "Mine", base: "Base", theirs: "Theirs" } satisfies Record<Version, string>;

const CHANGED = {
  ours: (row) => (row.kind === "ours" || row.kind === "same" ? "bg-positive/10" : ""),
  base: () => "",
  theirs: (row) => (row.kind === "theirs" || row.kind === "same" ? "bg-caution/10" : ""),
} satisfies Record<Version, (row: PaneRow) => string>;

export interface PanesHandle {
  /** Scrolls every pane so that `row` is at the top. */
  scrollToRow: (row: number) => void;
}

interface PaneProps {
  version: Version;
  layout: PaneLayout;
  language: string | undefined;
  current: number | null;
  onSelectConflict: (conflict: number) => void;
  onScroll: (e: UIEvent<HTMLDivElement>) => void;
  register: (element: HTMLDivElement | null) => void;
}

function Pane({
  version,
  layout,
  language,
  current,
  onSelectConflict,
  onScroll,
  register,
}: PaneProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: layout.rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 20,
  });

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col border-r border-border last:border-r-0">
      <div className="shrink-0 border-b border-border px-2 py-1 text-xs font-medium text-muted-foreground">
        {TITLES[version]}
      </div>
      <div
        ref={(element) => {
          scrollRef.current = element;
          register(element);
        }}
        onScroll={onScroll}
        className="min-h-0 flex-1 overflow-auto font-mono text-xs [tab-size:4]"
      >
        <div
          className="relative min-w-full"
          style={{ height: virtualizer.getTotalSize(), width: `calc(${layout.columns}ch + 4rem)` }}
        >
          {virtualizer.getVirtualItems().map((item) => {
            const row = layout.rows[item.index];
            const line = row.lines[version];
            const { conflict } = row;
            return (
              <div
                key={item.key}
                className={cn(
                  "absolute left-0 flex w-full min-w-full leading-5 whitespace-pre",
                  CHANGED[version](row),
                  conflict !== null && "cursor-pointer bg-destructive/10",
                  conflict !== null && conflict === current && "bg-destructive/25",
                )}
                style={{ top: item.start, height: ROW_HEIGHT }}
                onClick={conflict === null ? undefined : () => onSelectConflict(conflict)}
              >
                <span className="w-12 shrink-0 pr-2 text-right text-muted-foreground/60 select-none">
                  {line?.number}
                </span>
                {line && (
                  <span dangerouslySetInnerHTML={{ __html: highlightLine(line.text, language) }} />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface ConflictPanesProps {
  versions: Version[];
  layout: PaneLayout;
  language: string | undefined;
  current: number | null;
  onSelectConflict: (conflict: number) => void;
  /** The top row, reported when the user scrolls. */
  onScrollRow: (row: number) => void;
}

export const ConflictPanes = forwardRef<PanesHandle, ConflictPanesProps>(function ConflictPanes(
  { versions, layout, language, current, onSelectConflict, onScrollRow },
  ref,
) {
  const panes = useRef(new Map<Version, HTMLDivElement>());
  // Scroll positions set from code, whose scroll events must not be passed on again.
  const expected = useRef(new WeakMap<HTMLDivElement, number>());

  const moveTo = (element: HTMLDivElement, top: number, left: number) => {
    const before = element.scrollTop;
    element.scrollTop = top;
    element.scrollLeft = left;
    if (element.scrollTop !== before) expected.current.set(element, element.scrollTop);
  };

  useImperativeHandle(ref, () => ({
    scrollToRow: (row) => {
      for (const element of panes.current.values()) {
        moveTo(element, row * ROW_HEIGHT, element.scrollLeft);
      }
    },
  }));

  // A pane shown later starts where the others are.
  useEffect(() => {
    const first = panes.current.get("ours");
    if (!first) return;
    for (const element of panes.current.values()) {
      moveTo(element, first.scrollTop, first.scrollLeft);
    }
  }, [versions]);

  const handleScroll = (e: UIEvent<HTMLDivElement>) => {
    const source = e.currentTarget;
    const echo = expected.current.get(source) === source.scrollTop;
    expected.current.delete(source);
    for (const element of panes.current.values()) {
      if (element !== source) moveTo(element, source.scrollTop, source.scrollLeft);
    }
    if (!echo) onScrollRow(source.scrollTop / ROW_HEIGHT);
  };

  return (
    <div className="flex min-h-0 flex-1">
      {versions.map((version) => (
        <Pane
          key={version}
          version={version}
          layout={layout}
          language={language}
          current={current}
          onSelectConflict={onSelectConflict}
          onScroll={handleScroll}
          register={(element) => {
            if (element) panes.current.set(version, element);
            else panes.current.delete(version);
          }}
        />
      ))}
    </div>
  );
});
