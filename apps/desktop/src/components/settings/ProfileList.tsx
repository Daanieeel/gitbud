import { useMemo, useState } from "react";
import { KeyRoundIcon, PencilIcon, PlusIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import { Avatar } from "@gitbud/ui/avatar";
import { Badge } from "@gitbud/ui/badge";
import { BitbucketMark, GitHubMark, GitLabMark } from "@gitbud/ui/brand-logo";
import { Button } from "@gitbud/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@gitbud/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";
import { cn } from "@gitbud/ui/utils";
import { AddSshIdentityDialog } from "@/components/github/AddSshIdentityDialog";
import { EditGitHubIdentityDialog } from "@/components/github/EditGitHubIdentityDialog";
import type { SshIdentity } from "@/lib/types";
import { useGitHubStore } from "@/store/useGitHubStore";
import {
  githubIdentityId,
  sshIdentityId,
  useIdentityStore,
  type UnifiedIdentity,
} from "@/store/useIdentityStore";
import { BROKEN_SIGN_IN_TEXT } from "@/lib/githubAuth";
import { useSettingsStore } from "@/store/useSettingsStore";
import { ConfirmPopover } from "./ConfirmPopover";

/** All git identities: connected provider accounts and plain SSH keys. */
export function ProfileList() {
  const accounts = useGitHubStore((s) => s.accounts);
  const brokenLogin = useGitHubStore((s) => s.brokenLogin);
  const brokenReason = useGitHubStore((s) => s.brokenReason);
  const removeAccount = useGitHubStore((s) => s.removeAccount);
  const reauth = useGitHubStore((s) => s.reauth);
  const sshIdentities = useIdentityStore((s) => s.sshIdentities);
  const removeSshIdentity = useIdentityStore((s) => s.removeSshIdentity);
  const setActiveIdentity = useIdentityStore((s) => s.setActive);
  const defaultIdentityId = useSettingsStore((s) => s.settings.default_identity_id);
  const identities = useMemo<UnifiedIdentity[]>(
    () => [
      ...accounts.map((a) => ({
        id: githubIdentityId(a.login),
        kind: "github" as const,
        login: a.login,
        name: a.name,
        email: a.email,
        avatarUrl: a.avatar_url,
      })),
      ...sshIdentities.map((i) => ({
        id: sshIdentityId(i.id),
        kind: "ssh" as const,
        label: i.label,
        host: i.host,
        keyPath: i.key_path,
        name: i.name,
        email: i.email,
      })),
    ],
    [accounts, sshIdentities],
  );
  const [addingSsh, setAddingSsh] = useState(false);
  const [editingSsh, setEditingSsh] = useState<SshIdentity | null>(null);
  const [editingGithubLogin, setEditingGithubLogin] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [reauthingLogin, setReauthingLogin] = useState<string | null>(null);

  const edit = (identity: UnifiedIdentity) => {
    if (identity.kind === "github") {
      setEditingGithubLogin(identity.login);
      return;
    }
    const raw = sshIdentities.find((i) => sshIdentityId(i.id) === identity.id);
    if (raw) setEditingSsh(raw);
  };

  const remove = async (identity: UnifiedIdentity) => {
    setRemovingId(identity.id);
    try {
      if (identity.kind === "github") await removeAccount(identity.login);
      else await removeSshIdentity(identity.id.replace(/^ssh:/, ""));
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div className="flex flex-col divide-y divide-border">
      {identities.length === 0 && (
        <p className="px-4 py-3 text-xs text-muted-foreground">No profiles yet.</p>
      )}
      {identities.map((identity) => {
        const isDefault = defaultIdentityId === identity.id;
        const isBroken = identity.kind === "github" && identity.login === brokenLogin;
        const label = identity.kind === "github" ? identity.login : identity.label;
        const missingCommitIdentity =
          identity.kind === "ssh" && (!identity.name.trim() || !identity.email.trim());
        return (
          <div key={identity.id} className="flex flex-wrap items-center gap-2.5 px-4 py-2.5">
            {identity.kind === "github" ? (
              <Avatar src={identity.avatarUrl} alt="" className="size-7" />
            ) : (
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <KeyRoundIcon className="size-3.5" />
              </span>
            )}
            <div className="min-w-40 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-ui font-medium">{label}</span>
                {isDefault && <Badge className="shrink-0">Default</Badge>}
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {identity.kind === "github"
                  ? identity.email || `${identity.login}@users.noreply.github.com`
                  : `${identity.host} · ${identity.name.trim() || "no commit name set"} <${identity.email.trim() || "no email set"}>`}
              </div>
              {missingCommitIdentity && (
                <div className="flex items-center gap-1 text-xs text-caution">
                  <TriangleAlertIcon className="size-3.5 shrink-0" />
                  No commit name or email set. Edit to fix commit attribution.
                </div>
              )}
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              {isBroken ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={reauthingLogin === identity.login}
                      onClick={() => {
                        setReauthingLogin(identity.login);
                        void reauth().finally(() => setReauthingLogin(null));
                      }}
                    >
                      <TriangleAlertIcon className="size-3.5 text-destructive" />
                      Reconnect
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>The token {BROKEN_SIGN_IN_TEXT[brokenReason]}</TooltipContent>
                </Tooltip>
              ) : (
                <>
                  {!isDefault && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void setActiveIdentity(identity.id)}
                        >
                          Set as default
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>
                        Use as the default identity for repos with no override of their own
                      </TooltipContent>
                    </Tooltip>
                  )}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        size="iconSm"
                        variant="ghost"
                        aria-label={`Edit ${label}`}
                        onClick={() => edit(identity)}
                      >
                        <PencilIcon className="size-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Edit</TooltipContent>
                  </Tooltip>
                </>
              )}
              <ConfirmPopover
                text={`Remove the profile "${label}" from GitBud?`}
                confirmLabel="Remove"
                tooltip="Remove"
                onConfirm={() => void remove(identity)}
              >
                <Button
                  size="iconSm"
                  variant="destructiveGhost"
                  aria-label={`Remove ${label}`}
                  disabled={removingId !== null}
                >
                  <XIcon className={cn("size-4", removingId === identity.id && "animate-spin")} />
                </Button>
              </ConfirmPopover>
            </div>
          </div>
        );
      })}
      <div className="px-4 py-2.5">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="sm">
              <PlusIcon className="size-3.5" />
              Add profile
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem disabled>
              <BitbucketMark className="size-3.5" />
              Bitbucket
              <Badge className="ml-auto">Coming soon</Badge>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void useGitHubStore.getState().startSignIn()}>
              <GitHubMark className="size-3.5" />
              GitHub
            </DropdownMenuItem>
            <DropdownMenuItem disabled>
              <GitLabMark className="size-3.5" />
              GitLab
              <Badge className="ml-auto">Coming soon</Badge>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setAddingSsh(true)}>
              <KeyRoundIcon className="size-3.5" />
              SSH identity
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <AddSshIdentityDialog open={addingSsh} onOpenChange={setAddingSsh} />
      <AddSshIdentityDialog
        open={editingSsh !== null}
        onOpenChange={(next) => {
          if (!next) setEditingSsh(null);
        }}
        identity={editingSsh ?? undefined}
      />
      <EditGitHubIdentityDialog
        open={editingGithubLogin !== null}
        onOpenChange={(next) => {
          if (!next) setEditingGithubLogin(null);
        }}
        account={accounts.find((a) => a.login === editingGithubLogin)}
      />
    </div>
  );
}
