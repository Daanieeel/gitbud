import { useState } from "react";
import { TriangleAlertIcon } from "lucide-react";
import { ConflictNotice } from "../ConflictNotice";
import { conflictChecksExplanation, conflictState } from "@/lib/mergeReadiness";
import { CheckDetailView } from "@/components/ci/CheckDetailView";
import { openCheck } from "@/lib/openCheck";
import { runIcon, runStatusLabel } from "../CIBadge";
import { CheckRunsRefresh } from "../CheckRunsRefresh";
import { PRMergeReadiness } from "./PRMergeReadiness";
import { useCheckRuns, prPollIntervalMs, useIsPrTabActive } from "@/hooks/queries/useCheckRuns";
import { useBranchProtectionRequirements } from "@/hooks/queries/usePRMergeReadiness";
import type { CheckRun, PullRequest } from "@/lib/types";

interface ChecksTabProps {
  repoPath: string;
  login: string;
  pr: PullRequest;
}

function CheckRunRow({ run, onOpen }: { run: CheckRun; onOpen: (run: CheckRun) => void }) {
  return (
    <button
      type="button"
      onClick={() => openCheck(run, onOpen)}
      className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm focus-ring hover:bg-accent"
    >
      {runIcon(run)}
      <span className="min-w-0 flex-1 truncate">{run.name}</span>
      <span className="shrink-0 text-xs text-muted-foreground">{runStatusLabel(run)}</span>
    </button>
  );
}

export function ChecksTab({ repoPath, login, pr }: ChecksTabProps) {
  const isPrTabActive = useIsPrTabActive();
  // Remembers the commit it was opened on, so switching PRs falls back to the list.
  const [opened, setOpened] = useState<{ sha: string; run: CheckRun } | null>(null);
  const {
    data: runs = null,
    refetch,
    isFetching,
    dataUpdatedAt,
    pollMs,
  } = useCheckRuns(repoPath, login, pr.head_sha, prPollIntervalMs(pr, isPrTabActive, true));
  const { data: requirements } = useBranchProtectionRequirements(repoPath, login, pr.base_ref);
  const requiredContexts = requirements?.required_contexts ?? [];

  const conflicted = !pr.merged && pr.state === "open" && conflictState(pr) === "conflicted";

  if (opened?.sha === pr.head_sha) {
    return (
      <CheckDetailView
        key={opened.run.html_url}
        repoPath={repoPath}
        login={login}
        checkUrl={opened.run.html_url}
        name={opened.run.name}
        onBack={() => setOpened(null)}
      />
    );
  }

  if (runs === null) {
    return (
      <div className="flex h-full items-center justify-center bg-dot-grid text-sm text-muted-foreground">
        Loading checks…
      </div>
    );
  }

  if (runs.length === 0) {
    return conflicted ? (
      <div className="flex h-full items-center justify-center bg-dot-grid p-3">
        <div className="max-w-md">
          <ConflictNotice
            repoPath={repoPath}
            pr={pr}
            title="No checks ran: merge conflicts"
            detail={conflictChecksExplanation(pr.base_ref)}
          />
        </div>
      </div>
    ) : (
      <div className="flex h-full items-center justify-center bg-dot-grid text-sm text-muted-foreground">
        No checks reported for this commit
      </div>
    );
  }

  const required = runs.filter((r) => requiredContexts.includes(r.name));
  const optional = runs.filter((r) => !requiredContexts.includes(r.name));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
      <PRMergeReadiness repoPath={repoPath} login={login} pr={pr} />
      {conflicted && (
        <div className="flex items-center gap-1.5 rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
          <TriangleAlertIcon className="size-3.5 shrink-0" />
          These checks may be out of date or incomplete. {conflictChecksExplanation(pr.base_ref)}
        </div>
      )}
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-medium">Checks</span>
        <CheckRunsRefresh
          dataUpdatedAt={dataUpdatedAt}
          isFetching={isFetching}
          onRefresh={() => void refetch()}
          pollIntervalMs={pollMs}
        />
      </div>
      {required.length > 0 && (
        <div className="mb-3 flex flex-col gap-0.5">
          <span className="px-2 text-xs font-medium text-muted-foreground">Required</span>
          {required.map((r) => (
            <CheckRunRow
              key={`${r.name} ${r.html_url}`}
              run={r}
              onOpen={(run) => setOpened({ sha: pr.head_sha, run })}
            />
          ))}
        </div>
      )}
      {optional.length > 0 && (
        <div className="flex flex-col gap-0.5">
          <span className="px-2 text-xs font-medium text-muted-foreground">
            {required.length > 0 ? "Optional" : "All checks"}
          </span>
          {optional.map((r) => (
            <CheckRunRow
              key={`${r.name} ${r.html_url}`}
              run={r}
              onOpen={(run) => setOpened({ sha: pr.head_sha, run })}
            />
          ))}
        </div>
      )}
    </div>
  );
}
