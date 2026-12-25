import { useMemo, useState, useEffect, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useArrowKeyFileNav } from "@/hooks/useArrowKeyFileNav";
import {
  CopyIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  GitMergeIcon,
  GitPullRequestIcon,
  GitPullRequestDraftIcon,
  GitPullRequestClosedIcon,
  GitPullRequestArrowIcon,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "sonner";
import { Input } from "@gitbud/ui/input";
import { Avatar } from "@gitbud/ui/avatar";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@gitbud/ui/context-menu";
import { cn } from "@gitbud/ui/utils";
import { copyToClipboard } from "@/lib/clipboard";
import { api } from "@/lib/tauri";
import type { PullRequest } from "@/lib/types";
import { prPollIntervalMs, useIsPrTabActive } from "@/hooks/queries/useCheckRuns";
import { useLabels } from "@/hooks/queries/usePRMetadataOptions";
import { CIBadge } from "./CIBadge";
import { LabelChip } from "./LabelChip";
import { MergePRDialog } from "./MergePRDialog";
import { PRListConflictMarker } from "./PRConflictBadge";
import { Skeleton } from "@gitbud/ui/skeleton";

type PRStatus = "merged" | "draft" | "closed" | "open";

function prStatus(pr: PullRequest): PRStatus {
  if (pr.merged) return "merged";
  if (pr.draft) return "draft";
  if (pr.state === "closed") return "closed";
  return "open";
}

const PR_STATUS_ICON = {
  merged: GitPullRequestIcon,
  draft: GitPullRequestDraftIcon,
  closed: GitPullRequestClosedIcon,
  open: GitPullRequestArrowIcon,
} satisfies Record<PRStatus, typeof GitPullRequestIcon>;

const PR_STATUS_COLOR = {
  merged: "text-accent-purple",
  draft: "text-muted-foreground",
  closed: "text-destructive",
  open: "text-accent-green",
} satisfies Record<PRStatus, string>;

// Just a starting guess (see `measureElement` below) — most rows are this tall, but one with
// labels wraps a second line of pills underneath and grows.
const ROW_HEIGHT_ESTIMATE = 52;

interface PRListProps {
  loading: boolean;
  repoPath: string;
  login: string;
  pulls: PullRequest[];
  selectedNumber: number | null;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  onSelect: (number: number) => void;
}

export function PRList({
  loading,
  repoPath,
  login,
  pulls,
  selectedNumber,
  hasMore,
  loadingMore,
  onLoadMore,
  onSelect,
}: PRListProps) {
  const [filter, setFilter] = useState("");
  const isPrTabActive = useIsPrTabActive();
  const [checkingOutNumber, setCheckingOutNumber] = useState<number | null>(null);
  const [mergingPr, setMergingPr] = useState<PullRequest | null>(null);
  const { data: labelOptions } = useLabels(repoPath, login);
  const labelColors = useMemo(() => {
    const map: Record<string, string> = {};
    for (const l of labelOptions ?? []) map[l.name] = l.color;
    return map;
  }, [labelOptions]);

  const checkoutPr = async (pr: PullRequest) => {
    setCheckingOutNumber(pr.number);
    try {
      await api.checkoutPullRequest(repoPath, pr.number);
      toast.success(`Checked out pr-${pr.number}`);
    } catch (err) {
      toast.error(String(err));
    } finally {
      setCheckingOutNumber(null);
    }
  };

  const filtered = useMemo(() => {
    if (!filter.trim()) return pulls;
    const needle = filter.toLowerCase();
    return pulls.filter(
      (p) =>
        p.title.toLowerCase().includes(needle) ||
        p.author_login.toLowerCase().includes(needle) ||
        String(p.number).includes(needle),
    );
  }, [pulls, filter]);

  const listRef = useRef<HTMLDivElement>(null);
  const numberKeys = useMemo(() => filtered.map((p) => String(p.number)), [filtered]);
  const handleArrowNav = useArrowKeyFileNav(
    numberKeys,
    selectedNumber !== null ? String(selectedNumber) : null,
    (key) => onSelect(Number(key)),
  );

  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => ROW_HEIGHT_ESTIMATE,
    overscan: 12,
  });

  const items = virtualizer.getVirtualItems();
  const lastIndex = items.length > 0 ? items[items.length - 1].index : -1;

  // Mirrors the old IntersectionObserver-on-a-trailing-sentinel approach, but that sentinel isn't
  // a real DOM node in the scrollable flow anymore once rows are virtualized — so instead this
  // fires once the virtualized window's last rendered row gets close to the end of what's loaded.
  useEffect(() => {
    if (hasMore && !loadingMore && lastIndex >= filtered.length - 5) onLoadMore();
  }, [lastIndex, filtered.length, hasMore, loadingMore, onLoadMore]);

  useEffect(() => {
    if (selectedNumber === null) return;
    const index = filtered.findIndex((p) => p.number === selectedNumber);
    if (index === -1) return;
    virtualizer.scrollToIndex(index, { align: "auto" });
  }, [selectedNumber, filtered, virtualizer]);

  useEffect(() => {
    listRef.current?.focus();
  }, []);

  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 border-b border-border p-2">
        <Input
          placeholder="Filter by title, author, or #"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="h-7"
        />
      </div>
      <div
        ref={listRef}
        tabIndex={0}
        onKeyDown={handleArrowNav}
        className="min-h-0 flex-1 overflow-auto outline-none"
      >
        {loading && pulls.length === 0 ? (
          <div className="flex flex-col">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="flex items-start gap-2 border-b border-border/50 px-2 py-2">
                <Skeleton className="mt-0.5 size-3.5 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-2 py-1">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-4 text-center text-sm text-muted-foreground">
            No pull requests found
          </div>
        ) : (
          <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
            {items.map((vi) => {
              const pr = filtered[vi.index];
              const status = prStatus(pr);
              const Icon = PR_STATUS_ICON[status];
              return (
                <div
                  key={vi.key}
                  ref={virtualizer.measureElement}
                  data-index={vi.index}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${vi.start}px)`,
                  }}
                >
                  <ContextMenu>
                    <ContextMenuTrigger asChild>
                      <div
                        className={cn(
                          "flex cursor-pointer items-start gap-2 border-b border-border/50 px-2 py-2 text-sm hover:bg-accent",
                          selectedNumber === pr.number && "bg-accent",
                        )}
                        onClick={() => onSelect(pr.number)}
                      >
                        <Icon className={cn("mt-0.5 size-3.5 shrink-0", PR_STATUS_COLOR[status])} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate">{pr.title}</div>
                          <div className="flex items-center gap-1 text-xs text-muted-foreground">
                            <Avatar
                              src={pr.author_avatar_url}
                              alt={pr.author_login}
                              className="size-3.5"
                            />
                            <span>
                              #{pr.number} by {pr.author_login}
                            </span>
                            <CIBadge
                              summaryOfPr={
                                pr.state === "open" && pr.number !== selectedNumber
                                  ? pr.number
                                  : undefined
                              }
                              repoPath={repoPath}
                              login={login}
                              sha={pr.head_sha}
                              pollIntervalMs={prPollIntervalMs(
                                pr,
                                isPrTabActive,
                                pr.number === selectedNumber,
                              )}
                            />
                            {status !== "merged" && status !== "closed" && (
                              <PRListConflictMarker
                                repoPath={repoPath}
                                login={login}
                                number={pr.number}
                              />
                            )}
                            {pr.merged && (
                              <span className="rounded bg-accent-purple/20 px-1 text-accent-purple">
                                merged
                              </span>
                            )}
                          </div>
                          {pr.labels.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {pr.labels.map((label) => (
                                <LabelChip
                                  key={label}
                                  name={label}
                                  color={labelColors[label]}
                                  className="px-1.5 py-0.5 text-[10px]"
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </ContextMenuTrigger>
                    <ContextMenuContent>
                      <ContextMenuItem onSelect={() => void openUrl(pr.html_url)}>
                        <ExternalLinkIcon className="size-3.5" />
                        Open PR on GitHub
                      </ContextMenuItem>
                      <ContextMenuItem
                        disabled={checkingOutNumber === pr.number}
                        onSelect={() => void checkoutPr(pr)}
                      >
                        <GitBranchIcon className="size-3.5" />
                        {checkingOutNumber === pr.number ? "Checking out…" : "Checkout"}
                      </ContextMenuItem>
                      {!pr.merged && pr.state === "open" && (
                        <ContextMenuItem onSelect={() => setMergingPr(pr)}>
                          <GitMergeIcon className="size-3.5" />
                          Merge…
                        </ContextMenuItem>
                      )}
                      <ContextMenuSeparator />
                      <ContextMenuItem onSelect={() => void copyToClipboard(pr.html_url)}>
                        <CopyIcon className="size-3.5" />
                        Copy PR URL
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => void copyToClipboard(String(pr.number))}>
                        <CopyIcon className="size-3.5" />
                        Copy PR Number
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => void copyToClipboard(pr.head_ref)}>
                        <CopyIcon className="size-3.5" />
                        Copy Branch Name
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => void copyToClipboard(pr.head_sha)}>
                        <CopyIcon className="size-3.5" />
                        Copy Commit SHA
                      </ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>
                </div>
              );
            })}
          </div>
        )}
        {loadingMore && (
          <div className="p-4 text-center text-sm text-muted-foreground">Loading more…</div>
        )}
      </div>
      {mergingPr && (
        <MergePRDialog
          open={mergingPr !== null}
          onOpenChange={(open) => !open && setMergingPr(null)}
          repoPath={repoPath}
          login={login}
          pr={mergingPr}
        />
      )}
    </div>
  );
}
