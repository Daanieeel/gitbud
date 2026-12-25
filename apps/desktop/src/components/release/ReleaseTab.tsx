import { useEffect, useState } from "react";
import { ExternalLinkIcon, RefreshCwIcon, TriangleAlertIcon, WifiOffIcon } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Button } from "@gitbud/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";
import { cn } from "@gitbud/ui/utils";
import { ApiErrorCard } from "@/components/ApiErrorCard";
import { ResizeHandle } from "@/components/layout/ResizeHandle";
import { useReleaseList } from "@/hooks/queries/useReleases";
import { useRemoteInfo } from "@/hooks/useRemoteInfo";
import { useResizableWidth } from "@/hooks/useResizableWidth";
import { queryKeys } from "@/lib/queryKeys";
import { previousRelease } from "@/lib/releases";
import { api } from "@/lib/tauri";
import { isBrokenTokenError, useGitHubStore } from "@/store/useGitHubStore";
import { useNetworkStore } from "@/store/useNetworkStore";
import { useReleaseStore } from "@/store/useReleaseStore";
import { useRepoStore } from "@/store/useRepoStore";
import { useSettingsStore } from "@/store/useSettingsStore";
import { ReleaseDetail } from "./ReleaseDetail";
import { ReleaseList } from "./ReleaseList";

const OTHER_FORGE_RELEASES_URL = "https://github.com/Daanieeel/gitbud/issues/40";

const EMPTY_PANE =
  "flex h-full flex-1 flex-col items-center justify-center gap-3 bg-dot-grid text-center text-sm text-muted-foreground";

export function ReleaseTab() {
  const repoPath = useRepoStore((s) => s.selectedRepo);
  const currentLogin = useGitHubStore((s) => s.currentLogin);
  const reauth = useGitHubStore((s) => s.reauth);
  const openSignIn = useGitHubStore((s) => s.openSignIn);
  const selectedId = useReleaseStore((s) => s.selectedId);
  const select = useReleaseStore((s) => s.select);
  const offline = useNetworkStore((s) => s.offline);
  const gatingDisabled = useSettingsStore((s) => s.settings.disable_provider_gating);
  const remoteInfo = useRemoteInfo(repoPath);
  const providerAllowed = gatingDisabled || remoteInfo?.provider === "github";
  const queryClient = useQueryClient();
  const { width, onPointerDown } = useResizableWidth("panel-width:release-list", 280, 240, 640);
  const [hasRemote, setHasRemote] = useState<boolean | null>(null);
  const [reauthing, setReauthing] = useState(false);

  useEffect(() => {
    setHasRemote(null);
    if (!repoPath) return;
    void api.githubRemoteOwnerRepo(repoPath).then((r) => setHasRemote(r != null));
  }, [repoPath]);

  // Free this repo's releases when leaving it, and fetch fresh on every visit.
  useEffect(() => {
    if (!repoPath) return;
    return () => {
      queryClient.removeQueries({ queryKey: ["release-list", repoPath] });
      queryClient.removeQueries({ queryKey: ["release-commit", repoPath] });
    };
  }, [repoPath, queryClient]);

  const { releases, isLoading, isFetching, error, hasNextPage, isFetchingNextPage, fetchNextPage } =
    useReleaseList(hasRemote && providerAllowed ? repoPath : null, currentLogin);
  const loadError = error ? String(error) : null;
  const hasMore = hasNextPage ?? false;
  const selected = releases.find((r) => r.id === selectedId) ?? null;
  const previous = selected ? previousRelease(releases, selected.id) : null;

  // The previous release of the oldest loaded one is on the next page.
  const needsOlder = selected !== null && previous === null && hasMore && !isFetchingNextPage;
  useEffect(() => {
    if (needsOlder && !loadError) void fetchNextPage();
  }, [needsOlder, loadError, fetchNextPage]);

  if (!repoPath) return null;

  if (!currentLogin) {
    return (
      <div className={EMPTY_PANE}>
        <TriangleAlertIcon className="size-8 text-destructive" />
        <p className="max-w-sm">Sign in with GitHub to see releases</p>
        <Button variant="secondary" onClick={openSignIn}>
          Sign in with GitHub
        </Button>
      </div>
    );
  }

  if (loadError && isBrokenTokenError(loadError)) {
    return (
      <div className={EMPTY_PANE}>
        <TriangleAlertIcon className="size-8 text-destructive" />
        <p className="max-w-sm">{loadError}</p>
        <Button
          variant="secondary"
          disabled={reauthing}
          onClick={() => {
            setReauthing(true);
            void reauth(currentLogin).finally(() => setReauthing(false));
          }}
        >
          {reauthing ? "Reconnecting…" : "Reconnect GitHub"}
        </Button>
      </div>
    );
  }

  if (hasRemote === false) {
    return <div className={EMPTY_PANE}>This repository has no GitHub origin remote</div>;
  }

  if (!gatingDisabled && remoteInfo && remoteInfo.provider !== "github") {
    return (
      <div className={EMPTY_PANE}>
        <p>Releases are currently only available for GitHub repositories</p>
        <Button variant="secondary" onClick={() => void openUrl(OTHER_FORGE_RELEASES_URL)}>
          <ExternalLinkIcon className="size-3.5" />
          See implementation progress
        </Button>
      </div>
    );
  }

  return (
    <div className="flex h-full min-w-0 flex-1">
      <div style={{ width }} className="flex shrink-0 flex-col border-r border-border">
        <div className="flex shrink-0 items-center justify-between border-b border-border px-3 py-1">
          <span className="text-xs text-muted-foreground">
            {isLoading && releases.length === 0
              ? "Loading…"
              : `${releases.length}${hasMore ? "+" : ""} releases`}
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="iconSm"
                variant="ghost"
                aria-label="Refresh releases"
                disabled={isFetching}
                onClick={() =>
                  void queryClient.invalidateQueries({
                    queryKey: queryKeys.releaseList(repoPath, currentLogin),
                  })
                }
              >
                <RefreshCwIcon className={cn(isFetching && "animate-spin")} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Refresh releases</TooltipContent>
          </Tooltip>
        </div>
        {loadError && offline && (
          <div className="m-2 rounded-md bg-caution/10 p-2 text-xs text-caution">
            <div className="flex items-center gap-1.5 font-medium">
              <WifiOffIcon className="size-3.5 shrink-0" />
              <span>You are offline</span>
            </div>
            <p className="mt-0.5">
              {releases.length > 0
                ? "Showing cached releases. This could be out of date."
                : "No cached releases for this repo yet."}
            </p>
          </div>
        )}
        {loadError && !offline && <ApiErrorCard message={loadError} />}
        <div className="min-h-0 flex-1">
          <ReleaseList
            loading={isLoading || hasRemote === null}
            releases={releases}
            selectedId={selectedId}
            hasMore={hasMore && !loadError}
            loadingMore={isFetchingNextPage}
            onLoadMore={() => void fetchNextPage()}
            onSelect={select}
          />
        </div>
      </div>
      <ResizeHandle onPointerDown={onPointerDown} />
      {selected ? (
        <ReleaseDetail
          key={selected.id}
          repoPath={repoPath}
          login={currentLogin}
          repoUrl={remoteInfo?.url ?? null}
          release={selected}
          previous={previous}
        />
      ) : (
        <div className={EMPTY_PANE}>Select a release</div>
      )}
    </div>
  );
}
