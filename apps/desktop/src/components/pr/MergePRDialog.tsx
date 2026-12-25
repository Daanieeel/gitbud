import { useEffect, useRef, useState } from "react";
import { CircleDashedIcon, ExternalLinkIcon, GitMergeIcon, TriangleAlertIcon } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@gitbud/ui/button";
import { Input } from "@gitbud/ui/input";
import { MarkdownEditor } from "@gitbud/markdown/editor";
import { CheckboxGroup } from "@gitbud/ui/checkbox-group";
import { Skeleton } from "@gitbud/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@gitbud/ui/dialog";
import { BranchName } from "@gitbud/ui/branch-name";
import { SingleSelectField } from "./SingleSelectField";
import { useMergePullRequest } from "@/hooks/queries/usePullRequests";
import { useBranches } from "@/hooks/queries/useBranches";
import { usePullRequestMeta } from "@/hooks/queries/usePullRequestMeta";
import { useExpectedWorkflows } from "@/hooks/queries/useExpectedWorkflows";
import { missingChecksWarning } from "@/lib/missingChecks";
import { ConflictNotice } from "./ConflictNotice";
import { prPollIntervalMs, useCheckRuns, useIsPrTabActive } from "@/hooks/queries/useCheckRuns";
import { CheckRunsRefresh } from "./CheckRunsRefresh";
import { runIcon, runStatusLabel } from "./CIBadge";
import { api } from "@/lib/tauri";
import { queryKeys } from "@/lib/queryKeys";
import { takePrefetchedMergeSettings } from "@/lib/mergeSettingsPrefetch";
import { conflictChecksExplanation, mergeReadiness } from "@/lib/mergeReadiness";
import { firstMatch } from "@/lib/utils";
import { cn } from "@gitbud/ui/utils";
import type { PullRequest, RepoMergeSettings } from "@/lib/types";

interface MergePRDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  repoPath: string;
  login: string;
  pr: PullRequest;
}

const METHODS: {
  key: "merge" | "squash" | "rebase";
  label: string;
  description: string;
  allowed: keyof RepoMergeSettings;
}[] = [
  {
    key: "merge",
    label: "Merge commit",
    description: "All commits added via a merge commit",
    allowed: "allow_merge_commit",
  },
  {
    key: "squash",
    label: "Squash and merge",
    description: "Commits combined into one commit",
    allowed: "allow_squash_merge",
  },
  {
    key: "rebase",
    label: "Rebase and merge",
    description: "Commits rebased onto the base branch",
    allowed: "allow_rebase_merge",
  },
];

