import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowLeftIcon, ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { Button } from "@gitbud/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@gitbud/ui/dialog";
import { Input } from "@gitbud/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";
import { useHighlightLanguage } from "@/hooks/useHighlightLanguage";
import { ageBuckets, blockStarts, findLines, lineIndex } from "@/lib/blame";
import { visibleLength } from "@/lib/conflictRows";
import { queryKeys } from "@/lib/queryKeys";
import { api } from "@/lib/tauri";
import type { Blame } from "@/lib/types";
import { firstMatch } from "@/lib/utils";
import { useBlameStore, type BlameTarget } from "@/store/useBlameStore";
import { useRepoStore } from "@/store/useRepoStore";
import { BLAME_ROW_HEIGHT, BlameRow, HEAT } from "./BlameRow";

/** One step of walking back through history. */
interface Version {
  path: string;
  rev: string | null;
  /** The line to show first. */
  line: number;
}

interface BlameViewProps {
  repoPath: string;
  blame: Blame;
  path: string;
  initialLine: number;
  onBlameBefore: (next: Version, fromLine: number) => void;
}

function BlameView({ repoPath, blame, path, initialLine, onBlameBefore }: BlameViewProps) {
  const language = useHighlightLanguage(path);
  const scrollRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [match, setMatch] = useState(0);
  const [target, setTarget] = useState("");
  const [marked, setMarked] = useState<number | null>(null);
  const setActiveTab = useRepoStore((s) => s.setActiveTab);
  const selectCommit = useRepoStore((s) => s.selectCommit);
  const selectCommitFile = useRepoStore((s) => s.selectCommitFile);
  const close = useBlameStore((s) => s.close);

  const { lines } = blame;
  const starts = useMemo(() => blockStarts(lines), [lines]);
  const ages = useMemo(() => ageBuckets(blame), [blame]);
  const matches = useMemo(() => findLines(lines, query), [lines, query]);
  const matched = useMemo(() => new Set(matches), [matches]);
  const columns = useMemo(
    () => lines.reduce((widest, l) => Math.max(widest, visibleLength(l.text)), 0),
    [lines],
  );

  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => BLAME_ROW_HEIGHT,
    overscan: 20,
    initialOffset: Math.max(0, initialLine - 1) * BLAME_ROW_HEIGHT,
  });
  const topRow = Math.floor((virtualizer.scrollOffset ?? 0) / BLAME_ROW_HEIGHT);

  const reveal = (index: number) => {
    setMarked(index);
    virtualizer.scrollToIndex(index, { align: "center" });
  };

  const step = (by: number) => {
    if (matches.length === 0) return;
    const next = (match + by + matches.length) % matches.length;
    setMatch(next);
    reveal(matches[next]);
  };

  // A new search jumps to its first hit.
  useEffect(() => {
    setMatch(0);
    if (matches.length > 0) reveal(matches[0]);
    else setMarked(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matches]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "f") return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const openCommit = (oid: string) => {
    setActiveTab("history");
    selectCommit(oid);
    selectCommitFile(path);
    close();
  };

  const searchStatus = firstMatch([
    [query === "", ""],
    [matches.length === 0, "No matches"],
    [true, `${match + 1} of ${matches.length}`],
  ]);

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <Input
          ref={searchRef}
          aria-label="Search the file"
          placeholder="Search the file"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && step(e.shiftKey ? -1 : 1)}
          className="w-56"
        />
        {[
          { label: "Previous match", icon: ChevronUpIcon, by: -1 },
          { label: "Next match", icon: ChevronDownIcon, by: 1 },
        ].map(({ label, icon: Icon, by }) => (
          <Tooltip key={label}>
            <TooltipTrigger asChild>
              <Button
                size="iconSm"
                variant="secondary"
                aria-label={label}
                disabled={matches.length === 0}
                onClick={() => step(by)}
              >
                <Icon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
          </Tooltip>
        ))}
        <span className="text-xs text-muted-foreground tabular-nums">{searchStatus}</span>
        <Input
          aria-label="Go to line"
          placeholder="Go to line"
          inputMode="numeric"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          onKeyDown={(e) => {
            const index = e.key === "Enter" ? lineIndex(target, lines.length) : null;
            if (index !== null) reveal(index);
          }}
          className="w-28"
        />
        <div className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
          Older
          {HEAT.map((tone) => (
            <span key={tone} className={`size-3 rounded-xs ${tone}`} />
          ))}
          Newer
        </div>
      </div>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto font-mono text-xs [tab-size:4]">
        <div
          className="relative min-w-full"
          style={{ height: virtualizer.getTotalSize(), width: `calc(${columns}ch + 25rem)` }}
        >
          {virtualizer.getVirtualItems().map((item) => {
            const line = lines[item.index];
            const blockStart = starts[item.index] === item.index;
            return (
              <div
                key={item.key}
                className="absolute left-0 w-full"
                style={{ top: item.start, height: BLAME_ROW_HEIGHT }}
              >
                <BlameRow
                  repoPath={repoPath}
                  line={line}
                  commit={blame.commits[line.oid]}
                  labelled={blockStart || item.index === topRow}
                  blockStart={blockStart && item.index > 0}
                  age={ages[line.oid]}
                  language={language}
                  matched={matched.has(item.index)}
                  current={marked === item.index}
                  onOpenCommit={() => openCommit(line.oid)}
                  onBlameBefore={() => {
                    const previous = line.previous;
                    if (!previous) return;
                    onBlameBefore(
                      { path: previous.path, rev: previous.oid, line: line.orig_line_no },
                      line.line_no,
                    );
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

function Blamed({ target }: { target: BlameTarget }) {
  const { repoPath } = target;
  const [versions, setVersions] = useState<Version[]>([
    { path: target.path, rev: target.rev, line: 1 },
  ]);
  const { path, rev, line } = versions[versions.length - 1];
  const query = useQuery({
    queryKey: queryKeys.blame(repoPath, path, rev),
    queryFn: () => api.blameFile(repoPath, path, rev),
    retry: false,
  });
  const blame = query.data;
  const placeholder = firstMatch([
    [query.isPending, "Loading blame…"],
    [query.isError, String(query.error)],
    [!!blame?.binary, "This is a binary file, so there are no lines to blame."],
    [blame?.lines.length === 0, "This file is empty."],
  ]);

  return (
    <>
      <DialogHeader className="shrink-0 flex-row items-center gap-2 border-b border-border py-3 pr-12 pl-4">
        {versions.length > 1 && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="iconSm"
                variant="secondary"
                aria-label="Back to the later version"
                onClick={() => setVersions((all) => all.slice(0, -1))}
              >
                <ArrowLeftIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Back to the later version</TooltipContent>
          </Tooltip>
        )}
        <DialogTitle className="truncate text-sm">
          Blame {path}
          {rev !== null && (
            <span className="ml-2 font-mono text-xs font-normal text-muted-foreground">
              at {rev.length > 12 ? rev.slice(0, 7) : rev}
            </span>
          )}
        </DialogTitle>
        <DialogDescription className="sr-only">
          Who last changed each line of the file.
        </DialogDescription>
      </DialogHeader>
      {placeholder !== null || !blame ? (
        <div className="flex flex-1 items-center justify-center p-4 text-center text-sm text-muted-foreground">
          {placeholder}
        </div>
      ) : (
        <BlameView
          key={`${rev}\0${path}`}
          repoPath={repoPath}
          blame={blame}
          path={path}
          initialLine={line}
          onBlameBefore={(next, fromLine) =>
            setVersions((all) => [
              ...all.slice(0, -1),
              { ...all[all.length - 1], line: fromLine },
              next,
            ])
          }
        />
      )}
    </>
  );
}

export function BlameDialog() {
  const target = useBlameStore((s) => s.target);
  const close = useBlameStore((s) => s.close);

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="flex h-[calc(100vh-4rem)] max-w-6xl flex-col gap-0 overflow-hidden p-0">
        {target && <Blamed key={`${target.repoPath}\0${target.path}`} target={target} />}
      </DialogContent>
    </Dialog>
  );
}
