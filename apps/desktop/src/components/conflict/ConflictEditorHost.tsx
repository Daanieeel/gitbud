import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { CheckIcon, CircleDotIcon, TriangleAlertIcon } from "lucide-react";
import { Button } from "@gitbud/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@gitbud/ui/dialog";
import { cn } from "@gitbud/ui/utils";
import { useStatus } from "@/hooks/queries/useRepoStatus";
import { draftKey, isDraftDirty, useConflictStore } from "@/store/useConflictStore";
import { ConflictEditor } from "./ConflictEditor";

/** Closing the window must not silently drop resolutions that were never saved. */
function useQuitGuard(dirty: boolean) {
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (!dirty) return;
    const unlisten = getCurrentWindow().onCloseRequested((event) => {
      event.preventDefault();
      setAsking(true);
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, [dirty]);

  return (
    <Dialog open={asking} onOpenChange={setAsking}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Quit with unsaved conflict resolutions?</DialogTitle>
          <DialogDescription>They are lost when GitBud closes.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setAsking(false)}>
            Keep working
          </Button>
          <Button variant="destructive" onClick={() => void getCurrentWindow().destroy()}>
            Quit anyway
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FileMenu({ repoPath, current }: { repoPath: string; current: string }) {
  const openEditor = useConflictStore((s) => s.openEditor);
  const drafts = useConflictStore((s) => s.drafts);
  const { data: status } = useStatus(repoPath);
  const conflicted =
    status?.files.filter((f) => f.status === "conflicted").map((f) => f.path) ?? [];
  // A file stays listed while it has unsaved work, even once it was resolved elsewhere.
  const drafted = Object.entries(drafts)
    .filter(([key, draft]) => key.startsWith(draftKey(repoPath, "")) && isDraftDirty(draft))
    .map(([key]) => key.slice(draftKey(repoPath, "").length));
  const paths = [...new Set([...conflicted, ...drafted, current])].sort();

  return (
    <nav
      aria-label="Conflicted files"
      className="flex w-60 shrink-0 flex-col overflow-auto border-r border-border py-1"
    >
      {paths.map((path) => {
        const open = conflicted.includes(path);
        const unsaved = drafted.includes(path);
        return (
          <button
            key={path}
            onClick={() => openEditor(repoPath, path)}
            aria-current={path === current}
            className={cn(
              "focus-ring flex shrink-0 items-center gap-2 px-3 py-1.5 text-left text-ui hover:bg-accent",
              path === current && "bg-accent",
            )}
          >
            {open ? (
              <TriangleAlertIcon
                aria-label="Conflicted"
                className="size-3.5 shrink-0 text-destructive"
              />
            ) : (
              <CheckIcon aria-label="Resolved" className="size-3.5 shrink-0 text-positive" />
            )}
            <span className="min-w-0 flex-1 truncate [direction:rtl]">
              <bdi>{path}</bdi>
            </span>
            {unsaved && (
              <CircleDotIcon
                aria-label="Unsaved changes"
                className="size-3 shrink-0 text-caution"
              />
            )}
          </button>
        );
      })}
    </nav>
  );
}

/** The merge editor as a window sized dialog. Lives at the top of the app, so that switching tabs
 * or repositories behind it cannot unmount it. */
export function ConflictEditorHost() {
  const target = useConflictStore((s) => s.editor);
  const openEditor = useConflictStore((s) => s.openEditor);
  const closeEditor = useConflictStore((s) => s.closeEditor);
  const clearDraft = useConflictStore((s) => s.clearDraft);
  const drafts = useConflictStore((s) => s.drafts);
  const { data: status } = useStatus(target?.repoPath ?? null);
  const [askClose, setAskClose] = useState(false);

  const unsaved = Object.entries(drafts).filter(([, draft]) => isDraftDirty(draft));
  const quitGuard = useQuitGuard(unsaved.length > 0);

  const close = () => {
    setAskClose(false);
    closeEditor();
  };

  const openNext = () => {
    if (!target) return;
    const next = status?.files.find((f) => f.status === "conflicted" && f.path !== target.path);
    if (next) openEditor(target.repoPath, next.path);
    else close();
  };

  return (
    <>
      <Dialog
        open={target !== null}
        onOpenChange={(open) => {
          if (open) return;
          if (unsaved.length > 0) setAskClose(true);
          else close();
        }}
      >
        <DialogContent
          className="flex h-[calc(100vh-2rem)] max-w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden p-0"
          onInteractOutside={(e) => e.preventDefault()}
        >
          {target && (
            <>
              <DialogHeader className="shrink-0 border-b border-border py-3 pr-12 pl-4">
                <DialogTitle className="truncate text-sm">Merge {target.path}</DialogTitle>
                <DialogDescription className="sr-only">
                  Resolve the conflicts of this file and save the result.
                </DialogDescription>
              </DialogHeader>
              <div className="flex min-h-0 flex-1">
                <FileMenu repoPath={target.repoPath} current={target.path} />
                <ConflictEditor
                  key={draftKey(target.repoPath, target.path)}
                  repoPath={target.repoPath}
                  path={target.path}
                  onResolved={openNext}
                />
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={askClose} onOpenChange={setAskClose}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Close with unsaved work?</DialogTitle>
            <DialogDescription>
              {`${unsaved.length} ${unsaved.length === 1 ? "file has" : "files have"} unsaved changes. Kept changes are there when you open the editor again, until GitBud closes.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAskClose(false)}>
              Keep editing
            </Button>
            <Button
              variant="destructiveGhost"
              onClick={() => {
                unsaved.forEach(([key]) => clearDraft(key));
                close();
              }}
            >
              Discard changes
            </Button>
            <Button onClick={close}>Close and keep them</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {quitGuard}
    </>
  );
}