export function MergePRDialog({
  open,
  onOpenChange,
  repoPath,
  login,
  pr: openedPr,
}: MergePRDialogProps) {
  const isPrTabActive = useIsPrTabActive();
  // A list-sourced PR never says whether it can merge, so the dialog asks for the single PR.
  const { data: meta } = usePullRequestMeta(
    open ? repoPath : null,
    open ? login : null,
    open ? openedPr : null,
    open ? prPollIntervalMs(openedPr, isPrTabActive, true) : null,
  );
  const pr = meta ?? openedPr;
  const mergePRMutation = useMergePullRequest(repoPath, login);
  const queryClient = useQueryClient();

  const [method, setMethod] = useState<"merge" | "squash" | "rebase">("squash");
  const [commitTitle, setCommitTitle] = useState("");
  const [commitMessage, setCommitMessage] = useState("");
  const uploadImage = async (file: File): Promise<string> => {
    const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
    return api.githubUploadAttachment(repoPath, login, file.name, file.type, bytes);
  };
  const [deleteBranch, setDeleteBranch] = useState(false);
  const [merging, setMerging] = useState(false);
  const [targetBase, setTargetBase] = useState(pr.base_ref);
  const { data: branchData } = useBranches(repoPath);
  const localBranchNames = (branchData?.branches ?? [])
    .filter((b) => !b.is_remote && b.name !== pr.head_ref)
    .map((b) => b.name);
  // The PR's current base might not be checked out locally (e.g. reviewing someone else's PR
  // against a branch you've never fetched) — keep it selectable regardless.
  const baseOptions = localBranchNames.includes(pr.base_ref)
    ? localBranchNames
    : [pr.base_ref, ...localBranchNames];
  const {
    data: runs = null,
    refetch: refetchRuns,
    isFetching: runsFetching,
    dataUpdatedAt: runsUpdatedAt,
  } = useCheckRuns(
    open ? repoPath : null,
    open ? login : null,
    open ? pr.head_sha : null,
    open ? prPollIntervalMs(pr, isPrTabActive, true) : null,
  );
  const [repoSettings, setRepoSettings] = useState<RepoMergeSettings | null>(null);

  // Whether check runs have been fetched live since this opening, so an empty list from the local
  // mirror never reads as "GitHub reported nothing".
  const [checksSettled, setChecksSettled] = useState(false);

  // Force a fresh check-runs fetch every time this dialog opens — you're about to merge, so a
  // 20s-stale CI result (the shared staleTime CIBadge also uses) isn't good enough here.
  useEffect(() => {
    setChecksSettled(false);
    if (!open) return;
    let cancelled = false;
    void queryClient
      .invalidateQueries({ queryKey: queryKeys.checkRuns(repoPath, login, pr.head_sha) })
      .then(() => !cancelled && setChecksSettled(true));
    return () => {
      cancelled = true;
    };
  }, [open, repoPath, login, pr.head_sha, queryClient]);

  useEffect(() => {
    if (open)
      void queryClient.invalidateQueries({
        queryKey: queryKeys.prMeta(repoPath, login, pr.number),
      });
  }, [open, repoPath, login, pr.number, queryClient]);

  // Reset per-open state right at the moment the dialog opens, mirroring CreatePRDialog.
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setCommitTitle(`${pr.title} (#${pr.number})`);
      setCommitMessage("");
      setTargetBase(pr.base_ref);
    }
    wasOpenRef.current = open;
  }, [open, pr.title, pr.number, pr.base_ref]);

  // Only offer merge methods this repo (and this base branch's protection rules, e.g. "require
  // linear history" ruling out merge commits) actually allow — GitHub 405s on a disallowed one
  // otherwise — and start the "delete branch" checkbox at the repo's own default for it rather
  // than always off.
  useEffect(() => {
    if (!open) return;
    // Re-fetched fresh on every open (not cached across dialog opens) since these settings —
    // especially branch protection rules — can change between one merge and the next.
    setRepoSettings(null);
    let cancelled = false;
    // Reuse a prefetch already in flight from the PR tab (see mergeSettingsPrefetch) if there is
    // one, instead of firing a redundant duplicate request — but this always consumes it rather
    // than caching by result, so the *next* open still fires a genuinely fresh request.
    (
      (targetBase === pr.base_ref
        ? takePrefetchedMergeSettings(repoPath, login, targetBase)
        : null) ?? api.githubGetRepoMergeSettings(repoPath, login, targetBase)
    ).then(
      (settings) => {
        if (cancelled) return;
        setRepoSettings(settings);
        setDeleteBranch(settings.delete_branch_on_merge);
        setMethod((prev) => {
          const isAllowed = (key: typeof prev) =>
            settings[METHODS.find((m) => m.key === key)!.allowed];
          return isAllowed(prev) ? prev : (METHODS.find((m) => settings[m.allowed])?.key ?? prev);
        });
      },
      (err) => {
        if (cancelled) return;
        console.error("Failed to load repo merge settings:", err);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [open, repoPath, login, targetBase, pr.base_ref]);

  // Routed through the shared `mergeReadiness()` (also used by the Conversation tab's merge-
  // readiness panel) rather than a second hand-rolled "are the checks green" check — passed no
  // required-contexts/reviewer/compare data here since this dialog doesn't fetch any of that,
  // so `checksState` alone (not the full `canMerge`) drives this button, preserving the exact
  // prior behavior: vacuously true for no checks at all (nothing to block on), false while
  // `runs` is still loading (`null`) so this doesn't flash the confident "default" color before
  // actually knowing.
  const readiness = mergeReadiness(pr, runs, [], [], null, null);
  const allChecksPassing =
    runs !== null && (readiness.checksState === "passing" || readiness.checksState === "none");
  // Conflicts are a property of the current base only; a retargeted PR is GitHub's to judge.
  const conflicts = targetBase === pr.base_ref ? readiness.conflictState : "clean";
  const blockedReason = firstMatch([
    [conflicts === "conflicted", `Resolve the merge conflicts with ${pr.base_ref} first`],
  ]);
  const { data: workflows } = useExpectedWorkflows(open ? repoPath : null, pr, targetBase);
  const missingChecks = missingChecksWarning({
    checkRuns: runs,
    settled: checksSettled,
    conflicts,
    workflows,
  });
  const cautionReason = firstMatch([
    [conflicts === "unknown", "GitHub is still checking for conflicts"],
    [runs === null || (runs.length === 0 && !checksSettled), "Checks are still loading"],
    [missingChecks !== null, "No checks have been reported for this commit"],
    [!allChecksPassing, "Not all checks have passed yet"],
  ]);
  const mergeButton = (
    <Button
      variant={cautionReason || blockedReason ? "secondary" : "default"}
      disabled={merging || !commitTitle.trim() || blockedReason !== null}
      onClick={() => void submit()}
    >
      <GitMergeIcon className="size-3.5" />
      {merging ? "Merging…" : METHODS.find((m) => m.key === method)?.label}
    </Button>
  );

  const submit = async () => {
    setMerging(true);
    try {
      // The merge endpoint always merges into whatever base is currently set on the PR, so a
      // changed target has to be pushed as its own update first.
      if (targetBase !== pr.base_ref) {
        await api.githubUpdatePullRequestBase(repoPath, login, pr.number, targetBase);
      }
      await mergePRMutation.mutateAsync({
        number: pr.number,
        method,
        commitTitle,
        commitMessage,
        sha: pr.head_sha,
        deleteBranch,
        headRef: pr.head_ref,
        baseRef: targetBase,
      });
      onOpenChange(false);
    } finally {
      setMerging(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex w-[36rem] max-w-none flex-col">
        <DialogHeader>
          <DialogTitle className="flex min-w-0 items-center gap-2">
            <GitMergeIcon className="size-4 shrink-0" />
            <span className="min-w-0 truncate">{pr.title}</span>
            <span className="shrink-0 pr-4 text-muted-foreground">#{pr.number}</span>
          </DialogTitle>
        </DialogHeader>
        {/* Only this part scrolls in a small window, so the merge button stays in reach. The
         * negative margin keeps focus rings from being clipped. */}
        <div className="-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1 py-1">
          <div className="flex min-w-0 shrink-0 items-center gap-2 text-sm">
            <SingleSelectField
              options={baseOptions.map((name) => ({
                key: name,
                label: name,
              }))}
              selected={targetBase}
              onChange={setTargetBase}
              placeholder="Select branch"
              className="shrink-0 max-w-xs"
              triggerClassName="max-w-xs font-mono text-sm text-foreground"
              contentClassName="font-mono"
            />
            <span className="shrink-0 text-muted-foreground">←</span>
            <BranchName className="min-w-0 max-w-full">{pr.head_ref}</BranchName>
          </div>

          {targetBase !== pr.base_ref && (
            <div className="flex items-center gap-1.5 rounded-md bg-accent-yellow/10 px-2 py-1.5 text-xs text-accent-yellow">
              <TriangleAlertIcon className="size-3.5 shrink-0" />
              This PR will be retargeted from {pr.base_ref} to {targetBase} before merging.
            </div>
          )}

          {conflicts === "conflicted" && (
            <ConflictNotice
              repoPath={repoPath}
              pr={pr}
              title={`Merging is disabled: conflicts with ${pr.base_ref}`}
              detail={conflictChecksExplanation(pr.base_ref)}
            />
          )}
          {conflicts === "unknown" && (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <CircleDashedIcon className="size-3.5 shrink-0 animate-spin" />
              Checking for conflicts…
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">Checks</span>
              <CheckRunsRefresh
                dataUpdatedAt={runsUpdatedAt}
                isFetching={runsFetching}
                onRefresh={() => void refetchRuns()}
                pollIntervalMs={open ? prPollIntervalMs(pr, isPrTabActive, true) : null}
              />
            </div>
            <div className="flex flex-col gap-1 rounded-md border border-border p-1 text-xs">
              {runs === null ? (
                <div className="flex flex-col gap-1.5 py-0.5">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <Skeleton className="size-3.5 shrink-0 rounded-full" />
                      <Skeleton className="h-3 w-32" />
                      <Skeleton className="ml-auto h-3 w-14" />
                    </div>
                  ))}
                </div>
              ) : missingChecks ? (
                <div className="flex gap-1.5 px-1 py-0.5 text-caution">
                  <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
                  <span>{missingChecks}</span>
                </div>
              ) : runs.length === 0 ? (
                <span className="text-muted-foreground">No checks reported</span>
              ) : (
                <div className="flex max-h-40 flex-col overflow-auto">
                  {runs.map((r) => (
                    <a
                      key={r.name}
                      href="#"
                      onClick={(e) => {
                        e.preventDefault();
                        void openUrl(r.html_url);
                      }}
                      className="flex items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-accent"
                    >
                      {runIcon(r)}
                      <span className="min-w-0 flex-1 truncate">{r.name}</span>
                      <span className="shrink-0 text-muted-foreground">{runStatusLabel(r)}</span>
                      <ExternalLinkIcon className="size-3 shrink-0 text-muted-foreground" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">Merge method</span>
            <div className="flex gap-2">
              {METHODS.map((m) => {
                const allowed = repoSettings ? repoSettings[m.allowed] : true;
                const card = (
                  <button
                    key={m.key}
                    type="button"
                    // Not a real `disabled` attribute: a disabled element receives no pointer
                    // events in most browsers, which would silently prevent the tooltip below
                    // from ever showing on hover.
                    aria-disabled={!allowed}
                    className={cn(
                      "flex-1 rounded-md border border-border p-2 text-left",
                      !allowed && "cursor-not-allowed opacity-40",
                      method === m.key && "border-2 border-primary bg-primary/10 p-[7px]",
                    )}
                    onClick={() => allowed && setMethod(m.key)}
                  >
                    <div className="flex flex-col gap-1">
                      <div className="text-sm font-medium">{m.label}</div>
                      <div className="text-xs text-muted-foreground">{m.description}</div>
                    </div>
                  </button>
                );
                if (allowed) return card;
                return (
                  <Tooltip key={m.key}>
                    <TooltipTrigger asChild>{card}</TooltipTrigger>
                    <TooltipContent>
                      Disabled by this repository's merge settings or branch protection rules
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
          </div>

          <Input
            placeholder="Commit title"
            value={commitTitle}
            onChange={(e) => setCommitTitle(e.target.value)}
            autoComplete="off"
          />
          <MarkdownEditor
            placeholder="Description"
            value={commitMessage}
            onChange={setCommitMessage}
            onUploadImage={uploadImage}
            className="max-h-[30vh] min-h-[120px] shrink-0"
          />
        </div>
        <DialogFooter className="sm:items-center sm:gap-4">
          <CheckboxGroup
            className="text-sm text-muted-foreground"
            variant="destructive"
            checked={deleteBranch}
            onCheckedChange={(checked) => setDeleteBranch(checked === true)}
          >
            Delete branch after merge
          </CheckboxGroup>
          {blockedReason || cautionReason ? (
            <Tooltip>
              <TooltipTrigger asChild>
                {/* A disabled button gets no pointer events, so the wrapper carries the tooltip. */}
                <span className="flex flex-col">{mergeButton}</span>
              </TooltipTrigger>
              <TooltipContent>{blockedReason ?? cautionReason}</TooltipContent>
            </Tooltip>
          ) : (
            mergeButton
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
