import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { CopyIcon, ExternalLinkIcon } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@gitbud/ui/context-menu";
import { Input } from "@gitbud/ui/input";
import { Skeleton } from "@gitbud/ui/skeleton";
import { cn } from "@gitbud/ui/utils";
import { RelativeTime } from "@/components/pr/RelativeTime";
import { useArrowKeyFileNav } from "@/hooks/useArrowKeyFileNav";
import { copyToClipboard } from "@/lib/clipboard";
import { filterReleases } from "@/lib/releases";
import type { Release } from "@/lib/types";
import { ReleaseBadges } from "./ReleaseBadges";

const ROW_HEIGHT_ESTIMATE = 58;

interface ReleaseListProps {
  loading: boolean;
  releases: Release[];
  selectedId: string | null;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  onSelect: (id: string) => void;
}

export function ReleaseList({
  loading,
  releases,
  selectedId,
  hasMore,
  loadingMore,
  onLoadMore,
  onSelect,
}: ReleaseListProps) {
  const [filter, setFilter] = useState("");
  const filtered = useMemo(() => filterReleases(releases, filter), [releases, filter]);
  const listRef = useRef<HTMLDivElement>(null);
  const keys = useMemo(() => filtered.map((r) => r.id), [filtered]);
  const handleArrowNav = useArrowKeyFileNav(keys, selectedId, onSelect);

  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => ROW_HEIGHT_ESTIMATE,
    overscan: 12,
  });

  const items = virtualizer.getVirtualItems();
  const lastIndex = items.length > 0 ? items[items.length - 1].index : -1;

  useEffect(() => {
    if (hasMore && !loadingMore && lastIndex >= filtered.length - 5) onLoadMore();
  }, [lastIndex, filtered.length, hasMore, loadingMore, onLoadMore]);

  useEffect(() => {
    listRef.current?.focus();
  }, []);

  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 border-b border-border p-2">
        <Input
          placeholder="Filter by name, tag or author"
          aria-label="Filter releases"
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
        {loading && releases.length === 0 ? (
          <div className="flex flex-col">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="space-y-2 border-b border-border/50 px-3 py-3">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-4 text-center text-sm text-muted-foreground">
            {releases.length === 0 ? "No releases yet" : "No releases match"}
          </div>
        ) : (
          <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
            {items.map((vi) => {
              const release = filtered[vi.index];
              return (
                <div
                  key={release.id}
                  ref={virtualizer.measureElement}
                  data-index={vi.index}
                  className="absolute top-0 left-0 w-full"
                  style={{ transform: `translateY(${vi.start}px)` }}
                >
                  <ContextMenu>
                    <ContextMenuTrigger asChild>
                      <div
                        className={cn(
                          "cursor-pointer border-b border-border/50 px-3 py-2 text-sm hover:bg-accent",
                          selectedId === release.id && "bg-accent",
                        )}
                        onClick={() => onSelect(release.id)}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="min-w-0 flex-1 truncate">{release.name}</span>
                          <ReleaseBadges release={release} />
                        </div>
                        <div className="flex items-center gap-1 text-xs text-muted-foreground">
                          <span className="min-w-0 truncate font-mono">{release.tag}</span>
                          <RelativeTime
                            iso={release.published_at ?? release.created_at}
                            className="shrink-0"
                          />
                          {release.author_login && (
                            <span className="min-w-0 truncate">by {release.author_login}</span>
                          )}
                        </div>
                      </div>
                    </ContextMenuTrigger>
                    <ContextMenuContent>
                      <ContextMenuItem onSelect={() => void openUrl(release.url)}>
                        <ExternalLinkIcon className="size-3.5" />
                        Open release on GitHub
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => void copyToClipboard(release.url)}>
                        <CopyIcon className="size-3.5" />
                        Copy release URL
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => void copyToClipboard(release.tag)}>
                        <CopyIcon className="size-3.5" />
                        Copy tag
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
    </div>
  );
}
