import { DatabaseIcon, DownloadIcon, TriangleAlertIcon, UploadIcon } from "lucide-react";
import { Button } from "@gitbud/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@gitbud/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { QuickInstallButton } from "@/components/settings/QuickInstallButton";
import { queryKeys } from "@/lib/queryKeys";
import { api } from "@/lib/tauri";
import { useRepoStore } from "@/store/useRepoStore";
import { useHasLfs } from "@/hooks/queries/useLfs";
import { useBranches } from "@/hooks/queries/useBranches";
import { useGitSync } from "@/hooks/queries/useGitSync";
import { cn } from "@gitbud/ui/utils";

export function LfsPanel() {
  const repoPath = useRepoStore((s) => s.selectedRepo);
  const { data: branchData } = useBranches(repoPath);
  const { syncing, pullLfs, pushLfs } = useGitSync(repoPath, branchData?.branch ?? null);
  const { data: hasLfs } = useHasLfs(repoPath);
  const queryClient = useQueryClient();
  const { data: hasBinary } = useQuery({
    queryKey: queryKeys.lfsBinary,
    queryFn: api.hasLfsBinary,
    enabled: !!hasLfs,
  });

  if (!repoPath || !hasLfs) return null;

  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="secondary" size="sm">
              <DatabaseIcon className="size-3.5" />
              LFS
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>This repo tracks large files via Git LFS</TooltipContent>
      </Tooltip>
      <PopoverContent className="w-64 p-2" align="start">
        <p className="mb-2 text-xs text-muted-foreground">
          This repo tracks large files with Git LFS. Fetch/pull/push don't always transfer LFS
          objects on their own. Use these if a large file looks stuck as a pointer.
        </p>
        {hasBinary === false ? (
          <div className="flex flex-col gap-2">
            <p className="flex items-start gap-1.5 text-xs text-caution">
              <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
              Git LFS is not installed on this machine.
            </p>
            <QuickInstallButton
              tool="git-lfs"
              onInstalled={() => queryClient.setQueryData(queryKeys.lfsBinary, true)}
            />
          </div>
        ) : (
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              className="flex-1"
              disabled={syncing}
              onClick={() => void pullLfs()}
            >
              <DownloadIcon className={cn("size-3.5", syncing && "animate-spin")} />
              {syncing ? "Working…" : "Pull LFS"}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              className="flex-1"
              disabled={syncing}
              onClick={() => void pushLfs()}
            >
              <UploadIcon className={cn("size-3.5", syncing && "animate-spin")} />
              {syncing ? "Working…" : "Push LFS"}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
