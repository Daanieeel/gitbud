import { skipToken, useQuery } from "@tanstack/react-query";
import { TriangleAlertIcon } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";
import { conflictState } from "@/lib/mergeReadiness";
import { queryKeys } from "@/lib/queryKeys";
import type { PullRequest } from "@/lib/types";

/** Header badge for an open PR that conflicts with its base. */
export function PRConflictBadge({ pr }: { pr: PullRequest }) {
  if (conflictState(pr) !== "conflicted") return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="flex shrink-0 items-center gap-1 rounded-md bg-destructive/10 px-2 py-1 text-xs font-medium text-destructive">
          <TriangleAlertIcon className="size-3.5 shrink-0" />
          Conflicts
        </span>
      </TooltipTrigger>
      <TooltipContent>
        Conflicts with {pr.base_ref}. Pull request workflows do not run.
      </TooltipContent>
    </Tooltip>
  );
}

interface PRListConflictMarkerProps {
  repoPath: string;
  login: string;
  number: number;
}

/** GitHub's PR list never reports mergeability, so a row only watches the single-PR cache and
 * shows the marker once that PR has been loaded. It never fetches by itself. */
export function PRListConflictMarker({ repoPath, login, number }: PRListConflictMarkerProps) {
  const { data } = useQuery<PullRequest>({
    queryKey: queryKeys.prMeta(repoPath, login, number),
    queryFn: skipToken,
  });
  if (!data || conflictState(data) !== "conflicted") return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="flex items-center gap-0.5 rounded bg-destructive/10 px-1 text-destructive">
          <TriangleAlertIcon className="size-3 shrink-0" />
          Conflicts
        </span>
      </TooltipTrigger>
      <TooltipContent>Conflicts with the base branch</TooltipContent>
    </Tooltip>
  );
}
