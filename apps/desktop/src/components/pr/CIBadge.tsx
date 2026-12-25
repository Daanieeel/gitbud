import { useState } from "react";
import { CheckCircle2Icon, CircleDashedIcon, XCircleIcon } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useCheckRuns } from "@/hooks/queries/useCheckRuns";
import { api } from "@/lib/tauri";
import { ciSummary, type CiSummary } from "@/lib/prFingerprint";
import { fingerprintKey, usePrFingerprintStore } from "@/store/usePrFingerprintStore";
import { useNetworkStore } from "@/store/useNetworkStore";
import { CheckDetailDialog } from "@/components/ci/CheckDetailDialog";
import { openCheck } from "@/lib/openCheck";
import { CheckRunsRefresh } from "./CheckRunsRefresh";
import type { CheckRun } from "@/lib/types";
import { Popover, PopoverContent, PopoverTrigger } from "@gitbud/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";

interface CIBadgeProps {
  repoPath: string;
  login: string;
  sha: string;
  /** From prPollIntervalMs — null (the default) means don't auto-poll this badge at all, just
   * show whatever's cached and let the manual refresh button do the rest. */
  pollIntervalMs?: number | null;
  /** Set for an open PR that is only a list row: the badge then shows the fingerprint's CI
   * summary and requests the check runs only once it is opened. */
  summaryOfPr?: number;
}

export type Overall = CiSummary;

export function overallFrom(runs: CheckRun[]): Overall {
  if (runs.length === 0) return "none";
  if (runs.some((r) => r.status !== "completed")) return "pending";
  if (runs.some((r) => r.conclusion && !["success", "neutral", "skipped"].includes(r.conclusion))) {
    return "failing";
  }
  return "passing";
}

export function runIcon(run: CheckRun) {
  if (run.status !== "completed")
    return <CircleDashedIcon className="size-3.5 shrink-0 text-accent-yellow" />;
  if (run.conclusion && ["success", "neutral", "skipped"].includes(run.conclusion)) {
    return <CheckCircle2Icon className="size-3.5 shrink-0 text-accent-green" />;
  }
  return <XCircleIcon className="size-3.5 shrink-0 text-accent-pink" />;
}

/** Looks up an open string key against a known-literal lookup table without widening the
 * table's own declared type — the table stays `satisfies`-checked against its value type, and
 * only this generic boundary (not the table itself) admits an arbitrary `string` key. */
function lookup<T>(map: Record<string, T>, key: string, fallback: T): T {
  return Object.hasOwn(map, key) ? map[key] : fallback;
}

// GitHub's raw check-run status/conclusion enum values, mapped to human-readable labels.
const RUN_STATUS_LABEL = {
  queued: "Queued",
  in_progress: "In progress",
  waiting: "Waiting",
  requested: "Requested",
  pending: "Pending",
  success: "Success",
  failure: "Failed",
  cancelled: "Cancelled",
  skipped: "Skipped",
  timed_out: "Timed out",
  action_required: "Action required",
  neutral: "Neutral",
  stale: "Stale",
  startup_failure: "Startup failure",
} satisfies Record<string, string>;

export function runStatusLabel(run: CheckRun): string {
  const raw = run.status === "completed" ? (run.conclusion ?? run.status) : run.status;
  return lookup(RUN_STATUS_LABEL, raw, raw.replace(/_/g, " "));
}

const OVERALL_ICON = {
  passing: CheckCircle2Icon,
  failing: XCircleIcon,
  pending: CircleDashedIcon,
  none: CircleDashedIcon,
} satisfies Record<Overall, typeof CheckCircle2Icon>;

const OVERALL_COLOR = {
  passing: "text-accent-green",
  failing: "text-accent-pink",
  pending: "text-accent-yellow",
  none: "text-accent-yellow",
} satisfies Record<Overall, string>;

export function CIBadge({
  repoPath,
  login,
  sha,
  pollIntervalMs = null,
  summaryOfPr,
}: CIBadgeProps) {
  const [open, setOpen] = useState(false);
  const key = fingerprintKey(repoPath, login);
  const fingerprint = usePrFingerprintStore((s) =>
    s.byRepo[key]?.prs.find((pr) => pr.number === summaryOfPr && pr.head_sha === sha),
  );
  const failed = usePrFingerprintStore((s) => s.failed[key] ?? false);
  // Without a summary to show (not a list row, or the fingerprint query fails) fetch the runs.
  const fetches = summaryOfPr === undefined || failed || open;
  const query = useCheckRuns(repoPath, login, sha, pollIntervalMs, fetches);
  const { refetch, isFetching, dataUpdatedAt, pollMs } = query;
  // Until the first fingerprint arrives (or offline), rows show what was cached last time.
  const { data: cached = null } = useQuery({
    queryKey: ["check-runs-cached", repoPath, login, sha],
    queryFn: () => api.getCachedCheckRuns(repoPath, sha),
    enabled: !fetches && !fingerprint,
  });
  const offline = useNetworkStore((s) => s.offline);
  const [detail, setDetail] = useState<CheckRun | null>(null);

  const runs = fetches ? (query.data ?? null) : cached;
  const summary = fingerprint ? ciSummary(fingerprint.ci_state) : null;
  const known = runs && runs.length > 0 ? overallFrom(runs) : null;
  const overall = (fetches ? (known ?? summary) : (summary ?? known)) ?? "none";
  if (overall === "none") return null;

  const Icon = OVERALL_ICON[overall];
  // CI conclusions can flip fast on remote (a rerun, a force-push retriggering checks), so an
  // offline-cached result gets a visibly muted treatment here rather than looking as trustworthy
  // as a fresh one — this is the one place that needs its own local staleness signal, beyond the
  // app's collective offline hints (toolbar icon, PRTab's "You are offline" card).
  const color = offline ? "text-muted-foreground/60" : OVERALL_COLOR[overall];

  return (
    <Tooltip>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <TooltipTrigger asChild>
            <button onClick={(e) => e.stopPropagation()}>
              <Icon className={`size-3.5 ${color} ${offline ? "opacity-60" : ""}`} />
            </button>
          </TooltipTrigger>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-1" align="start">
          <div className="flex items-center justify-between gap-2 px-2 py-1">
            <span className="text-xs font-medium text-muted-foreground">Checks</span>
            <CheckRunsRefresh
              dataUpdatedAt={dataUpdatedAt}
              isFetching={isFetching}
              onRefresh={() => void refetch()}
              pollIntervalMs={pollMs}
            />
          </div>
          {runs === null && <p className="px-2 py-1.5 text-xs text-muted-foreground">Loading…</p>}
          {runs?.map((run) => (
            <button
              key={`${run.name} ${run.html_url}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                openCheck(run, setDetail);
              }}
              className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm focus-ring hover:bg-accent"
            >
              {runIcon(run)}
              <span className="min-w-0 flex-1 truncate">{run.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{runStatusLabel(run)}</span>
            </button>
          ))}
        </PopoverContent>
      </Popover>
      <TooltipContent>
        {offline ? `CI: ${overall}; cached while offline, may be outdated` : `CI: ${overall}`}
      </TooltipContent>
      <CheckDetailDialog
        repoPath={repoPath}
        login={login}
        run={detail}
        onClose={() => setDetail(null)}
      />
    </Tooltip>
  );
}
