import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CopyIcon,
  WrapTextIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@gitbud/ui/button";
import { Input } from "@gitbud/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";
import { cn } from "@gitbud/ui/utils";
import {
  buildLogRows,
  groupAncestors,
  initialOpen,
  linesByStep,
  parseJobLog,
  searchLog,
  type LogLevel,
} from "@/lib/ciLog";
import { copyToClipboard } from "@/lib/clipboard";
import { formatDuration } from "@/lib/duration";
import { firstMatch } from "@/lib/utils";
import type { CiStep, JobLog } from "@/lib/types";
import { StateIcon } from "./StateIcon";
import { LogText } from "./LogText";

const LINE_HEIGHT = 20;
const STEP_HEIGHT = 36;

const LEVEL_CLASSES = {
  error: "bg-destructive/10 text-destructive",
  warning: "bg-caution/10 text-caution",
  notice: "text-primary",
  debug: "text-muted-foreground",
  command: "text-primary",
} satisfies Record<LogLevel, string>;

const LEVEL_PREFIX = {
  error: "Error: ",
  warning: "Warning: ",
  notice: "Notice: ",
  debug: "",
  command: "",
} satisfies Record<LogLevel, string>;

function toggled(set: ReadonlySet<number>, value: number): Set<number> {
  const next = new Set(set);
  if (!next.delete(value)) next.add(value);
  return next;
}

async function copy(text: string, what: string) {
  await copyToClipboard(text);
  toast.success(`Copied ${what}`);
}

interface JobLogViewProps {
  steps: CiStep[];
  /** Undefined while the job is still running or the log is loading. */
  log: JobLog | undefined;
}

/** The job's steps, each folding out into its part of the log. One virtualized list for all of
 * it, since a log can run to hundreds of thousands of lines. */
