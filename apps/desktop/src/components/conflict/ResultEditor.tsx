import { forwardRef, useImperativeHandle, useMemo, useRef, type KeyboardEvent } from "react";
import { highlightLine } from "@gitbud/ui/highlight";
import { visibleLength } from "@/lib/conflictRows";
import { detectEol, editFromDisplay, editResult, toDisplayText } from "@/lib/merge3";
import type { MergeResult } from "@/lib/merge3";
import { ROW_HEIGHT } from "./ConflictPanes";

// Past this the highlighted copy behind the text costs more than it helps.
const HIGHLIGHT_MAX_LINES = 5000;

export interface ResultHandle {
  scrollToLine: (line: number) => void;
}

interface ResultEditorProps {
  result: MergeResult;
  language: string | undefined;
  onChange: (result: MergeResult) => void;
  onScrollLine: (line: number) => void;
}

/** A textarea over a highlighted copy of its own text. Both share one scroll container. */
export const ResultEditor = forwardRef<ResultHandle, ResultEditorProps>(function ResultEditor(
  { result, language, onChange, onScrollLine },
  ref,
) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const expected = useRef<number | null>(null);
  const shown = useMemo(() => toDisplayText(result.text), [result.text]);
  const lines = useMemo(() => shown.split("\n"), [shown]);
  const columns = useMemo(
    () => lines.reduce((widest, line) => Math.max(widest, visibleLength(line)), 0),
    [lines],
  );
  const highlighted = language !== undefined && lines.length <= HIGHLIGHT_MAX_LINES;
  const html = useMemo(
    () =>
      highlighted ? lines.map((line) => highlightLine(line, language)).join("\n") + "\n" : null,
    [highlighted, lines, language],
  );

  useImperativeHandle(ref, () => ({
    scrollToLine: (line) => {
      const element = scrollRef.current;
      if (!element) return;
      const before = element.scrollTop;
      element.scrollTop = line * ROW_HEIGHT;
      if (element.scrollTop !== before) expected.current = element.scrollTop;
    },
  }));

  const insertTab = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Tab" || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    // Goes through the browser's editing, so it reaches `onChange` like typing does.
    document.execCommand("insertText", false, "\t");
  };

  const size = { width: `calc(${columns}ch + 4rem)`, height: (lines.length + 1) * ROW_HEIGHT };

  return (
    <div
      ref={scrollRef}
      onScroll={(e) => {
        const top = e.currentTarget.scrollTop;
        const echo = expected.current === top;
        expected.current = null;
        if (!echo) onScrollLine(top / ROW_HEIGHT);
      }}
      className="min-h-0 flex-1 overflow-auto font-mono text-xs [tab-size:4]"
    >
      <div className="relative min-h-full min-w-full" style={size}>
        {html !== null && (
          <pre
            aria-hidden
            className="pointer-events-none absolute inset-0 px-3 leading-5"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        )}
        <textarea
          aria-label="Merge result"
          value={shown}
          wrap="off"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onKeyDown={insertTab}
          onChange={(e) => {
            const eol = detectEol(result.text);
            const edit = editFromDisplay(result.text, e.target.value, eol);
            if (edit) onChange(editResult(result, edit.start, edit.end, edit.insert));
          }}
          className={`focus-ring absolute inset-0 size-full resize-none overflow-hidden bg-transparent px-3 font-mono text-xs leading-5 whitespace-pre caret-foreground [tab-size:4] ${html === null ? "" : "text-transparent"}`}
        />
      </div>
    </div>
  );
});
