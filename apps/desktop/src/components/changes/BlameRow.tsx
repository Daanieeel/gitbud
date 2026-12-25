import { formatDistanceToNow } from "date-fns";
import { CopyIcon, HistoryIcon } from "lucide-react";
import { Avatar } from "@gitbud/ui/avatar";
import { highlightLine } from "@gitbud/ui/highlight";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";
import { cn } from "@gitbud/ui/utils";
import { useAuthorAvatar } from "@/hooks/useAuthorAvatar";
import { isUncommitted } from "@/lib/blame";
import { copyToClipboard } from "@/lib/clipboard";
import type { BlameCommit, BlameLine } from "@/lib/types";
import { useGitHubStore } from "@/store/useGitHubStore";

export const BLAME_ROW_HEIGHT = 22;

/** Oldest to newest. */
export const HEAT = [
  "bg-primary/10",
  "bg-primary/25",
  "bg-primary/45",
  "bg-primary/70",
  "bg-primary",
];

function CommitSummary({ repoPath, commit }: { repoPath: string; commit: BlameCommit }) {
  const login = useGitHubStore((s) => s.currentLogin);
  const avatar = useAuthorAvatar(repoPath, login, commit.author_email);
  return (
    <>
      {avatar ? (
        <Avatar src={avatar} alt={commit.author_name} className="size-4" />
      ) : (
        <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-medium">
          {commit.author_name.slice(0, 1).toUpperCase()}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate">{commit.summary}</span>
      <span className="shrink-0 text-muted-foreground">
        {formatDistanceToNow(commit.timestamp * 1000, { addSuffix: true })}
      </span>
    </>
  );
}

interface BlameRowProps {
  repoPath: string;
  line: BlameLine;
  commit: BlameCommit;
  /** The first line of its block, or the first one on screen, carries the commit's details. */
  labelled: boolean;
  blockStart: boolean;
  age: number | undefined;
  language: string | undefined;
  matched: boolean;
  current: boolean;
  onOpenCommit: () => void;
  onBlameBefore: () => void;
}

export function BlameRow({
  repoPath,
  line,
  commit,
  labelled,
  blockStart,
  age,
  language,
  matched,
  current,
  onOpenCommit,
  onBlameBefore,
}: BlameRowProps) {
  const uncommitted = isUncommitted(line.oid);
  const short = line.oid.slice(0, 7);

  return (
    <div
      className={cn(
        "group flex h-full w-full leading-[22px]",
        blockStart && "border-t border-border",
        matched && "bg-caution/15",
        current && "bg-primary/20",
      )}
    >
      <div className="sticky left-0 z-10 flex h-full w-80 shrink-0 items-center border-r border-border bg-popover font-sans text-xs">
        <span className={cn("h-full w-1 shrink-0", uncommitted ? "bg-caution" : HEAT[age ?? 0])} />
        {labelled && uncommitted && (
          <span className="min-w-0 flex-1 truncate px-2 text-caution italic">
            Uncommitted changes
          </span>
        )}
        {labelled && !uncommitted && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={onOpenCommit}
                className="focus-ring flex h-full min-w-0 flex-1 items-center gap-1.5 px-2 text-left hover:bg-accent"
              >
                <CommitSummary repoPath={repoPath} commit={commit} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" className="max-w-sm">
              <p className="font-medium">{commit.summary}</p>
              <p>{`${commit.author_name} <${commit.author_email}>`}</p>
              <p>{new Date(commit.timestamp * 1000).toLocaleString()}</p>
              <p className="font-mono">{line.oid}</p>
              <p>Click to open in History</p>
            </TooltipContent>
          </Tooltip>
        )}
        {!labelled && <span className="flex-1" />}
        {labelled && !uncommitted && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                aria-label={`Copy SHA ${short}`}
                onClick={() => void copyToClipboard(line.oid)}
                className="focus-ring shrink-0 rounded-sm p-1 text-muted-foreground hover:text-foreground"
              >
                <CopyIcon className="size-3" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Copy SHA {short}</TooltipContent>
          </Tooltip>
        )}
        {labelled && line.previous && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                aria-label="Blame before this change"
                onClick={onBlameBefore}
                className="focus-ring mr-1 shrink-0 rounded-sm p-1 text-muted-foreground hover:text-foreground"
              >
                <HistoryIcon className="size-3" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Blame before this change</TooltipContent>
          </Tooltip>
        )}
      </div>
      <span className="w-14 shrink-0 pr-3 text-right text-muted-foreground/60 select-none">
        {line.line_no}
      </span>
      <span
        className="whitespace-pre"
        dangerouslySetInnerHTML={{ __html: highlightLine(line.text, language) }}
      />
    </div>
  );
}
