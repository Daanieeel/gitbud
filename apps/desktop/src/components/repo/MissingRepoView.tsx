import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { DownloadIcon, FolderSearchIcon, Trash2Icon, TriangleAlertIcon } from "lucide-react";
import { Button } from "@gitbud/ui/button";
import { useRepoStore } from "@/store/useRepoStore";
import { useIdentityStore } from "@/store/useIdentityStore";
import { useSettingsStore } from "@/store/useSettingsStore";
import { cloneDestination } from "@/lib/cloneDestination";
import { isSinglePath } from "@/lib/dialogPaths";
import type { RepoEntry } from "@/lib/types";

/** The SSH key of the repo's identity, which a fresh clone has no config for yet. */
function sshKeyFor(repo: RepoEntry): string | undefined {
  const identityId = repo.identity_id ?? useSettingsStore.getState().settings.default_identity_id;
  const identity = useIdentityStore
    .getState()
    .list()
    .find((i) => i.id === identityId);
  return identity?.kind === "ssh" ? identity.keyPath : undefined;
}

/** Takes over the main pane while the selected repo's folder can't be opened. It goes away on its
 * own if the folder comes back (see `useMissingRepoWatch`). */
export function MissingRepoView({ repo }: { repo: RepoEntry }) {
  const relocateRepo = useRepoStore((s) => s.relocateRepo);
  const recloneRepo = useRepoStore((s) => s.recloneRepo);
  const removeRepo = useRepoStore((s) => s.removeRepo);
  const cloning = useRepoStore((s) => s.recloning === repo.path);
  const [destination, setDestination] = useState(repo.path);
  const [error, setError] = useState<string | null>(null);

  const attempt = async (action: () => Promise<void>) => {
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(String(err));
    }
  };

  const pickFolder = async (title: string) => {
    const dir = await open({ directory: true, title });
    return isSinglePath(dir) ? dir : null;
  };

  const locate = () =>
    attempt(async () => {
      const dir = await pickFolder(`Locate ${repo.name}`);
      if (dir) await relocateRepo(repo.path, dir);
    });

  const chooseDestination = async () => {
    const parent = await pickFolder(`Clone ${repo.name} into`);
    if (parent) setDestination(cloneDestination(parent, repo.path));
  };

  return (
    <div className="flex min-w-0 flex-1 overflow-auto rounded-xl border bg-card bg-dot-grid p-6 shadow-card">
      <div className="m-auto flex w-full max-w-lg flex-col gap-4">
        <div className="flex flex-col items-center gap-2 text-center">
          <TriangleAlertIcon className="size-8 text-caution" />
          <h1 className="text-lg font-semibold">Can't find {repo.name}</h1>
          <p className="font-mono text-xs break-all text-muted-foreground">{repo.path}</p>
          <p className="text-sm text-muted-foreground">
            It was moved, deleted or is on a drive that isn't connected. If the folder comes back,
            GitBud picks it up by itself.
          </p>
        </div>

        <section className="flex flex-col gap-2 rounded-lg border bg-popover p-4">
          <h2 className="text-sm font-medium">Clone it again</h2>
          {repo.origin_url ? (
            <>
              <p className="font-mono text-xs break-all text-muted-foreground">{repo.origin_url}</p>
              <p className="text-xs text-muted-foreground">
                Into <span className="font-mono break-all text-foreground">{destination}</span>.
                Anything that was never pushed is not part of a new clone.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={cloning}
                  onClick={() =>
                    void attempt(() =>
                      recloneRepo(repo.path, repo.origin_url!, destination, sshKeyFor(repo)),
                    )
                  }
                >
                  <DownloadIcon className="size-3.5" />
                  {cloning ? "Cloning…" : "Reclone"}
                </Button>
                <Button
                  variant="secondary"
                  disabled={cloning}
                  onClick={() => void chooseDestination()}
                >
                  Change folder…
                </Button>
              </div>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">
              No remote address is known for this repository, so it can't be cloned again.
            </p>
          )}
        </section>

        <section className="flex flex-col gap-2 rounded-lg border bg-popover p-4">
          <h2 className="text-sm font-medium">It's somewhere else</h2>
          <p className="text-xs text-muted-foreground">
            Pick its new folder. Sections, workspaces, order and identity stay as they are.
          </p>
          <Button
            variant="secondary"
            className="self-start"
            disabled={cloning}
            onClick={() => void locate()}
          >
            <FolderSearchIcon className="size-3.5" />
            Locate folder…
          </Button>
        </section>

        {error && (
          <p role="alert" className="flex gap-1.5 text-xs break-words text-destructive">
            <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0">{error}</span>
          </p>
        )}

        <Button
          variant="destructive"
          className="self-center"
          disabled={cloning}
          onClick={() => void attempt(() => removeRepo(repo.path))}
        >
          <Trash2Icon className="size-3.5" />
          Remove from GitBud
        </Button>
      </div>
    </div>
  );
}
