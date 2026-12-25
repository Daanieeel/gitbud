import { ArrowLeftIcon, ExternalLinkIcon, RefreshCwIcon, RotateCcwIcon } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Button } from "@gitbud/ui/button";
import { Skeleton } from "@gitbud/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";
import { cn } from "@gitbud/ui/utils";
import { useCheckDetail, useJobLog, useRerunFailedJobs } from "@/hooks/queries/useCheckDetail";
import { ApiErrorCard } from "@/components/ApiErrorCard";
import { isFailed } from "@/lib/ciLog";
import { formatDuration } from "@/lib/duration";
import { StateIcon, stateLabel } from "./StateIcon";
import { JobLogView } from "./JobLogView";
import { CheckReportView } from "./CheckReportView";

interface CheckDetailViewProps {
  repoPath: string;
  login: string;
  checkUrl: string;
  /** Shown until the detail has loaded. */
  name: string;
  onBack?: () => void;
  className?: string;
}

/** One check, in-app: a job's steps and logs, or another app's report. */
export function CheckDetailView({
  repoPath,
  login,
  checkUrl,
  name,
  onBack,
  className,
}: CheckDetailViewProps) {
  const detail = useCheckDetail(repoPath, login, checkUrl);
  const check = detail.data;
  const job = check?.job ?? null;
  const finished = check?.status === "completed";
  const log = useJobLog(repoPath, login, job && finished ? job.id : null);
  const rerun = useRerunFailedJobs(repoPath, login);
  const duration = check ? formatDuration(check.started_at, check.completed_at) : null;

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", className)}>
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
        {onBack && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="iconSm" variant="ghost" aria-label="Back to checks" onClick={onBack}>
                <ArrowLeftIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Back to checks</TooltipContent>
          </Tooltip>
        )}
        {check && <StateIcon status={check.status} conclusion={check.conclusion} />}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{check?.name ?? name}</div>
          {check && (
            <div className="text-xs text-muted-foreground">
              {stateLabel(check.status, check.conclusion)}
              {duration && ` in ${duration}`}
            </div>
          )}
        </div>
        {job && finished && isFailed(check.conclusion) && (
          <Button
            size="sm"
            variant="secondary"
            disabled={rerun.isPending || rerun.isSuccess}
            onClick={() => rerun.mutate(job.run_id)}
          >
            <RotateCcwIcon />
            Re-run failed jobs
          </Button>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="iconSm"
              variant="ghost"
              aria-label="Refresh"
              disabled={detail.isFetching || log.isFetching}
              onClick={() => {
                void detail.refetch();
                if (log.isError) void log.refetch();
              }}
            >
              <RefreshCwIcon className={cn(detail.isFetching && "animate-spin")} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Refresh</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="iconSm"
              variant="ghost"
              aria-label="Open on GitHub"
              onClick={() => void openUrl(check?.url ?? checkUrl)}
            >
              <ExternalLinkIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Open on GitHub</TooltipContent>
        </Tooltip>
      </div>
      {detail.error && <ApiErrorCard message={String(detail.error)} />}
      {detail.isPending && (
        <div className="flex flex-col gap-3 p-3">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-5 w-full" />
          ))}
        </div>
      )}
      {job && !finished && (
        <p className="shrink-0 border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
          This job is still running. Steps update live, the log appears when the job finishes.
        </p>
      )}
      {job && finished && log.isFetching && !log.data && (
        <p className="shrink-0 px-3 py-1.5 text-xs text-muted-foreground">Loading log…</p>
      )}
      {log.error && <ApiErrorCard message={String(log.error)} />}
      {job && <JobLogView key={job.id} steps={job.steps} log={log.data} />}
      {check?.report && <CheckReportView report={check.report} />}
    </div>
  );
}