export function JobLogView({ steps, log }: JobLogViewProps) {
  // A log without step data still has to be readable.
  const shownSteps = useMemo<CiStep[]>(
    () =>
      steps.length > 0 || !log
        ? steps
        : [
            {
              number: 1,
              name: "Job log",
              status: "completed",
              conclusion: null,
              started_at: null,
              completed_at: null,
            },
          ],
    [steps, log],
  );
  const lines = useMemo(() => parseJobLog(log?.text ?? "", steps), [log, steps]);
  const byStep = useMemo(() => linesByStep(lines, shownSteps.length), [lines, shownSteps]);

  const [openSteps, setOpenSteps] = useState<ReadonlySet<number>>(new Set());
  const [openGroups, setOpenGroups] = useState<ReadonlySet<number>>(new Set());
  const [wrap, setWrap] = useState(true);
  const [query, setQuery] = useState("");
  const [matchAt, setMatchAt] = useState(0);
  const needle = useDeferredValue(query);
  const matches = useMemo(() => searchLog(lines, needle), [lines, needle]);
  const current = matches.length > 0 ? matches[matchAt % matches.length] : null;

  useEffect(() => {
    if (!log) return;
    const open = initialOpen(lines, shownSteps);
    setOpenSteps(shownSteps.length === 1 ? new Set([0]) : open.steps);
    setOpenGroups(open.groups);
    // Only when a log arrives, later renders must keep what the user opened.
  }, [log]);

  useEffect(() => setMatchAt(0), [needle]);

  // Unfold whatever hides the selected match.
  useEffect(() => {
    if (current === null) return;
    setOpenSteps((open) => new Set(open).add(lines[current].step));
    setOpenGroups((open) => new Set([...open, ...groupAncestors(lines, current)]));
  }, [current, lines]);

  const rows = useMemo(
    () => buildLogRows(lines, byStep, openSteps, openGroups),
    [lines, byStep, openSteps, openGroups],
  );
  // Unwrapped lines need the list to be as wide as the longest one to scroll sideways.
  const longestLine = useMemo(
    () => lines.reduce((max, l) => Math.max(max, l.text.length), 0),
    [lines],
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (rows[i].kind === "step" ? STEP_HEIGHT : LINE_HEIGHT),
    getItemKey: (i) => {
      const row = rows[i];
      return row.kind === "line" ? `l${row.line}` : `${row.kind}${row.step}`;
    },
    overscan: 30,
  });

  useEffect(() => virtualizer.measure(), [wrap, virtualizer]);

  // Scroll once per selected match, after its row exists, not again on later unfolding.
  const scrolledTo = useRef<number | null>(null);
  useEffect(() => {
    if (current === scrolledTo.current) return;
    if (current === null) {
      scrolledTo.current = null;
      return;
    }
    const index = rows.findIndex((r) => r.kind === "line" && r.line === current);
    if (index === -1) return;
    scrolledTo.current = current;
    virtualizer.scrollToIndex(index, { align: "center" });
  }, [current, rows, virtualizer]);

  const step = (by: number) => {
    if (matches.length > 0) setMatchAt((at) => (at + by + matches.length) % matches.length);
  };

  const searchStatus = firstMatch([
    [!needle, ""],
    [matches.length === 0, "No matches"],
    [true, `${(matchAt % Math.max(1, matches.length)) + 1} of ${matches.length}`],
  ]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {log && (
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
          <Input
            placeholder="Search log"
            aria-label="Search log"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && step(e.shiftKey ? -1 : 1)}
            className="h-7 max-w-64"
          />
          <span className="text-xs whitespace-nowrap text-muted-foreground" aria-live="polite">
            {searchStatus}
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="iconSm"
                variant="ghost"
                aria-label="Previous match"
                disabled={matches.length === 0}
                onClick={() => step(-1)}
              >
                <ChevronUpIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Previous match</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="iconSm"
                variant="ghost"
                aria-label="Next match"
                disabled={matches.length === 0}
                onClick={() => step(1)}
              >
                <ChevronDownIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Next match</TooltipContent>
          </Tooltip>
          <div className="flex-1" />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="iconSm"
                variant={wrap ? "secondary" : "ghost"}
                aria-label="Wrap lines"
                aria-pressed={wrap}
                onClick={() => setWrap((w) => !w)}
              >
                <WrapTextIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{wrap ? "Stop wrapping lines" : "Wrap lines"}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="iconSm"
                variant="ghost"
                aria-label="Copy log"
                onClick={() => void copy(lines.map((l) => l.text).join("\n"), "log")}
              >
                <CopyIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Copy log</TooltipContent>
          </Tooltip>
        </div>
      )}
      {log && log.omitted_bytes > 0 && (
        <p className="shrink-0 border-b border-border bg-caution/10 px-3 py-1.5 text-xs text-caution">
          This log is very large. The first {(log.omitted_bytes / 1024 / 1024).toFixed(1)} MB are
          left out here, open the job on GitHub for the full log.
        </p>
      )}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
        <div
          className="relative w-full"
          style={{
            height: virtualizer.getTotalSize(),
            minWidth: wrap ? undefined : `calc(${longestLine}ch + 8rem)`,
            fontFamily: "var(--font-mono)",
            fontSize: 12,
          }}
        >
          {virtualizer.getVirtualItems().map((item) => {
            const row = rows[item.index];
            return (
              <div
                key={item.key}
                ref={virtualizer.measureElement}
                data-index={item.index}
                className="absolute top-0 left-0 w-full"
                style={{ transform: `translateY(${item.start}px)` }}
              >
                {row.kind === "step" && (
                  <StepRow
                    step={shownSteps[row.step]}
                    open={openSteps.has(row.step)}
                    hasLog={!!log}
                    onToggle={() => setOpenSteps((s) => toggled(s, row.step))}
                    onCopy={() =>
                      void copy(byStep[row.step].map((i) => lines[i].text).join("\n"), "step log")
                    }
                  />
                )}
                {row.kind === "empty" && (
                  <div className="px-10 leading-5 text-muted-foreground">
                    No log output for this step
                  </div>
                )}
                {row.kind === "line" && (
                  <div
                    className={cn(
                      "flex gap-3 px-3 leading-5",
                      lines[row.line].level && LEVEL_CLASSES[lines[row.line].level!],
                      row.line === current && "bg-accent",
                    )}
                  >
                    <span className="w-12 shrink-0 text-right text-muted-foreground select-none">
                      {row.number}
                    </span>
                    <span
                      className={cn(
                        "min-w-0 flex-1",
                        wrap ? "break-all whitespace-pre-wrap" : "whitespace-pre",
                      )}
                      style={{ paddingLeft: `${row.depth * 2}ch` }}
                    >
                      {lines[row.line].isGroup && (
                        <button
                          type="button"
                          className="mr-1 inline-flex rounded-sm align-middle focus-ring"
                          aria-label={openGroups.has(row.line) ? "Fold group" : "Unfold group"}
                          aria-expanded={openGroups.has(row.line)}
                          onClick={() => setOpenGroups((g) => toggled(g, row.line))}
                        >
                          {openGroups.has(row.line) ? (
                            <ChevronDownIcon className="size-3.5" />
                          ) : (
                            <ChevronRightIcon className="size-3.5" />
                          )}
                        </button>
                      )}
                      {lines[row.line].level && LEVEL_PREFIX[lines[row.line].level!]}
                      <LogText
                        raw={lines[row.line].raw}
                        ansiStart={lines[row.line].ansiStart}
                        query={needle}
                        current={row.line === current}
                      />
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function StepRow({
  step,
  open,
  hasLog,
  onToggle,
  onCopy,
}: {
  step: CiStep;
  open: boolean;
  hasLog: boolean;
  onToggle: () => void;
  onCopy: () => void;
}) {
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon;
  // A running step counts up to now, a step that never ran has no duration.
  const duration =
    step.conclusion === "skipped" ? null : formatDuration(step.started_at, step.completed_at);
  return (
    <div className="sticky left-0 flex h-9 items-center gap-1 border-b border-border/50 px-2 font-sans text-ui">
      <button
        type="button"
        disabled={!hasLog}
        aria-expanded={hasLog ? open : undefined}
        onClick={onToggle}
        className="flex h-7 min-w-0 flex-1 items-center gap-2 rounded-sm px-1 text-left focus-ring enabled:hover:bg-accent"
      >
        {hasLog && <Chevron className="size-3.5 shrink-0 text-muted-foreground" />}
        <StateIcon status={step.status} conclusion={step.conclusion} />
        <span className="min-w-0 flex-1 truncate">{step.name}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{duration}</span>
      </button>
      {hasLog && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="iconSm" variant="muted" aria-label="Copy step log" onClick={onCopy}>
              <CopyIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Copy step log</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}
