import { useEffect, useState } from "react";
import {
  FastForwardIcon,
  FolderIcon,
  GitBranchIcon,
  GitMergeIcon,
  GlobeIcon,
  SaveIcon,
  ShieldCheckIcon,
  ShieldOffIcon,
} from "lucide-react";
import { Button } from "@gitbud/ui/button";
import { Checkbox } from "@gitbud/ui/checkbox";
import { Input } from "@gitbud/ui/input";
import { cn } from "@gitbud/ui/utils";
import { SingleSelectField, type SingleSelectOption } from "@/components/pr/SingleSelectField";
import { api } from "@/lib/tauri";
import type { PullStrategy, SigningStatus } from "@/lib/types";
import { selectActiveRepo, useRepoStore } from "@/store/useRepoStore";
import { useSettingsStore } from "@/store/useSettingsStore";
import { SettingRow, SettingsCard } from "../layout";
import { SigningSetupDialog } from "../SigningSetupDialog";

const GIT_SCOPE_OPTIONS: SingleSelectOption[] = [
  {
    key: "global",
    label: "Global (all repos)",
    slotLeft: <GlobeIcon className="size-3.5 text-muted-foreground" />,
  },
  {
    key: "repo",
    label: "This repo only",
    slotLeft: <FolderIcon className="size-3.5 text-muted-foreground" />,
  },
];

const PULL_STRATEGY_OPTIONS: SingleSelectOption[] = [
  {
    key: "merge",
    label: "Merge",
    slotLeft: <GitMergeIcon className="size-3.5 text-muted-foreground" />,
  },
  {
    key: "rebase",
    label: "Rebase",
    slotLeft: <GitBranchIcon className="size-3.5 text-muted-foreground" />,
  },
  {
    key: "ff-only",
    label: "Fast-forward only",
    slotLeft: <FastForwardIcon className="size-3.5 text-muted-foreground" />,
  },
];

export function GitPage() {
  const { settings, update } = useSettingsStore();
  const repoPath = useRepoStore(selectActiveRepo);
  const [gitName, setGitName] = useState("");
  const [gitEmail, setGitEmail] = useState("");
  const [gitScope, setGitScope] = useState<"global" | "repo">("global");
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [identityError, setIdentityError] = useState<string | null>(null);
  const [signingStatus, setSigningStatus] = useState<SigningStatus | null>(null);
  const [signingDialogOpen, setSigningDialogOpen] = useState(false);

  useEffect(() => {
    if (!repoPath) return;
    void api.getGitIdentity(repoPath).then(([name, email]) => {
      setGitName(name ?? "");
      setGitEmail(email ?? "");
    });
    void api.getSigningStatus(repoPath).then(setSigningStatus);
  }, [repoPath]);

  const saveGitIdentity = async () => {
    if (!repoPath) return;
    const startedAt = Date.now();
    setSavingIdentity(true);
    setIdentityError(null);
    try {
      await api.setGitIdentity(repoPath, gitName, gitEmail, gitScope === "global");
    } catch (error) {
      setIdentityError(String(error));
    } finally {
      const elapsed = Date.now() - startedAt;
      if (elapsed < 400) await new Promise((resolve) => setTimeout(resolve, 400 - elapsed));
      setSavingIdentity(false);
    }
  };

  return (
    <>
      <SettingsCard title="Commit identity" ids={["git-name", "git-email", "git-scope"]}>
        <SettingRow id="git-name">
          <Input
            aria-label="Name"
            className="h-8 w-56"
            disabled={!repoPath}
            value={gitName}
            onChange={(e) => setGitName(e.target.value)}
          />
        </SettingRow>
        <SettingRow id="git-email">
          <Input
            aria-label="Email"
            className="h-8 w-56"
            disabled={!repoPath}
            value={gitEmail}
            onChange={(e) => setGitEmail(e.target.value)}
          />
        </SettingRow>
        <SettingRow
          id="git-scope"
          below={
            <>
              {!repoPath && (
                <p className="text-xs text-muted-foreground">
                  Select a repository to edit the commit identity and signing.
                </p>
              )}
              {identityError && <p className="text-xs text-destructive">{identityError}</p>}
            </>
          }
        >
          <SingleSelectField
            options={GIT_SCOPE_OPTIONS}
            selected={gitScope}
            onChange={(value) =>
              // SAFETY: `value` is always one of `GIT_SCOPE_OPTIONS`'s own literal keys, and
              // this field has no clear option.
              setGitScope(value as "global" | "repo")
            }
            triggerClassName="h-8 w-40"
            searchable={false}
          />
          <Button
            size="sm"
            disabled={savingIdentity || !repoPath}
            onClick={() => void saveGitIdentity()}
          >
            <SaveIcon className={cn("size-3.5", savingIdentity && "animate-spin")} />
            {savingIdentity ? "Saving…" : "Save identity"}
          </Button>
        </SettingRow>
      </SettingsCard>

      <SettingsCard title="Signing" ids={["signing"]}>
        <SettingRow id="signing">
          {signingStatus?.enabled ? (
            <ShieldCheckIcon className="size-4 text-positive" />
          ) : (
            <ShieldOffIcon className="size-4 text-muted-foreground" />
          )}
          <span className="text-xs text-muted-foreground">
            {signingStatus?.enabled ? `On (${signingStatus.format})` : "Off"}
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={!repoPath}
            onClick={() => setSigningDialogOpen(true)}
          >
            {signingStatus?.enabled ? "Manage" : "Set up"}
          </Button>
        </SettingRow>
      </SettingsCard>
      <SigningSetupDialog
        open={signingDialogOpen}
        onOpenChange={(next) => {
          setSigningDialogOpen(next);
          if (!next && repoPath) void api.getSigningStatus(repoPath).then(setSigningStatus);
        }}
        repoPath={repoPath}
        name={gitName}
        email={gitEmail}
      />

      <SettingsCard
        title="Defaults"
        ids={["default-branch", "pull-strategy", "clone-dir", "auto-stage"]}
      >
        <SettingRow id="default-branch">
          <Input
            aria-label="Default branch name"
            className="h-8 w-40"
            value={settings.default_branch_name}
            onChange={(e) => void update({ default_branch_name: e.target.value })}
          />
        </SettingRow>
        <SettingRow id="pull-strategy">
          <SingleSelectField
            options={PULL_STRATEGY_OPTIONS}
            selected={settings.pull_strategy}
            onChange={(value) =>
              // SAFETY: `value` is always one of `PULL_STRATEGY_OPTIONS`'s own literal keys, and
              // this field has no clear option.
              void update({ pull_strategy: value as PullStrategy })
            }
            triggerClassName="h-8 w-44"
            searchable={false}
          />
        </SettingRow>
        <SettingRow id="clone-dir">
          <Input
            aria-label="Default clone directory"
            className="h-8 w-56"
            placeholder="~/Developer"
            value={settings.default_clone_dir ?? ""}
            onChange={(e) => void update({ default_clone_dir: e.target.value || null })}
          />
        </SettingRow>
        <SettingRow id="auto-stage">
          <Checkbox
            aria-label="Auto-stage new changes"
            checked={settings.auto_stage_new_changes}
            onCheckedChange={(checked) => void update({ auto_stage_new_changes: checked === true })}
          />
        </SettingRow>
      </SettingsCard>
    </>
  );
}
